import { z } from 'zod';
import { acceptsSetting, extensionId, hashSchema, settingsValues, type TExtensions, type TInstalled, type TRelease } from '@/lib/plugins/extensions';
import { resolveHostChain } from '@/lib/plugins/plugin-host';
import { closeAction } from '@/lib/plugins/terminal-contract';
import { RpcError } from '@/lib/plugins/rpc';

export const managementSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('policy'), viewId: z.string(), scope: z.string().nullable(), value: closeAction.nullable() }),
  z.strictObject({ action: z.literal('safeMode'), value: z.boolean() }),
  z.strictObject({ action: z.literal('enable'), scope: z.string().max(128).nullable(), trust: z.literal(true) }),
  z.strictObject({ action: z.enum(['disable', 'inherit']), scope: z.string().max(128).nullable() }),
  z.strictObject({ action: z.literal('settings'), settings: settingsValues }),
  z.strictObject({ action: z.enum(['uninstall', 'rollback']) }),
  z.strictObject({ action: z.enum(['install', 'update']), source: z.string(), text: z.string() }),
]);
export const changeSchema = z.strictObject({
  expectedRevision: z.int().nonnegative(), id: extensionId.optional(), hash: hashSchema.optional(), change: managementSchema,
});
export type TChange = z.infer<typeof changeSchema>;

export const migrateSettings = (current: TRelease, incoming: TRelease) => {
  const fields = incoming.manifest.contributes.settings?.properties;
  const settings = { ...incoming.settings };
  const reset: string[] = [];
  for (const [key, value] of Object.entries(current.settings)) {
    const field = fields?.[key];
    if (field && acceptsSetting(field, value)) settings[key] = value;
    else reset.push(key);
  }
  return { settings, reset };
};

const compatiblePolicies = (item: TInstalled | undefined, incoming: TRelease) => {
  if (!item?.closePolicies) return;
  const rules: NonNullable<TInstalled['closePolicies']> = {};
  for (const { id, resource } of incoming.manifest.contributes.views) {
    const old = item.release.manifest.contributes.views.find((v) => v.id === id)?.resource;
    if (resource.kind !== 'terminal' || old?.kind !== 'terminal' || old.binding !== resource.binding) continue;
    const prior = item.closePolicies[id];
    if (!prior) continue;
    rules[id] = Object.fromEntries(Object.entries(prior).map(([key, value]) =>
      [key, value === 'background' && !resource.background ? 'ask' : value]));
  }
  return rules;
};

export const applyChange = (state: TExtensions, request: TChange, workspaceIds: string[], incoming?: TRelease) => {
  const { expectedRevision, id, hash, change } = request;
  if (state.revision !== expectedRevision) throw new RpcError('STALE_REVISION');
  if (change.action === 'safeMode') {
    state.safeMode = change.value;
  } else {
    if (!id || !hash) throw new RpcError('INVALID_INPUT');
    const item = state.plugins[id];
    if (change.action === 'install' || change.action === 'update') {
      if (incoming?.manifest.id !== id || incoming.hash !== hash) throw new RpcError('INVALID_INPUT');
      if (item?.release.hash === hash) return state;
      if (!!item !== (change.action === 'update')) throw new RpcError('CONFLICT');
      if (!item && Object.keys(state.plugins).length >= 64) throw new RpcError('TOO_MANY_REQUESTS');
      const release = item ? { ...incoming, settings: migrateSettings(item.release, incoming).settings } : incoming;
      state.plugins[id] = { release, previous: item?.release, enabled: false, overrides: {},
        closePolicies: compatiblePolicies(item, incoming), previousClosePolicies: item?.closePolicies };
      resolveHostChain(state, id);
    } else {
      if (!item || item.release.hash !== hash) throw new RpcError('STALE_REVISION');
      if (change.action === 'uninstall') delete state.plugins[id];
      else if (change.action === 'rollback') {
        if (!item.previous) throw new RpcError('NOT_FOUND');
        state.plugins[id] = { release: item.previous, previous: item.release, enabled: false, overrides: {},
          subscription: item.subscription && { ...item.subscription, mode: 'locked' },
          closePolicies: item.previousClosePolicies, previousClosePolicies: item.closePolicies };
        resolveHostChain(state, id);
      } else if (change.action === 'policy') {
        const { viewId, value, scope } = change;
        const resource = item.release.manifest.contributes.views.find((v) => v.id === viewId)?.resource;
        if (resource?.kind !== 'terminal' || (!resource.background && value === 'background')) throw new RpcError('INVALID_INPUT');
        if (scope !== null && !workspaceIds.includes(scope)) throw new RpcError('NOT_FOUND');
        item.closePolicies ??= {};
        const rules = item.closePolicies[viewId] ??= {};
        if (value) rules[scope ?? '*'] = value;
        else delete rules[scope ?? '*'];
      } else if (change.action === 'settings') {
        const fields = item.release.manifest.contributes.settings?.properties ?? {};
        for (const [key, value] of Object.entries(change.settings)) {
          if (!Object.hasOwn(fields, key) || !acceptsSetting(fields[key], value)) throw new RpcError('INVALID_INPUT');
        }
        Object.assign(item.release.settings, change.settings);
      } else if ('scope' in change) {
        const { scope } = change;
        if (scope !== null && !workspaceIds.includes(scope)) throw new RpcError('NOT_FOUND');
        if (change.action === 'inherit') {
          if (!scope) throw new RpcError('INVALID_INPUT');
          delete item.overrides[scope];
        } else {
          const enabled = change.action === 'enable';
          if (scope === null) item.enabled = enabled;
          else item.overrides[scope] = enabled;
          if (enabled) {
            item.trusted = hash;
            resolveHostChain(state, id, scope ?? '*');
          }
        }
      }
    }
  }
  state.revision++;
  return state;
};
