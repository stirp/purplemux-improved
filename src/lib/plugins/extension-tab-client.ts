import { nanoid } from 'nanoid';
import { request } from '@/lib/plugins/rpc-client';
import { rpcError } from '@/lib/plugins/rpc';

interface ITarget {
  workspaceId: string;
  pluginId: string;
  viewId: string;
}
interface ICreate extends ITarget {
  paneId: string;
  orientation?: 'horizontal' | 'vertical';
  expectedRevision: number;
  platform: 'web' | 'electron';
  mobile: boolean;
}

// Keep the same receipt until the caller verifies the resulting layout.
const pending = new Map<string, string>();
export const beginTabCreation = (input: ICreate, node: string | null, signal: AbortSignal) => {
  const { workspaceId, paneId, pluginId, viewId, orientation } = input;
  const key = JSON.stringify([node, workspaceId, paneId, pluginId, viewId, orientation]);
  const requestId = pending.get(key) ?? nanoid();
  pending.set(key, requestId);
  const finish = () => {
    if (pending.get(key) === requestId) pending.delete(key);
  };
  const create = async () => {
    const body = JSON.stringify({ action: 'create', ...input, requestId });
    try {
      return await request('/api/plugins/tabs', node, signal, { method: 'POST', body });
    } catch (error) {
      if (!rpcError(error).retryable && !signal.aborted) finish();
      throw error;
    }
  };
  return { create, requestId, finish };
};

export const closePluginTab = (target: ITarget & { tabId: string }, node: string | null) =>
  request('/api/plugins/tabs', node, new AbortController().signal, {
    method: 'POST', body: JSON.stringify({ action: 'close', ...target }),
  });
