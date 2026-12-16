import { readLayoutFile, resolveLayoutFile } from '@/lib/layout-store';
import { collectAllTabs } from '@/lib/layout-tree';
import { usesTerminal } from '@/lib/plugins/panels';
import { RpcError } from '@/lib/plugins/rpc';
import { hasSession } from '@/lib/tmux';

export const resolveBoundSession = async (workspaceId: string, tabId: string, signal: AbortSignal) => {
  const layout = await readLayoutFile(resolveLayoutFile(workspaceId));
  const tab = layout && collectAllTabs(layout.root).find((item) => item.id === tabId);
  signal.throwIfAborted();
  if (!tab || !usesTerminal(tab.panelType) || !await hasSession(tab.sessionName)) {
    throw new RpcError('NOT_FOUND');
  }
  signal.throwIfAborted();
  return tab.sessionName;
};
