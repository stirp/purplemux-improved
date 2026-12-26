import { api } from '@/lib/plugins/extension-gateway';
import { updateRequest } from '@/lib/plugins/update-contract';
import { manageUpdates } from '@/lib/plugins/update-service';

export default api(['POST'], async (req, res) => {
  const controller = new AbortController();
  const close = () => controller.abort();
  res.once('close', close);
  try {
    return await manageUpdates(updateRequest.parse(req.body), controller.signal);
  } finally {
    res.off('close', close);
  }
});
