import { useState, type ComponentType } from 'react';
import { useTranslations } from 'next-intl';
import dayjs from 'dayjs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { platform } from '@/hooks/use-extensions';
import { checkPlugins, updateCall, usePluginCheck } from '@/hooks/use-plugin-updates';
import { type TExtensionSnapshot, type TInstalled, type TRelease } from '@/lib/plugins/extensions';
import { indexUrl, updateChannel, updateMode, type TSubscription, type TUpdateSource } from '@/lib/plugins/update-source';
import { catalogSchema, latestRelease, updatePreview, type TSignedIndex, type TUpdatePreview, type TUpdateRequest } from '@/lib/plugins/update-contract';

interface IControls {
  busy: boolean;
  node: string | null;
  snapshot: TExtensionSnapshot;
  run: (action: (signal: AbortSignal) => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
  Details: ComponentType<{ release: TRelease }>;
}

export const PluginRequirements = ({ engines, blocked }: {
  engines: { purplemux?: string; pluginApi: string }; blocked?: string;
}) => {
  const t = useTranslations('settings.pluginUpdates');
  return <p className={`text-xs [overflow-wrap:anywhere] ${blocked ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}>
    {blocked && <strong>v{blocked} · {t('incompatible')} · </strong>}
    {t('requires')} · purplemux-improved {engines.purplemux ?? t('undeclared')} · Plugin API {engines.pluginApi}
  </p>;
};

const OfficialKey = ({ expected, value, onChange }: {
  expected: string; value: string; onChange: (value: string) => void;
}) => {
  const t = useTranslations('settings.pluginUpdates');
  const mismatch = !!value && value !== expected;
  return <label className="block space-y-1">
    <span>{t('officialKey')}</span>
    <Input value={value} autoComplete="off" spellCheck={false} dir="ltr" aria-invalid={mismatch}
      onChange={(event) => onChange(event.target.value.trim())} />
    {mismatch && <span role="alert" className="text-destructive">{t('keyMismatch')}</span>}
  </label>;
};

const Candidate = ({ controls, id, source, sha256, item }: {
  controls: IControls; id: string; source: TUpdateSource; sha256: string; item?: TInstalled;
}) => {
  const { run, node, snapshot, refresh, Details } = controls;
  const t = useTranslations('settings.pluginUpdates');
  const extensions = useTranslations('settings.extensions');
  const common = useTranslations('common');
  const [key, setKey] = useState('');
  const firstInstall = !item && source.provider === 'official';
  const [preview, setPreview] = useState<{ info: TUpdatePreview; revision: number; hash: string }>();
  const info = preview?.revision === snapshot.revision && preview.hash === sha256 ? preview.info : undefined;
  const submit = (action: 'preview' | 'install') => run(async (signal) => {
    const response = await updateCall(node, signal, {
      action, id, publicKey: action === 'install' && firstInstall ? key : source.publicKey,
      hash: item?.release.hash, platform, sha256, expectedRevision: snapshot.revision,
    });
    if (action === 'preview') setPreview({ info: updatePreview.parse(response), revision: snapshot.revision, hash: sha256 });
    else { setPreview(undefined); await refresh(); }
  });
  if (!info) return <Button size="sm" variant="outline" onClick={() => submit('preview')}>{t('preview')}</Button>;
  return <div className="w-full space-y-2 rounded-md border border-primary p-3 text-xs [overflow-wrap:anywhere]">
    <Details release={info.release} />
    {!firstInstall && <p>Ed25519 · {source.publicKey}</p>}
    {info.changelog.map((line, index) => <p key={index}>{line}</p>)}
    {!!info.added.length && <p className="font-semibold">+ {info.added.join(', ')}</p>}
    {!!info.reset.length && <p>{t('reset')} · {info.reset.join(', ')}</p>}
    {!!info.workspaces.length && <p>{t('affected')} · {info.workspaces.join(', ')}</p>}
    {!!info.conflicts.length && <p role="alert" className="text-destructive">{extensions('missing')} {info.conflicts.join(', ')}</p>}
    {!item && <p>{t('trust')}</p>}
    {firstInstall && <OfficialKey expected={source.publicKey} value={key} onChange={setKey} />}
    <div className="flex flex-wrap gap-2">
      <Button disabled={!!info.conflicts.length || (firstInstall && key !== source.publicKey)}
        className="h-auto min-h-9 whitespace-normal" onClick={() => submit('install')}>
        {extensions(item ? 'update' : 'install')}
      </Button>
      <Button variant="ghost" onClick={() => { setPreview(undefined); setKey(''); }}>{common('cancel')}</Button>
    </div>
  </div>;
};

const changePolicy = (controls: IControls, payload: TUpdateRequest) => controls.run(async (signal) => {
  await updateCall(controls.node, signal, payload);
  await controls.refresh();
});

const Subscribe = ({ controls, item, source }: { controls: IControls; item: TInstalled; source: TUpdateSource }) => {
  const t = useTranslations('settings.pluginUpdates');
  const { release } = item;
  const [key, setKey] = useState('');
  const official = source.provider === 'official';
  return <div className="space-y-2 text-xs [overflow-wrap:anywhere]">
    <p>{indexUrl(source, release.manifest.id)}</p>
    {official ? <OfficialKey expected={source.publicKey} value={key} onChange={setKey} /> : <p>Ed25519 · {source.publicKey}</p>}
    <p>{t('trust')}</p>
    <Button size="sm" variant="outline" disabled={controls.snapshot.safeMode || (official && key !== source.publicKey)} onClick={() => changePolicy(controls, {
      action: 'subscribe', id: release.manifest.id, hash: release.hash, expectedRevision: controls.snapshot.revision,
      official, publicKey: official ? key : source.publicKey,
    })}>{t('subscribe')}</Button>
  </div>;
};

export const PluginCatalog = ({ controls }: { controls: IControls }) => {
  const [catalog, setCatalog] = useState<TSignedIndex[]>();
  const [query, setQuery] = useState('');
  const t = useTranslations('settings.pluginUpdates');
  const common = useTranslations('common');
  const { run, node, snapshot } = controls;
  const { host } = snapshot;
  const items = catalog?.filter((entry) => `${entry.name} ${entry.pluginId}`.toLowerCase().includes(query.trim().toLowerCase()));
  const checkable = Object.values(snapshot.plugins).filter((item) => item.subscription && item.subscription.mode !== 'locked');
  return <div className="space-y-2">
    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
      {t('host')} · {host ? `purplemux-improved ${host.purplemux} · Plugin API ${host.pluginApi}` : t('unknownHost')}
    </p>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={snapshot.safeMode} onClick={() => {
        if (catalog) setCatalog(undefined);
        else void run(async (signal) => setCatalog(catalogSchema.parse(await updateCall(node, signal, { action: 'catalog' }))));
      }}>{catalog ? common('close') : t('catalog')}</Button>
      {!!checkable.length && <Button disabled={snapshot.safeMode} onClick={() => run(async (signal) => {
        await checkPlugins(node, signal, false);
      })}>{t('all')} ({checkable.length})</Button>}
    </div>
    {items && !snapshot.safeMode && <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
      <Input type="search" aria-label={common('search')} placeholder={common('search')} value={query} onChange={(event) => setQuery(event.target.value)} />
      {!items.length && <p>{common('noResults')}</p>}
      {items.map(({ pluginId, name, publicKey, releases }) => {
        const item = snapshot.plugins[pluginId];
        const source = { provider: 'official', publicKey } as const;
        const { release: latest, newest } = latestRelease(releases, 'stable', platform, undefined, host);
        return <section key={pluginId} className="space-y-2 border-t pt-2 [overflow-wrap:anywhere]">
          <h4 className="font-medium">{name} · {(latest ?? newest ?? releases[0]).version}</h4>
          <p className="text-xs text-muted-foreground">{pluginId}</p>
          {latest && <PluginRequirements engines={latest} />}
          {newest && newest !== latest && <PluginRequirements engines={newest} blocked={newest.version} />}
          {item?.subscription ? <p>{t('subscribed')} · {item.subscription.source.provider}</p> : !latest
            ? !newest && <p>{t('incompatible')}</p> : item
            ? <Subscribe item={item} source={source} controls={controls} />
            : <Candidate controls={controls} id={pluginId} source={source} sha256={latest.sha256} />}
        </section>;
      })}
    </div>}
  </div>;
};

export const PluginUpdates = ({ item, controls }: { item: TInstalled; controls: IControls }) => {
  const { node, snapshot, run } = controls;
  const { release, subscription } = item;
  const { id, updates } = release.manifest;
  const check = usePluginCheck(node, item);
  const t = useTranslations('settings.pluginUpdates');
  const app = useTranslations('settings.appUpdate');
  const common = useTranslations('common');
  const extensions = useTranslations('settings.extensions');
  const [confirm, setConfirm] = useState(false);
  if (!subscription) return updates ? <Subscribe controls={controls} item={item} source={updates} /> : null;
  const { source, channel, mode, skipped } = subscription;
  const configure = (policy: Omit<TSubscription, 'source'> | null) => {
    setConfirm(false);
    return changePolicy(controls, { action: 'configure', id, hash: release.hash, expectedRevision: snapshot.revision, policy });
  };
  const result = check?.result;
  const version = result?.release?.version ?? '';
  const available = result?.release && ['available', 'downloaded', 'review', 'skipped'].includes(result.status);
  return <div className="space-y-2 border-y py-3 text-xs [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center gap-2">
      <Select value={mode} disabled={controls.busy} onValueChange={(next) => {
        if (!next) return;
        if (next === 'auto') setConfirm(true);
        else void configure({ mode: next, channel, skipped });
      }}>
        <SelectTrigger aria-label={t('policy')} className="min-h-10 max-w-full"><SelectValue>{t(mode)}</SelectValue></SelectTrigger>
        <SelectContent className="w-max max-w-[calc(100vw-2rem)]">
          {updateMode.options.map((value) => <SelectItem key={value} value={value}>
            <span className="whitespace-normal">{t(value)}</span>
          </SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={channel} disabled={controls.busy} onValueChange={(next) => {
        if (next) void configure({ mode, channel: next });
      }}>
        <SelectTrigger aria-label={t('channel')} className="min-h-10 max-w-full"><SelectValue>{t(channel)}</SelectValue></SelectTrigger>
        <SelectContent className="w-max max-w-[calc(100vw-2rem)]">
          {updateChannel.options.map((value) => <SelectItem key={value} value={value}>{t(value)}</SelectItem>)}
        </SelectContent>
      </Select>
      <Button variant="outline" size="sm" disabled={snapshot.safeMode || mode === 'locked' || check?.busy}
        onClick={() => run(async (signal) => { await checkPlugins(node, signal, false, id); })}>
        {app(check?.busy ? 'checking' : 'check')}
      </Button>
    </div>
    {confirm && <div className="space-y-2">
      <p>{t('autoHint')}</p>
      <Button size="sm" onClick={() => configure({ mode: 'auto', channel, skipped })}>{common('confirm')}</Button>
      <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>{common('cancel')}</Button>
    </div>}
    <details>
      <summary className="cursor-pointer">{t('subscribed')} · {source.provider}</summary>
      <p>{indexUrl(source, id)}</p><p>Ed25519 · {source.publicKey}</p>
      <Button size="sm" variant="ghost" onClick={() => configure(null)}>{t('disconnect')}</Button>
    </details>
    {check?.error && <p role="alert" className="text-destructive">{check.error === 'INCOMPATIBLE_API' ? t('incompatible')
      : check.error === 'PLUGIN_DISABLED' ? t('disabled') : check.error === 'STALE_REVISION' ? extensions('conflict')
        : `${app('error')} · ${check.error}`}</p>}
    {result && <p role="status">{result.status === 'current' ? app('idle') : result.status === 'incompatible'
      ? `${t('incompatible')} · ${version}` : result.status === 'skipped' ? app('skipped', { version }) : result.status === 'installed'
        ? t('installed') : app('available', { version })} · {dayjs(result.checkedAt).format('YYYY-MM-DD HH:mm:ss')}</p>}
    {result?.release && <PluginRequirements engines={result.release} />}
    {result?.blocked && <PluginRequirements engines={result.blocked} blocked={result.blocked.version} />}
    {result?.status === 'downloaded' && <p>{app('ready')}</p>}
    {result?.status === 'review' && <p>{t('autoHint')}</p>}
    {!!skipped && <Button size="sm" variant="ghost" onClick={() => configure({ mode, channel })}>{t('restore')} · {skipped}</Button>}
    {available && result.release && !snapshot.safeMode && <div className="flex flex-wrap gap-2">
      <Candidate controls={controls} id={id} source={source} sha256={result.release.sha256} item={item} />
      {result.status !== 'skipped' && <Button size="sm" variant="ghost"
        onClick={() => configure({ mode, channel, skipped: version })}>{app('skip')}</Button>}
    </div>}
  </div>;
};
