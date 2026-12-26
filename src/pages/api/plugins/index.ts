import { api } from '@/lib/plugins/extension-gateway';
import { legacySnapshot, pluginHost } from '@/lib/plugins/plugin-host';
import { applyChange, changeSchema } from '@/lib/plugins/extension-management';
import { readPackage } from '@/lib/plugins/extension-package';
import { extensionRuntime } from '@/lib/plugins/extension-runtime';
import { isEnabled } from '@/lib/plugins/extensions';
import { RpcError } from '@/lib/plugins/rpc';
import { withExtensions, updateExtensions } from '@/lib/workspace-store';

export default api(['GET', 'PATCH'], async (req) => {
  if (req.method === 'GET') return withExtensions((state) => {
    const snapshot = extensionRuntime.snapshot(state);
    return req.query?.format === '2' ? { ...snapshot, host: pluginHost } : legacySnapshot(snapshot);
  });
  const request = changeSchema.parse(req.body);
  const { action } = request.change;
  if (action === 'install' || action === 'update' || action === 'disable') throw new RpcError('INVALID_INPUT');
  if (action === 'rollback' || action === 'enable') {
    const item = await withExtensions((state) => state.plugins[request.id ?? '']);
    const release = action === 'rollback' ? item?.previous : item?.release;
    if (!release) throw new RpcError('NOT_FOUND');
    await readPackage(release);
  }
  return updateExtensions((state, workspaces) => {
    const item = state.plugins[request.id ?? ''];
    if (item && request.change.action === 'inherit' && request.change.scope &&
      !item.enabled && isEnabled(item, request.change.scope)) throw new RpcError('CONFLICT');
    return applyChange(state, request, workspaces.map((w) => w.id));
  });
});
