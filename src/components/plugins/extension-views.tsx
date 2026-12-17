import { useEffect, useRef, useState } from 'react';
import { Ellipsis, Puzzle, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { platform, selectView, useExtensions } from '@/hooks/use-extensions';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import useIsMobile from '@/hooks/use-is-mobile';
import { withBase } from '@/lib/base-path';
import { resolveChain, type TRelease } from '@/lib/plugins/extensions';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import { useWorkbench, useWorkbenchStore } from '@/hooks/use-workbench';
import { orderedViews } from '@/lib/plugins/workbench';
import { TerminalBinding, type ITerminalControls } from '@/components/plugins/terminal-binding';
import { connectView } from '@/components/plugins/extension-bridge';

export const ExtensionLinks = ({ onNavigate }: { onNavigate?: () => void }) => {
  const [expanded, setExpanded] = useState<string>();
  const workspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const { snapshot, selected } = useExtensions();
  const layout = useWorkbench(onNavigate ? 'mobile' : 'desktop');
  const loading = useWorkbenchStore((s) => s.status === 'loading');
  if (!workspaceId || !snapshot || snapshot.safeMode || loading) return null;
  const links = orderedViews(snapshot, layout, !!onNavigate).flatMap(({ id, view, key, visible }) => {
    if (!visible) return [];
    try { resolveChain(snapshot, id, workspaceId, platform); } catch { return []; }
    const { release } = snapshot.plugins[id];
    const frozen = snapshot.frozen?.some((row) => row.id === id && row.workspaceId === workspaceId);
    const active = selected?.id === id && selected.viewId === view.id;
    const commands = release.manifest.contributes.commands.filter((cmd) => cmd.viewId === view.id);
    const open = (command?: string) => {
      const queue = active ? selected.queue ?? [] : [];
      selectView({ workspaceId, id, viewId: view.id, queue: command ? [...queue, command] : queue });
      setExpanded(undefined);
      onNavigate?.();
    };
    return <div key={key}>
      <div className="flex items-center">
        <Button disabled={frozen} variant={active ? 'secondary' : 'ghost'} title={id} className="min-h-11 min-w-0 flex-1 justify-start gap-2 md:min-h-8"
          onClick={() => open()}><Puzzle /><span className="truncate">{view.title}</span></Button>
        {!!commands.length && <Button variant="ghost" size="icon" aria-expanded={expanded === key}
          aria-label={`${view.title} · …`} onClick={() => setExpanded(expanded === key ? undefined : key)}><Ellipsis /></Button>}
      </div>
      {expanded === key && commands.map((cmd) => <Button key={cmd.id} variant="ghost"
        disabled={frozen || (!active && cmd.onMissingView === 'reject') || (selected?.queue?.length ?? 0) >= 8}
        className="w-full justify-start pl-8" onClick={() => open(cmd.id)}><span className="truncate">{cmd.title}</span></Button>)}
    </div>;
  });
  return links.length ? <div className="max-h-[25dvh] shrink-0 overflow-y-auto">{links}</div> : null;
};

export const ExtensionPanel = () => {
  const { selected, snapshot } = useExtensions();
  const workspace = useWorkspaceStore((s) => s.activeWorkspaceId);
  const mobile = useIsMobile();
  const layout = useWorkbench(mobile ? 'mobile' : 'desktop');
  const node = useActiveNodeIdStable();
  useEffect(() => () => selectView(), []);
  if (!selected || !snapshot || selected.workspaceId !== workspace) return null;
  const { id, viewId } = selected;
  const release = snapshot.plugins[id]?.release;
  const panel = orderedViews(snapshot, layout, mobile).find((row) => row.id === id && row.view.id === viewId);
  if (!panel) return null;
  const { view, dock } = panel;
  const chain = resolveChain(snapshot, id, workspace, platform);
  const versions = [...chain.values()].map((item) => [item.release.hash, item.release.settings]);
  const key = JSON.stringify([node, workspace, id, viewId, versions]);
  const props = { node, release, workspaceId: workspace, view, revision: snapshot.revision, mobile, bottom: dock === 'panel.bottom' };
  if (view.resource.kind === 'terminal') return <TerminalBinding key={key} pluginId={id} view={view} workspaceId={workspace}>
    {(terminal) => <View key={`${terminal.bindingId}/${terminal.preparing}`} {...props} terminal={terminal} />}
  </TerminalBinding>;
  return <View key={key} {...props} />;
};

interface IViewProps {
  node: string | null;
  release: TRelease;
  workspaceId: string;
  view: TRelease['manifest']['contributes']['views'][number];
  revision: number;
  mobile: boolean;
  bottom: boolean;
  terminal?: ITerminalControls;
}
const View = ({ node, release, workspaceId, view, revision, mobile, bottom, terminal }: IViewProps) => {
  const t = useTranslations('settings.extensions');
  const common = useTranslations('common');
  const [status, setStatus] = useState<'loading' | 'ready' | 'busy' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const bridge = useRef<ReturnType<typeof connectView> | null>(null);
  const controls = useRef(terminal);
  useEffect(() => { controls.current = terminal; }, [terminal]);
  const commands = release.manifest.contributes.commands.filter((c) => c.viewId === view.id);
  useEffect(() => () => { bridge.current?.dispose(); }, []);
  const selected = useExtensions((s) => s.selected);
  const frozen = useExtensions((s) => s.snapshot?.frozen?.some((row) => row.id === release.manifest.id && row.workspaceId === workspaceId));
  useEffect(() => {
    if (!selected?.queue?.length || status !== 'ready' || !bridge.current) return;
    const [command, ...queue] = selected.queue;
    selectView({ ...selected, queue });
    bridge.current.invoke(command);
  }, [selected, status]);
  return <aside aria-label={view.title} className={mobile
    ? 'fixed inset-0 z-40 flex flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'
    : bottom ? 'absolute inset-x-0 bottom-0 z-[45] flex h-[min(65%,35rem)] flex-col overflow-y-auto border-t bg-background shadow-xl'
    : 'absolute inset-y-0 right-0 z-[45] flex w-[min(26rem,100%)] flex-col border-l bg-background pt-titlebar shadow-xl'}>
    <div className="flex items-center gap-2 border-b px-3 py-2">
      <Puzzle size={16} /><strong className="min-w-0 flex-1 truncate text-sm">{view.title}</strong>
      <Button size="icon" variant="ghost" aria-label={common('close')} onClick={() => terminal ? terminal.close() : selectView()}><X /></Button>
    </div>
    {terminal?.header}
    {!terminal?.preparing && <>
    {commands.length > 0 && <div className="flex flex-wrap gap-1 border-b p-1">{commands.map((cmd) =>
      <Button size="sm" variant="ghost" className="max-w-full truncate" key={cmd.id} disabled={frozen || status !== 'ready'}
        onClick={() => bridge.current?.invoke(cmd.id)}>{cmd.title}</Button>)}</div>}
    {status === 'loading' && <p className="p-4 text-sm text-muted-foreground">{common('loading')}</p>}
    {status === 'failed' ? <div className="space-y-3 p-4 text-sm" role="alert">
      <p>{t('failed')}</p><Button onClick={() => { setAttempt(attempt + 1); setStatus('loading'); }}>{common('retry')}</Button>
    </div> : <iframe key={attempt} sandbox="allow-scripts" referrerPolicy="no-referrer" title={view.title}
      className="min-h-24 w-full flex-1 border-0" src={withBase('/api/plugin-frame')} onLoad={(event) => {
        const target = event.currentTarget.contentWindow;
        if (!target || bridge.current) {
          bridge.current?.dispose();
          bridge.current = null;
          return setStatus('failed');
        }
        bridge.current = connectView(target, { id: release.manifest.id, node, workspaceId, viewId: view.id,
          bindingId: terminal?.bindingId, close: (end) => controls.current?.close(end),
          expectedRevision: revision, hash: release.hash, commands: commands.map((cmd) => cmd.id),
          ready: () => setStatus('ready'), busy: () => setStatus('busy'), failed: () => {
            bridge.current = null;
            const current = useExtensions.getState().selected;
            if (current?.queue?.length) selectView({ ...current, queue: [] });
            setStatus('failed');
          },
        });
      }} />}
    </>}
  </aside>;
};
