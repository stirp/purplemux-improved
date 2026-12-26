import { useEffect } from 'react';
import { create } from 'zustand';
import { toast } from 'sonner';
import { t } from '@/lib/i18n';
import isElectron from '@/hooks/use-is-electron';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import { extensionSnapshot, resolveChain, type TExtensionSnapshot } from '@/lib/plugins/extensions';
import { request } from '@/lib/plugins/rpc-client';

export const platform = isElectron ? 'electron' : 'web';
export interface IViewTarget { id: string; viewId: string; workspaceId: string; tabId?: string }
export const viewKey = ({ id, viewId, workspaceId, tabId }: IViewTarget) =>
  JSON.stringify([workspaceId, id, viewId, tabId]);
export type TViewAction = { command: string; sourceTabId?: string; hash?: string } | { close: true };
interface IStore {
  snapshot?: TExtensionSnapshot;
  selected?: IViewTarget;
  actions?: Record<string, TViewAction[]>;
  failed: boolean;
  refresh: () => Promise<void>;
}
const initial: IStore = { failed: false, refresh: async () => {}, selected: undefined, snapshot: undefined, actions: undefined };
export const useExtensions = create<IStore>(() => initial);
export const selectView = (selected?: IViewTarget) => useExtensions.setState({ selected });
export const dispatchView = (key: string, action: TViewAction) => {
  const { actions } = useExtensions.getState();
  const queue = actions?.[key] ?? [];
  if ('command' in action && (queue.length >= 8 || queue.some((item) => 'close' in item))) {
    toast.error(t('common', 'error'));
    return;
  }
  useExtensions.setState({ actions: { ...actions, [key]: 'close' in action ? [action] : [...queue, action] } });
  // A missing renderer (including a required terminal waiting for binding)
  // must never replay an old command on a later mount.
  window.setTimeout(() => {
    if (useExtensions.getState().actions?.[key]?.includes(action)) discardView(key);
  }, 32_000);
};
export const consumeView = (key: string, action?: TViewAction) => {
  const actions = { ...useExtensions.getState().actions };
  if (!actions[key]) return false;
  if (action && actions[key]?.[0] !== action) return false;
  if (action && actions[key].length > 1) actions[key] = actions[key].slice(1);
  else delete actions[key];
  useExtensions.setState({ actions });
  return true;
};
export const discardView = (key: string) => {
  const pending = useExtensions.getState().actions?.[key]?.[0];
  if (pending && consumeView(key)) toast.error('close' in pending ? t('terminal', 'tabDeleteError') : t('common', 'error'));
};

export const useExtensionSync = () => {
  const node = useActiveNodeIdStable();
  useEffect(() => {
    let pending: AbortController | undefined;
    const reset = () => {
      pending?.abort();
      Object.keys(useExtensions.getState().actions ?? {}).forEach(discardView);
      useExtensions.setState({ snapshot: undefined, selected: undefined, actions: undefined });
    };
    const load = async () => {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      try {
        const snapshot = extensionSnapshot.parse(await request('/api/plugins?format=2', node, controller.signal));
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
    let latest: Promise<void>;
    const refresh = async () => {
      latest = load();
      let current: Promise<void>;
      do {
        current = latest;
        await current;
      } while (current !== latest);
    };
    const visible = () => { if (!document.hidden) void refresh(); };
    const unsubscribe = useWorkspaceStore.subscribe((next, prev) => {
      if (next.activeWorkspaceId !== prev.activeWorkspaceId) {
        Object.keys(useExtensions.getState().actions ?? {}).forEach(discardView);
        selectView();
      }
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
