import { z } from 'zod';
import { RpcError } from '@/lib/plugins/rpc';
import { collectAllTabs } from '@/lib/layout-tree';
import { usesTerminal } from '@/lib/plugins/panels';
import type { ILayoutData } from '@/types/terminal';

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
const stored = z.strictObject({
  visible: z.record(id, z.boolean()).optional(),
  order: z.array(id).optional(),
  dock: z.enum(docks).optional(),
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
    const { visible, order, dock } = layer;
    const recovered: z.infer<typeof stored> = {};
    if (visible && typeof visible === 'object' && !Array.isArray(visible)) {
      recovered.visible = Object.fromEntries(Object.entries(visible)
        .filter(([key, flag]) => id.safeParse(key).success && typeof flag === 'boolean')) as Record<string, boolean>;
    }
    if (Array.isArray(order)) recovered.order = order.filter((key) => id.safeParse(key).success);
    if (docks.includes(dock)) recovered.dock = dock;
    if (Object.keys(recovered).length) restored.scopes[name.data] = recovered;
  }
  return restored;
};

const patch = z.strictObject({
  visible: z.partialRecord(action, z.boolean()).optional(),
  order: z.array(action).min(1).max(actions.length).refine((ids) => new Set(ids).size === ids.length).optional(),
  dock: z.enum(docks).optional(),
}).refine((value) => value.order || value.dock || Object.keys(value.visible ?? {}).length);
export const updateSchema = z.strictObject({
  scope, expectedRevision: z.int().nonnegative(), patch: patch.nullable(), reset: z.boolean().optional(),
}).refine(({ scope, patch }) => scope !== 'mobile' || !patch ||
  (!patch.order && Object.keys(patch.visible ?? {}).every((key) => key === 'git')));
export type TUpdate = z.infer<typeof updateSchema>;
export type TPatch = z.infer<typeof patch>;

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
    const next = { ...prior, ...patch };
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
    scopes[scope] = next;
  }
  return { revision: current.revision + 1, scopes };
};

export const resolveWorkbench = (data: TWorkbench, workspaceId?: string | null, device?: TDevice) => {
  const visible: Record<TAction, boolean> = { editor: true, splitRight: true, splitDown: true, equalize: true, git: true };
  let dock: TDock = 'panel.right';
  let order: readonly string[] = actions;
  const scopes: TScope[] = ['global'];
  if (workspaceId) scopes.push(`workspace:${workspaceId}`);
  if (device) scopes.push(device);
  for (const key of scopes) {
    const layer = data.scopes[key];
    if (!layer) continue;
    for (const id of actions) visible[id] = layer.visible?.[id] ?? visible[id];
    dock = layer.dock ?? dock;
    order = layer.order ?? order;
  }
  const sorted = [...new Set([...order, ...actions])].filter((id): id is TAction => actions.some((a) => a === id));
  return { visible, dock, order: sorted };
};
