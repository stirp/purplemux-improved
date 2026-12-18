import { z } from 'zod';
import { api } from '@/lib/plugins/extension-gateway';
import { extensionRuntime } from '@/lib/plugins/extension-runtime';

export default api(['GET', 'POST'], async (req) => {
  if (req.method === 'GET') return extensionRuntime.jobs.list();
  const { jobId } = z.strictObject({ action: z.literal('cancel'), jobId: z.uuid() }).parse(req.body);
  return extensionRuntime.jobs.cancel(jobId);
});
