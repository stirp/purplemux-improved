import { z } from 'zod';
import { api } from '@/lib/plugins/extension-gateway';
import { applyChange, changeSchema } from '@/lib/plugins/extension-management';
import { checkBackend, inspectPackage, publishPackage } from '@/lib/plugins/extension-package';
import { RpcError } from '@/lib/plugins/rpc';
import { withExtensions, updateExtensions } from '@/lib/workspace-store';

export const config = { api: { bodyParser: { sizeLimit: '17mb' } } };
const preview = z.strictObject({ source: z.string(), text: z.string() });
export default api(['POST'], async (req) => {
  const input = preview.safeParse(req.body);
  if (input.success) {
    const { release, server } = inspectPackage(input.data.text, input.data.source);
    await checkBackend(server);
    return release;
  }
  const request = changeSchema.parse(req.body);
  const { change } = request;
  if (change.action !== 'install' && change.action !== 'update') throw new RpcError('INVALID_INPUT');
  const { release, server } = inspectPackage(change.text, change.source);
  await checkBackend(server);
  await withExtensions((state) => { applyChange(structuredClone(state), request, [], release); });
  await publishPackage(release, change.text);
  return updateExtensions((state) => applyChange(state, request, [], release));
});
