import { afterEach, expect, it, vi } from 'vitest';
import { connectView } from '@/components/plugins/extension-bridge';
import { closeExtensionView, openExtensionTab } from '@/components/plugins/extension-tabs';
import { useExtensions, viewKey } from '@/hooks/use-extensions';
import { RpcError } from '@/lib/plugins/rpc';

const mock = vi.hoisted(() => ({
  request: vi.fn(), focusTab: vi.fn(), fetchLayout: vi.fn(), tabs: [] as unknown[],
}));
vi.mock('@/lib/plugins/rpc-client', () => ({ request: mock.request }));
vi.mock('@/hooks/use-workspace-store', () => ({ default: { getState: () => ({ activeWorkspaceId: 'ws' }) } }));
vi.mock('@/hooks/use-remote-node-context', () => ({ useActiveNodeIdStable: () => null }));
vi.mock('@/hooks/use-layout', () => ({ layoutGeneration: () => 1, useLayoutStore: { getState: () => ({
  workspaceId: 'ws', layout: { activePaneId: 'pane', root: { type: 'pane', tabs: mock.tabs } },
  focusTab: mock.focusTab, fetchLayout: mock.fetchLayout,
}) } }));

const target = { workspaceId: 'ws', id: 'team.demo', viewId: 'test' };
const tab = { panelType: 'extension', id: 'tab-111111', extension: { pluginId: target.id, viewId: target.viewId } };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  mock.tabs = [];
  useExtensions.setState({ actions: undefined, selected: undefined });
});

it('isolates overflow, cancels staged work and dispatches accepted calls only once after activation', async () => {
  vi.stubGlobal('window', { setInterval, setTimeout, clearInterval, clearTimeout, addEventListener: vi.fn() });
  const started: string[] = [];
  const pending = Promise.withResolvers<void>();
  mock.request.mockImplementation(async (path: string, _node, _signal, { body }) => {
    if (path.endsWith('/grants')) return { token: 'test', binding: { contentRevision: 'hash' } };
    if (path.includes('/webview-package/')) return { hash: 'hash', webview: { formatVersion: 1, script: 'test', styles: '' } };
    started.push(JSON.parse(body).requestId);
    await pending.promise;
    return { data: {} };
  });
  const messages: { type: string; requestId?: string; error?: string }[] = [];
  let port!: MessagePort;
  const frame = { postMessage: ({ challenge }: { challenge: string }, _: string, ports: MessagePort[]) => {
    port = ports[0];
    port.onmessage = ({ data }) => messages.push(data);
    port.postMessage({ type: 'challenge', challenge });
  } };
  const failed = vi.fn();
  const publish = vi.fn();
  const bridge = connectView(frame as unknown as Window, {
    ...target, node: null, expectedRevision: 1, hash: 'hash', staging: true,
    statusIds: ['count'], publish,
    ready: vi.fn(), busy: vi.fn(), commands: [], close: vi.fn(), failed,
  });
  const send = (requestId: string, type = 'rpc') => port.postMessage({ type, requestId, method: 'read', payload: {} });
  try {
    await vi.waitFor(() => expect(messages[0]?.type).toBe('load'));
    const update = (id: string, text: string) => port.postMessage({ type: 'status', value: { id, text } });
    update('count', 'initial');
    update('other', 'foreign');
    update('count', '<html>');
    update('count', 'x'.repeat(65));
    port.postMessage({ type: 'ready' });
    for (let i = 0; i < 8; i++) send(String(i));
    send('overflow', 'terminal');
    send('0', 'cancel');
    send('replacement');
    send('overflow2');
    await vi.waitFor(() => expect(messages.slice(1)).toEqual(['overflow', 'overflow2'].map((requestId) =>
      ({ type: 'result', error: 'TOO_MANY_REQUESTS', requestId }))));
    expect(started).toEqual([]);
    expect(publish).not.toHaveBeenCalled();
    bridge.activate();
    bridge.activate();
    send('live');
    await vi.waitFor(() => expect(messages.at(-1)).toMatchObject({ requestId: 'live', error: 'TOO_MANY_REQUESTS' }));
    expect(started).toEqual(['1', '2', '3', '4', '5', '6', '7', 'replacement']);
    pending.resolve();
    await vi.waitFor(() => expect(bridge.canTransfer()).toBe(true));
    await vi.waitFor(() => expect(publish).toHaveBeenCalledExactlyOnceWith([{ id: 'count', text: 'initial' }]));
    expect(failed).not.toHaveBeenCalled();
  } finally {
    pending.resolve();
    bridge.dispose();
    port.close();
  }
  expect(publish).toHaveBeenLastCalledWith([]);
});

it('reuses the creation receipt after failed reads, then allows another independent tab', async () => {
  mock.request.mockResolvedValue(tab);
  mock.fetchLayout.mockRejectedValue(new Error('offline'));
  await expect(openExtensionTab(target, null, false, 1)).rejects.toThrow('UNAVAILABLE');
  expect(mock.focusTab).not.toHaveBeenCalled();
  mock.tabs = [tab];
  mock.fetchLayout.mockResolvedValue(undefined);
  mock.focusTab.mockReturnValue(true);
  await openExtensionTab(target, null, false, 1);
  await openExtensionTab(target, null, false, 1);
  const ids = mock.request.mock.calls.map((args) => JSON.parse(args[3].body).requestId);
  expect(ids[0]).toBeTruthy();
  expect(ids[1]).toBe(ids[0]);
  expect(ids[2]).not.toBe(ids[0]);
});

it('reconciles a lost POST response only with its own receipt, and refuses stale menu targets', async () => {
  mock.request.mockImplementation(async (_path, _node, _signal, { body }) => {
    mock.tabs = [tab, { ...tab, id: 'tab-222222', extension: { ...tab.extension, requestId: JSON.parse(body).requestId } }];
    throw new RpcError('TIMEOUT');
  });
  mock.focusTab.mockReturnValue(true);
  await expect(openExtensionTab(target, null, false, 1)).resolves.toBe('tab-222222');
  mock.fetchLayout.mockImplementation(() => { mock.tabs = []; });
  await expect(openExtensionTab({ ...target, tabId: tab.id }, null, false, 1)).rejects.toThrow('NOT_FOUND');
  expect(mock.focusTab).toHaveBeenCalledExactlyOnceWith('tab-222222');
});

it('clears only the closed panel queue even if its renderer is absent', async () => {
  const panel = viewKey(target);
  const other = viewKey({ ...target, tabId: tab.id });
  const action = { command: 'refresh' };
  useExtensions.setState({ selected: target, actions: { [panel]: [action], [other]: [action] } });
  await closeExtensionView(target, null);
  expect(useExtensions.getState().selected).toBeUndefined();
  expect(useExtensions.getState().actions).toEqual({ [other]: [action] });
});
