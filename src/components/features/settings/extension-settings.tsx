import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useSlotAction } from '@/components/plugins/extension-actions';
import useIsMobile from '@/hooks/use-is-mobile';
import { TerminalManager } from '@/components/plugins/terminal-manager';
import { JobManager } from '@/components/plugins/job-manager';
import { PluginCatalog, PluginRequirements, PluginUpdates } from '@/components/plugins/plugin-updates';
import { hostCompatibility } from '@/lib/plugins/compatibility';
import { lifecycle, StopReview, type IReview } from '@/components/plugins/stop-review';
import { policy, type TCloseAction } from '@/lib/plugins/terminal-contract';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { platform, useExtensions } from '@/hooks/use-extensions';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import { isEnabled, packageLimitBytes, releaseSchema, resolveChain, type TRelease, type TSettingField, type TStopSelection } from '@/lib/plugins/extensions';
import type { TChange } from '@/lib/plugins/extension-management';
import { request } from '@/lib/plugins/rpc-client';
import { rpcError } from '@/lib/plugins/rpc';

const Details = ({ release }: { release: TRelease }) => {
  const t = useTranslations('settings.extensions');
  const jobs = useTranslations('settings.jobs');
  const { manifest, source, hash } = release;
  return <div className="space-y-1 text-xs break-words text-muted-foreground [overflow-wrap:anywhere]">
    <h3 className="text-sm font-semibold text-foreground">{manifest.name} · {manifest.version}</h3>
    <p>{manifest.id} · {source} · {manifest.platforms.join(' / ')}</p>
    <PluginRequirements engines={manifest.engines} />
    <p className="font-mono" title={hash}>SHA-256 {hash}</p>
    <p>{[...manifest.contributes.views, ...manifest.contributes.commands, ...manifest.contributes.slots ?? []].map((v) => v.title).join(' · ')}</p>
    {Object.keys(manifest.dependencies).length > 0 && <p>{t('dependencies')} · {Object.entries(manifest.dependencies).map(([id, v]) => `${id}@${v}`).join(', ')}</p>}
    {manifest.permissions.includes('workspace.read') && <p>{t('read')} (workspace.read)</p>}
    {manifest.permissions.includes('jobs.start') && <p>{jobs('title')} (jobs.start)</p>}
    {manifest.permissions.some((p) => p.startsWith('terminal.')) && <p className="text-foreground">{manifest.permissions.filter((p) => p.startsWith('terminal.')).join(' · ')}</p>}
    {manifest.entry.server && <p className="rounded-md bg-amber-500/10 p-2 text-foreground">{t('trust')}</p>}
  </div>;
};

export const createIntegerSettingSchema = (
  field: Extract<TSettingField, { type: 'integer' }>, invalidMessage: string,
) => z.object({
  value: z.number({ error: invalidMessage })
    .refine(Number.isSafeInteger, { message: invalidMessage })
    .min(field.minimum, { message: invalidMessage })
    .max(field.maximum, { message: invalidMessage }),
});

const IntegerSettingField = ({ field, keyName, label, style, value, save, t }: {
  field: Extract<TSettingField, { type: 'integer' }>;
  keyName: string; label: string; style: string; value: number;
  save: (settings: TRelease['settings']) => void;
  t: ReturnType<typeof useTranslations<'settings.workbench'>>;
}) => {
  const invalidMessage = t('integerInvalid', { minimum: field.minimum, maximum: field.maximum });
  const schema = createIntegerSettingSchema(field, invalidMessage);
  const { register, handleSubmit, formState: { errors } } = useForm<{ value: number }>({
    resolver: zodResolver(schema),
    defaultValues: { value },
  });
  const submit = handleSubmit(({ value: next }) => {
    if (next !== value) save({ [keyName]: next });
  });
  return <form key={`${keyName}/${value}`} className={style} noValidate onSubmit={submit}>
    <label className="flex flex-wrap items-center gap-2">{label}
      <Input {...register('value', { valueAsNumber: true })} required type="number" step={1} className="w-28"
        min={field.minimum} max={field.maximum} aria-invalid={!!errors.value} />
    </label>
    <Button type="submit" size="sm" variant="outline">{t('apply')}</Button>
    {errors.value?.message && <p role="alert" className="basis-full text-xs text-destructive">{errors.value.message}</p>}
  </form>;
};

const PluginFields = ({ release, workspaceId, onNavigate, save, available }: {
  release: TRelease; workspaceId?: string; onNavigate: () => void; available: boolean;
  save: (settings: TRelease['settings']) => void;
}) => {
  const { manifest, settings, hash } = release;
  const { contributes, id } = manifest;
  const mobile = useIsMobile();
  const { open } = useSlotAction(mobile);
  const router = useRouter();
  const t = useTranslations('settings.workbench');
  const sections = contributes.slots?.filter((slot) => slot.slot === 'settings.sections')
    .sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.id.localeCompare(b.id)) ?? [];
  const grouped = new Set(sections.flatMap((section) => section.schemaRef ?? []));
  const render = (key: string) => {
    const field = contributes.settings?.properties[key];
    if (!field) return null;
    const label = field.title ?? key;
    const value = settings[key] ?? field.default;
    const style = 'flex min-h-11 flex-wrap items-center justify-between gap-2 [overflow-wrap:anywhere] md:min-h-8';
    if (field.type === 'integer') return <IntegerSettingField key={key} field={field} keyName={key} label={label}
      style={style} value={Number(value)} save={save} t={t} />;
    return <label key={key} className={style}>{label}
      {field.type === 'boolean' ? <Switch checked={value === true} onCheckedChange={(next) => save({ [key]: next })} /> :
        <select className="min-h-9 max-w-full rounded border bg-background px-2" value={String(value)}
          onChange={(event) => save({ [key]: event.target.value })}>
          {field.enum.map((option) => <option key={option}>{option}</option>)}
        </select>}
    </label>;
  };
  return <>
    {!!Object.keys(settings).length && <p className="text-xs text-muted-foreground">{t('global')}</p>}
    {Object.keys(settings).filter((key) => !grouped.has(key)).map(render)}
    {sections.map((section) => {
      const view = contributes.views.find((v) => v.id === section.viewId);
      if (view && mobile && view.mobile === 'hidden') return null;
      return <section key={section.id} className="space-y-2 border-t pt-3">
        <h4 className="font-medium [overflow-wrap:anywhere]">{section.title}</h4>
        {section.schemaRef?.map(render)}
        {view && <Button variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal break-words md:min-h-8"
          disabled={!workspaceId || !available || router.pathname !== '/'}
          onClick={() => workspaceId && open({ workspaceId, id, hash, viewId: view.id }, onNavigate)}>{view.title}</Button>}
      </section>;
    })}
  </>;
};

const ExtensionSettings = ({ onNavigate }: { onNavigate: () => void }) => {
  const node = useActiveNodeIdStable();
  const workspace = useWorkspaceStore((s) => s.workspaces.find((ws) => ws.id === s.activeWorkspaceId));
  return <div className="space-y-3">
    <JobManager key={node} />
    <Editor key={JSON.stringify([node, workspace?.id])} node={node} workspace={workspace} onNavigate={onNavigate} />
  </div>;
};

const Editor = ({ node, workspace, onNavigate }: { onNavigate: () => void; node: string | null; workspace?: { id: string; name: string } }) => {
  const t = useTranslations('settings.extensions');
  const common = useTranslations('common');
  const tt = useTranslations('settings.terminals');
  const settings = useTranslations('settings');
  const wb = useTranslations('settings.workbench');
  const stop = useTranslations('settings.stop');
  const { snapshot, refresh, failed } = useExtensions();
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const [preview, setPreview] = useState<{ text: string; release: TRelease; revision: number }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [confirm, setConfirm] = useState<TChange>();
  const [review, setReview] = useState<IReview>();
  const prepared = useRef<string | undefined>(undefined);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => {
    pending.current?.abort();
    if (prepared.current) void lifecycle(node, { action: 'abort', operationId: prepared.current }, AbortSignal.timeout(5000)).catch(() => {});
  }, [node]);
  const run = async (fn: (signal: AbortSignal) => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    const controller = new AbortController();
    pending.current = controller;
    try { await fn(controller.signal); } catch (e) {
      const { code, message } = rpcError(e);
      if (code === 'CANCELLED') return;
      setError(code === 'JOBS_ACTIVE' ? settings('jobsBlocked') : code === 'TERMINALS_ACTIVE' ? settings('pluginUpdates.bound') :
        code === 'INCOMPATIBLE_API' ? `${settings('pluginUpdates.incompatible')} (${message})` :
        code === 'PLUGIN_DISABLED' ? settings('pluginUpdates.disabled') :
        code === 'STALE_REVISION' ? t('conflict') : code === 'DEPENDENCY_MISSING' ? t('missing') : `${t('failed')} (${message})`);
      if (code === 'STALE_REVISION') { setConfirm(undefined); setPreview(undefined); await refresh(); }
    } finally { setBusy(false); }
  };
  if (!snapshot) return failed ? <Button onClick={refresh}>{common('retry')}</Button> : <p>{common('loading')}</p>;
  const prepare = (release: TRelease, mode: TStopSelection['mode'], workspaceId?: string) => run(async (signal) => {
    const selection = { id: release.manifest.id, hash: release.hash, expectedRevision: snapshot.revision, mode, workspaceId };
    setConfirm(undefined);
    const initial = await lifecycle(node, { action: 'prepare', ...selection }, signal);
    prepared.current = initial.operationId;
    setReview({ selection, initial });
  });
  const finish = (cancelActive?: boolean) => run(async (signal) => {
    const operationId = prepared.current;
    prepared.current = undefined;
    setReview(undefined);
    await lifecycle(node, { action: cancelActive === undefined ? 'abort' : 'confirm', operationId, cancelActive }, signal);
    await refresh();
  });
  const save = (change: TChange['change'], release?: TRelease, revision = snapshot.revision) => run(async (signal) => {
    const install = change.action === 'install' || change.action === 'update';
    const body = JSON.stringify({ expectedRevision: revision, id: release?.manifest.id, hash: release?.hash, change });
    await request(install ? '/api/plugins/install' : '/api/plugins', node, signal, { method: install ? 'POST' : 'PATCH', body });
    setPreview(undefined);
    setConfirm(undefined);
    await refresh();
  });
  const inspect = (file: File) => run(async (signal) => {
    setPreview(undefined);
    setConfirm(undefined);
    if (file.size > packageLimitBytes) {
      setError(t('packageTooLarge', { limit: packageLimitBytes / 1024 / 1024 }));
      return;
    }
    const text = await file.text();
    if (signal.aborted) return;
    const release = releaseSchema.parse(await request('/api/plugins/install?format=2', node, signal, {
      method: 'POST', body: JSON.stringify({ source: file.name, text }),
    }));
    setPreview({ release, text, revision: snapshot.revision });
  });
  const current = preview && snapshot.plugins[preview.release.manifest.id];
  const action = current && current.release.hash !== preview?.release.hash ? 'update' : 'install';
  const controls = { node, snapshot, run, refresh, Details, busy };
  return <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
    <label className="flex items-center justify-between gap-3">{t('safe')}
      <Switch checked={snapshot.safeMode} onCheckedChange={(value) => save({ action: 'safeMode', value })} />
    </label>
    <PluginCatalog controls={controls} />
    {busy && <p role="status">{common('loading')}</p>}
    <label className="block space-y-2">{t('package')}
      <input type="file" accept=".pmux,.json" className="block w-full cursor-pointer rounded-lg border p-2 text-xs file:mr-2 file:font-semibold"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void inspect(file);
        }} />
    </label>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {preview && <section className="space-y-3 rounded-lg border border-primary p-3">
      {current && action === 'update' && <div className="border-b pb-3">
        <Details release={current.release} />
      </div>}
      <Details release={preview.release} />
      {preview.release.manifest.updates && <p className="text-xs [overflow-wrap:anywhere]">
        {preview.release.manifest.updates.provider} · Ed25519 · {preview.release.manifest.updates.publicKey}
      </p>}
      <div className="flex flex-wrap gap-2"><Button className="h-auto min-h-9 whitespace-normal" onClick={() => save({ action, source: preview.release.source, text: preview.text }, preview.release, preview.revision)}>{t(action)}</Button>
        <Button variant="ghost" onClick={() => setPreview(undefined)}>{common('cancel')}</Button></div>
    </section>}
    {Object.entries(snapshot.plugins).map(([id, item]) => {
      const { release, previous } = item;
      const blocked = hostCompatibility(release.manifest.engines, snapshot.host) === 'incompatible';
      const op = snapshot.stops?.find((s) => s.id === id);
      const phase = op && (snapshot.phases?.[op.operationId] ?? 'cleanup-pending');
      const ask = (change: TChange['change']) => setConfirm({ id, hash: release.hash, expectedRevision: snapshot.revision, change });
      const pendingChange = confirm?.id === id && confirm.hash === release.hash ? confirm.change : undefined;
      const inherited = workspaces.filter((ws) => !Object.hasOwn(item.overrides, ws.id)).map((ws) => ws.name);
      const toggle = (scope: string | null, label: string) => {
        const enabled = scope ? isEnabled(item, scope) : item.enabled;
        return <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 truncate">{label}</span>
          <div className="flex flex-wrap items-center gap-1">
            {scope && Object.hasOwn(item.overrides, scope) && <Button size="sm" variant="ghost" disabled={!!review || !!op}
              onClick={() => enabled && !item.enabled ? prepare(release, 'inherit', scope) : save({ action: 'inherit', scope }, release)}>{wb('reset')}</Button>}
            <Button size="sm" variant="outline" className="max-w-44 h-auto min-h-8 whitespace-normal" disabled={!!review || !!op || (!enabled && (blocked || snapshot.safeMode || !release.manifest.platforms.includes(platform)))}
              onClick={() => enabled ? prepare(release, scope ? 'workspace' : 'default', scope ?? undefined) : ask({ action: 'enable', scope, trust: true })}>
              {enabled ? t('disable') : t('enable')}
            </Button>
          </div>
        </div>;
      };
      const trace: string[] = [];
      let chainError;
      if (!op && workspace && isEnabled(item, workspace.id) && !snapshot.safeMode) {
        try { resolveChain(snapshot, id, workspace.id, platform, trace); } catch (error) {
          chainError = rpcError(error).code;
        }
      }
      const failure = snapshot.failures?.find((f) => f.workspaceId === workspace?.id && trace.at(-1)?.startsWith(`${f.id}@`));
      return <section key={id} className="space-y-3 rounded-lg border p-3">
        <Details release={release} />
        {blocked && <p role="alert" className="text-xs text-destructive">{settings('pluginUpdates.incompatible')}</p>}
        <PluginUpdates key={release.hash} controls={controls} item={item} />
        {failure && <div className="space-y-2 text-sm [overflow-wrap:anywhere]">
          <p className="text-destructive">{stop('failure', { plugin: trace.join(' → ') })}</p>
          <Button variant="outline" onClick={() => run(async (signal) => {
            try { await lifecycle(node, { action: 'activate', id, workspaceId: failure.workspaceId, expectedRevision: snapshot.revision, platform }, signal); }
            finally { if (!signal.aborted) await refresh(); }
          })}>{common('retry')}</Button>
        </div>}
        {!blocked && !failure && chainError && <p className="text-destructive [overflow-wrap:anywhere]">
          {chainError === 'INCOMPATIBLE_API' ? settings('pluginUpdates.incompatible') : t('missing')} {trace.join(' → ')}
        </p>}
        {workspace && toggle(workspace.id, workspace.name)}
        {toggle(null, `${wb('global')} · ${wb('default')}`)}
        <p className="text-xs break-words text-muted-foreground">{wb('default')} · {inherited.join(', ') || '—'}</p>
        {op && phase && <div className="space-y-2" role="status">
          <p>{stop(phase)} · {op.workspaceId ? workspaces.find((ws) => ws.id === op.workspaceId)?.name ?? op.workspaceId : stop(op.mode)}</p>
          {phase !== 'stopping' && <Button variant="outline" onClick={() => run(async (signal) => {
            await lifecycle(node, { action: 'retry', operationId: op.operationId }, signal);
            await refresh();
          })}>{common('retry')}</Button>}
        </div>}
        {(!op || phase === 'cleanup-pending') && (item.enabled || Object.values(item.overrides).some(Boolean)) &&
          <Button size="sm" variant="outline" disabled={!!review} className="h-auto min-h-8 whitespace-normal" onClick={() => prepare(release, 'all')}>{stop('all')}</Button>}
        {review?.selection.id === id && <StopReview review={review} node={node} onFinish={finish} />}
        {release.manifest.contributes.views.map(({ resource, title, id: viewId }) => {
          if (resource.kind !== 'terminal') return null;
          const rules = item.closePolicies?.[viewId];
          const selector = (scope: string | null) => <label className="flex flex-wrap items-center justify-between gap-2">
            <span>{scope ? workspace?.name : wb('global')}</span>
            <select className="min-h-9 max-w-full rounded border bg-background px-2" value={rules?.[scope ?? '*'] ?? (scope ? '' : 'ask')}
              onChange={(e) => save({ action: 'policy', viewId, scope, value: (e.target.value || null) as TCloseAction | null }, release)}>
              {scope && <option value="">{wb('default')} · {tt(policy(snapshot, id, viewId, '*'))}</option>}
              <option value="ask">{tt('ask')}</option>
              {resource.background && <option value="background">{tt('background')}</option>}
              <option value="terminate">{tt('terminate')}</option>
            </select>
          </label>;
          return <div className="space-y-2 border-t pt-3" key={viewId}>
            <strong>{title} · {tt('close')}</strong>
            <p className="text-xs text-muted-foreground">{tt(resource.binding)} · {resource.acquire.map((a) => tt(a)).join(' / ')}</p>
            {!resource.background && <p className="text-xs">{tt('noBackground')}</p>}
            {selector(null)}{workspace && selector(workspace.id)}
            <p className="text-xs text-muted-foreground">{tt('interrupt')}</p>
          </div>;
        })}
        {release.manifest.contributes.views.some((v) => v.resource.kind === 'terminal') && <TerminalManager pluginId={id} onNavigate={onNavigate} />}
        {(Object.keys(release.settings).length > 0 || release.manifest.contributes.slots?.some((slot) => slot.slot === 'settings.sections')) &&
        <PluginFields key={release.hash} release={release} workspaceId={workspace?.id} onNavigate={onNavigate}
          available={!!workspace && !op && !snapshot.safeMode && isEnabled(item, workspace.id) && !trace.length &&
            !snapshot.frozen?.some((row) => row.id === id && row.workspaceId === workspace.id)}
          save={(settings) => save({ action: 'settings', settings }, release)} />}
        <div className="flex flex-wrap gap-1">
          {previous && <Button variant="outline" size="sm" disabled={hostCompatibility(previous.manifest.engines, snapshot.host) === 'incompatible'}
            onClick={() => ask({ action: 'rollback' })}>{t('rollback')} · {previous.manifest.version}</Button>}
          <Button variant="ghost" size="sm" onClick={() => ask({ action: 'uninstall' })}>{t('uninstall')}</Button>
        </div>
        {pendingChange && confirm && <div className="space-y-2 rounded-md bg-muted p-3">
          <p>{t(pendingChange.action)} · {('scope' in pendingChange && pendingChange.scope) ? workspace?.name : wb('global')}</p>
          {pendingChange.action === 'rollback' && previous && <Details release={previous} />}
          <div className="flex gap-2"><Button onClick={() => save(pendingChange, release, confirm.expectedRevision)}>{common('confirm')}</Button>
            <Button variant="outline" onClick={() => setConfirm(undefined)}>{common('cancel')}</Button></div>
        </div>}
      </section>;
    })}
  </fieldset>;
};
export default ExtensionSettings;
