import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { runner } from '@/lib/plugins/extension-runner';
import { ExtensionJobs } from '@/lib/plugins/extension-jobs';
import type { TExtensions, TInstance, TRelease, TStopIntent } from '@/lib/plugins/extensions';
import { resolveHostChain } from '@/lib/plugins/plugin-host';
import { broadcastSync } from '@/lib/sync-server';
import { RpcError, rpcError } from '@/lib/plugins/rpc';

interface IJobRequest {
  scope: Parameters<ExtensionJobs['start']>[0];
  check: () => void;
}
class Backend {
  private child = spawn(process.execPath, ['--input-type=module', '-e', runner], {
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'], env: { NODE_ENV: 'production', ELECTRON_RUN_AS_NODE: '1' },
  });
  private pending = new Map<number, (value: unknown, error?: unknown) => void>();
  private requests = new Map<number, IJobRequest>();
  // A caller timing out does not mean that the child has stopped executing.
  private executing = new Map<number, string>();
  count = (ws: string) => [...this.executing.values()].filter((id) => id === ws).length;
  private jobs = new Map<string, Parameters<ExtensionJobs['start']>[3]>();
  private seq = 0;
  readonly methods: Promise<string[]>;

  constructor(source: string, ledger: ExtensionJobs, onExit: () => void) {
    const exit = () => {
      this.executing.clear();
      for (const finish of this.pending.values()) finish(null, 'UNAVAILABLE');
      onExit();
      if (this.jobs.size) ledger.recover();
    };
    this.child.once('error', exit);
    this.child.once('exit', exit);
    this.child.on('message', async (message: { type?: string; seq: number; ticket: string; data: unknown; error?: string }) => {
      if (!message) return;
      const { seq, ticket, data, type } = message;
      if (type === 'jobStart') {
        const reply = (response: object) => {
          if (this.child.connected) this.child.send({ type: 'ticket', ticket, ...response }, () => {});
        };
        const request = this.requests.get(seq);
        if (!request || typeof ticket !== 'string' || this.jobs.has(ticket)) return reply({ error: 'PERMISSION_DENIED' });
        const worker = {
          alive: () => this.child.connected && this.jobs.has(ticket),
          cancel: () => { if (this.child.connected) this.child.send({ type: 'cancelJob', ticket }, () => {}); },
        };
        try {
          const result = await ledger.start(request.scope, data, () => {
            if (this.requests.get(seq) !== request || !this.child.connected) throw new RpcError('CANCELLED');
            request.check();
          }, worker);
          if (result.run) this.jobs.set(ticket, worker);
          reply(result);
        } catch (err) { reply({ error: rpcError(err).code }); }
        return;
      }
      if (type === 'jobDone') {
        const worker = this.jobs.get(ticket);
        if (worker && typeof data === 'string') ledger.finish(data, worker,
          message.error === 'interrupted' ? 'interrupted' : message.error ? 'failed' : 'succeeded');
        this.jobs.delete(ticket);
        return;
      }
      this.executing.delete(seq);
      this.pending.get(seq)?.(data, message.error);
    });
    this.methods = this.send({ type: 'activate', source }) as Promise<string[]>;
  }

  send = (message: Record<string, unknown>, timeout = 10_000, signal?: AbortSignal, job?: IJobRequest) => new Promise<unknown>((resolve, reject) => {
    signal?.throwIfAborted();
    if (!this.child.connected) throw new RpcError('UNAVAILABLE');
    const seq = ++this.seq;
    if (message.type === 'call' || message.type === 'open') this.executing.set(seq, String(message.workspaceId));
    const finish = (value: unknown, error?: unknown) => {
      if (!this.pending.delete(seq)) return;
      this.requests.delete(seq);
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      if (error) reject(rpcError(error));
      else resolve(value);
    };
    const cancel = () => {
      finish(null, signal?.aborted ? 'CANCELLED' : 'TIMEOUT');
      if (this.child.connected) this.child.send({ type: 'cancel', seq }, () => {});
    };
    const timer = setTimeout(cancel, timeout);
    this.pending.set(seq, finish);
    if (job) this.requests.set(seq, job);
    signal?.addEventListener('abort', cancel, { once: true });
    this.child.send({ ...message, seq }, (error) => {
      if (error) { this.executing.delete(seq); finish(null, error); }
    });
  });

  stop = async () => {
    try { await this.send({ type: 'stop' }, 5000); } catch { /* Force exit after the grace period. */ }
    if (this.child.pid && this.child.exitCode === null && !this.child.signalCode) {
      await new Promise<void>((resolve) => {
        this.child.once('exit', () => resolve());
        this.child.kill('SIGKILL');
      });
    }
  };
}

type TPlatform = 'web' | 'electron';
interface IScope {
  ready: Promise<string[]>;
  opening: boolean;
  stopping?: boolean;
  generation: number;
  active: number;
  fingerprint: string;
  platform: TPlatform;
  jobs: boolean;
  dependencies: string[];
}
interface IRunning {
  backend?: Backend;
  generation: number;
  scopes: Map<string, IScope>;
  closing: Map<string, Promise<void>>;
}
interface IGrant {
  tabId?: string;
  viewId?: string;
  bindingId?: string;
  id: string;
  workspaceId: string;
  binding: TInstance;
  methods: string[];
  expires: number;
  scope: IScope;
  calls: Map<string, AbortController>;
  commands: Set<string>;
}
const fingerprint = (items: Map<string, { release: TRelease }>) =>
  JSON.stringify([...items.values()].map(({ release }) => [release.hash, release.settings]));

export class ExtensionRuntime {
  readonly epoch = randomUUID();
  readonly jobs = new ExtensionJobs();
  private generation = 0;
  private running = new Map<string, IRunning>();
  private grants = new Map<string, IGrant>();
  private sweep?: ReturnType<typeof setInterval>;
  private failed = new Map<string, { id: string; workspaceId: string; hash: string }>();
  private reservations = new Map<string, TStopIntent>();
  readonly phases = new Map<string, 'stopping' | 'cleanup-pending' | 'save-pending'>();
  private notify = () => broadcastSync({ type: 'extensions' });
  private key = (id: string, ws: string) => JSON.stringify([id, ws]);
  snapshot = (state: TExtensions) => ({
    ...state, frozen: [...this.reservations.values()].flatMap((s) => s.targets),
    failures: [...this.failed.values()].map(({ id, workspaceId }) => ({ id, workspaceId })),
    phases: Object.fromEntries(this.phases),
  });
  reserve = (intent: TStopIntent) => {
    for (const { id, workspaceId } of intent.targets) this.checkReservation(id, workspaceId);
    this.reservations.set(intent.operationId, intent);
    this.notify();
  };
  unreserve = (operationId: string) => {
    if (this.reservations.delete(operationId)) this.notify();
  };
  private checkReservation = (id: string, ws: string) => {
    for (const op of this.reservations.values()) {
      if (op.targets.some((t) => t.id === id && t.workspaceId === ws)) throw new RpcError('CONFLICT');
    }
  };
  admit = (id: string, ws: string) => {
    this.checkReservation(id, ws);
    if (this.failed.has(this.key(id, ws))) throw new RpcError('UNAVAILABLE');
  };
  generationOf = (id: string, ws: string) => this.running.get(id)?.scopes.get(ws)?.generation ?? 0;
  requests = (id: string, ws: string) => {
    const running = this.running.get(id);
    let count = running?.backend?.count(ws) ?? 0;
    if (running?.scopes.get(ws)?.opening) count++;
    for (const grant of this.grants.values()) if (grant.id === id && grant.workspaceId === ws) count += grant.commands.size;
    return count;
  };
  revoke = (id: string, workspaceId: string) => {
    const scope = this.running.get(id)?.scopes.get(workspaceId);
    if (scope) scope.stopping = true;
    for (const [token, grant] of this.grants) {
      if (grant.id === id && grant.workspaceId === workspaceId) this.release(token);
    }
  };
  stopInstallation = async (id: string, workspaces: string[]) => {
    const running = this.running.get(id);
    if (!running) return true;
    if ([...running.scopes.keys()].some((ws) => !workspaces.includes(ws))) return false;
    this.running.delete(id);
    running.scopes.clear();
    await running.backend?.stop();
    return true;
  };
  closeScope = async (id: string, ws: string, timeout = 5000) => {
    const running = this.running.get(id);
    const scope = running?.scopes.get(ws);
    if (!running || !scope) return;
    await running.backend?.send({ type: 'close', workspaceId: ws }, timeout);
    if (running.scopes.get(ws) !== scope) return;
    running.scopes.delete(ws);
    if (!running.scopes.size) {
      this.running.delete(id);
      await running.backend?.stop();
    }
  };

  release = (token: string, id?: string) => {
    const grant = this.grants.get(token);
    if (id && grant?.id !== id) return;
    this.grants.delete(token);
    grant?.calls.forEach((controller) => controller.abort());
    if (!this.grants.size) {
      clearInterval(this.sweep);
      this.sweep = undefined;
    }
  };

  private drop = (id: string, running: IRunning, workspaceId: string) => {
    if (!running.scopes.delete(workspaceId)) return;
    this.revoke(id, workspaceId);
    if (!running.scopes.size) {
      this.running.delete(id);
      return running.backend?.stop();
    }
    const closing = running.backend?.send({ type: 'close', workspaceId }, 5000).then(() => {}, () => {});
    if (closing) {
      running.closing.set(workspaceId, closing);
      void closing.then(() => {
        if (running.closing.get(workspaceId) === closing) running.closing.delete(workspaceId);
      });
    }
    return closing;
  };

  affected = (state: TExtensions, id: string, ws: string) => {
    const scope = this.running.get(id)?.scopes.get(ws);
    if (!scope) return true;
    try { return scope.fingerprint !== fingerprint(resolveHostChain(state, id, ws, scope.platform)); }
    catch { return true; }
  };

  private failure = (id: string, ws: string, hash: string) => {
    this.failed.set(this.key(id, ws), { id, workspaceId: ws, hash });
    for (const [key, item] of [...this.running].reverse()) {
      if (item.scopes.get(ws)?.dependencies.includes(id)) void this.drop(key, item, ws);
    }
    this.notify();
  };
  reconcile = (state: TExtensions, deleted?: string) => {
    const cleanup = [];
    for (const [key, failure] of this.failed) {
      if (failure.workspaceId === deleted || state.plugins[failure.id]?.release.hash !== failure.hash) this.failed.delete(key);
    }
    for (const [id, running] of [...this.running].reverse()) {
      for (const ws of running.scopes.keys()) {
        if (!state.safeMode && state.stops?.some((s) => s.targets.some((t) => t.id === id && t.workspaceId === ws))) continue;
        if (ws !== deleted && !this.affected(state, id, ws)) continue;
        cleanup.push(this.drop(id, running, ws));
      }
    }
    return Promise.all(cleanup);
  };

  shutdown = () => this.reconcile({ schemaVersion: 1, safeMode: true, revision: 0, plugins: {} });

  activate = async (state: TExtensions, release: TRelease, workspaceId: string, platform: TPlatform, source?: string, retry = false) => {
    const id = release.manifest.id;
    const chain = resolveHostChain(state, id, workspaceId, platform);
    for (const dep of chain.keys()) {
      if (retry && dep === id) this.checkReservation(id, workspaceId);
      else this.admit(dep, workspaceId);
    }
    let running = this.running.get(id);
    if (!running) {
      running = { generation: ++this.generation, scopes: new Map(), closing: new Map() };
      this.running.set(id, running);
      if (source) running.backend = new Backend(source, this.jobs, () => {
        if (!running || this.running.get(id) !== running) return;
        for (const ws of [...running.scopes.keys()]) this.failure(id, ws, release.hash);
      });
    }
    let scope = running.scopes.get(workspaceId);
    if (!scope) {
      const { backend, closing } = running;
      const ready = async () => {
        if (!backend) return [];
        const methods = await backend.methods;
        await closing.get(workspaceId);
        if (running.scopes.get(workspaceId) !== scope) throw new RpcError('CANCELLED');
        scope!.opening = false;
        await backend.send({ type: 'open', workspaceId, settings: release.settings });
        return methods;
      };
      scope = { generation: ++this.generation, opening: !!backend, ready: ready(), platform, active: 0, jobs: release.manifest.permissions.includes('jobs.start'),
        dependencies: [...chain.keys()], fingerprint: fingerprint(chain) };
      running.scopes.set(workspaceId, scope);
    }
    try {
      const methods = await scope.ready;
      if (running.scopes.get(workspaceId) !== scope) throw new RpcError('CANCELLED');
      if (retry && this.failed.delete(this.key(id, workspaceId))) this.notify();
      return { scope, methods, running };
    } catch (err) {
      if (running.scopes.get(workspaceId) === scope) this.failure(id, workspaceId, release.hash);
      throw err;
    }
  };

  grant = (id: string, workspaceId: string, hash: string, active: Awaited<ReturnType<ExtensionRuntime['activate']>>, viewId?: string, bindingId?: string, tabId?: string) => {
    const { scope, methods, running } = active;
    this.admit(id, workspaceId);
    if (scope.stopping || running.scopes.get(workspaceId) !== scope) throw new RpcError('CANCELLED');
    const token = randomUUID();
    const binding: TInstance = { protocolVersion: 1, instanceId: randomUUID(), runtimeEpoch: this.epoch,
      processGeneration: running.generation, workspaceGeneration: scope.generation, contentRevision: hash };
    this.grants.set(token, { id, workspaceId, binding, viewId, bindingId, tabId, methods, scope, calls: new Map(), commands: new Set(), expires: Date.now() + 120_000 });
    this.sweep ??= setInterval(() => {
      for (const [key, item] of this.grants) if (item.expires <= Date.now()) this.release(key);
    }, 30_000).unref();
    return { token, binding };
  };

  revokeTab = (workspaceId: string, tabId: string) => {
    for (const [token, grant] of this.grants) {
      if (grant.workspaceId === workspaceId && grant.tabId === tabId) this.release(token);
    }
  };

  revokeBinding = (bindingId: string) => {
    for (const [token, grant] of this.grants) if (grant.bindingId === bindingId) this.release(token);
  };

  verify = (id: string, token: string, binding?: TInstance) => {
    const grant = this.grants.get(token);
    if (!grant || grant.id !== id || grant.expires <= Date.now() ||
      (binding && (Object.keys(grant.binding) as (keyof TInstance)[]).some((k) => binding[k] !== grant.binding[k]))) {
      throw new RpcError('PERMISSION_DENIED');
    }
    return grant;
  };

  call = async (id: string, token: string, method: string, request: TInstance & { requestId: string; payload: unknown },
    signal: AbortSignal, summary?: { name: string; sessionCount: number }) => {
    const grant = this.verify(id, token, request);
    const { workspaceId, scope, methods, calls } = grant;
    this.admit(id, workspaceId);
    const { requestId, payload } = request;
    const backend = this.running.get(id)?.backend;
    if (!backend || !methods.includes(method)) throw new RpcError('NOT_FOUND');
    if (scope.active >= 8 || backend.count(workspaceId) >= 8) throw new RpcError('TOO_MANY_REQUESTS');
    if (calls.has(requestId)) throw new RpcError('CONFLICT');
    const controller = new AbortController();
    calls.set(requestId, controller);
    scope.active++;
    try {
      const { runtimeEpoch, processGeneration, workspaceGeneration, contentRevision } = grant.binding;
      const result = await backend.send({ type: 'call', method, payload, workspaceId, summary,
        context: { ...grant.binding, requestId } }, 30_000, AbortSignal.any([signal, controller.signal]), scope.jobs ? {
        scope: { pluginId: id, workspaceId, runtimeEpoch, processGeneration, workspaceGeneration, contentRevision },
        check: () => { this.admit(id, workspaceId); this.verify(id, token, request); },
      } : undefined);
      this.verify(id, token, request);
      return result;
    } finally {
      calls.delete(requestId);
      scope.active--;
    }
  };
}

const globals = globalThis as typeof globalThis & { __ptExtensionRuntime?: ExtensionRuntime };
export const extensionRuntime = globals.__ptExtensionRuntime ??= new ExtensionRuntime();
