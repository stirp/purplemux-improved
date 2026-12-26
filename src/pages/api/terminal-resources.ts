import { z } from 'zod';
import { api, grantToken } from '@/lib/plugins/extension-gateway';
import { extensionRuntime } from '@/lib/plugins/extension-runtime';
import { extensionId } from '@/lib/plugins/extensions';
import { resolveHostChain } from '@/lib/plugins/plugin-host';
import { terminalAction } from '@/lib/plugins/terminal-contract';
import { changeResource, listResources, resourceForView, resourceIO, withTerminalLock } from '@/lib/plugins/terminal-resources';
import { RpcError } from '@/lib/plugins/rpc';
import { withExtensions } from '@/lib/workspace-store';

const workspace = z.string().min(1).max(128);
const mutation = z.strictObject({ workspaceId: workspace, revision: z.int(), extensionRevision: z.int(), change: terminalAction });
const io = z.strictObject({ pluginId: extensionId, action: z.enum(['read', 'send', 'requestClose', 'requestTerminate']), input: z.string().max(16384).optional() });

export default api(['GET', 'POST'], async (req, res) => withTerminalLock(async () => {
  if (res.destroyed) return;
  if (req.method === 'POST' && req.headers['x-pmux-plugin-grant']) {
    const { pluginId, action, input } = io.parse(req.body);
    const token = grantToken(req);
    const grant = extensionRuntime.verify(pluginId, token);
    const { workspaceId, viewId, bindingId } = grant;
    extensionRuntime.admit(pluginId, workspaceId);
    if (!bindingId || !viewId) throw new RpcError('PERMISSION_DENIED');
    const binding = await resourceForView(workspaceId, pluginId, viewId, grant.tabId);
    if (!binding || binding.bindingId !== bindingId) throw new RpcError('PERMISSION_DENIED');
    await withExtensions((state) => {
      resolveHostChain(state, pluginId, workspaceId);
      if (action === 'requestClose') return;
      const permission = action === 'requestTerminate' ? 'terminal.terminate' : `terminal.${action}` as const;
      if (!state.plugins[pluginId].release.manifest.permissions.includes(permission)) throw new RpcError('PERMISSION_DENIED');
    });
    extensionRuntime.verify(pluginId, token);
    if (action === 'requestTerminate' || action === 'requestClose') return { ok: true };
    if (action === 'send' && !input) throw new RpcError('INVALID_INPUT');
    const value = await resourceIO(workspaceId, binding.resourceId, action === 'send' ? input : undefined);
    extensionRuntime.verify(pluginId, token);
    return { value };
  }
  const update = req.method === 'POST' ? mutation.parse(req.body) : undefined;
  const workspaceId = update?.workspaceId ?? workspace.parse(req.query.workspaceId);
  const { state, cwd } = await withExtensions((state, workspaces) => {
    const ws = workspaces.find((w) => w.id === workspaceId);
    if (!ws) throw new RpcError('NOT_FOUND');
    return { state, cwd: ws.directories[0] };
  });
  if (res.destroyed) return;
  if (update) {
    if (state.revision !== update.extensionRevision) throw new RpcError('STALE_REVISION');
    await changeResource(state, workspaceId, cwd, update.revision, update.change, () => res.destroyed);
    if (res.destroyed) return;
  } else if (req.query.resourceId) {
    return { output: await resourceIO(workspaceId, z.uuid().parse(req.query.resourceId)) };
  }
  return listResources(state, workspaceId);
}));
