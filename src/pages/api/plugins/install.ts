import { z } from 'zod';
import { api } from '@/lib/plugins/extension-gateway';
import { applyChange, changeSchema } from '@/lib/plugins/extension-management';
import { checkBackend, inspectPackage, publishPackage } from '@/lib/plugins/extension-package';
import { legacyRelease } from '@/lib/plugins/plugin-host';
import { RpcError } from '@/lib/plugins/rpc';
import { withTerminalLock } from '@/lib/plugins/terminal-resources';
import { withExtensions } from '@/lib/workspace-store';

export const config = { api: { bodyParser: { sizeLimit: '17mb' } } };
const preview = z.strictObject({ source: z.string(), text: z.string() });
export default api(['POST'], async (req) => {
  const input = preview.safeParse(req.body);
  if (input.success) {
    const { release, server } = inspectPackage(input.data.text, input.data.source);
    await checkBackend(server);
    if (req.query?.format === '2') return release;
    const compatible = legacyRelease(release);
    if (!compatible) throw new RpcError('INCOMPATIBLE_API');
    return compatible;
  }
  const request = changeSchema.parse(req.body);
  const { change } = request;
  if (change.action !== 'install' && change.action !== 'update') throw new RpcError('INVALID_INPUT');
  const { release, server } = inspectPackage(change.text, change.source);
  await checkBackend(server);
  await withExtensions((state) => { applyChange(structuredClone(state), request, [], release); });
  return withTerminalLock(() => publishPackage(release, change.text, () =>
    withExtensions((state) => applyChange(state, request, [], release))));
});
