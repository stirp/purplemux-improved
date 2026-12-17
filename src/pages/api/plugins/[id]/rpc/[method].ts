import type { NextApiRequest, NextApiResponse } from 'next';
import { requestSchema, RpcError, rpcError, rpcTimeoutMs } from '@/lib/plugins/rpc';
import { getPluginHost } from '@/lib/plugins/rpc-server';
import { verifyRequestAuth } from '@/lib/request-auth';
import { getWorkspaceById } from '@/lib/workspace-store';

export const config = { api: { bodyParser: { sizeLimit: '1mb' } } };

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  res.setHeader('Cache-Control', 'no-store');
  const disconnected = new AbortController();
  const abort = () => disconnected.abort();
  res.once('close', abort);
  try {
    if (!await verifyRequestAuth(req)) throw new RpcError('UNAUTHORIZED');
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      throw new RpcError('METHOD_NOT_ALLOWED');
    }
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin') throw new RpcError('PERMISSION_DENIED');
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      throw new RpcError('INVALID_INPUT');
    }
    const { id, method } = req.query;
    if (req.headers['x-pmux-plugin-grant'] && typeof id === 'string' && typeof method === 'string') {
      const { callExtension } = await import('@/lib/plugins/extension-gateway');
      const data = await callExtension(req, id, method, disconnected.signal);
      return res.json({ ok: true, data });
    }
    const request = requestSchema.safeParse(req.body);
    if (!request.success || typeof id !== 'string' || typeof method !== 'string') throw new RpcError('INVALID_INPUT');
    const { workspaceId, requestId, payload } = request.data;
    const host = getPluginHost();
    if (!host) throw new RpcError('UNAVAILABLE');
    if (!host.has(id, method) || !await getWorkspaceById(workspaceId)) throw new RpcError('NOT_FOUND');
    const signal = AbortSignal.any([disconnected.signal, AbortSignal.timeout(rpcTimeoutMs(id, method, payload))]);
    const data = await host.call(id, method, payload, { workspaceId, requestId, signal });
    const body = JSON.stringify({ ok: true, data });
    if (Buffer.byteLength(body) > 1024 * 1024) throw new RpcError('INVALID_OUTPUT');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(200).send(body);
  } catch (cause) {
    if (res.destroyed || res.writableEnded) return;
    const { status, code, message, retryable } = rpcError(cause);
    res.status(status).json({ ok: false, error: { code, message, retryable } });
  } finally {
    res.off('close', abort);
  }
};

export default handler;
