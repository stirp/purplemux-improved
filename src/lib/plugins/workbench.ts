import { z } from 'zod';
import { RpcError } from '@/lib/plugins/rpc';
import { collectAllTabs } from '@/lib/layout-tree';
import { usesTerminal } from '@/lib/plugins/panels';
import type { ILayoutData } from '@/types/terminal';
import { orderedSlotNames, panelDocks, rendererKind, type TExtensions, type TSlotName } from '@/lib/plugins/extensions';

export const actions = ['editor', 'splitRight', 'splitDown', 'equalize', 'git'] as const;
export const docks = ['panel.right', 'panel.bottom', 'sidebar.views'] as const;
export const gitPlacements = [...docks, 'window.detached'] as const;
export const presets = ['default', 'focus', 'reading'] as const;
export type TAction = typeof actions[number];
export type TDock = typeof docks[number];
export type TDevice = 'desktop' | 'mobile';

export const gitTarget = (layout: ILayoutData | undefined, session: string) =>
  layout?.diffSettings?.panelOpen ? collectAllTabs(layout.root)
    .find((tab) => tab.sessionName === session && usesTerminal(tab.panelType)) : undefined;

const scope = z.union([z.enum(['global', 'desktop', 'mobile']), z.templateLiteral(['workspace:', z.string().regex(/^ws-[\w-]+$/)])]);
export type TScope = z.infer<typeof scope>;
const action = z.enum(actions);
const id = z.string().regex(/^[\w.-]{1,128}$/);
const viewKey = z.string().regex(/^[a-z][a-z0-9.-]{1,99}\/[a-z][a-z0-9-]{0,47}$/);
const rendererSelection = z.string().regex(/^[a-z][a-z0-9.-]{1,99}\/[a-z][a-z0-9-]{0,47}$/);
const viewOptions = z.strictObject({
  visible: z.boolean().optional(), dock: z.enum(['panel.right', 'panel.bottom']).optional(),
}).refine((v) => v.visible !== undefined || v.dock !== undefined);
export type TViewOptions = z.infer<typeof viewOptions>;
const uniqueKeys = z.array(viewKey).min(1).refine((ids) => new Set(ids).size === ids.length);
const slotLayout = z.partialRecord(z.enum(orderedSlotNames), z.strictObject({
  visible: z.record(viewKey, z.boolean()).optional(), order: uniqueKeys.optional(),
}).refine((group) => group.order || Object.keys(group.visible ?? {}).length));
export type TSlotLayout = z.infer<typeof slotLayout>;
const viewLayout = {
  views: z.record(viewKey, viewOptions).optional(),
  viewOrder: uniqueKeys.optional(),
  slots: slotLayout.optional(),
};
const stored = z.strictObject({
  ...viewLayout,
  visible: z.record(id, z.boolean()).optional(),
  order: z.array(id).optional(),
  dock: z.enum(docks).optional(),
  primary: viewKey.nullable().optional(),
  renderers: z.record(z.string().regex(/^[a-z][a-z0-9.-]{0,63}$/), rendererSelection.nullable()).optional(),
});
export const workbenchSchema = z.strictObject({
  revision: z.int().nonnegative(),
  scopes: z.partialRecord(scope, stored),
});
export type TWorkbench = z.infer<typeof workbenchSchema>;
export const emptyWorkbench: TWorkbench = { revision: 0, scopes: {} };

// Only disk snapshots get best-effort recovery. Network payloads stay strict.
export const readStoredWorkbench = (value: unknown): TWorkbench => {
  const parsed = workbenchSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const restored: TWorkbench = { revision: 0, scopes: {} };
  if (!value || typeof value !== 'object') return restored;
  const { revision, scopes } = value as Record<string, unknown>;
  restored.revision = workbenchSchema.shape.revision.safeParse(revision).data ?? 0;
  if (!scopes || typeof scopes !== 'object') return restored;
  for (const [key, layer] of Object.entries(scopes)) {
    const name = scope.safeParse(key);
    if (!name.success || !layer || typeof layer !== 'object') continue;
    const { visible, order, dock, views, viewOrder, primary, renderers } = layer;
    const recovered: z.infer<typeof stored> = {};
    const slots = slotLayout.safeParse(layer.slots);
    if (slots.success) recovered.slots = slots.data;
    if (visible && typeof visible === 'object' && !Array.isArray(visible)) {
      recovered.visible = Object.fromEntries(Object.entries(visible)
        .filter(([key, flag]) => id.safeParse(key).success && typeof flag === 'boolean')) as Record<string, boolean>;
    }
    if (Array.isArray(order)) recovered.order = order.filter((key) => id.safeParse(key).success);
    if (docks.includes(dock)) recovered.dock = dock;
    if (views && typeof views === 'object' && !Array.isArray(views)) {
      recovered.views = {};
      for (const [key, value] of Object.entries(views)) {
        const parsed = viewOptions.safeParse(value);
        if (viewKey.safeParse(key).success && parsed.success) recovered.views[key] = parsed.data;
      }
    }
    if (Array.isArray(viewOrder)) {
      const valid = [...new Set<string>(viewOrder.filter((key) => viewKey.safeParse(key).success))];
      if (valid.length) recovered.viewOrder = valid;
    }
    if (primary === null || viewKey.safeParse(primary).success) recovered.primary = primary as string | null;
    if (renderers && typeof renderers === 'object' && !Array.isArray(renderers)) {
      const valid = Object.entries(renderers).filter(([kind, key]) =>
        rendererKind.safeParse(kind).success && (key === null || rendererSelection.safeParse(key).success));
      if (valid.length) recovered.renderers = Object.fromEntries(valid) as Record<string, string | null>;
    }
    if (Object.keys(recovered).length) restored.scopes[name.data] = recovered;
  }
  return restored;
};

const patch = z.strictObject({
  ...viewLayout,
  visible: z.partialRecord(action, z.boolean()).optional(),
  order: z.array(action).min(1).max(actions.length).refine((ids) => new Set(ids).size === ids.length).optional(),
  dock: z.enum(docks).optional(),
  primary: viewKey.nullable().optional(),
  renderers: z.record(z.string().regex(/^[a-z][a-z0-9.-]{0,63}$/), rendererSelection.nullable()).optional(),
}).refine((value) => value.order || value.dock || Object.keys(value.visible ?? {}).length || value.viewOrder ||
  Object.keys(value.views ?? {}).length || Object.keys(value.slots ?? {}).length ||
  value.primary !== undefined || Object.keys(value.renderers ?? {}).length);
export const updateSchema = z.strictObject({
  scope, expectedRevision: z.int().nonnegative(), patch: patch.nullable(), reset: z.boolean().optional(),
}).refine(({ scope, patch }) => scope !== 'mobile' || !patch ||
  (!patch.order && Object.keys(patch.visible ?? {}).every((key) => key === 'git') && Object.values(patch.views ?? {}).every((v) => !v.dock)));
export type TUpdate = z.infer<typeof updateSchema>;
export type TPatch = z.infer<typeof patch>;

export const validateViewLayout = (state: TExtensions, update: TUpdate) => {
  const patch = update.patch;
  if (patch?.primary) {
    const [id, viewId] = patch.primary.split('/');
    const item = state.plugins[id];
    const view = item?.release.manifest.contributes.views.find((candidate) => candidate.id === viewId);
    if (!item?.release.manifest.contributes.sidebar?.primary || item.release.manifest.contributes.sidebar.primary.viewId !== viewId ||
      !view?.placements.includes('sidebar.primary')) throw new RpcError('INVALID_INPUT');
  }
  for (const [kind, selection] of Object.entries(patch?.renderers ?? {})) {
    if (selection === null) continue;
    const [id, rendererId] = selection.split('/');
    const renderer = state.plugins[id]?.release.manifest.contributes.renderers?.find((candidate) =>
      candidate.id === rendererId && candidate.kind === kind);
    if (!renderer) throw new RpcError('INVALID_INPUT');
  }
  for (const name of orderedSlotNames) {
    const group = patch?.slots?.[name];
    if (!group) continue;
    const allowed = new Set(orderedSlots(state, {}, name, update.scope === 'mobile').map((row) => row.key));
    for (const key of [...Object.keys(group.visible ?? {}), ...group.order ?? []]) {
      if (!allowed.has(key)) throw new RpcError('INVALID_INPUT');
    }
  }
  for (const key of new Set([...Object.keys(patch?.views ?? {}), ...patch?.viewOrder ?? []])) {
    const [id, viewId] = key.split('/');
    const view = state.plugins[id]?.release.manifest.contributes.views.find((v) => v.id === viewId);
    const dock = patch?.views?.[key]?.dock;
    if (!view || (dock && !view.placements.includes(dock)) || (update.scope === 'mobile' && view.mobile === 'hidden')) {
      throw new RpcError('INVALID_INPUT');
    }
  }
};

const reorder = (prior: string[] = [], ids: string[]) => {
  const keys = new Set(ids);
  let index = 0;
  return prior.map((key) => keys.has(key) ? ids[index++] : key).concat(ids.slice(index));
};

export const mergeSlots = (prior: TSlotLayout = {}, changes: TSlotLayout = {}, preserveMissing = false) => {
  const slots = { ...prior };
  for (const name of orderedSlotNames) {
    const change = changes[name];
    if (!change) continue;
    const previous = prior[name];
    const group = { ...previous, ...change };
    if (change.visible) group.visible = { ...previous?.visible, ...change.visible };
    if (change.order && preserveMissing) group.order = reorder(previous?.order, change.order);
    slots[name] = group;
  }
  return slots;
};

export const orderedSlots = (state: TExtensions, slots: TSlotLayout, name: TSlotName, mobile: boolean) => {
  const group = slots[name];
  const positions = new Map(group?.order?.map((key, index) => [key, index]));
  return Object.entries(state.plugins).flatMap(([id, { release }]) => {
    const { contributes } = release.manifest;
    return (contributes.slots ?? []).flatMap((slot) => {
      if (slot.slot !== name) return [];
      const command = contributes.commands.find((cmd) => cmd.id === slot.commandId);
      const view = contributes.views.find((view) => view.id === command?.viewId);
      if (mobile && view?.mobile === 'hidden') return [];
      const key = `${id}/${slot.id}`;
      return [{ id, key, slot, command, view, visible: group?.visible?.[key] ?? true, position: positions.get(key) ?? Infinity }];
    });
  }).sort((a, b) => a.position - b.position || (a.slot.order ?? 100) - (b.slot.order ?? 100) ||
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
};

export const mergeViews = (prior?: Record<string, TViewOptions>, patch?: Record<string, TViewOptions>) => {
  const views = { ...prior };
  for (const [key, change] of Object.entries(patch ?? {})) views[key] = { ...views[key], ...change };
  return views;
};

export const presetPatch = (preset: typeof presets[number], mobile: boolean): TPatch => ({
  visible: mobile ? { git: preset === 'default' } : {
    git: preset === 'default', editor: preset === 'default',
    splitRight: preset !== 'reading', splitDown: preset !== 'reading', equalize: preset !== 'reading',
  },
  ...(!mobile && { order: [...actions] }),
  dock: preset === 'reading' ? 'panel.bottom' : 'panel.right',
});

export const mergeWorkbench = (current: TWorkbench, update: TUpdate): TWorkbench => {
  const { scope, patch, expectedRevision } = update;
  if (current.revision !== expectedRevision) throw new RpcError('STALE_REVISION');
  const scopes = { ...current.scopes };
  if (patch === null) {
    delete scopes[scope];
  } else {
    const prior = update.reset ? undefined : scopes[scope];
    const next = { ...prior, ...patch } as z.infer<typeof stored>;
    if (patch.views) next.views = mergeViews(prior?.views, patch.views);
    if (patch.viewOrder) next.viewOrder = reorder(prior?.viewOrder, patch.viewOrder);
    if (patch.slots) next.slots = mergeSlots(prior?.slots, patch.slots, true);
    if (patch.visible) next.visible = { ...prior?.visible, ...patch.visible };
    if (patch.order) {
      // Keep unavailable contributions in their previous slots.
      const queue = [...patch.order];
      const order = (prior?.order ?? []).flatMap((key) => {
        if (!action.safeParse(key).success) return [key];
        return queue.length ? [queue.shift()!] : [];
      });
      next.order = order.concat(queue);
    }
    if (patch.primary !== undefined) {
      next.primary = patch.primary;
    }
    if (patch.renderers) {
      const renderers = { ...prior?.renderers };
      for (const [kind, selection] of Object.entries(patch.renderers)) {
        renderers[kind] = selection;
      }
      if (Object.keys(renderers).length) next.renderers = renderers;
    }
    scopes[scope] = next;
  }
  return { revision: current.revision + 1, scopes };
};

export const resolveWorkbench = (data: TWorkbench, workspaceId?: string | null, device?: TDevice) => {
  const visible: Record<TAction, boolean> = { editor: true, splitRight: true, splitDown: true, equalize: true, git: true };
  let dock: TDock = 'panel.right';
  let order: readonly string[] = actions;
  let views: Record<string, TViewOptions> = {};
  let viewOrder: string[] = [];
  let slots: TSlotLayout = {};
  let primary: string | null | undefined;
  let rendererSelections: Record<string, string | null> = {};
  const scopes: TScope[] = ['global'];
  if (workspaceId) scopes.push(`workspace:${workspaceId}`);
  if (device) scopes.push(device);
  for (const key of scopes) {
    const layer = data.scopes[key];
    if (!layer) continue;
    for (const id of actions) visible[id] = layer.visible?.[id] ?? visible[id];
    dock = layer.dock ?? dock;
    order = layer.order ?? order;
    if (layer.views) views = mergeViews(views, layer.views);
    viewOrder = layer.viewOrder ?? viewOrder;
    if (layer.slots) slots = mergeSlots(slots, layer.slots);
    if (layer.primary !== undefined) primary = layer.primary;
    if (layer.renderers) rendererSelections = { ...rendererSelections, ...layer.renderers };
  }
  const sorted = [...new Set([...order, ...actions])].filter((id): id is TAction => actions.some((a) => a === id));
  return { visible, dock, order: sorted, views, viewOrder, slots, primary, rendererSelections };
};

export const orderedViews = (state: TExtensions, layer: Pick<ReturnType<typeof resolveWorkbench>, 'views' | 'viewOrder'>, mobile: boolean) => {
  const positions = new Map(layer.viewOrder.map((key, i) => [key, i]));
  return Object.entries(state.plugins).flatMap(([id, { release }]) =>
    release.manifest.contributes.views.filter((view) => !mobile || view.mobile === 'fullscreen').map((view) => {
      const key = `${id}/${view.id}`;
      const prefs = layer.views[key];
      const docks = panelDocks(view);
      const dock = prefs?.dock && docks.includes(prefs.dock) ? prefs.dock : docks[0];
      return { id, view, key, docks, dock, visible: prefs?.visible ?? true, position: positions.get(key) ?? Infinity };
    })).sort((a, b) => a.position - b.position);
};
