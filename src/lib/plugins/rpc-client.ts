import { nanoid } from 'nanoid';
import { z } from 'zod';
import { withBase } from '@/lib/base-path';
import { changes, metadata, RpcError, rpcError, rpcTimeoutMs, type IRpcMethod } from '@/lib/plugins/rpc';

let nextLoginAt = 0;

const waitForRetry = (delay: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  signal.throwIfAborted();
  const abort = () => {
    clearTimeout(timer);
    reject(signal.reason);
  };
  const timer = setTimeout(() => {
    signal.removeEventListener('abort', abort);
    resolve();
  }, delay);
  signal.addEventListener('abort', abort, { once: true });
});

interface IRequestOptions {
  grant?: string;
  body?: string;
  method?: 'GET' | 'POST' | 'PATCH';
  timeoutMs?: number;
  retryOnLimit?: boolean;
}

export const request = async (
  path: string, nodeId: string | null, signal: AbortSignal,
  { body, grant, method = 'GET', timeoutMs = 30_000, retryOnLimit = false }: IRequestOptions = {},
) => {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = AbortSignal.any([signal, timeout]);
  try {
    const send = () => fetch(withBase(path), {
      method,
      headers: { ...(grant && { 'x-pmux-plugin-grant': grant }), 'x-pmux-expected-node': nodeId ?? 'local', ...(body && { 'Content-Type': 'application/json' }) },
      credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store', signal: combined, body,
    });
    let response = await send();
    let delay = 100;
    while (retryOnLimit && response.status === 429) {
      await response.body?.cancel();
      await waitForRetry(delay * (0.5 + Math.random()), combined);
      combined.throwIfAborted();
      delay = Math.min(delay * 2, 2000);
      response = await send();
    }
    combined.throwIfAborted();
    if (response.status === 401) {
      if (Date.now() >= nextLoginAt) {
        nextLoginAt = Date.now() + 3000;
        window.location.assign(withBase('/login'));
      }
      throw new RpcError('UNAUTHORIZED');
    }
    const result = await response.json();
    combined.throwIfAborted();
    if (!response.ok) {
      const error = rpcError(result?.error?.code);
      const message = result?.error?.message;
      if (error.code === 'INCOMPATIBLE_API' && typeof message === 'string' && message.startsWith(`${error.code} · `)) {
        error.message = message.slice(0, 200);
      }
      throw error;
    }
    return result;
  } catch (error) {
    throw rpcError(timeout.aborted ? 'TIMEOUT' : signal.aborted ? 'CANCELLED' : error);
  }
};

export const createRpcClient = (pluginId: string, workspaceId: string, nodeId: string | null) => ({
  call: async <I, O>(contract: IRpcMethod<I, O>, payload: I, signal: AbortSignal): Promise<O> => {
    if (contract.pluginId !== pluginId) throw new RpcError('PERMISSION_DENIED');
    const input = contract.input.safeParse(payload);
    if (!input.success) throw new RpcError('INVALID_INPUT');
    const path = `/api/plugins/${encodeURIComponent(pluginId)}/rpc/${encodeURIComponent(contract.method)}`;
    const body = JSON.stringify({ protocolVersion: 1, requestId: nanoid(), workspaceId, payload: input.data });
    const result = await request(path, nodeId, signal, {
      method: 'POST', body, timeoutMs: rpcTimeoutMs(pluginId, contract.method, input.data),
      retryOnLimit: contract.retryOnLimit,
    });
    if (result?.ok !== true) throw rpcError(result?.error?.code);
    const output = contract.output.safeParse(result.data);
    if (!output.success) throw new RpcError('INVALID_OUTPUT');
    return output.data;
  },
});

export const readTerminalMetadata = async (
  workspaceId: string, nodeId: string | null, tabId: string, sessionName: string, signal: AbortSignal,
) => {
  // Existing remote nodes may predate the plugin API.
  if (nodeId) {
    const data = await request(`/api/layout/cwd?session=${encodeURIComponent(sessionName)}`, nodeId, signal,
      { retryOnLimit: true });
    const output = metadata.output.safeParse(data);
    if (!output.success) throw new RpcError('INVALID_OUTPUT');
    return output.data;
  }
  return createRpcClient(metadata.pluginId, workspaceId, nodeId).call(metadata, { tabId }, signal);
};

const patchSchema = z.object({
  isGitRepo: z.boolean(), diff: z.string(), hash: z.string(),
  ahead: z.number().optional(), behind: z.number().optional(), fetched: z.boolean().optional(),
  branch: z.string().optional(), upstream: z.string().nullish(), isDetached: z.boolean().optional(),
  stash: z.number().optional(), repoRoot: z.string().optional(),
  headCommit: z.object({
    hash: z.string(), shortHash: z.string(), subject: z.string(), author: z.string(), timestamp: z.number(),
  }).nullish(),
});

export const createGitClient = (workspaceId: string, nodeId: string | null, tabId: string, sessionName: string) => {
  const rpc = createRpcClient(changes.pluginId, workspaceId, nodeId);
  const session = encodeURIComponent(sessionName);
  const diffPath = `/api/layout/diff?session=${session}`;
  return {
    changes: async (remoteFetch: boolean, signal: AbortSignal) => {
      if (!nodeId) return rpc.call(changes, { tabId, fetch: remoteFetch }, signal);
      const path = `${diffPath}&hashOnly=true${remoteFetch ? '&fetch=true' : ''}`;
      const output = changes.output.safeParse(await request(path, nodeId, signal, {
        timeoutMs: rpcTimeoutMs(changes.pluginId, changes.method, { fetch: remoteFetch }), retryOnLimit: true,
      }));
      if (!output.success) throw new RpcError('INVALID_OUTPUT');
      return output.data;
    },
    // Full patches can exceed the RPC limit. Sync has multiple sequential Git steps.
    diff: async (remoteFetch: boolean, signal: AbortSignal) => {
      const path = `${diffPath}${remoteFetch ? '&fetch=true' : ''}`;
      const output = patchSchema.safeParse(await request(path, nodeId, signal, { timeoutMs: 120_000 }));
      if (!output.success) throw new RpcError('INVALID_OUTPUT');
      return output.data;
    },
    sync: (signal: AbortSignal) =>
      request(`/api/git/sync?session=${session}`, nodeId, signal, { method: 'POST', timeoutMs: 240_000 }),
  };
};
