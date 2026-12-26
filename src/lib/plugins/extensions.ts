import { z } from 'zod';
import { closePolicies, terminalDeclaration } from '@/lib/plugins/terminal-contract';
import { RpcError } from '@/lib/plugins/rpc';
import { declaredUpdates, subscription } from '@/lib/plugins/update-source';
import { hostCompatibility, hostRange, hostSchema } from '@/lib/plugins/compatibility';

export const packageLimitBytes = 8 * 1024 * 1024;
const localId = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/).refine((id) => id !== 'constructor', { message: 'RESERVED_ID' });
export const extensionId = z.string().max(100).regex(/^(?!core\.|builtin\.)[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/);
const version = z.string().max(32).regex(/^\d+\.\d+\.\d+$/);
const title = z.string().trim().min(1).max(100).regex(/^[^\p{Cc}\p{Cf}]+$/u);
const unique = (values: string[]) => new Set(values).size === values.length;
const fieldBase = { title: title.optional() };
const settingField = z.discriminatedUnion('type', [
  z.strictObject({ ...fieldBase, type: z.literal('boolean'), default: z.boolean() }),
  z.strictObject({ ...fieldBase, type: z.literal('integer'), default: z.int(), minimum: z.int(), maximum: z.int() }),
  z.strictObject({ ...fieldBase, type: z.literal('string'), default: title, enum: z.array(title).min(1).max(32).refine(unique, { message: 'DUPLICATE_ENUM_VALUE' }) }),
]);
export type TSettingField = z.infer<typeof settingField>;
export const settingsValues = z.record(localId, z.union([z.boolean(), z.int(), title]));
export const acceptsSetting = (field: TSettingField, value: unknown) => {
  switch (field.type) {
    case 'boolean': return typeof value === 'boolean';
    case 'integer': return typeof value === 'number' && Number.isSafeInteger(value) && value >= field.minimum && value <= field.maximum;
    case 'string': return typeof value === 'string' && field.enum.includes(value);
  }
};

export const actionSlots = ['workspace.actions', 'tab.actions', 'tab.contextMenu'] as const;
export const orderedSlotNames = [...actionSlots, 'status.items'] as const;
export type TSlotName = typeof orderedSlotNames[number];
const slotInfo = (payloadKind: string, scope: string, movableTo: string[] = [], mobile = true) => ({
  contractVersion: 1, payloadKind, scope, cardinality: 'list', platforms: ['web', 'electron'], mobile, movableTo,
});
export const slotCatalog = {
  'sidebar.views': slotInfo('entry', 'workspace', ['panel.right', 'panel.bottom']),
  'sidebar.primary': slotInfo('view', 'window', [], true),
  'panel.right': slotInfo('view', 'workspace', ['panel.bottom']),
  'panel.bottom': slotInfo('view', 'workspace', ['panel.right']),
  'tab.views': slotInfo('view', 'workspace'),
  'window.detached': { ...slotInfo('view', 'window', [], false), cardinality: 'one-per-view' },
  'workspace.actions': slotInfo('command', 'workspace'),
  'tab.actions': slotInfo('command', 'tab'),
  'tab.contextMenu': slotInfo('command', 'tab'),
  'status.items': slotInfo('status', 'window'),
  'settings.sections': slotInfo('section', 'installation'),
};
export const slotIcons = ['puzzle', 'refresh-cw', 'search', 'play', 'list', 'code', 'chart'] as const;
const slotText = title.max(64).regex(/^[^<>]+$/);
const tone = z.enum(['neutral', 'success', 'warning', 'error']);
export const rendererKind = z.string().regex(/^[a-z][a-z0-9.-]{0,63}$/);
const messageRenderer = z.strictObject({ id: localId, kind: rendererKind, viewId: localId });
export type TMessageRendererDeclaration = z.infer<typeof messageRenderer>;
const primarySidebar = z.strictObject({ viewId: localId });
export type TPrimarySidebarDeclaration = z.infer<typeof primarySidebar>;
export const statusUpdate = z.strictObject({ id: localId, text: slotText, tone: tone.optional() });
export type TStatusUpdate = z.infer<typeof statusUpdate>;
const slotBase = { id: localId, title: slotText, order: z.int().min(0).max(10000).optional() };
const slot = z.discriminatedUnion('slot', [
  z.strictObject({ ...slotBase, slot: z.enum(actionSlots), commandId: localId, icon: z.enum(slotIcons).optional() }),
  z.strictObject({ ...slotBase, slot: z.literal('status.items'), commandId: localId.optional(), tone: tone.optional() }),
  z.strictObject({ ...slotBase, slot: z.literal('settings.sections'), schemaRef: z.array(localId).min(1).max(32)
    .refine(unique, { message: 'DUPLICATE_SETTING_REFERENCE' }).optional(), viewId: localId.optional() }),
]);
export type TSlot = z.infer<typeof slot>;
const manifest = z.strictObject({
  manifestVersion: z.literal(1), id: extensionId, name: title, version,
  updates: declaredUpdates.optional(),
  engines: z.strictObject({ pluginApi: z.string().regex(/^~\d+\.\d+\.\d+$/).max(33), node: z.literal('>=24'), purplemux: hostRange.optional() }),
  platforms: z.array(z.enum(['web', 'electron'])).min(1).max(2).refine(unique, { message: 'DUPLICATE_PLATFORM' }),
  entry: z.strictObject({ server: z.literal('dist/server.mjs').optional(), webview: z.literal('dist/webview.json') }),
  activation: z.array(z.string()).max(32).refine(unique, { message: 'DUPLICATE_ACTIVATION' }),
  dependencies: z.record(extensionId, version),
  permissions: z.array(z.enum(['workspace.read', 'jobs.start', 'terminal.create', 'terminal.attach', 'terminal.read', 'terminal.send', 'terminal.terminate']))
    .max(7).refine(unique, { message: 'DUPLICATE_PERMISSION' }),
  contributes: z.strictObject({
    slots: z.array(slot).max(48).optional(),
    views: z.array(z.strictObject({
      id: localId, title, renderer: z.literal('webview'),
      placements: z.array(z.enum(['sidebar.primary', 'sidebar.views', 'panel.right', 'panel.bottom', 'tab.views', 'window.detached'])).min(1).max(5)
        .refine((values) => {
          if (values.includes('sidebar.primary')) return values.length === 1;
          const docked = values.includes('panel.right') || values.includes('panel.bottom');
          return unique(values) && (docked ? values.includes('sidebar.views') : values.includes('tab.views'));
        }, { message: 'INVALID_PLACEMENT' }),
      mobile: z.enum(['fullscreen', 'hidden']), resource: z.union([z.strictObject({ kind: z.literal('none') }), terminalDeclaration]),
      state: z.strictObject({ version: z.literal(1), readableVersions: z.tuple([z.literal(1)]) }).optional(),
    })).min(1).max(8),
    commands: z.array(z.strictObject({
      id: localId, title, execution: z.literal('client'), viewId: localId, onMissingView: z.enum(['open', 'reject']),
    })).max(24).default([]),
    settings: z.strictObject({
      type: z.literal('object'), additionalProperties: z.literal(false),
      properties: z.record(localId, settingField.refine((field) => acceptsSetting(field, field.default), { message: 'SETTINGS_DEFAULT_INVALID' })),
    }).optional(),
    renderers: z.array(messageRenderer).max(16).optional(),
    sidebar: z.strictObject({ primary: primarySidebar }).optional(),
  }),
}).superRefine(({ contributes: { slots, views, commands, settings, sidebar } }, ctx) => {
  const ids = new Set<string>();
  const fields = new Set<string>();
  slots?.forEach((item, index) => {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', path: ['contributes', 'slots', index], message });
    if (ids.has(item.id)) issue('DUPLICATE_ID');
    ids.add(item.id);
    if (item.slot === 'settings.sections') {
      if (!!item.schemaRef === !!item.viewId || (item.viewId && !views.some((v) => v.id === item.viewId))) issue('INVALID_SECTION');
      for (const key of item.schemaRef ?? []) {
        if (!Object.hasOwn(settings?.properties ?? {}, key) || fields.has(key)) issue('INVALID_SETTING');
        fields.add(key);
      }
    } else if (item.commandId && !commands.some((cmd) => cmd.id === item.commandId)) issue('UNKNOWN_COMMAND');
  });
  const commandIds = new Set<string>();
  commands.forEach((command, index) => {
    if (commandIds.has(command.id)) ctx.addIssue({
      code: 'custom', path: ['contributes', 'commands', index], message: 'DUPLICATE_COMMAND_ID',
    });
    commandIds.add(command.id);
  });
  const viewIds = new Set<string>();
  views.forEach((view, index) => {
    if (viewIds.has(view.id)) ctx.addIssue({
      code: 'custom', path: ['contributes', 'views', index], message: 'DUPLICATE_VIEW_ID',
    });
    viewIds.add(view.id);
  });
  if (sidebar?.primary && !views.some((view) => view.id === sidebar.primary.viewId)) {
    ctx.addIssue({ code: 'custom', path: ['contributes', 'sidebar', 'primary', 'viewId'], message: 'PRIMARY_VIEW_MISSING' });
  }
}).superRefine(({ contributes: { views, commands, settings, renderers, sidebar }, activation, entry, permissions, dependencies, id }, ctx) => {
  const events = [
    ...views.map((v) => `onView:${v.id}`),
    ...commands.map((c) => `onCommand:${c.id}`),
    ...(renderers ?? []).map((renderer) => `onRenderer:${renderer.id}`),
  ];
  const addIssue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
  if (events.length !== activation.length || events.some((event) => !activation.includes(event))) {
    addIssue(['activation'], 'ACTIVATION_MISMATCH');
  }
  if (commands.some((command) => !views.some((view) => view.id === command.viewId))) {
    addIssue(['contributes', 'commands'], 'COMMAND_VIEW_MISSING');
  }
  if ((renderers ?? []).some((renderer) => !views.some((view) => view.id === renderer.viewId))) {
    addIssue(['contributes', 'renderers'], 'RENDERER_VIEW_MISSING');
  }
  if ((renderers ?? []).some((renderer) => views.some((view) => view.id === renderer.viewId && view.resource.kind !== 'none'))) {
    addIssue(['contributes', 'renderers'], 'RENDERER_RESOURCE_MISMATCH');
  }
  if (sidebar?.primary && views.some((view) => view.id === sidebar.primary.viewId && view.resource.kind !== 'none')) {
    addIssue(['contributes', 'sidebar', 'primary'], 'PRIMARY_RESOURCE_MISMATCH');
  }
  if (sidebar?.primary && views.some((view) => view.id === sidebar.primary.viewId &&
    !view.placements.includes('sidebar.primary'))) {
    addIssue(['contributes', 'sidebar', 'primary'], 'PRIMARY_PLACEMENT_MISMATCH');
  }
  if (!entry.server && (permissions.includes('workspace.read') || permissions.includes('jobs.start'))) {
    addIssue(['entry', 'server'], 'ENTRY_PERMISSION_CONFLICT');
  }
  if (views.some(({ resource }) => resource.kind !== 'none' &&
    resource.acquire.some((mode) => !permissions.includes(`terminal.${mode}`)))) {
    addIssue(['contributes', 'views'], 'RESOURCE_PERMISSION_MISMATCH');
  }
  if (permissions.some((permission) => permission.startsWith('terminal.') &&
    !views.some(({ resource }) => resource.kind === 'terminal'))) {
    addIssue(['permissions'], 'TERMINAL_PERMISSION_WITHOUT_VIEW');
  }
  if (Object.hasOwn(dependencies, id)) addIssue(['dependencies', id], 'DEPENDENCY_SELF');
  if (Object.keys(dependencies).length > 16) addIssue(['dependencies'], 'DEPENDENCY_LIMIT');
  if (Object.keys(settings?.properties ?? {}).length > 32) addIssue(['contributes', 'settings', 'properties'], 'SETTINGS_LIMIT');
  const rendererIds = new Set<string>();
  (renderers ?? []).forEach((renderer, index) => {
    if (rendererIds.has(renderer.id)) addIssue(['contributes', 'renderers', index], 'DUPLICATE_RENDERER_ID');
    rendererIds.add(renderer.id);
  });
});
export const hashSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const releaseSchema = z.strictObject({ manifest, hash: hashSchema, source: title, settings: settingsValues })
  .refine(({ manifest, settings }) => Object.entries(settings).every(([key, value]) => {
    const field = manifest.contributes.settings?.properties[key];
    return field && acceptsSetting(field, value);
  }), { message: 'SETTINGS_VALUE_INVALID' });
export type TRelease = z.infer<typeof releaseSchema>;
export type TExtensionView = TRelease['manifest']['contributes']['views'][number];
export const panelDocks = (view: TExtensionView) =>
  view.placements.filter((v) => v === 'panel.right' || v === 'panel.bottom');
const installed = z.strictObject({
  release: releaseSchema, previous: releaseSchema.optional(), trusted: hashSchema.optional(),
  subscription: subscription.optional(),
  closePolicies: closePolicies.optional(), previousClosePolicies: closePolicies.optional(),
  enabled: z.boolean(), overrides: z.record(z.string().max(128), z.boolean()),
});
const target = z.strictObject({ id: extensionId, workspaceId: z.string(), generation: z.int() });
export const stopSelection = z.strictObject({
  id: extensionId, hash: hashSchema, expectedRevision: z.int().nonnegative(),
  mode: z.enum(['workspace', 'inherit', 'default', 'all']), workspaceId: z.string().min(1).max(128).optional(),
});
const stopIntent = stopSelection.extend({ operationId: z.uuid(), epoch: z.uuid(), targets: z.array(target) });
export type TStopIntent = z.infer<typeof stopIntent>;
export type TStopSelection = z.infer<typeof stopSelection>;
export const extensionState = z.strictObject({
  schemaVersion: z.literal(1), revision: z.int().nonnegative(), safeMode: z.boolean(),
  plugins: z.record(extensionId, installed),
  stops: z.array(stopIntent).optional(),
});
export const extensionSnapshot = extensionState.extend({
  host: hostSchema.optional(),
  failures: z.array(target.pick({ id: true, workspaceId: true })).optional(),
  frozen: z.array(target).optional(),
  phases: z.record(z.string(), z.enum(['stopping', 'cleanup-pending', 'save-pending'])).optional(),
});
export type TExtensionSnapshot = z.infer<typeof extensionSnapshot>;
export type TExtensions = z.infer<typeof extensionState>;
export type TInstalled = z.infer<typeof installed>;
export const readExtensions = (raw: unknown): TExtensions => {
  if (raw === undefined) return { schemaVersion: 1, revision: 0, safeMode: false, plugins: {} };
  const value = extensionState.safeParse(raw);
  if (!value.success || Object.entries(value.data.plugins).some(([id, item]) =>
    item.release.manifest.id !== id || (item.previous && item.previous.manifest.id !== id))) {
    throw new RpcError('RECOVERY_REQUIRED');
  }
  return value.data;
};

export const isEnabled = (item: TInstalled, workspaceId: string) =>
  item.trusted === item.release.hash && (item.overrides[workspaceId] ?? item.enabled);

export const targetsScope = (selection: TStopSelection, item: TInstalled, ws: string) =>
  selection.mode === 'all' || (selection.mode === 'default' ? !Object.hasOwn(item.overrides, ws) : selection.workspaceId === ws);

// Resolve the whole dependency chain before starting any code.
export const resolveChain = (state: TExtensionSnapshot, id: string, workspaceId?: string, platform?: 'web' | 'electron',
  trace?: string[]) => {
  const ordered = new Map<string, TInstalled>();
  const visiting = new Set<string>();
  const visit = (key: string, required?: string) => {
    const item = state.plugins[key];
    trace?.push(`${key}@${required ?? item?.release.manifest.version ?? '?'}`);
    if (!item || (required && item.release.manifest.version !== required)) throw new RpcError('DEPENDENCY_MISSING');
    if (visiting.has(key)) throw new RpcError('CONFLICT');
    if (ordered.has(key)) { trace?.pop(); return; }
    if (hostCompatibility(item.release.manifest.engines, state.host) === 'incompatible' ||
      (platform && !item.release.manifest.platforms.includes(platform))) throw new RpcError('INCOMPATIBLE_API', key);
    if (workspaceId && (state.safeMode || !isEnabled(item, workspaceId) ||
      state.stops?.some((s) => s.id === key && targetsScope(s, item, workspaceId)) ||
      state.failures?.some((s) => s.id === key && s.workspaceId === workspaceId))) {
      throw new RpcError(key === id ? 'PLUGIN_DISABLED' : 'DEPENDENCY_MISSING');
    }
    visiting.add(key);
    for (const [dep, range] of Object.entries(item.release.manifest.dependencies)) visit(dep, range);
    visiting.delete(key);
    ordered.set(key, item);
    trace?.pop();
  };
  visit(id);
  return ordered;
};

export const webviewSchema = z.strictObject({ formatVersion: z.literal(1), script: z.string().min(1), styles: z.string() });
export const instanceSchema = z.strictObject({
  protocolVersion: z.literal(1), runtimeEpoch: z.uuid(), instanceId: z.uuid(), contentRevision: hashSchema,
  processGeneration: z.int(), workspaceGeneration: z.int(),
});
export type TInstance = z.infer<typeof instanceSchema>;
