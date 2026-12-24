import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowDown, ArrowUp, GripVertical, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import useIsMobile from '@/hooks/use-is-mobile';
import { useWorkbenchStore } from '@/hooks/use-workbench';
import { useExtensions } from '@/hooks/use-extensions';
import { platform } from '@/hooks/use-extensions';
import { orderedSlotNames } from '@/lib/plugins/extensions';
import { messageRendererCandidates, primarySidebarCandidates } from '@/lib/plugins/contributions';
import { slotLabels } from '@/components/plugins/extension-slots';
import { RpcError } from '@/lib/plugins/rpc';
import {
  docks, mergeSlots, mergeViews, mergeWorkbench, orderedSlots, orderedViews, presetPatch, presets, resolveWorkbench,
  type TAction, type TDock, type TPatch, type TScope, type TUpdate, type TWorkbench,
} from '@/lib/plugins/workbench';

const selectClass = 'min-h-11 min-w-0 max-w-full rounded-md border bg-background px-2 text-sm md:min-h-8';
const dockLabels = { 'sidebar.views': 'sidebar', 'panel.right': 'right', 'panel.bottom': 'bottom' } as const;

const WorkbenchSettings = () => {
  const workspace = useWorkspaceStore((s) => s.workspaces.find((ws) => ws.id === s.activeWorkspaceId));
  return <WorkbenchEditor key={workspace?.id} workspace={workspace} />;
};

const WorkbenchEditor = ({ workspace }: { workspace?: { id: string; name: string } }) => {
  const t = useTranslations('settings.workbench');
  const tt = useTranslations('terminal');
  const slots = useTranslations('settings.slots');
  const common = useTranslations('common');
  const { snapshot, status, save, refresh } = useWorkbenchStore();
  const extensions = useExtensions((s) => s.snapshot);
  const device = useIsMobile() ? 'mobile' : 'desktop';
  const workspaceScope: TScope | undefined = workspace && `workspace:${workspace.id}`;
  const [selected, setScope] = useState<TScope>();
  const [draft, setDraft] = useState<{ base: TWorkbench; change: TUpdate }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<'conflict' | 'failed'>();
  const dragging = useRef<TAction | null>(null);
  const scope = draft?.change.scope ?? selected ?? (snapshot.scopes[device] ? device
    : workspaceScope && snapshot.scopes[workspaceScope] ? workspaceScope : 'global');
  const mobile = scope === 'mobile';
  const preview = draft ? mergeWorkbench(draft.base, draft.change) : snapshot;
  const layer = resolveWorkbench(preview, scope === 'global' ? null : workspace?.id,
    scope === 'desktop' || mobile ? scope : undefined);
  const panels = extensions ? orderedViews(extensions, layer, mobile) : [];
  const primarySidebars = extensions ? primarySidebarCandidates(extensions, workspace?.id, platform) : [];
  const rendererKinds = ['tool-result', 'tool-result.command'] as const;
  const conflict = error === 'conflict' || (draft && draft.base.revision !== snapshot.revision);
  const labels = {
    editor: tt('openEditor'), splitRight: tt('splitVertical'), splitDown: tt('splitHorizontal'),
    equalize: tt('equalSplit'), git: t('git'),
  };
  const edit = (patch: TPatch | null, replace = false) => {
    const base = draft?.base ?? snapshot;
    const prior = replace ? undefined : draft?.change.patch;
    const changes = patch && { ...prior, ...patch };
    if (changes && patch?.visible) changes.visible = { ...prior?.visible, ...patch.visible };
    if (changes && patch?.views) changes.views = mergeViews(prior?.views, patch.views);
    if (changes && patch?.slots) changes.slots = mergeSlots(prior?.slots, patch.slots);
    if (changes && patch?.renderers) changes.renderers = { ...prior?.renderers, ...patch.renderers };
    setDraft({ base, change: {
      scope, expectedRevision: base.revision, patch: changes, reset: !patch || draft?.change.reset,
    } });
  };
  const move = (id: TAction, index: number) => {
    const order = layer.order.filter((key) => key !== id);
    order.splice(index, 0, id);
    edit({ order });
  };
  const discard = () => {
    setError(undefined);
    setDraft(undefined);
  };
  const apply = async () => {
    if (!draft || saving) return;
    setSaving(true);
    try {
      await save({ ...draft.change, expectedRevision: conflict ? snapshot.revision : draft.base.revision });
      discard();
      toast.success(common('saved'), { position: 'bottom-center' });
    } catch (cause) {
      if (cause instanceof RpcError && cause.code === 'CANCELLED') return discard();
      if (cause instanceof RpcError && cause.code === 'STALE_REVISION') {
        setError('conflict');
        await refresh();
      } else setError('failed');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-4 text-sm">
      <label className="flex flex-wrap items-center justify-between gap-2">
        {t('scope')}
        <select className={selectClass} value={scope} disabled={saving || !!draft}
          onChange={(event) => setScope(event.target.value as TScope)}>
          <option value="global">{t('global')}</option>
          {workspace && <option value={`workspace:${workspace.id}`}>{t('workspace')} · {workspace.name}</option>}
          <option value="desktop">{t('desktop')}</option>
          <option value="mobile">{t('mobile')}</option>
        </select>
      </label>
      <p className="text-xs leading-relaxed text-muted-foreground">{t('priority')}</p>
      {status === 'unavailable' && (
        <div role="alert">{t('unavailable')} <Button variant="outline" onClick={refresh}>{common('retry')}</Button></div>
      )}
      <fieldset className="min-w-0 space-y-3" disabled={saving || (!draft && status !== 'ready')}>
        <div className="flex flex-wrap gap-2">
          {presets.map((key) => (
            <Button key={key} variant="outline" className="min-h-11 md:min-h-8" onClick={() => edit(presetPatch(key, mobile), true)}>
              {t(key)}
            </Button>
          ))}
        </div>
        <div className="rounded-lg border bg-muted/30 p-3">
          <div className="mb-2 text-xs text-muted-foreground">{t('preview')}</div>
          <div className="flex flex-wrap gap-1 text-xs" aria-live="polite">
            {layer.order.filter((id) => layer.visible[id] && (!mobile || id === 'git')).map((id) => (
              <span key={id} className="rounded border bg-background px-2 py-1">
                {labels[id]}{id === 'git' && ` · ${t(dockLabels[layer.dock])}`}
              </span>
            ))}
            {!layer.order.some((id) => layer.visible[id] && (!mobile || id === 'git')) && t('hidden')}
          </div>
        </div>
        <div className="divide-y">
          {layer.order.map((id, index) => mobile && id !== 'git' ? null : (
            <div key={id} className="flex min-h-11 items-center gap-1 py-1"
              onDragOver={(event) => { if (dragging.current) event.preventDefault(); }}
              onDrop={(event) => {
                event.preventDefault();
                if (dragging.current && !saving) move(dragging.current, index);
                dragging.current = null;
              }}>
              {!mobile && (
                <span draggable={!saving} className="cursor-grab p-1 text-muted-foreground"
                  onDragStart={(event) => {
                    dragging.current = id;
                    event.dataTransfer.setData('text/plain', id);
                  }} onDragEnd={() => { dragging.current = null; }}>
                  <GripVertical size={15} />
                </span>
              )}
              <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-between gap-1 pr-2 md:min-h-8">
                <span className="break-words">{labels[id]}</span>
                <Switch checked={layer.visible[id]} aria-label={labels[id]}
                  onCheckedChange={(value) => edit({ visible: { [id]: value } })} />
              </label>
              {!mobile && (['up', 'down'] as const).map((dir) => {
                const target = index + (dir === 'up' ? -1 : 1);
                return (
                  <Button key={dir} size="icon" variant="ghost" className="size-11 md:size-8"
                    aria-label={`${t(dir)} · ${labels[id]}`} disabled={target < 0 || target >= layer.order.length}
                    onClick={() => move(id, target)}>
                    {dir === 'up' ? <ArrowUp /> : <ArrowDown />}
                  </Button>
                );
              })}
            </div>
          ))}
        </div>
        <label className="flex flex-wrap items-center justify-between gap-2">
          {t('dock')}
          <select className={selectClass} value={layer.dock} onChange={(event) => edit({ dock: event.target.value as TDock })}>
            {docks.map((dock) => <option key={dock} value={dock}>{t(dockLabels[dock])}</option>)}
          </select>
        </label>
        <p className="text-xs text-muted-foreground">{t('mapping')}</p>
        {!!panels.length && <div className="divide-y">
          {panels.map(({ key, id, view, visible, docks, dock }, index) =>
            <div key={key} className="flex flex-wrap items-center gap-2 py-2">
              <label className="flex min-w-0 flex-1 items-center gap-2">
                <Switch checked={visible} aria-label={view.title} onCheckedChange={(value) => edit({ views: { [key]: { visible: value } } })} />
                <span className="min-w-0 [overflow-wrap:anywhere]">{view.title}<small className="block text-muted-foreground">{id}</small></span>
              </label>
              {!mobile && docks.length > 0 && <select className={selectClass} aria-label={view.title} disabled={docks.length === 1} value={dock}
                onChange={(e) => edit({ views: { [key]: { dock: e.target.value as typeof dock } } })}>
                {docks.map((v) => <option key={v} value={v}>{t(dockLabels[v])}</option>)}
              </select>}
              {(['up', 'down'] as const).map((dir) => {
                const target = index + (dir === 'up' ? -1 : 1);
                return <Button key={dir} size="icon" variant="ghost" className="size-11 md:size-8"
                  aria-label={`${t(dir)} · ${view.title}`} disabled={target < 0 || target >= panels.length}
                  onClick={() => {
                    const viewOrder = panels.map((panel) => panel.key);
                    viewOrder.splice(index, 1);
                    viewOrder.splice(target, 0, key);
                    edit({ viewOrder });
                  }}>
                  {dir === 'up' ? <ArrowUp /> : <ArrowDown />}
                </Button>;
              })}
            </div>)}
        </div>}
        {!!extensions && (
          <section className="space-y-3 border-t pt-3">
            <h3 className="font-medium">{t('sidebar')}</h3>
            <label className="flex flex-wrap items-center justify-between gap-2">
              <span>{t('sidebar')}</span>
              <select className={selectClass} value={layer.primary ?? ''} onChange={(event) =>
                edit({ primary: event.target.value || null })}>
                <option value="">{t('default')}</option>
                {primarySidebars.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}
              </select>
            </label>
            {rendererKinds.map((kind) => {
              const candidates = messageRendererCandidates(extensions, workspace?.id, platform, kind);
              return <label key={kind} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words">{kind}</span>
                <select className={selectClass} value={layer.rendererSelections[kind] ?? ''} onChange={(event) =>
                  edit({ renderers: { [kind]: event.target.value || null } })}>
                  <option value="">{t('default')}</option>
                  {candidates.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}
                </select>
              </label>;
            })}
          </section>
        )}
        {extensions && orderedSlotNames.map((name) => {
          const rows = orderedSlots(extensions, layer.slots, name, mobile);
          if (!rows.length) return null;
          return <section key={name} className="divide-y">
            <h3 className="py-2 font-medium">{slots(slotLabels[name])}</h3>
            {rows.map(({ key, slot, id, visible }, index) => <div key={key} className="flex items-center gap-2 py-1">
              <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 md:min-h-8">
                <Switch checked={visible} aria-label={slot.title}
                  onCheckedChange={(value) => edit({ slots: { [name]: { visible: { [key]: value } } } })} />
                <span className="min-w-0 [overflow-wrap:anywhere]">{slot.title}<small className="block text-muted-foreground">{id}</small></span>
              </label>
              {(['up', 'down'] as const).map((dir) => {
                const target = index + (dir === 'up' ? -1 : 1);
                return <Button key={dir} size="icon" variant="ghost" className="size-11 md:size-8"
                  aria-label={`${t(dir)} · ${slot.title}`} disabled={target < 0 || target >= rows.length}
                  onClick={() => {
                    const order = rows.map((row) => row.key);
                    order.splice(index, 1);
                    order.splice(target, 0, key);
                    edit({ slots: { [name]: { order } } });
                  }}>
                  {dir === 'up' ? <ArrowUp /> : <ArrowDown />}
                </Button>;
              })}
            </div>)}
          </section>;
        })}
      </fieldset>
      <div className="space-y-2 border-t bg-background py-3 md:-bottom-6 md:[@media(min-height:540px)]:sticky">
        {conflict && !saving && <p role="alert" className="text-ui-amber">{t('conflict')}</p>}
        {error === 'failed' && <p role="alert" className="text-destructive">{t('failed')}</p>}
        <div className="flex flex-wrap gap-2 [&_button]:min-h-11 md:[&_button]:min-h-8">
          <Button variant="ghost" className="mr-auto" disabled={saving || status !== 'ready'} onClick={() => edit(null)}>
            <RotateCcw />{t('reset')}
          </Button>
          {conflict && <Button variant="outline" disabled={saving} onClick={() => { discard(); void refresh(); }}>{t('reload')}</Button>}
          <Button variant="outline" disabled={!draft || saving} onClick={discard}>{common('cancel')}</Button>
          <Button disabled={!draft || saving || status !== 'ready'} onClick={apply}>{t(conflict ? 'reapply' : 'apply')}</Button>
        </div>
      </div>
    </div>
  );
};

export default WorkbenchSettings;
