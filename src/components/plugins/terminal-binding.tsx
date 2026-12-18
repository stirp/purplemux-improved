import { useEffect, useRef, useState, type ReactNode } from 'react';
import { nanoid } from 'nanoid';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ResourceConsole, TerminalDetails } from '@/components/plugins/terminal-manager';
import { useExtensions } from '@/hooks/use-extensions';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import { useTerminalResources } from '@/hooks/use-terminal-resources';
import { request } from '@/lib/plugins/rpc-client';
import type { TRelease } from '@/lib/plugins/extensions';
import { canTerminate, policy, viewBinding, type ITerminalResource, type ITerminalSnapshot } from '@/lib/plugins/terminal-contract';

export interface ITerminalControls {
  preparing: boolean;
  busy: boolean;
  loading: boolean;
  header: ReactNode;
  bindingId?: string;
  close: (terminate?: boolean) => void;
}
type TView = TRelease['manifest']['contributes']['views'][number];
interface IProps {
  pluginId: string;
  tabId?: string;
  onClose: () => void;
  view: TView;
  workspaceId: string;
  children: (controls: ITerminalControls) => ReactNode;
}
interface IDecision { resource: ITerminalResource; snapshot: ITerminalSnapshot; terminate: boolean }
export const TerminalBinding = ({ pluginId, view, workspaceId, tabId, onClose, children }: IProps) => {
  const t = useTranslations('settings.terminals');
  const common = useTranslations('common');
  const node = useActiveNodeIdStable();
  const { snapshot, refresh: reload } = useExtensions();
  const { data, change, refresh, error, actionSignal } = useTerminalResources(workspaceId, snapshot?.revision);
  const [decision, setDecision] = useState<IDecision>();
  const [remember, setRemember] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [attach, setAttach] = useState('');
  const [consoleOpen, setConsoleOpen] = useState(false);
  const viewId = view.id;
  const bound = data?.resources.find((v) => viewBinding(v, pluginId, viewId, tabId));
  const binding = bound && viewBinding(bound, pluginId, viewId, tabId);
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!tabId && previous.current && data && !binding && !saving) onClose();
    previous.current = binding?.bindingId;
  }, [binding, data, saving, tabId, onClose]);
  if (!snapshot || view.resource.kind !== 'terminal') return null;
  const { background, acquire } = view.resource;
  const effective = policy(snapshot, pluginId, viewId, workspaceId);
  const run = async (fn: (signal: AbortSignal) => Promise<void>) => {
    const signal = actionSignal();
    setSaving(true);
    setFailed(false);
    try { await fn(signal); } catch {
      if (signal.aborted) return;
      setFailed(true);
      await Promise.allSettled([refresh(), reload()]);
    } finally { if (!signal.aborted) setSaving(false); }
  };
  const closeWith = (selection: IDecision, choice: 'terminate' | 'background' | 'detach', persist: boolean) => run(async (signal) => {
    const { resource, snapshot: original } = selection;
    let extensionRevision = original.extensionRevision;
    if (persist && choice !== 'detach') {
      const body = JSON.stringify({ expectedRevision: extensionRevision, id: pluginId, hash: snapshot.plugins[pluginId].release.hash,
        change: { action: 'policy', scope: workspaceId, viewId, value: choice } });
      const updated = await request('/api/plugins', node, signal, { method: 'PATCH', body });
      if (signal.aborted) return;
      extensionRevision = updated.revision;
      setSaved(true);
      setRemember(false);
      await reload();
      if (signal.aborted) return;
    }
    await change({ action: 'close', pluginId, viewId, tabId, resourceId: resource.id, choice, confirmed: choice === 'terminate' }, original, extensionRevision);
    if (signal.aborted) return;
    if (choice === 'background') toast.success(`${t('title')} · ${resource.name} · ${resource.id.slice(0, 8)}`);
    setDecision(undefined);
    onClose();
  });
  const close = (terminate = false) => {
    if (saving) return;
    if (!bound || !data) return onClose();
    setFailed(false);
    setSaved(false);
    setRemember(false);
    const selection = { resource: bound, snapshot: data, terminate: terminate || effective === 'terminate' };
    if (!terminate && effective === 'background' && background && canTerminate(bound, pluginId, viewId, tabId) && bound.status === 'running') {
      void closeWith(selection, 'background', false);
    } else setDecision(selection);
  };
  const options = data?.resources.filter((r) => r.status === 'running') ?? [];
  const exclusive = decision && canTerminate(decision.resource, pluginId, viewId, tabId);
  const outdated = decision && (decision.snapshot.revision !== data?.revision || decision.snapshot.extensionRevision !== snapshot.revision);
  const header = <>
    <fieldset disabled={saving} className="space-y-2 border-b p-3 text-sm">
      {(failed || error) && <p className="text-destructive" role="alert">{t('failed')}</p>}
      {!data ? <Button onClick={() => refresh()}>{error ? common('retry') : common('loading')}</Button>
        : bound ? <div className="flex flex-wrap items-center gap-2">
          <span className="truncate">{bound.name} · {bound.id.slice(0, 8)} · {t(bound.status)}</span>
          <Button size="sm" variant="outline" disabled={bound.status !== 'running'} onClick={() => setConsoleOpen(!consoleOpen)}>{t('console')}</Button>
        </div> : <>
          <p>{t(view.resource.binding)}</p>
          {acquire.includes('create') && <Button onClick={() => run(async () => {
            await change({ action: 'create', pluginId, viewId, tabId, requestId: nanoid() }, data);
          })}>{t('create')}</Button>}
          {acquire.includes('attach') && <div className="flex flex-wrap gap-2">
            <select className="min-w-0 flex-1 rounded border bg-background p-1" aria-label={t('attach')} value={attach} onChange={(e) => setAttach(e.target.value)}>
              <option value="">{t('attach')}</option>
              {options.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.id.slice(0, 8)}</option>)}
            </select>
            <Button variant="outline" disabled={!options.some((r) => r.id === attach)} onClick={() => run(async () => {
              await change({ action: 'attach', pluginId, viewId, tabId, resourceId: attach }, data);
            })}>{common('confirm')}</Button>
          </div>}
        </>}
    </fieldset>
    {consoleOpen && bound?.status === 'running' && <div className="h-[40dvh] min-h-24"><ResourceConsole id={bound.id} onEnded={() => void refresh()} /></div>}
    {decision && <Dialog open onOpenChange={(open) => { if (!open && !saving) setDecision(undefined); }}>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>{t('close')}</DialogTitle>
        <TerminalDetails resource={decision.resource} />
        <p className="text-sm">{exclusive ? t('interrupt') : t('protected')}</p>
        {(failed || outdated) && <p className="text-sm text-destructive" role="alert">{saved ? t('saved') : t('failed')}</p>}
        {exclusive && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />{t('remember')}</label>}
        <fieldset disabled={saving || outdated} className="flex flex-wrap gap-2">
          {exclusive ? <>
            {background && <Button variant="outline" onClick={() => closeWith(decision, 'background', remember)}>{t('background')}</Button>}
            <Button variant={decision.terminate ? 'destructive' : 'outline'} onClick={() => closeWith(decision, 'terminate', remember)}>{t('terminate')}</Button>
          </> : <Button onClick={() => closeWith(decision, 'detach', false)}>{t('detach')}</Button>}
        </fieldset>
        <Button variant="ghost" disabled={saving} onClick={() => setDecision(undefined)}>{common('cancel')}</Button>
      </DialogContent>
    </Dialog>}
  </>;
  return children({ header, close, busy: saving || !!decision || consoleOpen, loading: !data && !error, bindingId: binding?.bindingId, preparing: !data || (!!bound && bound.status !== 'running') || (!bound && view.resource.binding === 'required') });
};
