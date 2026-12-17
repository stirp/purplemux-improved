import { useEffect } from 'react';
import { create } from 'zustand';
import isElectron from '@/hooks/use-is-electron';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import { extensionSnapshot, resolveChain, type TExtensionSnapshot } from '@/lib/plugins/extensions';
import { request } from '@/lib/plugins/rpc-client';

export const platform = isElectron ? 'electron' : 'web';
interface ISelected { id: string; viewId: string; workspaceId: string; queue?: string[] }
interface IStore {
  snapshot?: TExtensionSnapshot;
  selected?: ISelected;
  failed: boolean;
  refresh: () => Promise<void>;
}
const initial: IStore = { failed: false, refresh: async () => {}, selected: undefined, snapshot: undefined };
export const useExtensions = create<IStore>(() => initial);
export const selectView = (selected?: ISelected) => useExtensions.setState({ selected });

export const useExtensionSync = () => {
  const node = useActiveNodeIdStable();
  useEffect(() => {
    let pending: AbortController | undefined;
    const reset = () => {
      pending?.abort();
      useExtensions.setState({ snapshot: undefined, selected: undefined });
    };
    const refresh = async () => {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      try {
        const snapshot = extensionSnapshot.parse(await request('/api/plugins', node, controller.signal));
        if (controller.signal.aborted) return;
        const { selected } = useExtensions.getState();
        if (selected) {
          try { resolveChain(snapshot, selected.id, selected.workspaceId, platform); } catch { selectView(); }
        }
        useExtensions.setState({ snapshot, failed: false });
      } catch {
        if (!controller.signal.aborted) useExtensions.setState({ snapshot: undefined, failed: true, selected: undefined });
      }
    };
    const visible = () => { if (!document.hidden) void refresh(); };
    const unsubscribe = useWorkspaceStore.subscribe((next, prev) => {
      if (next.activeWorkspaceId !== prev.activeWorkspaceId) selectView();
    });
    useExtensions.setState({ ...initial, refresh });
    void refresh();
    window.addEventListener('purplemux-extensions', refresh);
    window.addEventListener('purplemux-sync-connected', refresh);
    window.addEventListener('purplemux-sync-disconnected', reset);
    document.addEventListener('visibilitychange', visible);
    return () => {
      unsubscribe();
      pending?.abort();
      useExtensions.setState(initial);
      window.removeEventListener('purplemux-extensions', refresh);
      window.removeEventListener('purplemux-sync-connected', refresh);
      window.removeEventListener('purplemux-sync-disconnected', reset);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [node]);
};
