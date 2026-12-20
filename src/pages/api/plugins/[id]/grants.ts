import { z } from 'zod';
import { api, grantToken, openView } from '@/lib/plugins/extension-gateway';
import { extensionRuntime } from '@/lib/plugins/extension-runtime';
import { extensionId } from '@/lib/plugins/extensions';
import { RpcError } from '@/lib/plugins/rpc';
import { collectAllTabs, readLayoutFile, resolveLayoutFile } from '@/lib/layout-store';

export default api(['POST'], async (req) => {
  const id = extensionId.parse(req.query.id);
  if (!req.body?.action) return openView({ ...req.body, id });
  const token = grantToken(req);
  const action = z.enum(['release', 'renew', 'cancel', 'command', 'complete']).parse(req.body.action);
  if (action === 'release') {
    extensionRuntime.release(token, id);
    return { ok: true };
  }
  const grant = extensionRuntime.verify(id, token);
  if (action === 'command' || action === 'complete') {
    const key = z.string().min(1).max(100).parse(req.body.requestId);
    if (action === 'complete') grant.commands.delete(key);
    else {
      if (req.body.sourceTabId !== undefined) {
        const source = z.string().min(1).max(128).parse(req.body.sourceTabId);
        const layout = await readLayoutFile(resolveLayoutFile(grant.workspaceId));
        if (!layout || !collectAllTabs(layout.root).some((tab) => tab.id === source)) throw new RpcError('NOT_FOUND');
        extensionRuntime.verify(id, token);
      }
      extensionRuntime.admit(id, grant.workspaceId);
      if (grant.commands.size) throw new RpcError('CONFLICT');
      grant.commands.add(key);
    }
  }
  if (action === 'renew') grant.expires = Date.now() + 120_000;
  if (action === 'cancel') grant.calls.get(z.string().parse(req.body.requestId))?.abort();
  return { ok: true };
});
