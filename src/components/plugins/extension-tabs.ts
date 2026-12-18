import { layoutGeneration, useLayoutStore } from '@/hooks/use-layout';
import { consumeView, platform, selectView, useExtensions, viewKey, type IViewTarget } from '@/hooks/use-extensions';
import useRemoteNodeStore from '@/hooks/use-remote-node-store';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import { beginTabCreation, closePluginTab } from '@/lib/plugins/extension-tab-client';
import { RpcError, rpcError } from '@/lib/plugins/rpc';
import { collectAllTabs } from '@/lib/layout-tree';

export const matchingTabs = ({ workspaceId, id, viewId }: IViewTarget) => {
  const store = useLayoutStore.getState();
  if (!store.layout || store.workspaceId !== workspaceId) return [];
  return collectAllTabs(store.layout.root).filter((t) => t.panelType === 'extension' &&
    t.extension?.pluginId === id && t.extension.viewId === viewId);
};

export const openExtensionTab = async ({ workspaceId, id, viewId, tabId }: IViewTarget, node: string | null,
  mobile: boolean, expectedRevision: number, signal = new AbortController().signal) => {
  const store = useLayoutStore.getState();
  const paneId = store.layout?.activePaneId;
  if (!paneId || store.workspaceId !== workspaceId) throw Error('Missing pane');
  const generation = layoutGeneration();
  const current = () => {
    const remote = useRemoteNodeStore.getState();
    if (signal.aborted || layoutGeneration() !== generation || (remote.loaded && remote.activeNodeId !== node) ||
        useWorkspaceStore.getState().activeWorkspaceId !== workspaceId || useLayoutStore.getState().workspaceId !== workspaceId) {
      throw new RpcError('CANCELLED');
    }
  };
  current();
  const creation = tabId ? undefined : beginTabCreation({ workspaceId, pluginId: id, viewId, paneId,
    expectedRevision, mobile, platform }, node, signal);
  if (creation) {
    try {
      tabId = (await creation.create()).id;
    } catch (error) {
      // A lost response may still have committed. Reconcile by receipt, never by title.
      if (!rpcError(error).retryable) throw error;
    }
  }
  current();
  try {
    await store.fetchLayout(workspaceId, true, { node, signal });
  } catch {
    current();
    // A concurrent layout broadcast may have superseded our read.
    try { await store.fetchLayout(workspaceId, true, { node, signal }); }
    catch { current(); throw new RpcError('UNAVAILABLE'); }
  }
  current();
  const tabs = matchingTabs({ workspaceId, id, viewId });
  const target = tabs.find((tab) => tabId ? tab.id === tabId : tab.extension?.requestId === creation?.requestId);
  if (tabId || target) creation?.finish();
  if (!target || !store.focusTab(target.id)) throw new RpcError('NOT_FOUND');
  selectView();
  return target.id;
};

export const closeExtensionView = async (target: IViewTarget, node: string | null) => {
  const { workspaceId, id, viewId, tabId } = target;
  if (tabId) {
    await closePluginTab({ workspaceId, pluginId: id, viewId, tabId }, node);
    consumeView(viewKey(target));
    const store = useLayoutStore.getState();
    if (store.workspaceId === workspaceId) await store.fetchLayout();
  } else {
    consumeView(viewKey(target));
    const current = useExtensions.getState().selected;
    if (current?.id === id && current.workspaceId === workspaceId && current.viewId === viewId) selectView();
  }
};
