import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Locate, PanelRightOpen, Puzzle, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import Head from 'next/head';
import { Button } from '@/components/ui/button';
import { consumeView, discardView, dispatchView, platform, selectView, useExtensions, useExtensionSync, viewKey, type IViewTarget } from '@/hooks/use-extensions';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import useIsMobile from '@/hooks/use-is-mobile';
import useIsMobileDevice from '@/hooks/use-is-mobile-device';
import { withBase } from '@/lib/base-path';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import { useWorkbench } from '@/hooks/use-workbench';
import { orderedViews } from '@/lib/plugins/workbench';
import { TerminalBinding, type ITerminalControls } from '@/components/plugins/terminal-binding';
import { connectView } from '@/components/plugins/extension-bridge';
import { statusPublisher } from '@/components/plugins/extension-status';
import { closeExtensionView } from '@/components/plugins/extension-tabs';
import { DetachControl } from '@/components/plugins/detach-control';
import { cancelCandidate, detachView, trackSource, useWindows, useWindowOwner, versionOf, type IGuest, type IWindowBinding } from '@/components/plugins/extension-windows';
import type { ITab } from '@/types/terminal';
import type { TExtensionView } from '@/lib/plugins/extensions';
import { primarySidebarCandidates } from '@/lib/plugins/contributions';

export { ExtensionLinks } from '@/components/plugins/extension-links';

export const ExtensionPanel = () => {
  const { selected, snapshot } = useExtensions();
  const workspace = useWorkspaceStore((s) => s.activeWorkspaceId);
  const mobile = useIsMobile();
  const layout = useWorkbench(mobile ? 'mobile' : 'desktop');
  const node = useActiveNodeIdStable();
  useWindowOwner(node);
  useEffect(() => () => selectView(), []);
  if (!selected || !snapshot || selected.workspaceId !== workspace) return null;
  const panel = orderedViews(snapshot, layout, mobile).find((row) => row.id === selected.id && row.view.id === selected.viewId);
  if (!panel?.dock) return null;
  return <Host target={selected} mobile={mobile} bottom={panel.dock === 'panel.bottom'} />;
};

export const PrimarySidebar = ({ mobile }: { mobile?: boolean }) => {
  const { snapshot } = useExtensions();
  const workspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const layout = useWorkbench(mobile ? 'mobile' : 'desktop');
  const [failedKey, setFailedKey] = useState<string>();
  const candidate = snapshot && primarySidebarCandidates(snapshot, workspaceId, platform)
    .find((item) => item.key === layout.primary);
  const candidateKey = candidate && `${candidate.key}/${candidate.hash}`;
  if (!candidate || candidateKey === failedKey || !workspaceId) return null;
  return <Host
    target={{ workspaceId, id: candidate.pluginId, viewId: candidate.viewId }}
    mobile={mobile}
    primary
    onUnavailable={() => setFailedKey(candidateKey)}
  />;
};

export const ExtensionTab = ({ tab, workspaceId, mobile }: { tab: ITab; workspaceId: string; mobile?: boolean }) => {
  const t = useTranslations('terminal');
  if (!tab.extension) return <p className="p-4 text-sm">{t('panelUnavailable')}</p>;
  return <Host target={{ workspaceId, id: tab.extension.pluginId, viewId: tab.extension.viewId, tabId: tab.id }} mobile={mobile} />;
};

export const ExtensionGuest = ({ guest }: { guest: IGuest }) => {
  useExtensionSync();
  const [active, setActive] = useState(false);
  const { port, binding } = guest;
  const key = viewKey(binding);
  useEffect(() => {
    const invalidate = () => { port.close(); window.close(); };
    const unloading = () => port.postMessage('unloading');
    const refresh = () => {
      void useExtensions.getState().refresh();
      window.dispatchEvent(new Event('purplemux-terminals'));
    };
    const receive = ({ data }: MessageEvent) => {
      if (data === 'activate') setActive(true);
      else if (data === 'refresh') refresh();
      else if (data === 'restore' || data === 'yield') window.dispatchEvent(new CustomEvent('pmux-restore', { detail: data }));
      else if (data?.close || data?.command) dispatchView(key, data);
    };
    port.addEventListener('message', receive);
    port.start();
    const watch = window.setInterval(() => { if (!window.opener || window.opener.closed) invalidate(); }, 500);
    const deadline = window.setTimeout(invalidate, 26_000);
    if (active) clearTimeout(deadline);
    window.addEventListener('focus', refresh);
    window.addEventListener('pagehide', unloading);
    return () => {
      clearInterval(watch);
      clearTimeout(deadline);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pagehide', unloading);
      port.removeEventListener('message', receive);
    };
  }, [active, key, port]);
  return <div className="flex h-dvh flex-col overflow-hidden" inert={!active}>
    <Head><title>{binding.title}</title></Head>
    <Host target={binding} guest={guest} staging={!active} />
  </div>;
};

interface IHost {
  target: IViewTarget;
  mobile?: boolean;
  bottom?: boolean;
  primary?: boolean;
  guest?: IGuest;
  staging?: boolean;
  onUnavailable?: () => void;
}
const Host = ({ target, mobile, bottom, primary, guest, staging, onUnavailable }: IHost) => {
  const t = useTranslations('settings.workbench');
  const error = useTranslations('settings.extensions');
  const terminal = useTranslations('terminal');
  const common = useTranslations('common');
  const { id, workspaceId, viewId, tabId } = target;
  const key = viewKey(target);
  const remote = useWindows((s) => s.active[key]);
  const nodeId = useActiveNodeIdStable();
  const { snapshot, failed, actions } = useExtensions();
  const action = actions?.[key]?.[0];
  const release = snapshot?.plugins[id]?.release;
  const view = release?.manifest.contributes.views.find((v) => v.id === viewId);
  const workspace = useWorkspaceStore((s) => s.workspaces.find((w) => w.id === workspaceId)?.name);
  let version: string | undefined;
  try {
    if (snapshot && view && (!tabId || view.placements.includes('tab.views')) && (!mobile || view.mobile !== 'hidden')) {
      version = versionOf(snapshot, target, guest?.binding.platform);
    }
  } catch { /* Keep unavailable tabs in the layout. */ }
  const available = !!version && (!guest || guest.binding.version === version && view?.placements.includes('window.detached'));
  useEffect(() => {
    if ((snapshot || failed) && !available) onUnavailable?.();
  }, [available, failed, onUnavailable, snapshot]);
  useEffect(() => () => discardView(key), [key]);
  const close = async () => {
    try {
      cancelCandidate(key);
      await closeExtensionView(target, nodeId);
      if (guest) guest.port.postMessage('closed');
    } catch { toast.error(error('failed')); }
  };
  useEffect(() => {
    if (!action || !remote || useExtensions.getState().actions?.[key]?.[0] !== action) return;
    if (remote.send(action)) {
      consumeView(key, action);
      remote.child.focus();
    }
  }, [action, key, remote]);
  useEffect(() => {
    if (guest && (snapshot || failed) && !available) guest.port.postMessage('failed');
  }, [available, guest, snapshot, failed]);
  useEffect(() => {
    if (!remote && !available && (snapshot || failed) && action && 'close' in action && consumeView(key, action)) void close();
  });
  const style = primary ? 'absolute inset-0 z-10 flex min-h-0 min-w-0 flex-col overflow-hidden bg-sidebar'
    : tabId || guest ? 'relative flex min-h-0 min-w-0 flex-1 flex-col overflow-auto bg-background' : mobile
    ? 'fixed inset-0 z-40 flex flex-col overflow-auto bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'
    : bottom ? 'absolute inset-x-0 bottom-0 z-[45] flex h-[min(65%,35rem)] flex-col overflow-y-auto border-t bg-background shadow-xl'
    : 'absolute inset-y-0 right-0 z-[45] flex w-[min(26rem,100%)] flex-col overflow-y-auto border-l bg-background pt-titlebar shadow-xl';
  if (!available || !view || !version || !release || !snapshot) return <div className={style}>
    <p className="p-4 text-sm">{snapshot || failed ? terminal('panelUnavailable') : common('loading')}</p>
  </div>;
  if (remote && !remote.returning) return <aside className={style} aria-label={view.title}>
    <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm">
      <strong>{view.title}</strong>{t('detached')}
      <Button size="sm" variant="outline" onClick={() => remote.child.focus()}><Locate />{t('locate')}</Button>
      <Button size="sm" variant="outline" onClick={() => remote.send('restore')}><PanelRightOpen />{t('restore')}</Button>
      <Button size="sm" variant="ghost" onClick={() => dispatchView(key, { close: true })}>{common('close')}</Button>
    </div>
  </aside>;
  const binding = guest?.binding ?? { ...target, version, title: [workspace, view.title].filter(Boolean).join(' · '), nodeId, platform };
  const instance = JSON.stringify([nodeId, key, version]);
  const render = (controls?: ITerminalControls) => <View key={`${instance}/${controls?.bindingId}/${controls?.preparing}`}
    binding={binding} guest={guest} staging={staging || remote?.returning} prepared={remote?.prepared}
    mobile={mobile} view={view} terminal={controls} onClose={close} primary={primary} onUnavailable={onUnavailable} />;
  return <aside aria-label={view.title} className={style} inert={!!remote?.returning}>
    {view.resource.kind === 'terminal' ? <TerminalBinding key={instance} pluginId={id} view={view} workspaceId={workspaceId} tabId={tabId} onClose={close}>
      {render}
    </TerminalBinding> : render()}
  </aside>;
};

interface IViewProps {
  binding: IWindowBinding;
  guest?: IGuest;
  staging?: boolean;
  prepared?: (success: boolean) => void;
  mobile?: boolean;
  view: TExtensionView;
  terminal?: ITerminalControls;
  onClose: () => void;
  primary?: boolean;
  onUnavailable?: () => void;
}
const View = ({ binding, guest, staging, prepared, mobile, view, terminal, onClose, primary, onUnavailable }: IViewProps) => {
  const { nodeId: node, id, workspaceId, tabId } = binding;
  const key = viewKey(binding);
  const t = useTranslations('settings.extensions');
  const common = useTranslations('common');
  const workbench = useTranslations('settings.workbench');
  const touch = useIsMobileDevice();
  const [status, setStatus] = useState<'loading' | 'ready' | 'busy' | 'failed'>('loading');
  const [dirty, setDirty] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const bridge = useRef<ReturnType<typeof connectView> | null>(null);
  const frame = useRef<Window | null>(null);
  const controls = useRef(terminal);
  const { snapshot, actions } = useExtensions();
  const action = actions?.[key]?.[0];
  const release = snapshot!.plugins[id].release;
  const commands = release.manifest.contributes.commands.filter((c) => c.viewId === view.id);
  const frozen = snapshot?.frozen?.some((row) => row.id === id && row.workspaceId === workspaceId);
  const busy = !!(terminal?.busy || frozen || action || dirty || status !== 'ready');
  const transferable = useRef(false);
  useLayoutEffect(() => {
    controls.current = terminal;
    transferable.current = !busy;
    if (!staging) bridge.current?.activate();
  }, [busy, staging, terminal]);
  const canTransfer = useCallback(() => transferable.current && !!bridge.current?.canTransfer(), []);
  useLayoutEffect(() => {
    const release = trackSource(key, canTransfer);
    return () => {
      release();
      bridge.current?.dispose();
      bridge.current = null;
      transferable.current = false;
    };
  }, [key, canTransfer]);
  const restore = (release = false) => {
    if ((!terminal?.preparing && status !== 'failed' && !canTransfer()) || terminal?.busy) {
      guest?.port.postMessage('busy');
      return toast.info(t('transferBusy'));
    }
    if (!release) return guest?.port.postMessage('return');
    bridge.current?.dispose();
    window.close();
  };
  useEffect(() => {
    if (!guest) return;
    const receive = (event: Event) => restore((event as CustomEvent).detail === 'yield');
    window.addEventListener('pmux-restore', receive);
    return () => window.removeEventListener('pmux-restore', receive);
  });
  useEffect(() => {
    if (!staging || terminal?.loading) return;
    if (status === 'loading' && !terminal?.preparing) return;
    const ok = status === 'ready' && !frozen && !terminal?.preparing;
    if (guest) guest.port.postMessage(ok ? 'prepared' : 'failed');
    else prepared?.(ok);
  }, [guest, staging, status, terminal?.loading, terminal?.preparing, prepared, frozen]);
  useEffect(() => {
    if (status === 'failed' && primary) {
      onUnavailable?.();
    }
  }, [onUnavailable, primary, status]);
  useEffect(() => {
    if (!action || staging || terminal?.loading) return;
    if ('close' in action) {
      if (!consumeView(key, action)) return;
      if (terminal) terminal.close();
      else onClose();
    } else if (status === 'ready' && bridge.current && consumeView(key, action)) {
      if (frozen || (action.hash && action.hash !== release.hash) || !commands.some((cmd) => cmd.id === action.command)) {
        toast.error(t('failed'));
        return;
      }
      bridge.current.invoke(action.command, action.sourceTabId);
    }
  });
  const detachable = !primary && !guest && !mobile && !touch && view.placements.includes('window.detached');
  return <>
    {!primary && <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2">
      <Puzzle size={16} /><strong className="min-w-0 flex-1 truncate text-sm">{view.title}</strong>
      {guest && <Button size="sm" variant="outline" onClick={() => restore()}><PanelRightOpen />{workbench('restore')}</Button>}
      <Button size="icon" variant="ghost" aria-label={common('close')} onClick={() => terminal ? terminal.close() : onClose()}><X /></Button>
    </div>}
    {detachable && <DetachControl title={view.title} busy={busy} open={(point) => detachView(binding, canTransfer,
      { blocked: workbench('popupFailed'), failed: t('failed'), busy: t('transferBusy') }, point)} />}
    {dirty && (detachable || guest) && <p className="px-3 py-1 text-xs text-muted-foreground">{t('transferBusy')}</p>}
    {terminal?.header}
    {!terminal?.preparing && <>
    {commands.length > 0 && <div className="flex flex-wrap gap-1 border-b p-1">{commands.map((cmd) =>
      <Button size="sm" variant="ghost" className="max-w-full truncate" key={cmd.id} disabled={frozen || status !== 'ready'}
        onClick={() => bridge.current?.invoke(cmd.id)}>{cmd.title}</Button>)}</div>}
    {status === 'loading' && <p className="p-4 text-sm text-muted-foreground">{common('loading')}</p>}
    {status === 'failed' ? <div className="space-y-3 p-4 text-sm" role="alert">
      <p>{t('failed')}</p><Button onClick={() => { setAttempt(attempt + 1); setStatus('loading'); setDirty(false); }}>{common('retry')}</Button>
    </div> : <iframe key={attempt} sandbox="allow-scripts" referrerPolicy="no-referrer" title={view.title}
      className="min-h-24 w-full flex-1 border-0" src={withBase('/api/plugin-frame')} onLoad={(event) => {
        const target = event.currentTarget.contentWindow;
        const failed = () => {
          bridge.current = null;
          if (!staging) discardView(key);
          setStatus('failed');
        };
        if (bridge.current) {
          bridge.current.dispose();
          // Moving a pane's portal recreates its browsing context. Navigation
          // within an existing context keeps the WindowProxy and is rejected.
          if (target === frame.current) return failed();
          setStatus('loading');
          setDirty(false);
        }
        if (!target) return failed();
        frame.current = target;
        bridge.current = connectView(target, { id, node, workspaceId, viewId: view.id, tabId, detached: !!guest, staging,
          platform: binding.platform, dirty: setDirty, bindingId: terminal?.bindingId, close: (end) => controls.current?.close(end),
          expectedRevision: snapshot!.revision, hash: release.hash, commands: commands.map((cmd) => cmd.id),
          statusIds: release.manifest.contributes.slots?.filter((slot) => slot.slot === 'status.items').map((slot) => slot.id),
          publish: guest ? (values) => guest.port.postMessage({ statuses: values }) : statusPublisher(workspaceId, id),
          commandFailed: () => toast.error(t('failed')),
          ready: () => setStatus('ready'),
          busy: () => setStatus('busy'), failed,
        });
      }} />}
    </>}
  </>;
};
