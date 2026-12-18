import { PluginHost, type IBuiltinPlugin } from '@/lib/plugins/host';
import { RpcError, type IRpcMethod } from '@/lib/plugins/rpc';
import { withSignal } from '@/lib/plugins/scope';

interface ICallContext {
  workspaceId: string;
  processGeneration: number;
  workspaceGeneration: number;
  requestId: string;
  signal: AbortSignal;
}

type THandler = (input: unknown, context: ICallContext) => Promise<unknown>;
export type TRpcPlugin = IBuiltinPlugin<THandler>;

export const bindRpc = <I, O>(
  contract: IRpcMethod<I, O>,
  handle: (input: I, context: ICallContext) => Promise<O>,
): THandler => async (payload, context) => {
  const input = contract.input.safeParse(payload);
  if (!input.success) throw new RpcError('INVALID_INPUT');
  const output = contract.output.safeParse(await handle(input.data, context));
  if (!output.success) throw new RpcError('INVALID_OUTPUT');
  return output.data;
};

export class RpcHost extends PluginHost<THandler> {
  private readonly inflight = new Map<string, number>();

  call = async (
    id: string, method: string, payload: unknown,
    { workspaceId, requestId, signal }: Pick<ICallContext, 'workspaceId' | 'requestId' | 'signal'>,
  ) => {
    const key = `${id}:${workspaceId}`;
    if (!this.has(id, method)) throw new RpcError('NOT_FOUND');
    const count = this.inflight.get(key) ?? 0;
    if (count >= 8) throw new RpcError('TOO_MANY_REQUESTS');
    this.inflight.set(key, count + 1);
    try {
      const active = await withSignal(signal, () => this.resolve(id, workspaceId, method));
      const combined = AbortSignal.any([signal, active.signal]);
      return await withSignal(combined, () => active.handler(payload, {
        workspaceId, requestId, signal: combined,
        processGeneration: active.processGeneration, workspaceGeneration: active.workspaceGeneration,
      }));
    } finally {
      const remaining = this.inflight.get(key)! - 1;
      if (remaining) this.inflight.set(key, remaining);
      else this.inflight.delete(key);
    }
  };
}

const g = globalThis as unknown as { __ptPluginManager?: RpcHost };
export const startPlugins = (plugins: TRpcPlugin[]) => g.__ptPluginManager ??= new RpcHost(plugins);
export const getPluginHost = () => g.__ptPluginManager;
export const stopPlugins = async () => {
  const host = getPluginHost();
  await host?.stop();
  if (g.__ptPluginManager === host) delete g.__ptPluginManager;
};
