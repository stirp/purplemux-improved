import dynamic from 'next/dynamic';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { SquareTerminal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useTerminalResources } from '@/hooks/use-terminal-resources';
import { platform, selectView, useExtensions } from '@/hooks/use-extensions';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import useIsMobile from '@/hooks/use-is-mobile';
import { matchingTabs, openExtensionTab } from '@/components/plugins/extension-tabs';
import { panelDocks, resolveChain } from '@/lib/plugins/extensions';
import { request } from '@/lib/plugins/rpc-client';
import { viewBinding, type ITerminalResource, type ITerminalSnapshot } from '@/lib/plugins/terminal-contract';

export const ResourceConsole = dynamic(() => import('@/components/plugins/resource-console'), { ssr: false });
export const TerminalDetails = ({ resource }: { resource: ITerminalResource }) => {
  const t = useTranslations('settings.terminals');
  const name = useWorkspaceStore((s) => s.workspaces.find((w) => w.id === resource.workspaceId)?.name);
  return <div className="space-y-1 break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">
    <strong className="text-sm text-foreground">{resource.name} · {name} · {resource.id.slice(0, 8)}</strong>
    <p>{resource.pluginId} / {resource.viewId} · {t(resource.status)} {resource.retained && `· ${t('background')}`}</p>
    <p>{t('refs')} · {resource.bindings.length} {resource.activity !== undefined && `· ${dayjs(resource.activity).format('YYYY-MM-DD HH:mm:ss')}`}</p>
    {resource.bindings.map((b) => <p key={b.bindingId}>{b.pluginId} / {b.viewId} {b.tabId}</p>)}
  </div>;
};

interface IProps { pluginId?: string; onNavigate?: () => void }
export const TerminalManager = ({ pluginId, onNavigate }: IProps) => {
  const [open, setOpen] = useState(false);
  const workspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const node = useActiveNodeIdStable();
  const t = useTranslations('settings.terminals');
  return <>
    <Button size="sm" variant="ghost" className="min-h-10 max-w-full justify-start md:min-h-8" disabled={!workspaceId} onClick={() => setOpen(true)}>
      <SquareTerminal /><span className="truncate">{t('title')}</span>
    </Button>
    {open && workspaceId && <Dialog open onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[90dvh] min-w-0 flex-col overflow-hidden sm:max-w-2xl" aria-describedby={undefined}>
        <DialogTitle>{t('title')}</DialogTitle>
        <List key={`${node}/${workspaceId}`} workspaceId={workspaceId} pluginId={pluginId} onNavigate={() => {
          setOpen(false);
          onNavigate?.();
        }} />
      </DialogContent>
    </Dialog>}
  </>;
};

const List = ({ workspaceId, pluginId, onNavigate }: IProps & { workspaceId: string }) => {
  const t = useTranslations('settings.terminals');
  const common = useTranslations('common');
  const node = useActiveNodeIdStable();
  const mobile = useIsMobile();
  const snapshot = useExtensions((s) => s.snapshot);
  const { data, error, refresh, change, actionSignal } = useTerminalResources(workspaceId, snapshot?.revision);
  const [background, setBackground] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [detail, setDetail] = useState<{ resource: ITerminalResource; snapshot: ITerminalSnapshot; mode: 'end' | 'console' | 'output'; output?: string }>();
  const run = async (fn: (signal: AbortSignal) => Promise<void>) => {
    const signal = actionSignal();
    setBusy(true);
    setFailed(false);
    try { await fn(signal); } catch {
      if (signal.aborted) return;
      setFailed(true);
      setDetail(undefined);
      await refresh().catch(() => {});
    } finally { if (!signal.aborted) setBusy(false); }
  };
  const list = data?.resources.filter((item) => (!pluginId || item.pluginId === pluginId || item.bindings.some((b) => b.pluginId === pluginId)) &&
    (!background || (item.retained && !item.bindings.length && item.status !== 'exited')));
  return <fieldset disabled={busy} className="min-h-0 min-w-0 space-y-3 overflow-y-auto text-sm">
    {(failed || error) && <p role="alert" className="text-destructive">{t('failed')}</p>}
    {detail ? <>
      <TerminalDetails resource={detail.resource} />
      {detail.mode === 'console' && <div className="h-[50dvh]"><ResourceConsole id={detail.resource.id} onEnded={() => { setDetail(undefined); void refresh(); }} /></div>}
      {detail.mode === 'output' && <pre className="max-h-[50dvh] overflow-auto rounded-md bg-muted p-2 text-xs">{detail.output || '—'}</pre>}
      {detail.mode === 'end' && <>
        <p>{t('interrupt')}</p>
        <Button variant="destructive" onClick={() => run(async () => {
          await change({ action: 'terminate', resourceId: detail.resource.id, confirmed: true }, detail.snapshot);
          setDetail(undefined);
        })}>{t('terminate')}</Button>
      </>}
      <Button variant="outline" onClick={() => setDetail(undefined)}>{detail.mode === 'end' ? common('cancel') : common('back')}</Button>
    </> : <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2"><input type="checkbox" checked={background} onChange={(e) => setBackground(e.target.checked)} />{t('background')}</label>
        <Button size="sm" variant="outline" onClick={() => run(async () => { await refresh(); })}>{common('refresh')}</Button>
      </div>
      {!data && !error && <p>{common('loading')}</p>}
      {list?.length === 0 && <p>{common('noResults')}</p>}
      {data && list?.map((resource) => {
        const { pluginId: id, viewId, id: resourceId } = resource;
        const view = snapshot?.plugins[id]?.release.manifest.contributes.views.find((v) => v.id === viewId);
        let available = !!snapshot && view?.resource.kind === 'terminal' && (!mobile || view.mobile === 'fullscreen');
        if (snapshot && available) {
          try { resolveChain(snapshot, id, workspaceId, platform); } catch { available = false; }
        }
        const target = { workspaceId, id, viewId };
        const owner = resource.bindings.find((b) => b.owner && b.pluginId === id && b.viewId === viewId);
        const useTab = view?.placements.includes('tab.views') && (!!resource.tabId || !panelDocks(view).length);
        const original = useTab && matchingTabs(target).find((tab) => tab.id === resource.tabId);
        const bound = useTab ? owner && resource : data.resources.find((v) => viewBinding(v, id, viewId));
        const occupied = original && data.resources.some((v) => viewBinding(v, id, viewId, original.id));
        return <section className="space-y-3 rounded-lg border p-3" key={resourceId}>
          <TerminalDetails resource={resource} />
          <div className="flex flex-wrap gap-2">
            {resource.status === 'running' && <>
              <Button size="sm" variant="outline" onClick={() => run(async (signal) => {
                const result = await request(`/api/terminal-resources?workspaceId=${encodeURIComponent(workspaceId)}&resourceId=${resourceId}`, node, signal);
                if (signal.aborted) return;
                setDetail({ resource, snapshot: data, mode: 'output', output: result.output });
              })}>{t('output')}</Button>
              <Button size="sm" onClick={() => setDetail({ resource, snapshot: data, mode: 'console' })}>{t('console')}</Button>
              {available && (!bound || bound.id === resourceId) && <Button size="sm" variant="outline" onClick={() => run(async (signal) => {
                const tabId = useTab && snapshot ? await openExtensionTab({ ...target,
                  tabId: owner?.tabId ?? (original && !occupied ? original.id : undefined) }, node, mobile, snapshot.revision, signal) : undefined;
                if (!bound) await change({ action: 'reopen', pluginId: id, viewId, resourceId, tabId }, data);
                if (signal.aborted) return;
                if (!tabId) selectView(target);
                onNavigate?.();
              })}>{t('reopen')}</Button>}
              {!available && <span className="self-center text-xs text-muted-foreground">{t('unavailable')}</span>}
            </>}
            {resource.status === 'exited' ? <Button size="sm" variant="ghost" onClick={() => run(async () => {
              await change({ action: 'forget', resourceId }, data);
            })}>{common('delete')}</Button> : <Button size="sm" variant="outline" className="text-destructive"
              onClick={() => setDetail({ resource, snapshot: data, mode: 'end' })}>{t('terminate')}</Button>}
          </div>
        </section>;
      })}
    </>}
  </fieldset>;
};
