import { useCallback, useLayoutEffect, useMemo } from 'react';
import { resolvePanel } from '@/lib/plugins/panels';
import { PluginRegistry, PluginScope } from '@/lib/plugins/scope';
import type { TPanelType } from '@/types/terminal';

type TSwitch = (paneId: string, tabId: string, type: TPanelType) => void;

export const usePanelCommand = (
  workspaceId: string | null, paneId: string | null, tabId: string | null, update: TSwitch,
) => {
  const instance = useMemo(() => ({
    workspaceId, paneId, tabId, commands: new PluginRegistry<TSwitch>(),
  }), [workspaceId, paneId, tabId]);
  useLayoutEffect(() => {
    const scope = new PluginScope();
    if (instance.paneId && instance.tabId) instance.commands.register(scope, 'panel.switch', (pane, tab, type) => {
      if (pane === instance.paneId && tab === instance.tabId && resolvePanel(type)) update(pane, tab, type);
    });
    return scope.dispose;
  }, [instance, update]);
  return useCallback<TSwitch>((...args) => instance.commands.get('panel.switch')?.(...args), [instance]);
};
