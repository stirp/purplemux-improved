// @vitest-environment jsdom
import { act, createElement, StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { usePanelCommand } from '@/components/plugins/use-panel-command';
import { useTerminalMetadata } from '@/components/plugins/use-terminal-metadata';
import { useGitView } from '@/components/plugins/use-git-view';
import { useLayoutStore } from '@/hooks/use-layout';
import useKeyboardShortcuts from '@/hooks/use-keyboard-shortcuts';
import MobileGitFullscreen from '@/components/features/mobile/mobile-git-fullscreen';
import type { TPanelType } from '@/types/terminal';

const mocks = vi.hoisted(() => ({
  read: vi.fn(), setCwd: vi.fn(), setLastCommand: vi.fn(),
  keys: new Map<string, () => void>(),
}));
vi.mock('@/hooks/use-bound-hotkey', () => ({
  default: (id: string, handler: () => void) => mocks.keys.set(id, handler),
}));
vi.mock('@/lib/plugins/rpc-client', () => ({ readTerminalMetadata: mocks.read }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/hooks/use-tab-metadata-store', () => ({ default: { getState: () => mocks } }));
vi.mock('@/hooks/use-remote-node-context', () => ({ useActiveNodeIdStable: () => null }));

it('only dispatches mode shortcuts from a mounted switchable tab', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const root = createRoot(document.createElement('div'));
  const initial = useLayoutStore.getState();
  const update = vi.fn();
  const Keys = () => {
    useKeyboardShortcuts({ layout: useLayoutStore.getState() });
    return null;
  };
  const render = async (panelType: TPanelType) => {
    const tab = { id: 'tab', sessionName: 'term', order: 0, name: '', panelType };
    useLayoutStore.setState({ workspaceId: 'A', updateTabPanelType: update, layout: {
      root: { type: 'pane', id: 'left', activeTabId: 'tab', tabs: [tab] }, activePaneId: 'left', updatedAt: '',
    } });
    await act(async () => root.render(createElement(Keys)));
    return mocks.keys.get('view.mode_codex')!;
  };
  try {
    (await render('future' as TPanelType))();
    (await render('web-browser'))();
    (await render('diff'))();
    expect(update).not.toHaveBeenCalled();
    const switchMode = await render('terminal');
    switchMode();
    expect(update).toHaveBeenCalledExactlyOnceWith('left', 'tab', 'codex-cli');
    await act(async () => root.unmount());
    switchMode();
    expect(update).toHaveBeenCalledOnce();
  } finally {
    useLayoutStore.setState(initial, true);
    vi.unstubAllGlobals();
  }
});

it('drops stale patches and releases Git commands, polls and visibility listeners on unmount', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const old = Promise.withResolvers<unknown>();
  const patch = { isGitRepo: true, hash: 'a', diff: 'current' };
  const client = {
    diff: vi.fn().mockReturnValueOnce(old.promise).mockResolvedValue(patch),
    changes: vi.fn().mockResolvedValue({ ...patch, ahead: 0, behind: 0 }), sync: vi.fn(),
  };
  const container = document.createElement('div');
  const root = createRoot(container);
  let refresh!: () => void;
  const Panel = () => {
    const view = useGitView(client);
    useEffect(() => { refresh = view.refresh; }, [view.refresh]);
    return view.snapshot?.diff;
  };
  try {
    await act(async () => root.render(createElement(Panel)));
    await act(async () => refresh());
    expect(client.diff.mock.calls[0][1].aborted).toBe(true);
    await act(async () => old.resolve({ ...patch, diff: 'old' }));
    expect(container.textContent).toBe('current');
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(client.changes).toHaveBeenCalledTimes(1);
    client.changes.mockReturnValueOnce(new Promise(() => {}));
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    const signal = client.changes.mock.calls[1][1];
    await act(async () => root.unmount());
    refresh();
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(signal.aborted).toBe(true);
    expect(client.changes).toHaveBeenCalledTimes(2);
    expect(client.diff).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('distinguishes the mobile empty state from an unresolved Git binding', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  const onClose = vi.fn();
  const render = (sessionName?: string) => act(async () =>
    root.render(createElement(MobileGitFullscreen, { open: true, onClose, sessionName })));
  try {
    await render();
    expect(container.textContent).toContain('Open a terminal or agent tab first.');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelectorAll('button')).toHaveLength(1);
    container.querySelector('button')!.click();
    expect(onClose).toHaveBeenCalledOnce();
    await render('previous-workspace');
    expect(container.querySelector('.animate-spin')).not.toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('backs off full reads, refreshes on demand and drops a slow patch when cwd leaves the repository', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const patch = { isGitRepo: true, hash: 'a', diff: 'current', ahead: 2, behind: 3 };
  const slow = Promise.withResolvers<typeof patch>();
  const client = {
    diff: vi.fn().mockRejectedValueOnce(new Error()).mockRejectedValueOnce(new Error())
      .mockResolvedValueOnce(patch).mockReturnValueOnce(slow.promise).mockResolvedValue({ ...patch, diff: 'returned' }),
    changes: vi.fn().mockResolvedValueOnce({ ...patch, hash: 'changed' })
      .mockResolvedValueOnce({ isGitRepo: false, diff: '', hash: '' }).mockResolvedValue(patch),
    sync: vi.fn(),
  };
  const root = createRoot(document.createElement('div'));
  let view!: ReturnType<typeof useGitView>;
  const Panel = () => {
    const current = useGitView(client);
    useEffect(() => { view = current; });
    return null;
  };
  const tick = () => act(async () => vi.advanceTimersByTimeAsync(10_000));
  try {
    await act(async () => root.render(createElement(Panel)));
    await tick();
    await tick();
    expect(client.diff).toHaveBeenCalledTimes(2);
    expect(view.loading).toBe(false);
    await act(async () => view.refresh());
    await tick();
    expect(view.hasUpdate).toBe(true);
    await act(async () => view.refresh());
    await tick();
    expect(client.diff.mock.calls[3][1].aborted).toBe(true);
    await act(async () => slow.resolve(patch));
    expect(view.snapshot).toEqual({ isGitRepo: false, hash: '', diff: '' });
    expect(view.hasUpdate || view.loading).toBe(false);
    await tick();
    expect(view.snapshot?.diff).toBe('returned');
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('retries failed initial loads, polls during slow patches and throttles failed fetches', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const patch = { isGitRepo: true, hash: 'a', diff: 'current', ahead: 0, behind: 0 };
  const slow = Promise.withResolvers<typeof patch>();
  const client = {
    diff: vi.fn().mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(slow.promise),
    changes: vi.fn().mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValue({ ...patch, ahead: 2, behind: 1, fetched: false }),
    sync: vi.fn(),
  };
  const container = document.createElement('div');
  const root = createRoot(container);
  const Panel = () => {
    const { snapshot } = useGitView(client);
    return snapshot && `${snapshot.diff} ${snapshot.ahead}/${snapshot.behind}`;
  };
  const tick = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
  try {
    await act(async () => root.render(createElement(Panel)));
    expect(client.diff).toHaveBeenCalledOnce();
    await tick(10_000);
    expect(client.diff).toHaveBeenCalledTimes(2);
    await tick(20_000);
    expect(client.changes.mock.calls.map(([fetch]) => fetch)).toEqual([true, false]);
    await act(async () => slow.resolve(patch));
    expect(container.textContent).toBe('current 2/1');
    await tick(160_000);
    expect(client.changes.mock.calls.filter(([fetch]) => fetch)).toHaveLength(1);
    await tick(10_000);
    expect(client.changes.mock.calls.filter(([fetch]) => fetch)).toHaveLength(2);
    expect(client.diff).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it.each(['bound', 'removed', 'replaced'])('routes commands and checks the previous tab binding (%s)', async (binding) => {
  vi.clearAllMocks();
  const initial = useLayoutStore.getState();
  const tabs = ['new', 'other', 'old'].filter((id) => id !== 'old' || binding !== 'removed')
    .map((id) => ({ id, name: id, order: 0, sessionName: id === 'old' && binding === 'replaced' ? 'replacement' : id }));
  useLayoutStore.setState({ workspaceId: 'A', layout: {
    root: { type: 'pane', id: 'left', activeTabId: 'new', tabs }, activePaneId: 'left', updatedAt: '',
  } });
  const update = vi.fn();
  const commands = new Map<string, ReturnType<typeof usePanelCommand>>();
  const previous = Promise.withResolvers<{ cwd: string; lastCommand: null }>();
  mocks.read.mockImplementation((_ws, _node, id) => id === 'old' ? previous.promise : { cwd: `/${id}`, lastCommand: null });
  const View = ({ pane, id }: { pane: string; id: string }) => {
    const command = usePanelCommand('A', pane, id, update);
    const read = useTerminalMetadata('A', { id, sessionName: id, order: 0, name: id }, true);
    useEffect(() => {
      commands.set(id, command);
      void read();
    }, [command, id, read]);
    return null;
  };
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const root = createRoot(document.createElement('div'));
  const render = (id: string) => act(async () => root.render(createElement(StrictMode, null,
    createElement(View, { pane: 'left', id }), createElement(View, { pane: 'right', id: 'other' }))));
  try {
    await render('old');
    await render('new');
    commands.get('old')!('left', 'old', 'terminal');
    commands.get('new')!('right', 'other', 'terminal');
    commands.get('new')!('left', 'new', 'diff');
    expect(update).toHaveBeenCalledExactlyOnceWith('left', 'new', 'diff');
    previous.resolve({ cwd: '/previous', lastCommand: null });
    await previous.promise;
    expect(mocks.setCwd).toHaveBeenCalledWith('new', '/new');
    if (binding === 'bound') {
      expect(mocks.setCwd).toHaveBeenCalledWith('old', '/previous');
      expect(mocks.setLastCommand).toHaveBeenCalledWith('old', null);
    } else {
      expect(mocks.setCwd).not.toHaveBeenCalledWith('old', '/previous');
    }
  } finally {
    await act(async () => root.unmount());
    useLayoutStore.setState(initial, true);
    vi.unstubAllGlobals();
  }
  commands.get('other')!('right', 'other', 'terminal');
  expect(update).toHaveBeenCalledTimes(1);
});
