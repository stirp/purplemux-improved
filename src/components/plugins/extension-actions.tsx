import { useEffect, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { create } from 'zustand';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { dispatchView, platform, selectView, useExtensions, viewKey, type IViewTarget } from '@/hooks/use-extensions';
import { layoutGeneration, useLayoutStore } from '@/hooks/use-layout';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import { useWorkbench, useWorkbenchStore } from '@/hooks/use-workbench';
import { matchingTabs, openExtensionTab } from '@/components/plugins/extension-tabs';
import { useWindows } from '@/components/plugins/extension-windows';
import { collectAllTabs, findPane } from '@/lib/layout-tree';
import { panelDocks, resolveChain, type TExtensionSnapshot, type TSlotName } from '@/lib/plugins/extensions';
import { orderedSlots } from '@/lib/plugins/workbench';

const availability = (snapshot: TExtensionSnapshot, id: string, workspaceId: string) => {
  try {
    const chain = resolveChain(snapshot, id, workspaceId, platform);
    return snapshot.frozen?.some((row) => row.workspaceId === workspaceId && chain.has(row.id)) ? 'frozen' : 'ready';
  } catch { return 'disabled'; }
};

export const useSlotItems = (name: TSlotName, mobile = false) => {
  const workspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const snapshot = useExtensions((s) => s.snapshot);
  const { slots } = useWorkbench(mobile ? 'mobile' : 'desktop');
  const loading = useWorkbenchStore((s) => s.status === 'loading');
  return useMemo(() => {
    if (!workspaceId || !snapshot || loading || snapshot.safeMode) return [];
    return orderedSlots(snapshot, slots, name, mobile).flatMap((row) => {
      if (!row.visible) return [];
      const status = availability(snapshot, row.id, workspaceId);
      return status === 'disabled' ? [] : [{ ...row, workspaceId, hash: snapshot.plugins[row.id].release.hash, disabled: status === 'frozen' }];
    });
  }, [workspaceId, snapshot, slots, name, mobile, loading]);
};

interface IChoice {
  workspaceId: string;
  revision: number;
  node: string | null;
  tabs: { id: string; name: string }[];
  select: (tabId: string) => void;
}
const usePicker = create<{ choice?: IChoice }>(() => ({}));
const cancel = () => usePicker.setState({ choice: undefined });

export const ExtensionTargetPicker = () => {
  const t = useTranslations('settings.slots');
  const choice = usePicker((s) => s.choice);
  const workspace = useWorkspaceStore((s) => s.activeWorkspaceId);
  const revision = useExtensions((s) => s.snapshot?.revision);
  const node = useActiveNodeIdStable();
  const stale = !!choice && (workspace !== choice.workspaceId || revision !== choice.revision || node !== choice.node);
  useEffect(() => { if (stale) cancel(); }, [stale]);
  if (!choice || stale) return null;
  return <Dialog open onOpenChange={(open) => { if (!open) cancel(); }}>
    <DialogContent>
      <DialogTitle>{t('target')}</DialogTitle>
      <div className="max-h-[60dvh] overflow-y-auto">
        {choice.tabs.map((tab) => <Button key={tab.id} variant="ghost" className="min-h-11 w-full justify-start"
          onClick={() => { cancel(); choice.select(tab.id); }}>
          <span className="truncate">{tab.name}</span> · {tab.id.slice(4)}
        </Button>)}
      </div>
    </DialogContent>
  </Dialog>;
};

interface IInvocation extends IViewTarget {
  hash: string;
  commandId?: string;
  sourceTabId?: string;
}

export const useSlotAction = (mobile = false) => {
  const node = useActiveNodeIdStable();
  const errors = useTranslations('settings.extensions');
  const labels = useTranslations('settings.slots');
  const open = (input: IInvocation, onNavigate?: () => void) => {
    const { id, workspaceId, viewId, hash, sourceTabId, commandId } = input;
    const target = { id, workspaceId, viewId };
    const generation = layoutGeneration();
    const check = () => {
      const { snapshot } = useExtensions.getState();
      const { layout, workspaceId: current } = useLayoutStore.getState();
      if (!snapshot || snapshot.plugins[id]?.release.hash !== hash || availability(snapshot, id, workspaceId) !== 'ready' ||
        workspaceId !== useWorkspaceStore.getState().activeWorkspaceId || generation !== layoutGeneration() ||
        current !== workspaceId || !layout || (sourceTabId && !collectAllTabs(layout.root).some((tab) => tab.id === sourceTabId))) {
        throw Error('Stale target');
      }
      return { snapshot, layout };
    };
    const failed = () => { toast.error(errors('failed')); };
    try {
      const { snapshot, layout } = check();
      const { contributes } = snapshot.plugins[id].release.manifest;
      const view = contributes.views.find((v) => v.id === viewId);
      const command = contributes.commands.find((c) => c.id === commandId && c.viewId === viewId);
      if (!view || (mobile && view.mobile === 'hidden') || (commandId && !command)) return failed();
      const panel = panelDocks(view).length > 0;
      const tabs = matchingTabs(target);
      const { selected } = useExtensions.getState();
      const panelSelected = panel && selected && viewKey(selected) === viewKey(target);
      const active = layout.activePaneId && findPane(layout.root, layout.activePaneId)?.activeTabId;
      const deliver = async (tabId?: string, navigate = true) => {
        try {
          const { snapshot } = check();
          if (tabId || !panel) tabId = await openExtensionTab({ ...target, tabId }, node, mobile, snapshot.revision);
          else selectView(target);
          check();
          const key = viewKey({ ...target, tabId });
          useWindows.getState().active[key]?.child.focus();
          if (command) dispatchView(key, { command: command.id, sourceTabId, hash });
          if (navigate) onNavigate?.();
        } catch { failed(); }
      };
      if (sourceTabId && tabs.some((tab) => tab.id === sourceTabId)) return void deliver(sourceTabId);
      if (panelSelected) return void deliver();
      if (active && tabs.some((tab) => tab.id === active)) return void deliver(active);
      if (panel && useWindows.getState().active[viewKey(target)]) return void deliver();
      if (tabs.length > 1) {
        usePicker.setState({ choice: { workspaceId, revision: snapshot.revision, node, tabs, select: (id) => void deliver(id, false) } });
        onNavigate?.();
        return;
      }
      if (!tabs.length && command?.onMissingView === 'reject') return void toast.info(labels('openFirst'));
      void deliver(tabs[0]?.id);
    } catch { failed(); }
  };
  return {
    open,
    run: (row: ReturnType<typeof useSlotItems>[number], sourceTabId?: string) => {
      if (row.command && !row.disabled) open({ id: row.id, hash: row.hash, workspaceId: row.workspaceId,
        viewId: row.command.viewId, commandId: row.command.id, sourceTabId });
    },
  };
};
