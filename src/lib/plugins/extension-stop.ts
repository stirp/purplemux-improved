import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { broadcastSync } from '@/lib/sync-server';
import { withExtensions } from '@/lib/workspace-store';
import { extensionRuntime as host } from '@/lib/plugins/extension-runtime';
import { isEnabled, targetsScope, type TExtensions, type TStopIntent, type TStopSelection } from '@/lib/plugins/extensions';
import { retainUnavailable, terminalImpact, withTerminalLock } from '@/lib/plugins/terminal-resources';
import { RpcError } from '@/lib/plugins/rpc';

interface IPreparation {
  intent: TStopIntent;
  expires: number;
  timer: NodeJS.Timeout;
  terminals: Record<string, string[]>;
}
const globals = globalThis as typeof globalThis & { __ptStopPreparations?: Map<string, IPreparation> };
const preparations = globals.__ptStopPreparations ??= new Map<string, IPreparation>();
const activeJobs = async (intent: TStopIntent) => (await host.jobs.list()).filter((job) =>
  ['starting', 'running', 'cancelling'].includes(job.state) &&
  intent.targets.some((t) => t.id === job.pluginId && t.workspaceId === job.workspaceId));

// Visit consumers first, including a shared consumer only once in a diamond.
export const planStop = (state: TExtensions, workspaces: string[], selection: TStopSelection) => {
  const { id, hash, expectedRevision, mode, workspaceId } = selection;
  const item = state.plugins[id];
  if (state.revision !== expectedRevision || item?.release.hash !== hash) throw new RpcError('STALE_REVISION');
  if ((mode === 'workspace' || mode === 'inherit') !== !!workspaceId || (workspaceId && !workspaces.includes(workspaceId)) ||
    (mode === 'inherit' && item.enabled)) throw new RpcError('INVALID_INPUT');
  const targets: TStopIntent['targets'] = [];
  for (const ws of workspaces) {
    if (!targetsScope(selection, item, ws) || !isEnabled(item, ws)) continue;
    const seen = new Set<string>();
    const visit = (key: string) => {
      if (seen.has(key)) return;
      seen.add(key);
      for (const [other, consumer] of Object.entries(state.plugins)) {
        if (isEnabled(consumer, ws) && Object.hasOwn(consumer.release.manifest.dependencies, key)) visit(other);
      }
      targets.push({ id: key, workspaceId: ws, generation: host.generationOf(key, ws) });
    };
    visit(id);
  }
  for (const op of state.stops ?? []) {
    if (op.id === id && mode === 'all' && host.phases.get(op.operationId) === 'cleanup-pending') continue;
    if (op.id === id || op.targets.some((a) => targets.some((b) => a.id === b.id && a.workspaceId === b.workspaceId))) {
      throw new RpcError('CONFLICT');
    }
  }
  return targets;
};

export const abortStop = (operationId: string) => {
  const pending = preparations.get(operationId);
  if (pending) {
    clearTimeout(pending.timer);
    preparations.delete(operationId);
    host.unreserve(operationId);
  }
  return { ok: true };
};
const lookup = (operationId: string) => {
  const pending = preparations.get(operationId);
  if (!pending || pending.expires <= Date.now()) {
    abortStop(operationId);
    throw new RpcError('STALE_REVISION');
  }
  return pending;
};
export const impact = async (operationId: string) => {
  const { intent, expires, terminals } = lookup(operationId);
  const jobs = await activeJobs(intent);
  lookup(operationId);
  return { operationId, remaining: Math.ceil((expires - Date.now()) / 1000),
    rows: [...new Set(intent.targets.map((t) => t.workspaceId))].map((workspaceId) => {
      const plugins = intent.targets.filter((t) => t.workspaceId === workspaceId).map((t) => t.id);
      return { workspaceId, plugins, terminals: terminals[workspaceId] ?? [], jobs: jobs.filter((j) => j.workspaceId === workspaceId),
        requests: plugins.reduce((n, id) => n + host.requests(id, workspaceId), 0) };
    }) };
};
export type TStopImpact = Awaited<ReturnType<typeof impact>>;
export const prepareStop = (selection: TStopSelection) => withTerminalLock(async () => {
  const operationId = randomUUID();
  const intent = await withExtensions((state, workspaces) => host.jobs.barrier(() => {
    const targets = planStop(state, workspaces.map((w) => w.id), selection);
    const op = { ...selection, operationId, epoch: host.epoch, targets };
    host.reserve(op);
    return op;
  }));
  const terminals: Record<string, string[]> = Object.create(null);
  const timer = setTimeout(() => abortStop(operationId), 120_000).unref();
  preparations.set(operationId, { intent, expires: Date.now() + 120_000, timer, terminals });
  try {
    for (const resource of await terminalImpact()) {
      if (intent.targets.some((t) => t.workspaceId === resource.workspaceId &&
        (t.id === resource.pluginId || resource.bindings.some((b) => b.pluginId === t.id)))) {
        (terminals[resource.workspaceId] ??= []).push(resource.name);
      }
    }
    return await impact(operationId);
  } catch (error) { abortStop(operationId); throw error; }
});

const finalize = (op: TStopIntent) => withTerminalLock(async () => {
  const current = await withExtensions((state) => state);
  await retainUnavailable(current);
  await withExtensions((state) => {
    if (!state.stops?.some((s) => s.operationId === op.operationId)) throw new RpcError('CONFLICT');
    const item = state.plugins[op.id];
    if (item?.release.hash !== op.hash) throw new RpcError('STALE_REVISION');
    if (op.mode === 'inherit') delete item.overrides[op.workspaceId!];
    else if (op.mode === 'workspace') item.overrides[op.workspaceId!] = false;
    else {
      item.enabled = false;
      if (op.mode === 'all') item.overrides = {};
    }
    state.stops = state.stops.filter((s) => s.operationId !== op.operationId);
    if (!state.stops.length) delete state.stops;
    state.revision++;
  }, true);
});

const clean = async (op: TStopIntent) => {
  for (const job of await activeJobs(op)) await host.jobs.cancel(job.jobId);
  const deadline = Date.now() + 5000;
  const forced = new Set<string>();
  for (const { id, workspaceId } of op.targets) {
    if (forced.has(id)) continue;
    if (op.mode === 'all' && await host.stopInstallation(id, op.targets.filter((t) => t.id === id).map((t) => t.workspaceId))) {
      forced.add(id);
      continue;
    }
    while (host.requests(id, workspaceId) || (await activeJobs(op)).some((j) => j.pluginId === id && j.workspaceId === workspaceId)) {
      if (Date.now() >= deadline) throw new RpcError('TIMEOUT');
      await delay(100);
    }
    await host.closeScope(id, workspaceId, Math.max(1, deadline - Date.now()));
  }
  if ((await activeJobs(op)).length) throw new RpcError('JOBS_ACTIVE');
};
const execute = async (op: TStopIntent) => {
  try {
    await clean(op);
    try {
      await finalize(op);
      host.phases.delete(op.operationId);
    } catch { host.phases.set(op.operationId, 'save-pending'); }
  } catch { host.phases.set(op.operationId, 'cleanup-pending'); }
  broadcastSync({ type: 'extensions' });
};
const launch = (op: TStopIntent) => {
  host.phases.set(op.operationId, 'stopping');
  for (const t of op.targets) host.revoke(t.id, t.workspaceId);
  void execute(op);
  broadcastSync({ type: 'extensions' });
  return { ok: true };
};
export const confirmStop = (operationId: string, cancelActive: boolean) => withTerminalLock(async () => {
  const { intent } = lookup(operationId);
  try {
    if (!cancelActive && ((await activeJobs(intent)).length || intent.targets.some((t) => host.requests(t.id, t.workspaceId)))) {
      throw new RpcError('JOBS_ACTIVE');
    }
    const replaced = await withExtensions((state, workspaces) => {
      const targets = planStop(state, workspaces.map((ws) => ws.id), intent);
      if (JSON.stringify(targets) !== JSON.stringify(intent.targets)) throw new RpcError('STALE_REVISION');
      const pending = lookup(operationId);
      clearTimeout(pending.timer);
      preparations.delete(operationId);
      const previous = (state.stops ?? []).filter((s) => s.id === intent.id);
      state.stops = [...(state.stops ?? []).filter((s) => s.id !== intent.id), intent];
      state.revision++;
      return previous;
    }, true);
    for (const op of replaced) host.phases.delete(op.operationId);
    return launch(intent);
  } finally {
    abortStop(operationId);
    host.unreserve(operationId);
  }
});
export const retryStop = (operationId: string) => withTerminalLock(() => withExtensions((state) => {
  const op = state.stops?.find((s) => s.operationId === operationId);
  if (!op || host.phases.get(operationId) === 'stopping') throw new RpcError('CONFLICT');
  return launch(op);
}));
export const resumeStops = async () => {
  const stops = await withExtensions((state) => state.stops ?? []);
  for (const op of stops) launch(op);
};
