import { readFileSync } from 'node:fs';
import type { NextApiRequest, NextApiResponse } from 'next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inspectPackage } from '@/lib/plugins/extension-package';
import { extensionRuntime as host } from '@/lib/plugins/extension-runtime';
import { readExtensions, resolveChain, type TExtensions, type TStopSelection } from '@/lib/plugins/extensions';
import { abortStop, confirmStop, impact, planStop, prepareStop, resumeStops, retryStop } from '@/lib/plugins/extension-stop';
import lifecycle from '@/pages/api/plugins/lifecycle';

const store = vi.hoisted(() => ({ state: undefined as unknown as TExtensions, failAt: -1, jobs: '' }));
vi.mock('@/lib/workspace-store', () => ({
  withExtensions: async (fn: (state: TExtensions, ws: { id: string }[]) => unknown) => {
    const state = structuredClone(store.state);
    const result = fn(state, [{ id: 'A' }, { id: 'B' }]);
    if (state.revision !== store.state.revision) {
      if (state.revision === store.failAt) throw Error('ENOSPC');
      store.state = state;
    }
    return result;
  },
}));
vi.mock('node:fs/promises', () => ({ default: {
  readFile: async () => store.jobs, writeFile: async (_: string, value: string) => { store.jobs = value; },
  mkdir: async () => {}, rename: async () => {},
} }));
vi.mock('@/lib/plugins/terminal-resources', () => ({
  withTerminalLock: (fn: () => unknown) => fn(), retainUnavailable: vi.fn(),
  terminalImpact: async () => [{ workspaceId: 'A', pluginId: 'team.job-demo', name: 'Shell', bindings: [] }],
}));
vi.mock('@/lib/layout-store', () => ({}));
vi.mock('@/lib/request-auth', () => ({ verifyRequestAuth: async () => true }));
vi.mock('@/lib/cli-token', () => ({ verifyCliToken: () => true }));
vi.mock('@/lib/plugins/extension-package', async (original) => ({
  ...await original<typeof import('@/lib/plugins/extension-package')>(),
  readPackage: async () => ({ server }),
}));
const { release, server } = inspectPackage(readFileSync('examples/plugin-jobs/plugin-jobs.pmux', 'utf8'), 'test.pmux');
const { id } = release.manifest;
const select = (mode: TStopSelection['mode'] = 'workspace'): TStopSelection => ({
  id, hash: release.hash, expectedRevision: store.state.revision, mode, workspaceId: mode === 'workspace' ? 'A' : undefined,
});
const add = (key: string, deps: string[]) => {
  const plugin = structuredClone(release);
  plugin.manifest.id = key;
  plugin.manifest.dependencies = Object.fromEntries(deps.map((dep) => [dep, release.manifest.version]));
  store.state.plugins[key] = { release: plugin, enabled: true, overrides: {}, trusted: plugin.hash };
  return plugin;
};
const open = async (ws: string, code = server, plugin = release) => {
  const active = await host.activate(store.state, plugin, ws, 'web', code);
  const key = plugin.manifest.id;
  const { token, binding } = host.grant(key, ws, plugin.hash, active);
  const call = (payload: string) => host.call(key, token, 'timer.start', { ...binding, payload, requestId: crypto.randomUUID() }, new AbortController().signal);
  return { token, binding, call, active };
};
const finished = async () => vi.waitFor(() => expect(store.state.stops).toBeUndefined(), { timeout: 3000 });
beforeEach(() => {
  store.state = readExtensions(undefined);
  store.failAt = -1;
  store.jobs = '{"version":1,"jobs":[]}';
  add(id, []);
});
afterEach(async () => {
  vi.useRealTimers();
  await host.shutdown();
  await host.jobs.list();
  host.phases.clear();
});

describe('scoped stop and recovery', () => {
  it('orders a diamond once per workspace and distinguishes defaults from all overrides', () => {
    add('team.left', [id]); add('team.right', [id]); add('team.top', ['team.left', 'team.right']);
    store.state.plugins[id].overrides.B = true;
    const targets = (mode: TStopSelection['mode']) => planStop(store.state, ['A', 'B'], select(mode));
    expect(targets('default').map((r) => r.id)).toEqual(['team.top', 'team.left', 'team.right', id]);
    expect(targets('all')).toHaveLength(8);
  });
  it('freezes new grants, calls and jobs but allows old requests to finish and other workspaces to run', async () => {
    const code = server!.replace('(idempotencyKey, ctx) =>', 'async (idempotencyKey, ctx) => (await delay(150), idempotencyKey === "1" ? "finished" :').replace('signal })));', 'signal }))));');
    const a = await open('A', code);
    const b = await open('B', code);
    const old = a.call('1');
    const late = expect(a.call('2')).rejects.toThrow();
    const review = await prepareStop(select());
    expect(review.rows).toMatchObject([{ requests: 2, terminals: ['Shell'], jobs: [] }]);
    expect(() => host.grant(id, 'A', release.hash, a.active)).toThrow('CONFLICT');
    await expect(a.call('3')).rejects.toThrow('CONFLICT');
    await expect(old).resolves.toBe('finished');
    await late;
    await expect(b.call('1')).resolves.toBe('finished');
    expect((await impact(review.operationId)).rows[0]).toMatchObject({ requests: 0, jobs: [] });
    abortStop(review.operationId);
    await expect(a.call('1')).resolves.toBe('finished');
  });
  it('releases the barrier on expiry, stale revision and journal failure without cancelling a job', async () => {
    const a = await open('A');
    await a.call('1');
    vi.useFakeTimers();
    const expired = await prepareStop(select());
    vi.advanceTimersByTime(120000);
    await expect(confirmStop(expired.operationId, true)).rejects.toThrow('STALE_REVISION');
    vi.useRealTimers();
    expect(() => host.admit(id, 'A')).not.toThrow();
    const stale = await prepareStop(select());
    store.state.revision++;
    await expect(confirmStop(stale.operationId, true)).rejects.toThrow('STALE_REVISION');
    const review = await prepareStop(select());
    store.failAt = 2;
    await expect(confirmStop(review.operationId, true)).rejects.toThrow('ENOSPC');
    expect((await host.jobs.list())[0].state).toBe('running');
    expect(host.verify(id, a.token).workspaceId).toBe('A');
    expect(() => host.admit(id, 'A')).not.toThrow();
  });
  it('persists intent before cancellation and waits for actual acknowledgement, leaving B untouched', async () => {
    const a = await open('A', server!.replace('delay(120000, undefined, { signal })', 'delay(120000, undefined, { signal }).catch(() => delay(350))'));
    const b = await open('B');
    await a.call('1'); await b.call('2');
    const first = await prepareStop(select());
    await expect(confirmStop(first.operationId, false)).rejects.toThrow('JOBS_ACTIVE');
    const review = await prepareStop(select());
    expect(review.rows[0].jobs).toHaveLength(1);
    await confirmStop(review.operationId, true);
    expect(store.state.stops?.[0].operationId).toBe(review.operationId);
    expect(() => host.verify(id, a.token)).toThrow('PERMISSION_DENIED');
    expect(() => host.grant(id, 'A', release.hash, a.active)).toThrow('CANCELLED');
    await vi.waitFor(async () => expect((await host.jobs.list()).find((j) => j.workspaceId === 'A')?.state).toBe('cancelling'));
    expect(store.state.plugins[id].overrides.A).toBeUndefined();
    await finished();
    expect(store.state.plugins[id].overrides.A).toBe(false);
    expect(host.verify(id, b.token).binding).toEqual(b.binding);
    expect((await host.jobs.list()).map((j) => j.state)).toEqual(['running', 'cancelled']);
  });
  it('waits for natural completion before disabling the default, preserving explicit overrides', async () => {
    store.state.plugins[id].overrides.B = true;
    const a = await open('A', server!.replace('delay(120000, undefined, { signal })', 'delay(250)'));
    const b = await open('B');
    await a.call('1');
    const op = await prepareStop(select('default'));
    expect(op.rows.map((r) => r.workspaceId)).toEqual(['A']);
    await vi.waitFor(async () => expect((await impact(op.operationId)).rows[0].jobs).toHaveLength(0));
    await confirmStop(op.operationId, false);
    await finished();
    expect((await host.jobs.list())[0].state).toBe('succeeded');
    expect(host.verify(id, b.token).binding).toEqual(b.binding);
    expect(store.state.plugins[id]).toMatchObject({ enabled: false, overrides: { B: true } });
  });
  it('requires a separate all-workspace review after local cleanup fails', async () => {
    await open('A', server + `export const deactivateWorkspace = () => { throw Error(); };`);
    const b = await open('B');
    const local = await prepareStop(select());
    await confirmStop(local.operationId, false);
    await vi.waitFor(() => expect(host.phases.get(local.operationId)).toBe('cleanup-pending'));
    const all = await prepareStop(select('all'));
    expect(all.rows.map((r) => r.workspaceId)).toEqual(['A', 'B']);
    expect(host.verify(id, b.token).binding).toEqual(b.binding);
    await confirmStop(all.operationId, false);
    await finished();
    expect(() => host.verify(id, b.token)).toThrow();
    expect(store.state.plugins[id].enabled).toBe(false);
  });
  it('isolates a workspace activation failure within a healthy shared process', async () => {
    const code = server + `let shouldFail = true; export const activateWorkspace = ({workspaceId}) => {
      if (workspaceId === 'A' && shouldFail) { shouldFail = false; throw Error(); }
    };`;
    const b = await open('B', code);
    await expect(open('A', code)).rejects.toThrow();
    await expect(open('A', code)).rejects.toThrow('UNAVAILABLE');
    expect(host.verify(id, b.token).binding).toEqual(b.binding);
    const retry = await host.activate(store.state, release, 'A', 'web', code, true);
    expect(retry.running.generation).toBe(b.binding.processGeneration);
    expect(host.snapshot(store.state).failures).toEqual([]);
  });
  it('retains an unsaved stop across restart and does not reactivate consumers', async () => {
    const dep = add('team.consumer', [id]);
    await open('A');
    const view = await open('A', server, dep);
    const op = await prepareStop(select());
    store.failAt = 2;
    await confirmStop(op.operationId, false);
    await vi.waitFor(() => expect(host.phases.get(op.operationId)).toBe('save-pending'));
    expect(() => host.verify(dep.manifest.id, view.token)).toThrow();
    expect(() => resolveChain(store.state, dep.manifest.id, 'A')).toThrow('DEPENDENCY_MISSING');
    store.failAt = -1;
    host.phases.clear();
    await resumeStops();
    await finished();
    expect(store.state.plugins[dep.manifest.id].enabled).toBe(true);
    expect(store.state.plugins[id].overrides.A).toBe(false);
  });
  it('keeps a timed-out cleanup isolated and joins the original hook on retry', async () => {
    const a = await open('A', server + `\nlet calls = 0; export const deactivateWorkspace = async ({workspaceId}) => {
      if (workspaceId === 'A') { if (++calls > 1) throw Error(); await delay(5400); }
    };`);
    const b = await open('B');
    const op = await prepareStop(select());
    await confirmStop(op.operationId, false);
    await vi.waitFor(() => expect(host.phases.get(op.operationId)).toBe('cleanup-pending'), { timeout: 6500 });
    expect(() => host.verify(id, a.token)).toThrow();
    await expect(b.call('1')).resolves.toEqual(expect.any(String));
    await retryStop(op.operationId);
    await finished();
    expect(host.verify(id, b.token).binding.processGeneration).toBe(a.binding.processGeneration);
  }, 10000);
  it('withdraws live consumers on a dependency crash and requires an explicit retry', async () => {
    const dep = add('team.consumer', [id]);
    const a = await open('A', server!.replace('delay(120000, undefined, { signal })', 'delay(100).then(() => process.exit(1))'));
    const view = await open('A', server, dep);
    await a.call('1');
    await vi.waitFor(() => expect(() => host.verify(dep.manifest.id, view.token)).toThrow());
    expect(() => resolveChain(host.snapshot(store.state), dep.manifest.id, 'A')).toThrow('DEPENDENCY_MISSING');
    await expect(open('A')).rejects.toThrow('UNAVAILABLE');
    const req = { method: 'POST', headers: { 'content-type': 'application/json' },
      body: { action: 'activate', id: dep.manifest.id, workspaceId: 'A', platform: 'web', expectedRevision: store.state.revision } };
    const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() };
    await lifecycle(req as NextApiRequest, res as unknown as NextApiResponse);
    expect(res.json).toHaveBeenCalledWith({ ok: true });
    expect(host.generationOf(dep.manifest.id, 'A')).toBeGreaterThan(view.binding.workspaceGeneration);
    const restored = await open('A', server, dep);
    expect(restored.binding.processGeneration).not.toBe(view.binding.processGeneration);
    expect((await host.jobs.list())[0].state).toBe('interrupted');
  });
});
