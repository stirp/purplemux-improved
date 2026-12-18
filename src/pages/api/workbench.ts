import type { NextApiRequest, NextApiResponse } from 'next';
import { verifyRequestAuth } from '@/lib/request-auth';
import { verifyCliToken } from '@/lib/cli-token';
import { isProcessActionRequestAllowed } from '@/lib/process-action-request';
import { RpcError, rpcError } from '@/lib/plugins/rpc';
import { updateSchema } from '@/lib/plugins/workbench';
import { getWorkbench, updateWorkbench } from '@/lib/workspace-store';

export const config = { api: { bodyParser: { sizeLimit: '16kb' } } };

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!await verifyRequestAuth(req)) throw new RpcError('UNAUTHORIZED');
    if (req.method === 'GET') return res.json(await getWorkbench());
    if (req.method !== 'PATCH') {
      res.setHeader('Allow', 'GET, PATCH');
      throw new RpcError('METHOD_NOT_ALLOWED');
    }
    const site = req.headers['sec-fetch-site'];
    if ((site && site !== 'same-origin') || (!verifyCliToken(req) && !isProcessActionRequestAllowed(req.headers))) {
      throw new RpcError('PERMISSION_DENIED');
    }
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      throw new RpcError('INVALID_INPUT');
    }
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) throw new RpcError('INVALID_INPUT');
    return res.json(await updateWorkbench(parsed.data));
  } catch (cause) {
    const { status, code, message, retryable } = rpcError(cause);
    return res.status(status).json({ ok: false, error: { code, message, retryable } });
  }
};

export default handler;
