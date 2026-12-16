// @vitest-environment jsdom
import { act, createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useDetachedGit } from '@/components/plugins/use-detached-git';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import useWorkspaceLayoutStore from '@/hooks/use-workspace-layout-store';
import type { ILayoutData } from '@/types/terminal';

const mocks = vi.hoisted(() => ({ request: vi.fn(), error: vi.fn() }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('sonner', () => ({ toast: { error: mocks.error } }));
vi.mock('@/hooks/use-is-mobile-device', () => ({ default: () => false }));
vi.mock('@/lib/plugins/rpc-client', () => ({ request: mocks.request }));

it('revalidates a reloaded popup against its original tab and revokes it when the source unloads', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const root = createRoot(document.createElement('div'));
  const layout: ILayoutData = {
    root: { type: 'pane', id: 'pane', activeTabId: 'tab',
      tabs: [{ id: 'tab', sessionName: 'term', name: '', order: 0 }] },
    activePaneId: 'pane', updatedAt: '', diffSettings: { panelOpen: true },
  };
  useWorkspaceStore.setState({ workspaces: [{ id: 'ws-a', name: 'Alpha', directories: [] }] });
  useWorkspaceLayoutStore.getState().setLayout('ws-a', layout);
  const child = { location: new URL(location.href), postMessage: vi.fn(), close: vi.fn(), closed: false };
  const open = vi.spyOn(window, 'open').mockImplementation((url) => {
    child.location = new URL(String(url), location.href);
    return child as unknown as Window;
  });
  const ready = (attempt: string) => act(async () => {
    window.dispatchEvent(Object.assign(new Event('message'), {
      origin: location.origin, source: child,
      data: { type: 'git-ready', token: child.location.hash.slice(1), nodeId: null, attempt },
    }));
  });
  let view!: ReturnType<typeof useDetachedGit>;
  const Host = ({ workspace }: { workspace: string }) => {
    const current = useDetachedGit(workspace, 'term');
    useEffect(() => { view = current; });
    return null;
  };
  try {
    mocks.request.mockResolvedValue(layout);
    await act(async () => root.render(createElement(Host, { workspace: 'ws-a' })));
    view.open();
    await ready('first');
    expect(view.active).toBe(child);
    await act(async () => root.render(createElement(Host, { workspace: 'ws-b' })));
    const obsolete = Promise.withResolvers<ILayoutData>();
    mocks.request.mockReturnValueOnce(obsolete.promise).mockResolvedValueOnce({
      ...layout, diffSettings: { panelOpen: true, activeTab: 'history' },
    });
    await ready('obsolete');
    await ready('refresh');
    await act(async () => obsolete.resolve(layout));
    expect(child.postMessage).toHaveBeenCalledTimes(2);
    expect(child.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({
      type: 'git-activate', attempt: 'refresh', settings: { panelOpen: true, activeTab: 'history' },
      binding: expect.objectContaining({ workspaceId: 'ws-a', tabId: 'tab' }),
    }), location.origin);
    await act(async () => { window.dispatchEvent(new Event('pagehide')); });
    await ready('late');
    expect(child.close).toHaveBeenCalledOnce();
    expect(mocks.request).toHaveBeenCalledTimes(3);
    expect(mocks.error).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState());
    useWorkspaceLayoutStore.setState(useWorkspaceLayoutStore.getInitialState());
    open.mockRestore();
    vi.unstubAllGlobals();
  }
});
