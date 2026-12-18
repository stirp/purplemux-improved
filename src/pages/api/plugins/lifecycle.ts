import { z } from 'zod';
import { api, retryActivation, retrySchema } from '@/lib/plugins/extension-gateway';
import { abortStop, confirmStop, impact, prepareStop, retryStop } from '@/lib/plugins/extension-stop';
import { stopSelection } from '@/lib/plugins/extensions';

const operation = z.strictObject({ operationId: z.uuid() });
const actions = z.discriminatedUnion('action', [
  retrySchema,
  stopSelection.extend({ action: z.literal('prepare') }),
  operation.extend({ action: z.literal('confirm'), cancelActive: z.boolean() }),
  operation.extend({ action: z.enum(['abort', 'retry', 'status']) }),
]);
export default api(['POST'], async (req) => {
  const input = actions.parse(req.body);
  switch (input.action) {
    case 'activate': return retryActivation(input);
    case 'prepare': return prepareStop(stopSelection.strip().parse(input));
    case 'confirm': return confirmStop(input.operationId, input.cancelActive);
    case 'abort': return abortStop(input.operationId);
    case 'retry': return retryStop(input.operationId);
    case 'status': return impact(input.operationId);
  }
});
