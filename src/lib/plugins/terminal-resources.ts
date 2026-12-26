import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { broadcastSync } from '@/lib/sync-server';
import { extensionRuntime } from '@/lib/plugins/extension-runtime';
import { verifyTarget } from '@/lib/plugins/extension-target';
import { RpcError } from '@/lib/plugins/rpc';
import type { TExtensions } from '@/lib/plugins/extensions';
import { resolveHostChain } from '@/lib/plugins/plugin-host';
import { canTerminate, viewBinding, type ITerminalResource, type ITerminalSnapshot, type TTerminalAction } from '@/lib/plugins/terminal-contract';
import { attachArgs, endTerminal, inspectTerminals, readOutput, sendInput, startTerminal } from '@/lib/plugins/terminal-tmux';

const file = path.join(os.homedir(), '.purplemux', 'terminal-resources.json');
const indexSchema = z.strictObject({
  version: z.literal(1), revision: z.int().nonnegative(),
  items: z.array(z.strictObject({
    id: z.uuid(), workspaceId: z.string(), pluginId: z.string(), viewId: z.string(), tabId: z.string().optional(), name: z.string(),
    requestId: z.string().min(16).max(64), incarnation: z.uuid(), retained: z.boolean(),
    phase: z.enum(['creating', 'ready', 'ending', 'exited']),
    bindings: z.array(z.strictObject({ pluginId: z.string(), viewId: z.string(), tabId: z.string().optional(), bindingId: z.uuid(), owner: z.boolean(), hash: z.string() })),
  })),
});
type TIndex = z.infer<typeof indexSchema>;
type TItem = TIndex['items'][number];
type TSessions = Awaited<ReturnType<typeof inspectTerminals>>;
const globals = globalThis as typeof globalThis & { __ptResourceLock?: Promise<void> };
export const withTerminalLock = async <T>(fn: () => Promise<T>) => {
  const previous = globals.__ptResourceLock;
  let release!: () => void;
  globals.__ptResourceLock = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try { return await fn(); } finally { release(); }
};
const read = async (): Promise<TIndex> => {
  try { return indexSchema.parse(JSON.parse(await fs.readFile(file, 'utf8'))); } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, revision: 0, items: [] };
    throw new RpcError('RECOVERY_REQUIRED');
  }
};
const save = async (index: TIndex) => {
  index.revision++;
  await fs.writeFile(`${file}.tmp`, JSON.stringify(index), { mode: 0o600 });
  await fs.rename(`${file}.tmp`, file);
  broadcastSync({ type: 'terminal-resources' });
};
const live = (item: TItem, sessions: TSessions) => {
  const match = sessions?.get(item.id);
  return item.phase !== 'exited' && match?.incarnation === item.incarnation ? match : undefined;
};
const requireLive = (item: TItem, sessions: TSessions) => {
  if (!sessions) throw new RpcError('UNAVAILABLE');
  const session = live(item, sessions);
  if (!session) throw new RpcError('STALE_REVISION');
  return session.target;
};
const project = (item: TItem, sessions: TSessions): ITerminalResource => {
  const { id, workspaceId, name, pluginId, viewId, retained, bindings } = item;
  const session = live(item, sessions);
  const status = session ? 'running' : sessions || item.phase === 'exited' ? 'exited' : 'unknown';
  return { id, workspaceId, name, pluginId, viewId, tabId: item.tabId, retained, bindings, status, activity: session?.activity };
};
const inspect = async (index: TIndex) => {
  if (!index.items.some((item) => item.phase !== 'exited')) return new Map();
  const sessions = await inspectTerminals();
  if (!sessions) return null;
  let changed = false;
  for (const item of index.items) {
    if (item.phase === 'exited') continue;
    if (!live(item, sessions)) {
      for (const binding of item.bindings) extensionRuntime.revokeBinding(binding.bindingId);
      item.phase = 'exited';
      item.bindings = [];
      item.retained = false;
      changed = true;
    } else if (item.phase !== 'ready') {
      // A crash can interrupt create or terminate. Never replay a process operation.
      item.phase = 'ready';
      changed = true;
    }
  }
  if (changed) await save(index);
  return sessions;
};
export const listResources = async (state: TExtensions, workspaceId: string): Promise<ITerminalSnapshot> => {
  const index = await read();
  await retainUnavailable(state, index);
  const sessions = await inspect(index);
  return { revision: index.revision, extensionRevision: state.revision,
    resources: index.items.filter((item) => item.workspaceId === workspaceId).map((item) => project(item, sessions)) };
};
export const terminalImpact = async () => {
  const index = await read();
  await inspect(index);
  return index.items.filter((item) => item.phase !== 'exited');
};
export const protectWorkspace = async (workspaceId: string) => {
  const index = await read();
  if (!index.items.some((item) => item.workspaceId === workspaceId)) return;
  await inspect(index);
  if (index.items.some((item) => item.workspaceId === workspaceId && item.phase !== 'exited')) throw new RpcError('TERMINALS_ACTIVE');
  index.items = index.items.filter((item) => item.workspaceId !== workspaceId);
  await save(index);
};

export const retainUnavailable = async (next: TExtensions, current?: TIndex) => {
  const index = current ?? await read();
  let changed = false;
  for (const item of index.items) {
    const count = item.bindings.length;
    item.bindings = item.bindings.filter(({ pluginId, hash }) => {
      if (hash !== next.plugins[pluginId]?.release.hash) return false;
      try { resolveHostChain(next, pluginId, item.workspaceId); return true; } catch { return false; }
    });
    if (item.bindings.length === count) continue;
    if (!item.bindings.length) item.retained = true;
    changed = true;
  }
  if (changed) await save(index);
};

export const resourceForView = async (workspaceId: string, pluginId: string, viewId: string, tabId?: string) => {
  const index = await read();
  const item = index.items.find((item) => item.workspaceId === workspaceId && viewBinding(item, pluginId, viewId, tabId));
  if (!item) return;
  const session = requireLive(item, await inspectTerminals());
  const binding = viewBinding(item, pluginId, viewId, tabId)!;
  return { session, bindingId: binding.bindingId, resourceId: item.id };
};
export const resourceIO = async (workspaceId: string, resourceId: string, input?: string) => {
  const item = (await read()).items.find((v) => v.workspaceId === workspaceId && v.id === resourceId);
  if (!item) throw new RpcError('NOT_FOUND');
  const target = requireLive(item, await inspectTerminals());
  if (input !== undefined) { await sendInput(target, item.incarnation, input); return null; }
  return readOutput(target, item.incarnation);
};
export const resolveResourceTarget = async (id: string) => {
  const item = (await read()).items.find((v) => v.id === id);
  return item && attachArgs(requireLive(item, await inspectTerminals()), item.incarnation);
};

export const changeResource = async (
  state: TExtensions, workspaceId: string, cwd: string, revision: number, change: TTerminalAction, disconnected?: () => boolean,
) => {
  const index = await read();
  if (disconnected?.()) throw new RpcError('CANCELLED');
  const matches = index.items.filter((item) => item.workspaceId === workspaceId);
  if (change.action === 'create' && matches.some((item) => item.requestId === change.requestId &&
    item.pluginId === change.pluginId && item.viewId === change.viewId && item.tabId === change.tabId)) return;
  const sessions = await inspect(index);
  if (disconnected?.()) throw new RpcError('CANCELLED');
  if (index.revision !== revision) throw new RpcError('STALE_REVISION');
  const item = 'resourceId' in change && matches.find((v) => v.id === change.resourceId);
  if ('pluginId' in change) {
    const { pluginId, viewId, tabId } = change;
    const chain = resolveHostChain(state, pluginId, workspaceId);
    if (change.action !== 'close') for (const id of chain.keys()) extensionRuntime.admit(id, workspaceId);
    const { manifest } = state.plugins[pluginId].release;
    const view = manifest.contributes.views.find((v) => v.id === viewId);
    if (view?.resource.kind !== 'terminal') throw new RpcError('PERMISSION_DENIED');
    await verifyTarget(workspaceId, pluginId, view, tabId);
    if (disconnected?.()) throw new RpcError('CANCELLED');
    const spec = view.resource;
    const bound = matches.find((v) => viewBinding(v, pluginId, viewId, tabId));
    if (change.action !== 'close' && bound) throw new RpcError('CONFLICT');
    const binding = { pluginId, viewId, tabId, hash: state.plugins[pluginId].release.hash, owner: change.action !== 'attach', bindingId: randomUUID() };
    if (change.action === 'create') {
      if (!spec.acquire.includes('create') || !manifest.permissions.includes('terminal.create')) throw new RpcError('PERMISSION_DENIED');
      if (!cwd || matches.filter((v) => v.phase !== 'exited').length >= 32) throw new RpcError('CONFLICT');
      const created: TItem = { id: randomUUID(), incarnation: randomUUID(), workspaceId, pluginId, viewId, tabId,
        requestId: change.requestId, name: view.title, retained: false, bindings: [binding], phase: 'creating' };
      index.items.push(created);
      await save(index);
      await startTerminal(created.id, created.incarnation, cwd);
      requireLive(created, await inspectTerminals());
      created.phase = 'ready';
      return save(index);
    }
    if (!item) throw new RpcError('NOT_FOUND');
    requireLive(item, sessions);
    if (change.action === 'attach' || change.action === 'reopen') {
      if (change.action === 'attach') {
        if (!spec.acquire.includes('attach') || !manifest.permissions.includes('terminal.attach')) throw new RpcError('PERMISSION_DENIED');
      } else {
        if (item.pluginId !== pluginId || item.viewId !== viewId || !spec.acquire.includes('create') || item.bindings.some((b) => b.owner)) {
          throw new RpcError('PERMISSION_DENIED');
        }
        item.retained = false;
        item.tabId = tabId;
      }
      item.bindings.push(binding);
      return save(index);
    }
    if (change.action !== 'close' || bound !== item) throw new RpcError('CONFLICT');
    const exclusive = canTerminate(project(item, sessions), pluginId, viewId, tabId);
    if (change.choice === 'terminate') {
      if (!change.confirmed || !exclusive) throw new RpcError('PERMISSION_DENIED');
    } else {
      if (change.choice === 'background' ? !spec.background : exclusive) throw new RpcError('PERMISSION_DENIED');
      const removed = viewBinding(item, pluginId, viewId, tabId)!;
      item.bindings = item.bindings.filter((b) => b.bindingId !== removed.bindingId);
      if (!item.bindings.length || change.choice === 'background') item.retained = true;
      await save(index);
      return extensionRuntime.revokeBinding(removed.bindingId);
    }
  }
  if (!item) throw new RpcError('NOT_FOUND');
  if (change.action === 'forget') {
    if (item.phase !== 'exited') throw new RpcError('CONFLICT');
    index.items = index.items.filter((v) => v !== item);
    return save(index);
  }
  if (change.action !== 'close' && change.action !== 'terminate') throw new RpcError('INVALID_INPUT');
  if (!change.confirmed) throw new RpcError('PERMISSION_DENIED');
  requireLive(item, sessions);
  item.phase = 'ending';
  await save(index);
  await endTerminal(requireLive(item, await inspectTerminals()), item.incarnation);
  const remaining = await inspectTerminals();
  if (!remaining || live(item, remaining)) throw new RpcError('UNAVAILABLE');
  for (const binding of item.bindings) extensionRuntime.revokeBinding(binding.bindingId);
  item.phase = 'exited';
  item.bindings = [];
  item.retained = false;
  await save(index);
};
