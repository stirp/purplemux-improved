import { readFileSync } from 'node:fs';
import type { NextApiRequest, NextApiResponse } from 'next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { inspectPackage } from '@/lib/plugins/extension-package';
import { applyChange, type TChange } from '@/lib/plugins/extension-management';
import { readExtensions } from '@/lib/plugins/extensions';
import { policy, terminalAction, type TTerminalAction } from '@/lib/plugins/terminal-contract';
import { emptyWorkbench, mergeWorkbench, orderedViews, resolveWorkbench, updateSchema, validateViewLayout } from '@/lib/plugins/workbench';
import { changeResource, listResources, protectWorkspace, resourceForView, resourceIO, withTerminalLock } from '@/lib/plugins/terminal-resources';
import resources from '@/pages/api/terminal-resources';

vi.mock('@/lib/layout-store', () => ({
  resolveLayoutFile: (workspace: string) => workspace,
  readLayoutFile: async (workspace: string) => workspace === 'A' ? { root: { tabs: ['tab-111111', 'tab-222222'].map((id) => ({
    id, panelType: 'extension', extension: { pluginId: 'team.terminal-tools', viewId: 'shell' },
  })) } } : null,
  collectPanes: (root: unknown) => [root],
}));
const mock = vi.hoisted(() => ({
  index: '', draft: '', unknown: false, failCommit: false,
  sessions: new Map<string, { target: string; incarnation: string; activity: number }>(),
  start: vi.fn(), end: vi.fn(), revoke: vi.fn(), withExtensions: vi.fn(),
}));
vi.mock('@/lib/plugins/extension-gateway', () => ({ api: (_methods: string[], run: unknown) => run }));
vi.mock('@/lib/workspace-store', () => ({ withExtensions: mock.withExtensions }));
vi.mock('node:fs/promises', () => ({ default: {
  readFile: async () => {
    if (!mock.index) throw Object.assign(new Error(), { code: 'ENOENT' });
    return mock.index;
  },
  writeFile: async (_: string, value: string) => { mock.draft = value; },
  rename: async () => {
    if (mock.failCommit) throw Error('ENOSPC');
    mock.index = mock.draft;
  },
} }));
vi.mock('@/lib/sync-server', () => ({ broadcastSync: vi.fn() }));
vi.mock('@/lib/plugins/extension-runtime', () => ({ extensionRuntime: { revokeBinding: mock.revoke, admit: vi.fn() } }));
vi.mock('@/lib/plugins/terminal-tmux', () => ({
  inspectTerminals: async () => mock.unknown ? null : mock.sessions,
  startTerminal: mock.start, endTerminal: mock.end,
}));
const file = readFileSync('examples/terminal-tools/terminal-tools.pmux', 'utf8');
const { release } = inspectPackage(file, 'terminal-tools.pmux');
const pluginId = release.manifest.id;
const shell = { pluginId, viewId: 'shell' };
const watch = { pluginId, viewId: 'watch' };
const create = { ...shell, action: 'create', requestId: 'test-request-0001' } as const;
const setup = () => {
  const state = readExtensions(undefined);
  const save = (change: TChange['change']) => applyChange(state, { expectedRevision: state.revision, id: pluginId, hash: release.hash, change }, ['A', 'B'], structuredClone(release));
  save({ action: 'install', source: release.source, text: file });
  save({ action: 'enable', scope: null, trust: true });
  const list = () => listResources(state, 'A');
  const run = (action: TTerminalAction, revision: number, workspace = 'A') => withTerminalLock(() => changeResource(state, workspace, '/test', revision, action));
  return { list, run, save, state };
};
beforeEach(() => {
  vi.clearAllMocks();
  mock.index = '';
  mock.unknown = mock.failCommit = false;
  mock.sessions.clear();
  mock.start.mockImplementation((id, incarnation) => mock.sessions.set(id, { target: '$0', incarnation, activity: 1 }));
  mock.end.mockImplementation(() => mock.sessions.clear());
});

describe('plugin terminal lifecycle', () => {
  it('keeps the original owner tab when another tab and a panel attach', async () => {
    const { run, list } = setup();
    const tabId = 'tab-111111';
    await run({ ...create, tabId }, 0);
    const resourceId = (await list()).resources[0].id;
    await run({ ...shell, action: 'attach', resourceId, tabId: 'tab-222222' }, 2);
    expect((await list()).resources[0].tabId).toBe(tabId);
    await run({ ...watch, action: 'attach', resourceId }, 3);
    const [resource] = (await list()).resources;
    expect(resource.tabId).toBe(tabId);
    expect(resource.bindings.filter((binding) => binding.owner)).toMatchObject([{ tabId }]);
    expect(resource.bindings).toHaveLength(3);
  });

  it('separates tabs, preserves shared sessions and rejects mismatched layout targets', async () => {
    const { run, list } = setup();
    const first = 'tab-111111';
    const second = 'tab-222222';
    await expect(run({ ...create, tabId: 'tab-missing' }, 0)).rejects.toThrow('NOT_FOUND');
    await expect(run({ ...create, tabId: first }, 0, 'B')).rejects.toThrow('NOT_FOUND');
    expect(mock.start).not.toHaveBeenCalled();
    await run({ ...create, tabId: first }, 0);
    const resourceId = (await list()).resources[0].id;
    const attach = { action: 'attach', resourceId, tabId: second } as const;
    await expect(run({ ...watch, ...attach }, 2)).rejects.toThrow('NOT_FOUND');
    await run({ ...shell, ...attach }, 2);
    const close = { ...shell, action: 'close', resourceId, confirmed: true } as const;
    await expect(run({ ...close, tabId: first, choice: 'terminate' }, 3)).rejects.toThrow('PERMISSION_DENIED');
    await run({ ...close, tabId: second, choice: 'detach' }, 3);
    expect(mock.end).not.toHaveBeenCalled();
    await expect(resourceForView('A', pluginId, 'shell')).resolves.toBeUndefined();
    await expect(resourceForView('A', pluginId, 'shell', second)).resolves.toBeUndefined();
    await expect(resourceForView('A', pluginId, 'shell', first)).resolves.toMatchObject({ resourceId });
    await run({ ...create, tabId: second }, 4);
    expect((await list()).resources.map((item) => item.tabId)).toEqual([first, second]);
    await expect(run({ ...close, tabId: second, choice: 'terminate' }, 6)).rejects.toThrow('CONFLICT');
  });
  it('drops a disconnected resource request while waiting for the lock or workspace lookup', async () => {
    const { state } = setup();
    const response = { destroyed: false };
    const request = { method: 'POST', headers: {}, body: { workspaceId: 'A', revision: 0, extensionRevision: state.revision, change: create } };
    const send = () => resources(request as NextApiRequest, response as NextApiResponse);
    const gate = Promise.withResolvers<void>();
    const lock = withTerminalLock(() => gate.promise);
    const waiting = send();
    response.destroyed = true;
    gate.resolve();
    await Promise.all([lock, waiting]);
    expect(mock.withExtensions).not.toHaveBeenCalled();
    response.destroyed = false;
    mock.withExtensions.mockImplementationOnce(async () => {
      response.destroyed = true;
      return { state, cwd: '/test' };
    });
    await send();
    expect(mock.withExtensions).toHaveBeenCalledOnce();
    expect(mock.start).not.toHaveBeenCalled();
    expect(mock.index).toBe('');
  });
  it('skips terminal creation if the management request disconnects during inspection', async () => {
    const { state } = setup();
    const disconnected = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    await expect(changeResource(state, 'A', '/test', 0, create, disconnected)).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(mock.start).not.toHaveBeenCalled();
    expect(mock.index).toBe('');
  });
  it('validates user layout choices against declared docks and preserves hidden entries across edits', () => {
    const { state } = setup();
    const key = `${pluginId}/shell`;
    const other = `${pluginId}/watch`;
    const change = updateSchema.parse({ expectedRevision: 0, scope: 'desktop', patch: {
      views: { [key]: { dock: 'panel.bottom' }, [other]: { visible: false } }, viewOrder: [other, key],
    } });
    validateViewLayout(state, change);
    expect(updateSchema.safeParse({ ...change, scope: 'mobile' }).success).toBe(false);
    for (const id of [other, `${pluginId}/missing`, 'unknown.plugin/shell']) {
      expect(() => validateViewLayout(state, { ...change, patch: { views: { [id]: { dock: 'panel.bottom' } } } })).toThrow('INVALID_INPUT');
    }
    const saved = mergeWorkbench(emptyWorkbench, change);
    const next = mergeWorkbench(saved, { scope: 'desktop', expectedRevision: 1, patch: { views: { [key]: { visible: true } } } });
    expect(orderedViews(state, resolveWorkbench(next, 'ws-a', 'desktop'), false)).toMatchObject([
      { key: other, visible: false }, { key, visible: true, dock: 'panel.bottom' },
    ]);
    expect(orderedViews(state, resolveWorkbench(next, 'ws-a', 'mobile'), true)[0].key).toBe(key);
  });
  it('keeps current resources and restores version-specific policies on rollback', async () => {
    const { state, save, list, run } = setup();
    save({ action: 'policy', viewId: 'shell', scope: null, value: 'terminate' });
    save({ action: 'policy', viewId: 'shell', scope: 'A', value: 'background' });
    await run(create, 0);
    const [resource] = (await list()).resources;
    const text = file.replace('0.1.0', '0.1.1').replace('true', 'false');
    const next = inspectPackage(text, 'next.pmux').release;
    applyChange(state, { expectedRevision: state.revision, id: pluginId, hash: next.hash,
      change: { action: 'update', source: next.source, text } }, ['A'], next);
    expect(policy(state, pluginId, 'shell', 'A')).toBe('ask');
    expect(policy(state, pluginId, 'shell', 'B')).toBe('terminate');
    expect((await list()).resources).toMatchObject([{ id: resource.id, bindings: [], retained: true }]);
    applyChange(state, { expectedRevision: state.revision, id: pluginId, hash: next.hash, change: { action: 'rollback' } }, ['A']);
    expect(policy(state, pluginId, 'shell', 'A')).toBe('background');
    expect((await list()).resources[0].bindings).toHaveLength(0);
    expect(mock.start).toHaveBeenCalledTimes(1);
    expect(mock.end).not.toHaveBeenCalled();
  });
  it('checks declarations, permissions and the workspace policy hierarchy', async () => {
    expect(() => inspectPackage(file.replace('terminal.attach', 'workspace.read'), 'invalid.pmux')).toThrow();
    expect(terminalAction.safeParse({ ...create, sessionName: 'other' }).success).toBe(false);
    const { run, save, state } = setup();
    expect(policy(state, pluginId, 'shell', 'A')).toBe('ask');
    save({ action: 'policy', viewId: 'shell', scope: null, value: 'terminate' });
    save({ action: 'policy', viewId: 'shell', scope: 'A', value: 'background' });
    expect(policy(state, pluginId, 'shell', 'A')).toBe('background');
    expect(policy(state, pluginId, 'shell', 'B')).toBe('terminate');
    expect(() => save({ action: 'policy', viewId: 'watch', scope: null, value: 'background' })).toThrow('INVALID_INPUT');
    await expect(run({ ...create, ...watch }, 0)).rejects.toThrow('PERMISSION_DENIED');
    await expect(resourceForView('A', pluginId, 'shell')).resolves.toBeUndefined();
  });
  it('serializes duplicate creation, rejects stale confirmations and protects shared and attached views', async () => {
    const { run, list } = setup();
    await Promise.all([run(create, 0), run(create, 0)]);
    expect(mock.start).toHaveBeenCalledTimes(1);
    const { revision, resources: [{ id: resourceId }] } = await list();
    const end = { ...shell, action: 'close', resourceId, choice: 'terminate', confirmed: true } as const;
    const attach = { ...watch, action: 'attach', resourceId } as const;
    await expect(run(attach, revision, 'B')).rejects.toThrow('NOT_FOUND');
    await expect(resourceIO('B', resourceId)).rejects.toThrow('NOT_FOUND');
    await expect(run({ ...end, confirmed: false }, revision)).rejects.toThrow('PERMISSION_DENIED');
    await run(attach, revision);
    await expect(run(end, revision)).rejects.toThrow('STALE_REVISION');
    await expect(run(end, (await list()).revision)).rejects.toThrow('PERMISSION_DENIED');
    await run({ ...end, choice: 'detach', confirmed: false }, (await list()).revision);
    await expect(run({ ...end, ...watch }, (await list()).revision)).rejects.toThrow('PERMISSION_DENIED');
    expect(mock.end).not.toHaveBeenCalled();
    await run({ action: 'terminate', confirmed: true, resourceId }, (await list()).revision);
    expect((await list()).resources[0].status).toBe('exited');
  });
  it('commits background retention before revocation and never restarts a resource on reopen', async () => {
    const { run, list, save } = setup();
    await run(create, 0);
    const { revision, resources: [{ id: resourceId }] } = await list();
    const close = { ...shell, action: 'close', resourceId, choice: 'background', confirmed: false } as const;
    mock.failCommit = true;
    await expect(run(close, revision)).rejects.toThrow('ENOSPC');
    expect(mock.revoke).not.toHaveBeenCalled();
    mock.failCommit = false;
    await run(close, revision);
    expect(mock.revoke).toHaveBeenCalledTimes(1);
    await expect(protectWorkspace('A')).rejects.toThrow('TERMINALS_ACTIVE');
    await run({ ...shell, action: 'reopen', resourceId }, (await list()).revision);
    expect(mock.start).toHaveBeenCalledTimes(1);
    for (const change of [{ action: 'safeMode', value: true }, { action: 'disable', scope: 'A' }, { action: 'uninstall' }] as const) {
      save(change);
      expect((await list()).resources[0]).toMatchObject({ bindings: [], retained: true, status: 'running' });
      if (change.action !== 'uninstall') {
        save({ action: 'safeMode', value: false });
        save({ action: 'enable', scope: 'A', trust: true });
        await run({ ...shell, action: 'reopen', resourceId }, (await list()).revision);
      }
    }
    expect(mock.end).not.toHaveBeenCalled();
  });
  it('fails closed on unknown identity and never targets a replacement session', async () => {
    const { run, list } = setup();
    await run(create, 0);
    const { revision, resources: [{ id: resourceId }] } = await list();
    mock.unknown = true;
    expect((await list()).resources[0].status).toBe('unknown');
    await expect(protectWorkspace('A')).rejects.toThrow('TERMINALS_ACTIVE');
    await expect(run({ action: 'terminate', resourceId, confirmed: true }, revision)).rejects.toThrow('UNAVAILABLE');
    mock.unknown = false;
    mock.sessions.get(resourceId)!.incarnation = 'replacement';
    await expect(resourceIO('A', resourceId, 'x')).rejects.toThrow('STALE_REVISION');
    await expect(run({ action: 'terminate', resourceId, confirmed: true }, revision)).rejects.toThrow('STALE_REVISION');
    expect(mock.end).not.toHaveBeenCalled();
    await protectWorkspace('A');
    expect((await list()).resources).toEqual([]);
  });
  it('reconciles interrupted creation and termination without replaying either side effect', async () => {
    const { run, list } = setup();
    mock.start.mockImplementationOnce((id, incarnation) => {
      mock.sessions.set(id, { target: '$1', incarnation, activity: 1 });
      throw Error('interrupted');
    });
    await expect(run(create, 0)).rejects.toThrow('interrupted');
    await run(create, 0);
    const { revision, resources: [item] } = await list();
    expect(item.status).toBe('running');
    mock.end.mockImplementationOnce(() => { mock.sessions.clear(); mock.failCommit = true; });
    await expect(run({ action: 'terminate', resourceId: item.id, confirmed: true }, revision)).rejects.toThrow('ENOSPC');
    mock.failCommit = false;
    expect((await list()).resources[0]).toMatchObject({ status: 'exited', bindings: [] });
    expect(mock.start).toHaveBeenCalledTimes(1);
    expect(mock.end).toHaveBeenCalledTimes(1);
  });
});
