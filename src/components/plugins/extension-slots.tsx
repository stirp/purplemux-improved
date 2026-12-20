import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChartColumn, Code, Ellipsis, List, Play, Puzzle, RefreshCw, Search } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ContextMenuGroup, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator } from '@/components/ui/context-menu';
import { useSlotAction, useSlotItems } from '@/components/plugins/extension-actions';
import { usePublications } from '@/components/plugins/extension-status';
import { cn } from '@/lib/utils';
import type { TSlotName } from '@/lib/plugins/extensions';

export const slotLabels = {
  'workspace.actions': 'workspace', 'tab.actions': 'tab', 'tab.contextMenu': 'menu', 'status.items': 'status',
} as const;
const icons = { puzzle: Puzzle, 'refresh-cw': RefreshCw, search: Search, play: Play, list: List, code: Code, chart: ChartColumn };
const tones = { neutral: 'text-muted-foreground', success: 'text-ui-green', warning: 'text-ui-amber', error: 'text-destructive' };
type TRows = ReturnType<typeof useSlotItems>;
const Icon = ({ row }: { row: TRows[number] }) => {
  const Glyph = icons[row.slot.slot !== 'status.items' && row.slot.icon || 'puzzle'];
  return <Glyph className="size-3.5 shrink-0" />;
};

export const TabContextActions = ({ tabId }: { tabId: string }) => {
  const items = useSlotItems('tab.contextMenu');
  const { run } = useSlotAction();
  const t = useTranslations('settings.tabs');
  if (!items.length) return null;
  return <ContextMenuGroup>
    <ContextMenuSeparator />
    <ContextMenuLabel>{t('extensions')}</ContextMenuLabel>
    {items.map((row) => <ContextMenuItem key={row.key} title={row.id} disabled={row.disabled}
      className="max-w-72" onClick={() => run(row, tabId)}>
      <Icon row={row} /><span className="truncate">{row.slot.title}</span>
    </ContextMenuItem>)}
  </ContextMenuGroup>;
};

const useStatuses = (mobile: boolean) => {
  const items = useSlotItems('status.items', mobile);
  const publications = usePublications();
  return items.map((row) => {
    let text = row.slot.title;
    let tone = row.slot.slot === 'status.items' ? row.slot.tone : undefined;
    for (const publication of publications.values()) {
      if (publication.workspaceId !== row.workspaceId || publication.pluginId !== row.id) continue;
      const update = publication.values.find((v) => v.id === row.slot.id);
      if (update) { text = update.text; tone = update.tone; }
    }
    return { ...row, text, color: tones[tone ?? 'neutral'] };
  });
};

const StatusItems = ({ items, mobile, close }: { items: ReturnType<typeof useStatuses>; mobile: boolean; close?: () => void }) => {
  const { run } = useSlotAction(mobile);
  return items.map((row) => {
    const title = `${row.slot.title} · ${row.id}`;
    const style = cn('flex min-w-0 shrink-0 items-center gap-1.5 px-2', row.color,
      mobile ? 'min-h-11 w-full' : 'h-6 max-w-64 text-xs');
    const content = <><span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" /><span className="truncate">{row.text}</span></>;
    return row.command ? <button key={row.key} disabled={row.disabled} title={title} className={cn(style, 'hover:bg-accent disabled:opacity-50')}
      onClick={() => { close?.(); run(row); }}>{content}</button> :
      <span key={row.key} title={title} className={style}>{content}</span>;
  });
};

export const ExtensionStatusBar = () => {
  const items = useStatuses(false);
  const t = useTranslations('settings.slots');
  if (!items.length) return null;
  return <div role="group" aria-label={t('status')} className="flex shrink-0 items-center overflow-x-auto border-t bg-muted/30 px-1">
    <StatusItems items={items} mobile={false} />
  </div>;
};

interface IGroup { name: TSlotName; rows: TRows }
const More = ({ groups, tabId, statuses, mobile, className }: {
  groups: IGroup[]; tabId?: string; statuses?: ReturnType<typeof useStatuses>; mobile: boolean; className?: string;
}) => {
  const [open, setOpen] = useState(false);
  const t = useTranslations('settings.slots');
  const plugins = useTranslations('settings.tabs');
  const { run } = useSlotAction(mobile);
  const close = () => setOpen(false);
  if (!groups.some((group) => group.rows.length) && !statuses?.length) return null;
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger aria-label={plugins('extensions')} className={cn('flex shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent', className)}>
      <Ellipsis className="size-4" />
    </PopoverTrigger>
    <PopoverContent align="end" className="max-h-[65dvh] max-w-[90vw] gap-1 overflow-y-auto p-1.5" onClick={(event) => event.stopPropagation()}>
      {groups.map(({ rows, name }) => rows.length > 0 && <div key={name}>
        <div className="px-2 py-1 text-xs font-medium text-muted-foreground">{t(slotLabels[name])}</div>
        {rows.map((row) => <button key={row.key} disabled={row.disabled} title={row.id}
          className="flex min-h-11 w-full items-center gap-2 rounded px-2 text-left hover:bg-accent disabled:opacity-50 md:min-h-8"
          onClick={() => { close(); run(row, name === 'workspace.actions' ? undefined : tabId); }}>
          <Icon row={row} /><span className="min-w-0 [overflow-wrap:anywhere]">{row.slot.title}</span>
        </button>)}
      </div>)}
      {!!statuses?.length && <div>
        <div className="px-2 py-1 text-xs font-medium text-muted-foreground">{t('status')}</div>
        <StatusItems items={statuses} mobile close={close} />
      </div>}
    </PopoverContent>
  </Popover>;
};

export const MobileExtensionMenu = ({ tabId }: { tabId?: string }) => {
  const workspace = useSlotItems('workspace.actions', true);
  const actions = useSlotItems('tab.actions', true);
  const menu = useSlotItems('tab.contextMenu', true);
  const statuses = useStatuses(true);
  return <More className="size-11" tabId={tabId} statuses={statuses} mobile groups={[
    { name: 'workspace.actions', rows: workspace }, { name: 'tab.actions', rows: tabId ? actions : [] }, { name: 'tab.contextMenu', rows: tabId ? menu : [] },
  ]} />;
};

export const ExtensionToolbar = ({ tabId }: { tabId?: string }) => {
  const name = tabId ? 'tab.actions' : 'workspace.actions';
  const rows = useSlotItems(name);
  const { run } = useSlotAction();
  if (!rows.length) return null;
  const compact = tabId ? '@min-[520px]/pane:hidden' : '@min-[840px]/workbench:hidden';
  const expanded = tabId ? '@min-[520px]/pane:flex' : '@min-[840px]/workbench:flex';
  const limit = tabId ? 2 : 3;
  return <>
    <More className={cn('size-7', compact)} groups={[{ name, rows }]} tabId={tabId} mobile={false} />
    <div className={cn('hidden shrink-0 items-center gap-0.5', expanded)}>
      {rows.slice(0, limit).map((row) => <button key={row.key} title={`${row.slot.title} · ${row.id}`} aria-label={row.slot.title}
        disabled={row.disabled} className="flex size-7 items-center justify-center rounded text-muted-foreground hover:bg-accent disabled:opacity-50"
        onClick={(event) => { event.stopPropagation(); run(row, tabId); }}>
        <Icon row={row} />
      </button>)}
      <More className="size-7" groups={[{ name, rows: rows.slice(limit) }]} tabId={tabId} mobile={false} />
    </div>
  </>;
};
