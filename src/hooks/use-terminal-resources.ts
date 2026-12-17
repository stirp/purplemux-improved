import { useEffect } from 'react';
import { usePluginList } from '@/hooks/use-plugin-list';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import { request } from '@/lib/plugins/rpc-client';
import type { ITerminalSnapshot, TTerminalAction } from '@/lib/plugins/terminal-contract';

export const useTerminalResources = (workspaceId: string, extensionRevision?: number) => {
  const node = useActiveNodeIdStable();
  const url = `/api/terminal-resources?workspaceId=${encodeURIComponent(workspaceId)}`;
  const { data, error, mutate, actionSignal } = usePluginList<ITerminalSnapshot>(url, node, 5000);
  useEffect(() => {
    const refresh = () => { void mutate().catch(() => {}); };
    window.addEventListener('purplemux-terminals', refresh);
    window.addEventListener('purplemux-sync-connected', refresh);
    if (extensionRevision !== undefined && data?.extensionRevision !== undefined && data.extensionRevision !== extensionRevision) refresh();
    return () => {
      window.removeEventListener('purplemux-terminals', refresh);
      window.removeEventListener('purplemux-sync-connected', refresh);
    };
  }, [mutate, extensionRevision, data?.extensionRevision]);
  const change = async (change: TTerminalAction, snapshot: ITerminalSnapshot, extensionRevision = snapshot.extensionRevision) => {
    const body = JSON.stringify({ change, workspaceId, revision: snapshot.revision, extensionRevision });
    const signal = actionSignal();
    const pending = request('/api/terminal-resources', node, signal, { method: 'POST', body });
    await mutate(pending, { revalidate: () => !signal.aborted });
    signal.throwIfAborted();
  };
  return { data, error, change, refresh: mutate, actionSignal };
};
