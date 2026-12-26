import { isDeepStrictEqual } from 'node:util';
import { applyChange, migrateSettings } from '@/lib/plugins/extension-management';
import { publishPackage } from '@/lib/plugins/extension-package';
import { isEnabled, type TExtensions, type TInstalled, type TRelease } from '@/lib/plugins/extensions';
import { resolveHostChain } from '@/lib/plugins/plugin-host';
import { RpcError } from '@/lib/plugins/rpc';
import { terminalImpact, withTerminalLock } from '@/lib/plugins/terminal-resources';
import { type TUpdatePreview, type TUpdateRequest } from '@/lib/plugins/update-contract';
import { catalogEntry, loadCandidate, loadIndex, officialCatalog, selectRelease, validateCurrent } from '@/lib/plugins/update-registry';
import { type TSubscription } from '@/lib/plugins/update-source';
import { updateExtensions, withExtensions } from '@/lib/workspace-store';

type TTarget = Exclude<TUpdateRequest, { action: 'catalog' }>;
const target = (state: TExtensions, request: TTarget) => {
  const item: TInstalled | undefined = state.plugins[request.id];
  if (state.revision !== request.expectedRevision || item?.release.hash !== request.hash) throw new RpcError('STALE_REVISION');
  if (state.safeMode && request.action !== 'configure') throw new RpcError('PLUGIN_DISABLED');
  return item;
};

export const previewUpdate = (state: TExtensions, release: TRelease, names: { id: string; name: string }[],
  changelog: string[], platform?: 'web' | 'electron'): TUpdatePreview => {
  const { id, permissions, version } = release.manifest;
  const current = state.plugins[id];
  const conflicts = Object.entries(state.plugins).flatMap(([other, item]) => {
    const required = item.release.manifest.dependencies[id];
    return required && required !== version ? [`${other} → ${id}@${required}`] : [];
  });
  const trace: string[] = [];
  try {
    resolveHostChain({ ...state, plugins: { ...state.plugins, [id]: { release, enabled: false, overrides: {} } } }, id, undefined, platform, trace);
  } catch (error) {
    if (!(error instanceof RpcError) || (error.code !== 'DEPENDENCY_MISSING' && error.code !== 'CONFLICT')) throw error;
    conflicts.push(trace.join(' → '));
  }
  const reset = current ? migrateSettings(current.release, release).reset : [];
  const added = permissions.filter((permission) => !current?.release.manifest.permissions.includes(permission));
  const workspaces = names.filter((workspace) => current && isEnabled(current, workspace.id)).map((workspace) => workspace.name);
  return { release, reset, conflicts, added, workspaces, changelog };
};

export const canAutoUpdate = (item: TInstalled, preview: TUpdatePreview) =>
  !!preview.release.manifest.engines.purplemux &&
  item.subscription?.mode === 'auto' && !item.enabled && !Object.values(item.overrides).some(Boolean) &&
  !preview.added.length && !preview.reset.length && !preview.conflicts.length &&
  !item.release.manifest.entry.server && !preview.release.manifest.entry.server &&
  item.release.manifest.permissions.length === preview.release.manifest.permissions.length &&
  isDeepStrictEqual(item.release.manifest.dependencies, preview.release.manifest.dependencies);

const changeSubscription = async (request: Extract<TTarget, { action: 'configure' | 'subscribe' }>, signal: AbortSignal) => {
  const item = await withExtensions((state) => target(state, request));
  if (!item) throw new RpcError('NOT_FOUND');
  let next: TSubscription | undefined;
  if (request.action === 'subscribe') {
    const source = request.official ? { provider: 'official' as const, publicKey: request.publicKey } : item.release.manifest.updates;
    if (!source || source.publicKey !== request.publicKey || item.subscription) throw new RpcError('CONFLICT');
    const { index } = source.provider === 'official' ? await catalogEntry(request.id, source.publicKey, signal)
      : await loadIndex(request.id, source, true, signal);
    validateCurrent(index, item);
    next = { source, channel: source.provider === 'official' ? 'stable' : source.channel ?? 'stable', mode: 'notify' };
  } else if (request.policy) {
    if (!item.subscription) throw new RpcError('NOT_FOUND');
    next = { source: item.subscription.source, ...request.policy };
  }
  await updateExtensions((state) => {
    signal.throwIfAborted();
    target(state, request);
    state.plugins[request.id].subscription = next;
    state.revision++;
    return state;
  });
  return { ok: true };
};

export const manageUpdates = async (request: TUpdateRequest, signal: AbortSignal) => {
  signal.throwIfAborted();
  if (request.action === 'catalog') {
    if (await withExtensions((state) => state.safeMode)) throw new RpcError('PLUGIN_DISABLED');
    return officialCatalog(signal);
  }
  if (request.action === 'configure' || request.action === 'subscribe') return changeSubscription(request, signal);
  const { id, platform } = request;
  const { state, workspaces } = await withExtensions((state, workspaces) => ({ state, workspaces }));
  const item = target(state, request);
  const check = request.action === 'check';
  const automatic = check && request.automatic;
  const policy: TSubscription | undefined = item ? item.subscription : !check && !request.hash
    ? { source: { provider: 'official', publicKey: request.publicKey }, mode: 'notify', channel: 'stable' } : undefined;
  if (!policy || policy.mode === 'locked' || (automatic && policy.mode === 'manual')) throw new RpcError('PLUGIN_DISABLED');
  if (!check && request.publicKey !== policy.source.publicKey) throw new RpcError('STALE_REVISION');
  const { index, checkedAt } = item ? await loadIndex(id, policy.source, check && !automatic, signal)
    : await catalogEntry(id, policy.source.publicKey, signal);
  signal.throwIfAborted();
  const selected = selectRelease(index, check ? policy : { ...policy, skipped: undefined }, platform, item);
  const result = { ...selected, checkedAt };
  if (check && (!automatic || selected.status !== 'available' || policy.mode === 'notify')) return result;
  if (selected.status === 'incompatible') throw new RpcError('INCOMPATIBLE_API');
  if (selected.status !== 'available' || (!check && selected.release.sha256 !== request.sha256)) {
    throw new RpcError('STALE_REVISION');
  }
  const { release, text } = await loadCandidate(id, policy.source, selected.release, signal);
  signal.throwIfAborted();
  if (automatic && policy.mode === 'download') return { ...result, status: 'downloaded' };
  const preview = previewUpdate(state, release, workspaces, selected.release.changelog, platform);
  if (request.action === 'preview') return preview;
  if (automatic && (!item || !canAutoUpdate(item, preview))) return { ...result, status: 'review' };
  if (preview.conflicts.length) throw new RpcError('DEPENDENCY_MISSING');
  const change = {
    id, hash: release.hash, expectedRevision: request.expectedRevision,
    change: { action: item ? 'update' as const : 'install' as const, source: release.source, text },
  };
  applyChange(structuredClone(state), change, [], release);
  await withTerminalLock(async () => {
    signal.throwIfAborted();
    if (item?.release.manifest.contributes.views.some((view) => view.resource.kind === 'terminal') &&
      (await terminalImpact()).some((row) => row.bindings.some((binding) => binding.pluginId === id))) {
      throw new RpcError('TERMINALS_ACTIVE');
    }
    await publishPackage(release, text, () => withExtensions((current) => {
      signal.throwIfAborted();
      target(current, request);
      applyChange(current, change, [], release);
      current.plugins[id].subscription = { ...policy, skipped: undefined };
    }));
  });
  return { ...result, status: 'installed' };
};
