import { beforeEach, describe, expect, it, vi } from 'vitest';
import { broadcastSync } from '@/lib/sync-server';
import type { IScheduledTask } from '@/lib/scheduled-tasks';
const mocks = vi.hoisted(() => ({
  files: new Map<string, string>(), kill: vi.fn(), panes: vi.fn(), layout: vi.fn(),
  collect: vi.fn(), cleanup: vi.fn(), removeLayout: vi.fn(), events: [] as string[],
}));
vi.mock('os', () => ({ default: { homedir: () => '/workspace-delete-test' } }));
vi.mock('fs/promises', () => ({ default: {
  readFile: async (file: string) => {
    if (!mocks.files.has(file)) throw Object.assign(new Error(), { code: 'ENOENT' });
    return mocks.files.get(file);
  },
  mkdir: async () => {},
  writeFile: async (file: string, content: string) => { mocks.files.set(file, content); },
  rename: async (from: string, to: string) => { mocks.files.set(to, mocks.files.get(from)!); mocks.files.delete(from); },
} }));
vi.mock('@/lib/tmux', () => ({ killSession: mocks.kill, getAllPanesInfo: mocks.panes, listSessions: vi.fn() }));
vi.mock('@/lib/sync-server', () => ({ broadcastSync: vi.fn() }));
vi.mock('@/lib/layout-store', () => ({
  readLayoutFile: mocks.layout, resolveLayoutFile: (id: string) => id,
  collectAllTabs: (root: { tabs: unknown[] }) => root.tabs, removeLayoutFile: mocks.removeLayout,
}));
vi.mock('@/lib/workspace-sessions', () => ({ collectWorkspaceSessions: mocks.collect, deleteWorkspaceSessions: mocks.cleanup }));
import { deleteWorkspace, getWorkspaces, removeSessionWorkflow, saveAgentProcessTransfer, updateWorkspaceDirectories, saveIdleTabPolicy, getIdleTabPolicy, mutateScheduledTasks, readScheduledTasks } from '@/lib/workspace-store';
const file = '/workspace-delete-test/.purplemux/workspaces.json';
const tabs = [{ id: 'tab', sessionName: 'pt-ws-one-tab', agentState: { providerId: 'codex', sessionId: 'thread' } }];
const workspaces = () => JSON.parse(mocks.files.get(file)!).workspaces;
const transfer = {
  pid: 123, startedAt: '2026-10-19T10:00:00.000Z', providerId: 'codex' as const,
  cwd: '/repo', sessionId: 'session', jsonlPath: '/transcript', tabId: 'tab', tmuxSession: 'target', phase: 'prepared' as const,
};
const seedScheduledTasks = () => {
  const data = JSON.parse(mocks.files.get(file)!);
  const task: IScheduledTask = { id: 'idle', workspaceId: 'ws-one', name: 'Task', kind: 'shell', content: 'pwd', cwd: '/repo', timeoutMinutes: 30,
    enabled: true, schedule: { frequency: 'daily', time: '09:00', timeZone: 'UTC' }, nextRunAt: '2026-10-20T09:00:00Z', runs: [] };
  data.workspaces.push({ id: 'ws-two', name: 'Two', directories: ['/other'] });
  data.scheduledTasks = [task, { ...task, id: 'running', runs: [{ id: 'run', trigger: 'manual', status: 'running', output: '', startedAt: '2026-10-19T09:00:00Z' }] },
    { ...task, id: 'other', workspaceId: 'ws-two' }];
  mocks.files.set(file, JSON.stringify(data));
  return data.scheduledTasks as IScheduledTask[];
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.events = [];
  mocks.files.clear();
  (globalThis as { __purplemuxWorkspacesContentCache?: string }).__purplemuxWorkspacesContentCache = undefined;
  mocks.files.set(file, JSON.stringify({ workspaces: [{ id: 'ws-one', name: 'One', directories: ['/repo'] }], groups: [] }));
  mocks.layout.mockResolvedValue({ root: { tabs } });
  mocks.collect.mockImplementation(async () => { mocks.events.push('collect'); return [{ provider: 'codex', sessionId: 'thread' }]; });
  mocks.panes.mockResolvedValue(new Map());
  mocks.kill.mockImplementation(async () => { mocks.events.push('kill'); });
  mocks.cleanup.mockImplementation(async () => { mocks.events.push('cleanup'); });
  mocks.removeLayout.mockImplementation(async () => { mocks.events.push('layout'); });
});
describe('workspace deletion with original sessions', () => {
  it('removes only the deleted workspace preferences and notifies other editors of the new revision', async () => {
    const global = { visible: { git: false } };
    const workbench = { revision: 7, scopes: { global, 'workspace:ws-one': { dock: 'panel.bottom' } } };
    mocks.files.set(file, JSON.stringify({ workspaces: workspaces(), workbench }));
    await deleteWorkspace('ws-one');
    expect(JSON.parse(mocks.files.get(file)!).workbench).toEqual({ revision: 8, scopes: { global } });
    expect(broadcastSync).toHaveBeenCalledWith({ type: 'workspace' });
    expect(broadcastSync).toHaveBeenCalledWith({ type: 'workbench' });
  });
  it('persists idle policy and scheduled-task-only changes without overwriting process transfers', async () => {
    seedScheduledTasks();
    await saveAgentProcessTransfer('ws-one', transfer);
    await saveIdleTabPolicy({ enabled: true, idleMinutes: 60 });
    await mutateScheduledTasks((tasks) => { tasks[0].name = 'Updated task'; });
    await saveIdleTabPolicy({ enabled: false, idleMinutes: 30 });
    await mutateScheduledTasks((tasks) => { tasks[0].enabled = false; });
    expect(await getIdleTabPolicy()).toEqual({ enabled: false, idleMinutes: 30 });
    expect((await readScheduledTasks())[0]).toMatchObject({ name: 'Updated task', enabled: false });
    expect(workspaces()[0].agentProcessTransfers).toEqual([transfer]);
  });
  it('persists transfer stages without losing directory changes or creating duplicate records', async () => {
    await saveAgentProcessTransfer('ws-one', transfer);
    await updateWorkspaceDirectories('ws-one', ['/repo', '/another']);
    await saveAgentProcessTransfer('ws-one', { ...transfer, phase: 'stopped' });
    expect(workspaces()[0].directories).toEqual(['/repo', '/another']);
    expect(workspaces()[0].agentProcessTransfers).toEqual([{ ...transfer, phase: 'stopped' }]);
    expect((await getWorkspaces({ strict: true })).workspaces[0].agentProcessTransfers).toEqual([{ ...transfer, phase: 'stopped' }]);
  });
  it('does not overwrite corrupt data or recreate a workspace when saving a transfer', async () => {
    await expect(saveAgentProcessTransfer('missing', transfer)).rejects.toThrow('no longer exists');
    mocks.files.set(file, '{broken');
    await expect(saveAgentProcessTransfer('ws-one', transfer)).rejects.toThrow();
    await expect(getWorkspaces({ strict: true })).rejects.toThrow();
    expect(mocks.files.get(file)).toBe('{broken');
  });
  it.each([true, false])('cleans idle tasks but retains running claims when deleteSessions=%s', async (deleteSessions) => {
    const tasks = seedScheduledTasks();
    await deleteWorkspace('ws-one', deleteSessions);
    expect(JSON.parse(mocks.files.get(file)!).scheduledTasks).toEqual([
      { ...tasks[1], enabled: false, nextRunAt: null }, tasks[2],
    ]);
  });
  it('preserves scheduled tasks if workspace deletion fails', async () => {
    const tasks = seedScheduledTasks();
    mocks.cleanup.mockRejectedValue(new Error('cleanup failed'));
    await expect(deleteWorkspace('ws-one')).rejects.toThrow('cleanup failed');
    expect(JSON.parse(mocks.files.get(file)!).scheduledTasks).toEqual(tasks);
    expect(workspaces()).toHaveLength(2);
  });
  it('collects IDs before closing tabs and deletes originals before removing workspace metadata', async () => {
    expect(await deleteWorkspace('ws-one')).toBe(true);
    expect(mocks.events).toEqual(['collect', 'kill', 'cleanup', 'layout']);
    expect(mocks.cleanup).toHaveBeenCalledWith('ws-one', [{ provider: 'codex', sessionId: 'thread' }]);
    expect(workspaces()).toEqual([]);
  });
  it('retains workspace and layout for retry if native cleanup fails', async () => {
    mocks.cleanup.mockRejectedValue(new Error('Codex unavailable'));
    await expect(deleteWorkspace('ws-one')).rejects.toThrow('Codex unavailable');
    expect(workspaces()).toHaveLength(1);
    expect(mocks.removeLayout).not.toHaveBeenCalled();
  });
  it('never deletes originals when a terminal survives shutdown or the query fails', async () => {
    mocks.panes.mockResolvedValue(new Map([['pt-ws-one-tab', {}]]));
    await expect(deleteWorkspace('ws-one')).rejects.toThrow('still running');
    expect(mocks.cleanup).not.toHaveBeenCalled();
    mocks.panes.mockRejectedValue(new Error('tmux unavailable'));
    await expect(deleteWorkspace('ws-one')).rejects.toThrow('tmux unavailable');
    expect(mocks.cleanup).not.toHaveBeenCalled();
    expect(workspaces()).toHaveLength(1);
  });
  it('preserves native sessions when automatically removing an empty workspace', async () => {
    mocks.layout.mockResolvedValue({ root: { tabs: [] } });
    expect(await deleteWorkspace('ws-one', false)).toBe(true);
    expect(mocks.collect).not.toHaveBeenCalled();
    expect(mocks.cleanup).not.toHaveBeenCalled();
    expect(workspaces()).toEqual([]);
  });
  it('cleans historical sessions even if the layout has already disappeared', async () => {
    mocks.layout.mockResolvedValue(null);
    await deleteWorkspace('ws-one');
    expect(mocks.collect).toHaveBeenCalledWith('ws-one', []);
    expect(mocks.cleanup).toHaveBeenCalledOnce();
  });
  it('allows cleanup to acquire the workspace lock and preserves its writes and concurrent updates', async () => {
    mocks.files.set(file, JSON.stringify({
      workspaces: [
        { id: 'ws-one', name: 'One', directories: ['/repo'] },
        { id: 'ws-two', name: 'Two', directories: ['/other'] },
      ], groups: [], activeWorkspaceId: 'ws-one',
      sessionWorkflow: { statuses: { 'codex:thread': 'completed' }, collapsed: {}, sessions: {} },
    }));
    mocks.cleanup.mockImplementation(async () => {
      await removeSessionWorkflow('codex', 'thread');
      await updateWorkspaceDirectories('ws-two', ['/updated']);
    });
    expect(await deleteWorkspace('ws-one')).toBe(true);
    const data = JSON.parse(mocks.files.get(file)!);
    expect(data.sessionWorkflow.deleted).toContain('codex:thread');
    expect(data.sessionWorkflow.statuses).toEqual({});
    expect(data.workspaces).toEqual([expect.objectContaining({ id: 'ws-two', directories: ['/updated'] })]);
    expect(data.activeWorkspaceId).toBe('ws-two');
  });
  it('retains the workspace if a terminal reappears during cleanup', async () => {
    mocks.cleanup.mockImplementation(async () => {
      mocks.panes.mockResolvedValue(new Map([['pt-ws-one-new-tab', {}]]));
    });
    await expect(deleteWorkspace('ws-one')).rejects.toThrow('still running');
    expect(workspaces()).toHaveLength(1);
    expect(mocks.removeLayout).not.toHaveBeenCalled();
  });
});
