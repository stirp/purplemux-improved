import { useCallback, useLayoutEffect, useState } from 'react';
import { useLayoutStore } from '@/hooks/use-layout';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import useTabMetadataStore from '@/hooks/use-tab-metadata-store';
import { collectAllTabs } from '@/lib/layout-tree';
import { usesTerminal } from '@/lib/plugins/panels';
import { readTerminalMetadata } from '@/lib/plugins/rpc-client';
import type { ITab } from '@/types/terminal';

export const useTerminalMetadata = (workspaceId: string | null, tab: ITab | undefined, includeCommand: boolean) => {
  const nodeId = useActiveNodeIdStable();
  const [pending] = useState(() => new Map<string, AbortController>());
  const tabId = tab?.id;
  const sessionName = tab?.sessionName;
  const bound = usesTerminal(tab?.panelType);

  useLayoutEffect(() => () => {
    for (const controller of pending.values()) controller.abort();
    pending.clear();
  }, [workspaceId, nodeId, pending]);

  return useCallback(async () => {
    if (!workspaceId || !tabId || !sessionName || !bound) return;
    pending.get(tabId)?.abort();
    const controller = new AbortController();
    pending.set(tabId, controller);
    try {
      const data = await readTerminalMetadata(workspaceId, nodeId, tabId, sessionName, controller.signal);
      const current = useLayoutStore.getState();
      if (controller.signal.aborted || current.workspaceId !== workspaceId || !current.layout) return;
      const target = collectAllTabs(current.layout.root).find((item) => item.id === tabId);
      if (!target || target.sessionName !== sessionName || !usesTerminal(target.panelType)) return;
      const store = useTabMetadataStore.getState();
      store.setCwd(tabId, data.cwd);
      if (includeCommand) store.setLastCommand(tabId, data.lastCommand);
    } catch {
      // Keep the last metadata until the next connection or title change.
    } finally {
      if (pending.get(tabId) === controller) pending.delete(tabId);
    }
  }, [workspaceId, nodeId, tabId, sessionName, bound, includeCommand, pending]);
};
