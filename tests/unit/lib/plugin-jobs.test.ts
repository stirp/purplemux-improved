import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inspectPackage } from '@/lib/plugins/extension-package';
import { ExtensionRuntime } from '@/lib/plugins/extension-runtime';
import { ExtensionJobs } from '@/lib/plugins/extension-jobs';
import { readExtensions } from '@/lib/plugins/extensions';

const disk = vi.hoisted(() => ({ file: '', draft: '', fail: false, states: [] as string[] }));
vi.mock('node:fs/promises', () => ({ default: {
  readFile: async () => {
    if (!disk.file) throw Object.assign(Error(), { code: 'ENOENT' });
    return disk.file;
  },
  mkdir: async () => {},
  writeFile: async (_: string, data: string) => { disk.draft = data; },
  rename: async () => {
    if (disk.fail) throw Error('ENOSPC');
    disk.file = disk.draft;
    disk.states.push(JSON.parse(disk.file).jobs.at(-1).state);
  },
} }));
const sample = inspectPackage(readFileSync('examples/plugin-jobs/plugin-jobs.pmux', 'utf8'), 'jobs.pmux');
let host: ExtensionRuntime;
beforeEach(() => {
  disk.file = disk.draft = '';
  disk.fail = false;
  disk.states = [];
  host = new ExtensionRuntime();
});
afterEach(async () => { await host.shutdown(); await host.jobs.list(); });
const setup = async (run?: string, allowed = true) => {
  const release = structuredClone(sample.release);
  const id = release.manifest.id;
  if (!allowed) release.manifest.permissions = [];
  const state = readExtensions(undefined);
  state.plugins[id] = { release, enabled: true, overrides: {}, trusted: release.hash };
  const server = run ? sample.server!.replace('delay(120000, undefined, { signal })', run) : sample.server;
  const active = await host.activate(state, release, 'A', 'web', server);
  const grant = host.grant(id, 'A', release.hash, active);
  const start = (payload: string) => host.call(id, grant.token, 'timer.start',
    { ...grant.binding, payload, requestId: crypto.randomUUID() }, new AbortController().signal) as Promise<string>;
  return { start, grant, state, id };
};

describe('plugin job ledger and real backend IPC', () => {
  it('admits one execution per key, outlives the view and waits for cancellation acknowledgement', async () => {
    const { start, grant, state, id } = await setup('delay(120000, undefined, { signal }).catch(() => delay(200))');
    const [first, duplicate] = await Promise.all([start('123'), start('123')]);
    expect(first).toBe(duplicate);
    expect(disk.states).toEqual(['starting', 'running']);
    host.release(grant.token);
    const commit = vi.fn(async () => true);
    state.plugins[id].overrides.B = false;
    await host.jobs.protect((key, ws) => host.affected(state, key, ws), commit);
    state.plugins[id].overrides.A = false;
    await expect(host.jobs.protect((key, ws) => host.affected(state, key, ws), commit)).rejects.toThrow('JOBS_ACTIVE');
    await host.jobs.cancel(first);
    await host.jobs.cancel(first);
    expect((await host.jobs.list())[0].state).toBe('cancelling');
    await expect(host.jobs.protect(() => true, commit)).rejects.toThrow('JOBS_ACTIVE');
    await vi.waitFor(async () => expect((await host.jobs.list())[0].state).toBe('cancelled'));
    expect(disk.states).toEqual(['starting', 'running', 'cancelling', 'cancelled']);
    expect(commit).toHaveBeenCalledTimes(1);
  });
  it('rejects ungranted registration', async () => {
    const { start } = await setup(undefined, false);
    await expect(start('1')).rejects.toThrow('PERMISSION_DENIED');
    expect(disk.states).toEqual([]);
  });
  it('does not dispatch before durable registration and checks key deduplication after success', async () => {
    const { start } = await setup('delay(20)');
    disk.fail = true;
    await expect(start('1')).rejects.toThrow('UNAVAILABLE');
    expect(disk.states).toEqual([]);
    disk.fail = false;
    const job = await start('1');
    await vi.waitFor(async () => expect((await host.jobs.list())[0].state).toBe('succeeded'));
    expect(await start('1')).toBe(job);
    expect(disk.states).toEqual(['starting', 'running', 'succeeded']);
  });
  it('marks a crashed worker interrupted even without a view', async () => {
    const { start } = await setup('delay(80).then(() => process.exit(1))');
    await start('1');
    await vi.waitFor(async () => expect((await host.jobs.list())[0].state).toBe('interrupted'));
  });
  it('recovers abandoned records without replay', async () => {
    const { start } = await setup();
    const id = await start('1');
    const restart = new ExtensionJobs();
    expect(await restart.list()).toMatchObject([{ jobId: id, state: 'interrupted' }]);
    expect(disk.states).toEqual(['starting', 'running', 'interrupted']);
  });
});
