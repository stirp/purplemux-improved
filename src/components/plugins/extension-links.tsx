import { useState } from 'react';
import { Ellipsis, Puzzle, SquarePlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { dispatchView, platform, selectView, useExtensions, viewKey } from '@/hooks/use-extensions';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import { useLayoutStore } from '@/hooks/use-layout';
import { resolveChain } from '@/lib/plugins/extensions';
import { rpcError } from '@/lib/plugins/rpc';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import { useWorkbench, useWorkbenchStore } from '@/hooks/use-workbench';
import { orderedViews } from '@/lib/plugins/workbench';
import { matchingTabs, openExtensionTab } from '@/components/plugins/extension-tabs';
import { useWindows } from '@/components/plugins/extension-windows';

export const ExtensionLinks = ({ onNavigate }: { onNavigate?: () => void }) => {
  const [expanded, setExpanded] = useState<string>();
  const [creating, setCreating] = useState(false);
  const workspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const { snapshot, selected, actions } = useExtensions();
  const node = useActiveNodeIdStable();
  const t = useTranslations('terminal');
  const errors = useTranslations('settings.extensions');
  const mobile = !!onNavigate;
  const layout = useWorkbench(mobile ? 'mobile' : 'desktop');
  const loading = useWorkbenchStore((s) => s.status === 'loading');
  const current = useLayoutStore((s) => s.layout);
  const windows = useWindows((s) => s.active);
  if (!workspaceId || !snapshot || snapshot.safeMode || loading) return null;
  const links = orderedViews(snapshot, layout, mobile).flatMap(({ id, view, key, visible, docks }) => {
    if (!visible) return [];
    try { resolveChain(snapshot, id, workspaceId, platform); } catch { return []; }
    const target = { workspaceId, id, viewId: view.id };
    const tab = view.placements.includes('tab.views');
    const panel = !!docks.length;
    const frozen = creating || snapshot.frozen?.some((row) => row.id === id && row.workspaceId === workspaceId);
    const active = selected?.id === id && selected.viewId === view.id;
    const full = (tabId?: string) => (actions?.[viewKey({ ...target, tabId })]?.length ?? 0) >= 8;
    const commands = snapshot.plugins[id].release.manifest.contributes.commands.filter((cmd) => cmd.viewId === view.id);
    const tabs = tab && current ? matchingTabs(target) : [];
    const open = async (asTab: boolean, command?: string, existing?: string) => {
      try {
        if (asTab) setCreating(true);
        const tabId = asTab ? await openExtensionTab({ ...target, tabId: existing }, node, mobile, snapshot.revision) : undefined;
        if (!asTab) selectView(target);
        const instance = viewKey({ ...target, tabId });
        useWindows.getState().active[instance]?.child.focus();
        if (command) dispatchView(instance, { command });
      } catch (error) {
        const { code } = rpcError(error);
        if (asTab && code === 'UNAVAILABLE') toast.error(t('layoutFetchError'));
        else if (asTab && !existing && code !== 'CANCELLED' && code !== 'NOT_FOUND') toast.error(t('tabCreateFailed'));
        else if (code !== 'CANCELLED' || command) toast.error(errors('failed'));
      } finally {
        setCreating(false);
        setExpanded(undefined);
        onNavigate?.();
      }
    };
    const label = `${t('newTabLabel')} · ${view.title}`;
    return <div key={key}>
      <div className="flex items-center">
        <Button disabled={frozen} variant={active ? 'secondary' : 'ghost'} title={panel ? id : label} className="min-h-11 min-w-0 flex-1 justify-start gap-2 md:min-h-8"
          onClick={() => open(!panel)}>{panel ? <Puzzle /> : <SquarePlus />}<span className="truncate">{view.title}</span></Button>
        {panel && tab && <Button variant="ghost" size="icon" disabled={frozen} title={label} aria-label={label} onClick={() => open(true)}><SquarePlus /></Button>}
        {!!commands.length && <Button variant="ghost" size="icon" aria-expanded={expanded === key}
          aria-label={`${view.title} · …`} onClick={() => setExpanded(expanded === key ? undefined : key)}><Ellipsis /></Button>}
      </div>
      {expanded === key && commands.map((cmd) => <div key={cmd.id}>
        {(panel || !tabs.length) && <Button variant="ghost" disabled={frozen || full() || (!active && !windows[viewKey(target)] && cmd.onMissingView === 'reject')}
          className="w-full justify-start pl-8" onClick={() => open(!panel, cmd.id)}><span className="truncate">{cmd.title}</span></Button>}
        {tabs.map((item) => <Button key={item.id} variant="ghost" disabled={frozen || full(item.id)} className="w-full justify-start pl-8"
          onClick={() => open(true, cmd.id, item.id)}><span className="truncate">{cmd.title} · {item.name} · {item.id.slice(4)}</span></Button>)}
      </div>)}
    </div>;
  });
  return links.length ? <div className="max-h-[25dvh] shrink-0 overflow-y-auto">{links}</div> : null;
};
