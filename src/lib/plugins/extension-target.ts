import { collectPanes, readLayoutFile, resolveLayoutFile } from '@/lib/layout-store';
import { panelDocks, type TExtensionView } from '@/lib/plugins/extensions';
import { RpcError } from '@/lib/plugins/rpc';

export const findExtensionTab = async (workspaceId: string, pluginId: string, viewId: string, tabId: string) => {
  const layout = await readLayoutFile(resolveLayoutFile(workspaceId));
  const pane = layout && collectPanes(layout.root).find((p) => p.tabs.some((tab) =>
    tab.id === tabId && tab.panelType === 'extension' && tab.extension?.pluginId === pluginId && tab.extension.viewId === viewId));
  if (!pane) throw new RpcError('NOT_FOUND');
  return pane.id;
};

export const verifyTarget = async (workspaceId: string, pluginId: string, view: TExtensionView, tabId?: string) => {
  if (tabId) {
    if (!view.placements.includes('tab.views')) throw new RpcError('PERMISSION_DENIED');
    await findExtensionTab(workspaceId, pluginId, view.id, tabId);
  } else {
    const canOpenWithoutTab = panelDocks(view).length > 0 ||
      view.placements.includes('sidebar.views') ||
      view.placements.includes('sidebar.primary');
    if (!canOpenWithoutTab) throw new RpcError('PERMISSION_DENIED');
  }
};
