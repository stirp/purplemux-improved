import { useLayoutEffect, useRef } from 'react';
import useSWR from 'swr';
import { request } from '@/lib/plugins/rpc-client';
import { RpcError } from '@/lib/plugins/rpc';

const readers = new Map<string, { controller: AbortController; count: number }>();

export const usePluginList = <T>(url: string, node: string | null, refreshInterval: number) => {
  const key = JSON.stringify([url, node]);
  const actions = useRef<{ key: string; signal: AbortSignal } | null>(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    actions.current = { key, signal: controller.signal };
    const shared = readers.get(key) ?? { controller: new AbortController(), count: 0 };
    shared.count++;
    readers.set(key, shared);
    return () => {
      controller.abort();
      shared.count--;
      if (!shared.count) queueMicrotask(() => {
        if (shared.count || readers.get(key) !== shared) return;
        readers.delete(key);
        shared.controller.abort();
      });
    };
  }, [key]);
  const { data, error, mutate } = useSWR<T>([url, node], () => {
    const shared = readers.get(key);
    if (!shared) throw new RpcError('CANCELLED');
    return request(url, node, shared.controller.signal);
  }, { refreshInterval, shouldRetryOnError: false });
  const actionSignal = () => {
    if (actions.current?.key !== key || actions.current.signal.aborted) throw new RpcError('CANCELLED');
    return actions.current.signal;
  };
  return { data, error: error?.code === 'CANCELLED' ? undefined : error, mutate, actionSignal };
};
