import { api, grantToken } from '@/lib/plugins/extension-gateway';
import { extensionRuntime } from '@/lib/plugins/extension-runtime';
import { extensionId } from '@/lib/plugins/extensions';
import { resolveHostChain } from '@/lib/plugins/plugin-host';
import { readPackage } from '@/lib/plugins/extension-package';
import { RpcError } from '@/lib/plugins/rpc';
import { withExtensions } from '@/lib/workspace-store';

export const config = { api: { responseLimit: '9mb' } };
export default api(['GET'], async (req, res) => {
  res.setHeader('Content-Disposition', 'attachment');
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; frame-ancestors 'none'");
  const id = extensionId.parse(req.query.id);
  const token = grantToken(req);
  const { binding, workspaceId } = extensionRuntime.verify(id, token);
  extensionRuntime.admit(id, workspaceId);
  const release = await withExtensions((state) => {
    resolveHostChain(state, id, workspaceId);
    return state.plugins[id].release;
  });
  if (binding.contentRevision !== req.query.revision || binding.contentRevision !== release.hash) throw new RpcError('STALE_REVISION');
  const { webview } = await readPackage(release);
  extensionRuntime.verify(id, token);
  return { webview, settings: release.settings, hash: release.hash };
});
