import { z } from 'zod';
import { addTabToPane, collectAllTabs, readLayoutFile, removeTabFromPane, resolveLayoutFile, splitPaneInLayout } from '@/lib/layout-store';
import { api } from '@/lib/plugins/extension-gateway';
import { extensionRuntime } from '@/lib/plugins/extension-runtime';
import { findExtensionTab } from '@/lib/plugins/extension-target';
import { extensionId } from '@/lib/plugins/extensions';
import { resolveHostChain } from '@/lib/plugins/plugin-host';
import { extensionTabId } from '@/lib/plugins/terminal-contract';
import { listResources, withTerminalLock } from '@/lib/plugins/terminal-resources';
import { RpcError } from '@/lib/plugins/rpc';
import { withExtensions } from '@/lib/workspace-store';

const target = { workspaceId: z.string().min(1).max(128), pluginId: extensionId, viewId: z.string().min(1).max(48) };
const action = z.discriminatedUnion('action', [
  z.strictObject({ ...target, action: z.literal('create'), paneId: z.string().min(1).max(128),
    requestId: z.string().regex(/^[\w-]{16,64}$/).optional(),
    orientation: z.enum(['horizontal', 'vertical']).optional(),
    expectedRevision: z.int(), platform: z.enum(['web', 'electron']), mobile: z.boolean() }),
  z.strictObject({ ...target, action: z.literal('close'), tabId: extensionTabId }),
]);

export default api(['POST'], async (req, res) => withTerminalLock(async () => {
  const input = action.parse(req.body);
  const { workspaceId, pluginId, viewId } = input;
  const state = await withExtensions((state, workspaces) => {
    if (!workspaces.some((ws) => ws.id === workspaceId)) throw new RpcError('NOT_FOUND');
    return extensionRuntime.snapshot(state);
  });
  if (res.destroyed) return;
  if (input.action === 'create') {
    if (input.expectedRevision !== state.revision) throw new RpcError('STALE_REVISION');
    const chain = resolveHostChain(state, pluginId, workspaceId, input.platform);
    for (const id of chain.keys()) extensionRuntime.admit(id, workspaceId);
    const view = state.plugins[pluginId].release.manifest.contributes.views.find((v) => v.id === viewId);
    if (!view?.placements.includes('tab.views') || (input.mobile && view.mobile === 'hidden')) throw new RpcError('PERMISSION_DENIED');
    const { requestId } = input;
    if (requestId) {
      // All plugin tab creates and closes share the terminal lock. The layout
      // persists the receipt atomically with the tab, including across moves.
      const layout = await readLayoutFile(resolveLayoutFile(workspaceId));
      const prior = layout && collectAllTabs(layout.root).find((tab) => tab.extension?.requestId === requestId);
      if (prior) {
        if (prior.panelType !== 'extension' || prior.extension?.pluginId !== pluginId ||
            prior.extension.viewId !== viewId) throw new RpcError('CONFLICT');
        return input.orientation ? layout : prior;
      }
    }
    const extension = { pluginId, viewId, requestId };
    const result = input.orientation
      ? await splitPaneInLayout(workspaceId, input.paneId, input.orientation, undefined, 'extension', { extension, name: view.title })
      : await addTabToPane(workspaceId, input.paneId, view.title, undefined, 'extension', { extension });
    if (!result) throw new RpcError('NOT_FOUND');
    return result;
  }
  const { tabId } = input;
  const paneId = await findExtensionTab(workspaceId, pluginId, viewId, tabId);
  const result = await removeTabFromPane(workspaceId, paneId, tabId, {
    extensionOnly: true,
    beforeClose: async () => {
      const { resources } = await listResources(state, workspaceId);
      if (resources.some((r) => r.bindings.some((b) => b.tabId === tabId))) throw new RpcError('TERMINALS_ACTIVE');
      if (res.destroyed) throw new RpcError('CANCELLED');
    },
    afterClose: async () => {},
  });
  if (result !== true) throw new RpcError('CONFLICT');
  extensionRuntime.revokeTab(workspaceId, tabId);
  return { ok: true };
}));
