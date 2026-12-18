import { z } from 'zod';
import { RpcError } from '@/lib/plugins/rpc';
import { PluginRegistry, PluginScope, withSignal } from '@/lib/plugins/scope';

const identifier = z.string().max(100).regex(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/);
const names = z.array(identifier).refine((values) => values.length === new Set(values).size);
const manifestSchema = z.strictObject({
  id: identifier,
  apiVersion: z.literal(1),
  dependencies: names.optional(),
  methods: names,
});

interface IProcessContext {
  processGeneration: number;
  signal: AbortSignal;
  add: PluginScope['add'];
}

interface IWorkspaceContext<T> extends IProcessContext {
  workspaceId: string;
  workspaceGeneration: number;
  register: (method: string, handler: T) => () => void;
}

type THook<C> = (context: C) => Promise<void> | void;

export interface IBuiltinPlugin<T> {
  manifest: z.infer<typeof manifestSchema>;
  activate?: THook<IProcessContext>;
  deactivate?: THook<IProcessContext>;
  activateWorkspace: THook<IWorkspaceContext<T>>;
  deactivateWorkspace?: THook<IWorkspaceContext<T>>;
}

interface IActivation<T> {
  scope: PluginScope;
  generation: number;
  registry: PluginRegistry<T>;
  ready: Promise<void>;
  deactivate?: () => Promise<void> | void;
}

type TGroup<T> = Map<string, IActivation<T>>;

export class PluginHost<T> {
  private readonly plugins = new Map<string, IBuiltinPlugin<T>>();
  private readonly processes: TGroup<T> = new Map();
  private readonly workspaces = new Map<string, TGroup<T>>();
  private readonly stopping = new Map<string, Promise<void>>();
  private readonly deletedWorkspaces = new Set<string>();
  private readonly rollingBack = new Set<string>();
  private shutdown?: Promise<void>;
  private closed = false;
  private generation = 0;

  constructor(plugins: IBuiltinPlugin<T>[]) {
    const catalog = new Map<string, IBuiltinPlugin<T>>();
    for (const plugin of plugins) {
      const manifest = manifestSchema.parse(plugin.manifest);
      if (catalog.has(manifest.id)) throw new Error(`Duplicate plugin: ${manifest.id}`);
      catalog.set(manifest.id, { ...plugin, manifest });
    }
    const visiting = new Set<string>();
    const visit = (id: string) => {
      if (this.plugins.has(id)) return;
      const plugin = catalog.get(id);
      if (!plugin) throw new Error(`Missing dependency: ${id}`);
      if (visiting.has(id)) throw new Error(`Circular dependency: ${id}`);
      visiting.add(id);
      plugin.manifest.dependencies?.forEach(visit);
      visiting.delete(id);
      this.plugins.set(id, plugin);
    };
    catalog.forEach((_, id) => visit(id));
  }

  has = (id: string, method: string) => this.plugins.get(id)?.manifest.methods.includes(method) ?? false;

  private ensure = (id: string, group: TGroup<T>, workspaceId?: string): IActivation<T> => {
    const current = group.get(id);
    if (current) return current;
    const key = workspaceId === undefined ? id : `${id}:${workspaceId}`;
    if (this.rollingBack.has(key)) throw new RpcError('UNAVAILABLE');
    const plugin = this.plugins.get(id)!;
    const scope = new PluginScope();
    const activation: IActivation<T> = {
      scope, generation: ++this.generation, registry: new PluginRegistry(), ready: Promise.resolve(),
    };
    group.set(id, activation);
    const start = async () => {
      for (const dependency of plugin.manifest.dependencies ?? []) {
        scope.signal.throwIfAborted();
        await this.ensure(dependency, group, workspaceId).ready;
      }
      scope.signal.throwIfAborted();
      const { signal, add } = scope;
      if (workspaceId === undefined) {
        const context = { signal, add, processGeneration: activation.generation };
        await plugin.activate?.(context);
        return () => plugin.deactivate?.(context);
      } else {
        const process = this.ensure(id, this.processes);
        await process.ready;
        signal.throwIfAborted();
        const context: IWorkspaceContext<T> = {
          signal, add, workspaceId, processGeneration: process.generation, workspaceGeneration: activation.generation,
          register: (method, handler) => {
            if (!this.has(id, method)) throw new Error(`Undeclared method: ${method}`);
            return activation.registry.register(scope, method, handler);
          },
        };
        await plugin.activateWorkspace(context);
        return () => plugin.deactivateWorkspace?.(context);
      }
    };
    const starting = start();
    activation.ready = withSignal(AbortSignal.any([scope.signal, AbortSignal.timeout(10_000)]), () => starting)
      .then((deactivate) => {
        scope.signal.throwIfAborted();
        if (workspaceId !== undefined) {
          for (const method of plugin.manifest.methods) {
            if (!activation.registry.get(method)) throw new Error(`Unregistered method: ${method}`);
          }
        }
        activation.deactivate = deactivate;
      })
      .catch((error) => {
        if (!scope.signal.aborted) console.error('Plugin activation failed', id);
        this.rollingBack.add(key);
        scope.dispose();
        group.delete(id);
        void starting.then(this.deactivate, () => undefined).finally(() => this.rollingBack.delete(key));
        throw error;
      });
    return activation;
  };

  resolve = async (id: string, workspaceId: string, method: string) => {
    if (!this.has(id, method)) throw new Error('Unknown method');
    if (this.deletedWorkspaces.has(workspaceId)) throw new RpcError('NOT_FOUND');
    if (this.closed || this.stopping.has(workspaceId)) throw new Error('Plugin scope stopping');
    let group = this.workspaces.get(workspaceId);
    if (!group) {
      group = new Map();
      this.workspaces.set(workspaceId, group);
    }
    const activation = this.ensure(id, group, workspaceId);
    await activation.ready;
    activation.scope.signal.throwIfAborted();
    const handler = activation.registry.get(method);
    if (!handler) throw new Error('Method unavailable');
    return {
      handler, signal: activation.scope.signal,
      processGeneration: this.processes.get(id)!.generation, workspaceGeneration: activation.generation,
    };
  };

  private deactivate = async (hook: () => Promise<void> | void) => {
    try {
      await withSignal(AbortSignal.timeout(5000), hook);
    } catch {
      console.error('Plugin deactivation failed');
    }
  };

  private stopGroup = async (group: TGroup<T>) => {
    const entries = [...this.plugins.keys()].reverse().flatMap((id) => group.get(id) ?? []);
    for (const entry of entries) entry.scope.cancel();
    for (const entry of entries) {
      await entry.ready.catch(() => undefined);
      if (entry.deactivate) await this.deactivate(entry.deactivate);
      entry.scope.dispose();
    }
    group.clear();
  };

  deleteWorkspace = (workspaceId: string) => {
    this.deletedWorkspaces.add(workspaceId);
    return this.stopWorkspace(workspaceId);
  };

  stopWorkspace = (workspaceId: string): Promise<void> => {
    const pending = this.stopping.get(workspaceId);
    if (pending) return pending;
    const group = this.workspaces.get(workspaceId);
    if (!group) return Promise.resolve();
    const stop = Promise.resolve().then(() => this.stopGroup(group)).finally(() => this.stopping.delete(workspaceId));
    this.stopping.set(workspaceId, stop);
    this.workspaces.delete(workspaceId);
    for (const activation of group.values()) activation.scope.cancel();
    return stop;
  };

  stop = () => {
    this.closed = true;
    this.shutdown ??= Promise.all([
      ...this.stopping.values(), ...[...this.workspaces.keys()].map(this.stopWorkspace),
    ]).then(() => this.stopGroup(this.processes));
    return this.shutdown;
  };
}
