import { z } from 'zod';
import { panels } from '@/lib/plugins/panels';

const tabId = z.string().min(1).max(128);
export const metadata = {
  pluginId: panels.terminal.id,
  method: 'metadata.get',
  retryOnLimit: true,
  input: z.strictObject({ tabId }),
  output: z.strictObject({ cwd: z.string().min(1), lastCommand: z.string().nullable() }),
};

export const changes = {
  pluginId: panels.diff.id,
  method: 'changes.get',
  retryOnLimit: true,
  input: z.strictObject({ tabId, fetch: z.boolean() }),
  output: z.discriminatedUnion('isGitRepo', [
    z.strictObject({ isGitRepo: z.literal(false), hash: z.literal(''), diff: z.literal('') }),
    z.strictObject({
      isGitRepo: z.literal(true), hash: z.string().min(1), ahead: z.int().nonnegative(),
      behind: z.int().nonnegative(), fetched: z.boolean(),
    }),
  ]),
};

export interface IRpcMethod<I, O> {
  pluginId: string;
  method: string;
  retryOnLimit?: boolean;
  input: z.ZodType<I>;
  output: z.ZodType<O>;
}

export const rpcTimeoutMs = (id: string, method: string, payload: unknown) =>
  id === changes.pluginId && method === changes.method &&
  typeof payload === 'object' && payload !== null && 'fetch' in payload && payload.fetch === true
    ? 60_000 : 30_000;

export const requestSchema = z.strictObject({
  protocolVersion: z.literal(1),
  requestId: z.string().min(1).max(100),
  workspaceId: z.string().min(1).max(128),
  payload: z.json(),
});

const codes = {
  JOBS_ACTIVE: 409,
  TERMINALS_ACTIVE: 409, PLUGIN_DISABLED: 403, CONFLICT: 409, INCOMPATIBLE_API: 422, DEPENDENCY_MISSING: 409, RECOVERY_REQUIRED: 503,
  UNAUTHORIZED: 401, PERMISSION_DENIED: 403, NOT_FOUND: 404, INVALID_INPUT: 400,
  METHOD_NOT_ALLOWED: 405, STALE_NODE: 409, STALE_REVISION: 409, TOO_MANY_REQUESTS: 429,
  UNAVAILABLE: 503, INVALID_OUTPUT: 502, TIMEOUT: 504, CANCELLED: 499, PROVIDER_CAPABILITY_MISSING: 422,
} as const;

export class RpcError extends Error {
  readonly status: number;
  readonly retryable: boolean;

  constructor(readonly code: keyof typeof codes, detail?: string) {
    super(detail ? `${code} · ${detail}` : code);
    this.name = 'RpcError';
    this.status = codes[code];
    this.retryable = ['TOO_MANY_REQUESTS', 'UNAVAILABLE', 'TIMEOUT'].includes(code);
  }
}

export const rpcError = (value: unknown): RpcError => {
  if (value instanceof RpcError) return value;
  // The standalone server and Next API routes load separate copies of this class.
  if (value instanceof Error && value.name === 'RpcError' && 'code' in value && typeof value.code === 'string') {
    return rpcError(value.code);
  }
  if (value instanceof Error && value.name === 'TimeoutError') return new RpcError('TIMEOUT');
  if (value instanceof Error && value.name === 'AbortError') return new RpcError('CANCELLED');
  if (typeof value === 'string' && Object.hasOwn(codes, value)) return new RpcError(value as keyof typeof codes);
  return new RpcError('UNAVAILABLE');
};
