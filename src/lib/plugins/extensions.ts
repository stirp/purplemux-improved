import { z } from 'zod';
import { closePolicies, terminalDeclaration } from '@/lib/plugins/terminal-contract';
import { RpcError } from '@/lib/plugins/rpc';

export const packageLimitBytes = 8 * 1024 * 1024;
const localId = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/).refine((id) => id !== 'constructor');
export const extensionId = z.string().max(100).regex(/^(?!core\.|builtin\.)[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/);
const version = z.string().max(32).regex(/^\d+\.\d+\.\d+$/);
const title = z.string().trim().min(1).max(100).regex(/^[^\p{Cc}\p{Cf}]+$/u);
const unique = (values: string[]) => new Set(values).size === values.length;
const settings = z.record(localId, z.boolean());
const manifest = z.strictObject({
  manifestVersion: z.literal(1), id: extensionId, name: title, version,
  engines: z.strictObject({ pluginApi: z.literal('~0.1.0'), node: z.literal('>=24') }),
  platforms: z.array(z.enum(['web', 'electron'])).min(1).max(2).refine(unique),
  entry: z.strictObject({ server: z.literal('dist/server.mjs').optional(), webview: z.literal('dist/webview.json') }),
  activation: z.array(z.string()).max(32).refine(unique),
  dependencies: z.record(extensionId, version),
  permissions: z.array(z.enum(['workspace.read', 'jobs.start', 'terminal.create', 'terminal.attach', 'terminal.read', 'terminal.send', 'terminal.terminate'])).max(7).refine(unique),
  contributes: z.strictObject({
    views: z.array(z.strictObject({
      id: localId, title, renderer: z.literal('webview'),
      placements: z.array(z.enum(['sidebar.views', 'panel.right', 'panel.bottom', 'tab.views', 'window.detached'])).min(1).max(5)
        .refine((values) => {
          const docked = values.includes('panel.right') || values.includes('panel.bottom');
          return unique(values) && (docked ? values.includes('sidebar.views') : values.includes('tab.views'));
        }),
      mobile: z.enum(['fullscreen', 'hidden']), resource: z.union([z.strictObject({ kind: z.literal('none') }), terminalDeclaration]),
      state: z.strictObject({ version: z.literal(1), readableVersions: z.tuple([z.literal(1)]) }).optional(),
    })).min(1).max(8),
    commands: z.array(z.strictObject({
      id: localId, title, execution: z.literal('client'), viewId: localId, onMissingView: z.enum(['open', 'reject']),
    })).max(24).default([]),
    settings: z.strictObject({
      type: z.literal('object'), additionalProperties: z.literal(false),
      properties: z.record(localId, z.strictObject({ type: z.literal('boolean'), default: z.boolean(), title: title.optional() })),
    }).optional(),
  }),
}).refine(({ contributes: { views, commands, settings }, activation, entry, permissions, dependencies, id }) => {
  const events = [...views.map((v) => `onView:${v.id}`), ...commands.map((c) => `onCommand:${c.id}`)];
  return unique(events) && events.length === activation.length && events.every((v) => activation.includes(v)) &&
    commands.every((c) => views.some((v) => v.id === c.viewId)) && (!!entry.server || (!permissions.includes('workspace.read') && !permissions.includes('jobs.start'))) &&
    views.every(({ resource }) => resource.kind === 'none' || resource.acquire.every((mode) => permissions.includes(`terminal.${mode}`))) &&
    permissions.every((p) => !p.startsWith('terminal.') || views.some(({ resource }) => resource.kind === 'terminal')) &&
    !Object.hasOwn(dependencies, id) && Object.keys(dependencies).length <= 16 && Object.keys(settings?.properties ?? {}).length <= 32;
});
export const hashSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const releaseSchema = z.strictObject({ manifest, hash: hashSchema, source: title, settings });
export type TRelease = z.infer<typeof releaseSchema>;
export type TExtensionView = TRelease['manifest']['contributes']['views'][number];
export const panelDocks = (view: TExtensionView) =>
  view.placements.filter((v) => v === 'panel.right' || v === 'panel.bottom');
const installed = z.strictObject({
  release: releaseSchema, previous: releaseSchema.optional(), trusted: hashSchema.optional(),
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
    if (platform && !item.release.manifest.platforms.includes(platform)) throw new RpcError('INCOMPATIBLE_API');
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
