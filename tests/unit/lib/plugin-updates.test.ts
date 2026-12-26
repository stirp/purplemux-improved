import { generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyChange } from '@/lib/plugins/extension-management';
import { inspectPackage, publishPackage } from '@/lib/plugins/extension-package';
import { readExtensions, resolveChain, type TExtensions } from '@/lib/plugins/extensions';
import { hostCompatibility, hostRange, supportsHost } from '@/lib/plugins/compatibility';
import { pluginHost, resolveHostChain } from '@/lib/plugins/plugin-host';
import { RpcError } from '@/lib/plugins/rpc';
import { latestRelease, updateRequest, type TUpdateRequest } from '@/lib/plugins/update-contract';
import { download, publicAddress } from '@/lib/plugins/update-download';
import { indexUrl, publicUrl, registryBase, type TUpdateSource } from '@/lib/plugins/update-source';
import { loadIndex, selectRelease, verifyIndex } from '@/lib/plugins/update-registry';
import { canAutoUpdate, manageUpdates, previewUpdate } from '@/lib/plugins/update-service';
import { signPackage } from '../../../scripts/plugin-registry.mjs';

const store = vi.hoisted(() => ({
  state: {} as TExtensions, fail: '', bound: false, home: '',
}));
vi.mock('node:os', async (original) => ({
  ...await original<typeof import('node:os')>(), homedir: () => store.home,
}));
vi.mock('@/lib/workspace-store', () => {
  const transaction = async (run: (state: TExtensions, workspaces: object[]) => unknown) => {
    const state = structuredClone(store.state);
    const result = run(state, [{ id: 'A', name: 'Workspace' }]);
    if (state.revision !== store.state.revision) {
      if (store.fail) throw Error(store.fail);
      store.state = readExtensions(state);
    }
    return result;
  };
  return { withExtensions: transaction, updateExtensions: transaction };
});
vi.mock('@/lib/plugins/terminal-resources', () => ({
  withTerminalLock: (run: () => Promise<unknown>) => run(),
  terminalImpact: async () => store.bound ? [{ bindings: [{ pluginId: 'team.terminal-tools' }] }] : [],
}));
vi.mock('@/lib/plugins/extension-package', { spy: true });
vi.mock('@/lib/plugins/update-download', async (original) => ({
  ...await original<typeof import('@/lib/plugins/update-download')>(), download: vi.fn(),
}));

const invoke = (payload: TUpdateRequest) => manageUpdates(updateRequest.parse(payload), new AbortController().signal);
const data = new Map<string, string>();
const fetcher = vi.mocked(download);
beforeEach(() => {
  store.home = mkdtempSync(join(tmpdir(), 'pmux-updates-'));
  mkdirSync(join(store.home, '.purplemux'));
  store.state = readExtensions(undefined);
  store.fail = '';
  store.bound = false;
  data.clear();
  vi.clearAllMocks();
  fetcher.mockImplementation(async (url) => {
    const value = data.get(url);
    if (!value) throw new RpcError('UNAVAILABLE');
    return value;
  });
});
afterEach(() => rmSync(store.home, { recursive: true, force: true }));

const fixture = (provider: TUpdateSource['provider'] = 'manifest', path = 'plugin-template/plugin-template') => {
  const keys = generateKeyPairSync('ed25519');
  const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const file = JSON.parse(readFileSync(`examples/${path}.pmux`, 'utf8'));
  const manifest = JSON.parse(file.files[0].content);
  const id: string = manifest.id;
  const source: TUpdateSource = provider === 'github' ? { provider, repository: 'author/plugin', publicKey } :
    provider === 'manifest' ? { provider, url: 'https://plugins.example.org/releases.json', publicKey } : { provider, publicKey };
  if (provider !== 'official') manifest.updates = source;
  const packageFor = (version: string) => {
    file.files[0].content = JSON.stringify({ ...manifest, version });
    return JSON.stringify(file);
  };
  const current = inspectPackage(packageFor('0.1.0'), 'local.pmux').release;
  const url = provider === 'github' ? 'https://github.com/author/plugin/releases/download/v0.10.0/demo.pmux' :
    provider === 'manifest' ? 'https://plugins.example.org/demo.pmux' : `${registryBase}downloads/demo.pmux`;
  const next = packageFor('0.10.0');
  const signed = signPackage(Buffer.from(next), url, keys.privateKey);
  const index = verifyIndex(signed, id, source);
  const address = indexUrl(source, id);
  data.set(address, JSON.stringify(index));
  data.set(url, next);
  const item = { release: current, enabled: false, overrides: {} };
  store.state.plugins[id] = item;
  const target = () => ({ id, hash: current.hash, expectedRevision: store.state.revision });
  const candidate = () => ({ ...target(), publicKey, platform: 'web' as const, sha256: index.releases[0].sha256 });
  const subscribe = () => invoke({ ...target(), action: 'subscribe', official: provider === 'official', publicKey });
  const check = (automatic = false) => invoke({ ...target(), action: 'check', platform: 'web', automatic });
  return { id, source, index, current, publicKey, address, url, next, subscribe, target, candidate, check, keys };
};

it('uses numeric inclusive minimums and exclusive ceilings independently of the plugin API', () => {
  const engines = { purplemux: '>=0.5.9 <0.6.0', pluginApi: '~0.1.0' };
  expect(hostCompatibility(engines, undefined)).toBe('unknown');
  expect(hostCompatibility(engines, { purplemux: '0.5.10-beta.0', pluginApi: '0.1.1' })).toBe('compatible');
  expect(hostCompatibility(engines, { purplemux: '0.5.9-beta.0', pluginApi: '0.1.1' })).toBe('incompatible');
  for (const version of ['0.5.9', '0.5.10', '0.5.100', '0.5.10-beta', '0.5.10-beta.0', '0.6.0-rc.1', '0.5.9+build']) {
    expect(supportsHost(engines, { purplemux: version, pluginApi: '0.1.0' })).toBe(true);
  }
  for (const version of ['0.5.8', '0.6.0', '1.0.0', '0.5.9-beta.0', '0.5.10-beta.01', '0.5.10-']) {
    expect(supportsHost(engines, { purplemux: version, pluginApi: '0.1.0' })).toBe(false);
  }
  expect(supportsHost(engines, { purplemux: '0.5.10', pluginApi: '0.2.0' })).toBe(false);
  expect(supportsHost(engines, { purplemux: '0.5.10', pluginApi: '0.1.10' })).toBe(true);
  for (const pluginApi of ['~0.1.11', '~0.10.0', '~0.01.0', '0.1.0', '~1.1.0']) {
    expect(supportsHost({ pluginApi }, { purplemux: '0.5.10', pluginApi: '0.1.10' })).toBe(false);
  }
  for (const invalid of ['*', '>=1.0', '>=0.5.01', '>=0.6.0 <0.6.0', '>=0.7.0 <0.6.0', '>=9007199254740992.1.0']) {
    expect(hostRange.safeParse(invalid).success).toBe(false);
  }
});

it('selects the highest compatible upgrade and identifies the blocked latest version for the target node', () => {
  const { index } = fixture();
  const row = index.releases[0];
  const releases = [
    { ...row, version: '1.1.0', purplemux: '>=0.5.26' },
    { ...row, version: '1.2.0', purplemux: '>=0.6.0' },
  ];
  const select = (purplemux: string) => latestRelease(releases, 'stable', 'web', '1.0.0', { purplemux, pluginApi: '0.1.0' });
  expect(select('0.5.25').release).toBeUndefined();
  expect(select('0.5.26')).toMatchObject({ release: { version: '1.1.0' }, newest: { version: '1.2.0' } });
  expect(select('0.6.0').release?.version).toBe('1.2.0');
});

it('blocks an incompatible signed release before predownload, automatic or manual installation', async () => {
  const { next, keys, address, url, subscribe, id, target, check, candidate, source } = fixture();
  const bytes = Buffer.from(next.replace('>=0.5.26', '>=999.0.0'));
  const index = signPackage(bytes, url, keys.privateKey);
  expect(index.releases[0].purplemux).toBe('>=999.0.0');
  data.set(address, JSON.stringify(index));
  await subscribe();
  for (const mode of ['download', 'auto'] as const) {
    await invoke({ action: 'configure', ...target(), policy: { channel: 'stable', mode } });
    await expect(check(true)).resolves.toMatchObject({ status: 'incompatible', release: { purplemux: '>=999.0.0' } });
  }
  for (const action of ['preview', 'install'] as const) {
    await expect(invoke({ ...candidate(), action, sha256: index.releases[0].sha256 })).rejects.toThrow('INCOMPATIBLE_API');
  }
  expect(fetcher).toHaveBeenCalledOnce();
  expect(publishPackage).not.toHaveBeenCalled();
  expect(store.state.plugins[id].release.manifest.version).toBe('0.1.0');
  expect(() => inspectPackage(bytes.toString(), 'local.pmux')).toThrow('engines.purplemux');
  index.releases[0].purplemux = '>=0.1.0';
  expect(() => verifyIndex(index, id, source)).toThrow('PERMISSION_DENIED');
  expect(() => signPackage(Buffer.from(next.replace('>=0.5.26', '>=0.7.0 <0.6.0')), url, keys.privateKey)).toThrow('engines.purplemux');
});

it('rejects a validly signed declaration that differs from the actual package', async () => {
  const { address, index, subscribe, candidate, keys } = fixture('github');
  const { schemaVersion, pluginId, name, publicKey, releases } = index;
  const body = { schemaVersion, pluginId, name, publicKey, releases: [{ ...releases[0], purplemux: '>=0.1.0' }] };
  const signature = sign(null, Buffer.from(JSON.stringify(body)), keys.privateKey).toString('base64');
  data.set(address, JSON.stringify({ ...body, signature }));
  await subscribe();
  await expect(invoke({ ...candidate(), action: 'install' })).rejects.toThrow('PERMISSION_DENIED');
  expect(publishPackage).not.toHaveBeenCalled();
});

it('preserves incompatible records while blocking activation, rollback and dependency resolution', () => {
  const { id, current, target } = fixture();
  const previous = structuredClone(current);
  previous.manifest.engines.purplemux = '>=999.0.0';
  store.state.plugins[id].previous = previous;
  const restored = readExtensions(store.state);
  expect(() => applyChange(structuredClone(restored), { ...target(), change: { action: 'rollback' } }, [])).toThrow('INCOMPATIBLE_API');
  const dependency = 'other.dependency';
  previous.manifest.id = dependency;
  restored.plugins[dependency] = { release: previous, enabled: false, overrides: {} };
  restored.plugins[id].release.manifest.dependencies[dependency] = previous.manifest.version;
  expect(() => resolveHostChain(restored, id)).toThrow('INCOMPATIBLE_API');
  expect(() => resolveChain(restored, id)).not.toThrow();
  expect(() => resolveChain({ ...restored, host: { ...pluginHost, purplemux: '999.0.0' } }, id)).not.toThrow();
  expect(() => applyChange(restored, { id: dependency, hash: previous.hash, expectedRevision: restored.revision,
    change: { action: 'enable', scope: null, trust: true } }, [])).toThrow('INCOMPATIBLE_API');
});

it('requires review for unsigned host compatibility on a legacy front-end package', async () => {
  const { subscribe, check, target, index } = fixture('manifest', 'primary-sidebar/primary-sidebar');
  expect(index.releases[0].purplemux).toBeUndefined();
  await subscribe();
  await invoke({ action: 'configure', ...target(), policy: { channel: 'stable', mode: 'auto' } });
  await expect(check(true)).resolves.toMatchObject({ status: 'review' });
  expect(publishPackage).not.toHaveBeenCalled();
});

it('prevents third-party authors from signing inconsistent metadata and sources', () => {
  const { next, url, keys } = fixture('github');
  const sign = (address: string, notes: string[] = []) => signPackage(Buffer.from(next), address, keys.privateKey, notes);
  expect(() => sign(url.replace('author/', 'another/'))).toThrow('source');
  expect(() => sign(url.replace('https:', 'http:'))).toThrow('HTTPS');
  expect(() => sign(url, ['a'.repeat(201)])).toThrow('changelog');
  expect(() => signPackage(Buffer.from(next), url, generateKeyPairSync('ed25519').privateKey)).toThrow('key mismatch');
  expect(() => signPackage(Buffer.from(next.replace('0.10.0', '0.010.0')), url, keys.privateKey)).toThrow('version');
});

it('blocks catalog access in safe mode and rejects unlisted official subscriptions', async () => {
  const { id, index, subscribe, candidate } = fixture('official');
  store.state.safeMode = true;
  await expect(invoke({ action: 'catalog' })).rejects.toThrow('PLUGIN_DISABLED');
  await expect(subscribe()).rejects.toThrow('PLUGIN_DISABLED');
  expect(fetcher).not.toHaveBeenCalled();
  store.state.safeMode = false;
  data.set(`${registryBase}registry/index.json`, '[]');
  await expect(invoke({ action: 'catalog' })).resolves.toEqual([]);
  await expect(subscribe()).rejects.toThrow('PERMISSION_DENIED');
  delete store.state.plugins[id];
  await expect(invoke({ ...candidate(), action: 'preview', hash: undefined })).rejects.toThrow('PERMISSION_DENIED');
  data.set(`${registryBase}registry/index.json`, JSON.stringify([index]));
  const other = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  await expect(invoke({ ...candidate(), action: 'install', hash: undefined, publicKey: other })).rejects.toThrow('PERMISSION_DENIED');
  expect(publishPackage).not.toHaveBeenCalled();
});

it('refuses same-version substitutions before saving a subscription', async () => {
  const { id, subscribe, current, index } = fixture();
  current.manifest.version = index.releases[0].version;
  await expect(subscribe()).rejects.toThrow('CONFLICT');
  expect(store.state.plugins[id].subscription).toBeUndefined();
});

it.each(['github', 'manifest'] as const)('checks a disabled %s plugin, previews, updates and pins its rollback', async (provider) => {
  const { id, current, subscribe, target, check, candidate, address } = fixture(provider, 'workspace-overview/overview');
  current.settings.count = false;
  await subscribe();
  expect(fetcher).toHaveBeenCalledWith(address, 131072, expect.any(AbortSignal));
  expect(store.state.plugins[id].subscription?.mode).toBe('notify');
  await expect(check(true)).resolves.toMatchObject({ status: 'available', release: { version: '0.10.0' } });
  expect(fetcher).toHaveBeenCalledOnce();
  await expect(invoke({ action: 'preview', ...candidate() })).resolves.toMatchObject({ conflicts: [], reset: [] });
  expect(publishPackage).not.toHaveBeenCalled();
  const install = { action: 'install' as const, ...candidate() };
  await expect(invoke(install)).resolves.toMatchObject({ status: 'installed' });
  await expect(invoke(install)).rejects.toThrow('STALE_REVISION');
  const item = store.state.plugins[id];
  expect(item.release.settings.count).toBe(false);
  expect(item.release.manifest.version).toBe('0.10.0');
  expect(item.trusted).toBeUndefined();
  item.release.settings.count = true;
  applyChange(store.state, { ...target(), hash: item.release.hash, change: { action: 'rollback' } }, []);
  expect(store.state.plugins[id].release.settings.count).toBe(false);
  expect(store.state.plugins[id].subscription?.mode).toBe('locked');
  await expect(check()).rejects.toThrow('PLUGIN_DISABLED');
});

it.each(['github', 'manifest'] as const)('keeps the subscribed %s channel when publisher defaults change', async (provider) => {
  const { id, next, subscribe, address, url, keys, candidate, source } = fixture(provider);
  const archive = JSON.parse(next);
  const manifest = JSON.parse(archive.files[0].content);
  const publish = (updates: object) => {
    archive.files[0].content = JSON.stringify({ ...manifest, updates });
    const text = JSON.stringify(archive);
    const index = signPackage(Buffer.from(text), url, keys.privateKey);
    data.set(address, JSON.stringify(index));
    data.set(url, text);
    return index.releases[0].sha256;
  };
  const sha256 = publish({ ...source, channel: 'beta' });
  await subscribe();
  await expect(invoke({ ...candidate(), action: 'install', sha256 })).resolves.toMatchObject({ status: 'installed' });
  expect(store.state.plugins[id].subscription).toMatchObject({ channel: 'stable', source });
});

it('rejects a different index path even when the origin and signing key still match', async () => {
  const { next, subscribe, address, url, keys, candidate } = fixture();
  const text = next.replace('releases.json', 'other.json');
  const index = signPackage(Buffer.from(text), url, keys.privateKey);
  data.set(address, JSON.stringify(index));
  data.set(url, text);
  await subscribe();
  await expect(invoke({ ...candidate(), action: 'install', sha256: index.releases[0].sha256 })).rejects.toThrow('PERMISSION_DENIED');
});

it('only installs the verified official catalog selection and does not enable it', async () => {
  const { id, index, candidate, publicKey } = fixture('official');
  delete store.state.plugins[id];
  data.set(`${registryBase}registry/index.json`, JSON.stringify([index]));
  await expect(invoke({ action: 'catalog' })).resolves.toEqual([index]);
  const selection = { ...candidate(), hash: undefined };
  await expect(invoke({ ...selection, action: 'install', sha256: 'a'.repeat(64) })).rejects.toThrow('STALE_REVISION');
  await invoke({ ...selection, action: 'install' });
  expect(store.state.plugins[id]).toMatchObject({ enabled: false, subscription: { source: { provider: 'official', publicKey } } });
  expect(store.state.plugins[id].trusted).toBeUndefined();
});

it('rejects publisher, signature, metadata, archive and source changes', async () => {
  const { id, index, source, subscribe, url, next, candidate } = fixture();
  expect(() => verifyIndex({ ...index, name: 'tampered' }, id, source)).toThrow('PERMISSION_DENIED');
  expect(() => verifyIndex(index, 'other.id', source)).toThrow('PERMISSION_DENIED');
  expect(() => verifyIndex(index, id, { ...source, publicKey: 'another' })).toThrow('PERMISSION_DENIED');
  expect(() => verifyIndex(index, id, { provider: 'official', publicKey: source.publicKey })).toThrow('PERMISSION_DENIED');
  await subscribe();
  data.set(url, `${next} `);
  await expect(invoke({ action: 'install', ...candidate() })).rejects.toThrow('PERMISSION_DENIED');
  expect(store.state.plugins[id].previous).toBeUndefined();
  expect(publishPackage).not.toHaveBeenCalled();
});

it('rejects a replacement at the same version and selects compatible versions numerically', () => {
  const { source, id, index } = fixture();
  const policy = { source, mode: 'notify', channel: 'stable' } as const;
  const row = index.releases[0];
  const item = store.state.plugins[id];
  index.releases.push({ ...row, version: '0.2.0' }, { ...row, version: '1.0.0', pluginApi: '~7.0.0' });
  expect(selectRelease(index, policy, 'web', item).release?.version).toBe('0.10.0');
  index.releases = [{ ...row, platforms: ['electron'] }];
  expect(selectRelease(index, policy, 'web', item).status).toBe('incompatible');
  index.releases = [{ ...row, version: '0.0.1' }];
  expect(selectRelease(index, policy, 'web', item).status).toBe('current');
  index.releases = [{ ...row, channel: 'beta', version: '0.1.0' }];
  expect(() => selectRelease(index, policy, 'web', item)).toThrow('CONFLICT');
});

it('keeps manual, skip, lock, download and automatic policies separate', async () => {
  const { subscribe, check, target, id } = fixture();
  await subscribe();
  const configure = (mode: 'manual' | 'locked' | 'notify' | 'download' | 'auto', skipped?: string) =>
    invoke({ action: 'configure', ...target(), policy: { channel: 'stable', mode, skipped } });
  await configure('manual');
  await expect(check(true)).rejects.toThrow('PLUGIN_DISABLED');
  await configure('locked');
  await expect(check()).rejects.toThrow('PLUGIN_DISABLED');
  expect(fetcher).toHaveBeenCalledOnce();
  await configure('notify', '0.10.0');
  await expect(check(true)).resolves.toMatchObject({ status: 'skipped' });
  await configure('download');
  await expect(check(true)).resolves.toMatchObject({ status: 'downloaded' });
  expect(publishPackage).not.toHaveBeenCalled();
  await configure('auto');
  store.state.plugins[id].overrides = { workspace: true };
  await expect(check(true)).resolves.toMatchObject({ status: 'review' });
  store.state.plugins[id].overrides = {};
  store.state.plugins[id].enabled = true;
  await expect(check(true)).resolves.toMatchObject({ status: 'review' });
  store.state.plugins[id].enabled = false;
  await expect(check(true)).resolves.toMatchObject({ status: 'installed' });
  expect(store.state.plugins[id].enabled).toBe(false);
});

it('allows explicit preview and install of a skipped release without enabling automatic download', async () => {
  const { subscribe, check, target, id, candidate, url } = fixture();
  await subscribe();
  await invoke({ action: 'configure', ...target(), policy: { channel: 'stable', mode: 'auto', skipped: '0.10.0' } });
  for (const automatic of [true, false]) {
    await expect(check(automatic)).resolves.toMatchObject({ status: 'skipped', release: { version: '0.10.0' } });
  }
  expect(fetcher.mock.calls.some(([address]) => address === url)).toBe(false);
  await expect(invoke({ action: 'preview', ...candidate() })).resolves.toMatchObject({ conflicts: [] });
  await expect(invoke({ action: 'install', ...candidate(), sha256: '0'.repeat(64) })).rejects.toThrow('STALE_REVISION');
  expect(store.state.plugins[id].subscription?.skipped).toBe('0.10.0');
  expect(publishPackage).not.toHaveBeenCalled();
  await expect(invoke({ action: 'install', ...candidate() })).resolves.toMatchObject({ status: 'installed' });
  expect(store.state.plugins[id].subscription?.skipped).toBeUndefined();
  expect(store.state.plugins[id].release.manifest.version).toBe('0.10.0');
});

it('blocks reverse dependencies and shows affected workspaces and settings', async () => {
  const { id, current, subscribe, candidate } = fixture();
  await subscribe();
  const item = store.state.plugins[id];
  item.enabled = true;
  item.trusted = current.hash;
  const dependent = structuredClone(item);
  dependent.release.manifest.id = 'other.consumer';
  dependent.release.manifest.dependencies[id] = current.manifest.version;
  store.state.plugins['other.consumer'] = dependent;
  await expect(invoke({ action: 'preview', ...candidate() })).resolves.toMatchObject({
    conflicts: [`other.consumer → ${id}@0.1.0`], workspaces: ['Workspace'],
  });
  await expect(invoke({ action: 'install', ...candidate() })).rejects.toThrow('DEPENDENCY_MISSING');
  item.release.settings.removed = true;
  expect(previewUpdate(store.state, current, [], []).reset).toEqual(['removed']);
  expect(publishPackage).not.toHaveBeenCalled();
});

it('distinguishes missing and cyclic dependencies from unsupported hosts and platforms during preview', () => {
  const { id, current } = fixture();
  const dependency = structuredClone(current);
  dependency.manifest.id = 'team.library';
  current.manifest.dependencies = { 'team.library': '0.1.0' };
  const preview = () => previewUpdate(store.state, current, [], [], 'web');
  expect(preview().conflicts).toEqual([`${id}@0.1.0 → team.library@0.1.0`]);
  store.state.plugins['team.library'] = { release: dependency, enabled: false, overrides: {} };
  dependency.manifest.dependencies[id] = '0.1.0';
  expect(preview().conflicts).toEqual([`${id}@0.1.0 → team.library@0.1.0 → ${id}@0.1.0`]);
  dependency.manifest.dependencies = {};
  dependency.manifest.platforms = ['electron'];
  expect(preview).toThrow('INCOMPATIBLE_API · team.library');
  dependency.manifest.platforms = ['web'];
  dependency.manifest.engines.purplemux = '>=999.0.0';
  expect(preview).toThrow('INCOMPATIBLE_API · team.library');
});

it('checks dependency names and versions independently of declaration order', () => {
  const { id, current, source } = fixture();
  const item = store.state.plugins[id];
  item.subscription = { mode: 'auto', channel: 'stable', source };
  const preview = previewUpdate(store.state, structuredClone(current), [], []);
  current.manifest.dependencies = { 'team.one': '1.0.0', 'team.two': '2.0.0' };
  preview.release.manifest.dependencies = { 'team.two': '2.0.0', 'team.one': '1.0.0' };
  expect(canAutoUpdate(item, preview)).toBe(true);
  preview.release.manifest.dependencies['team.one'] = '1.0.1';
  expect(canAutoUpdate(item, preview)).toBe(false);
});

it('guards active terminal bindings, failed writes and cancellation without changing the installed version', async () => {
  const { id, current, subscribe, candidate } = fixture('manifest', 'terminal-tools/terminal-tools');
  await subscribe();
  const install = { ...candidate(), action: 'install' as const };
  store.bound = true;
  await expect(invoke(install)).rejects.toThrow('TERMINALS_ACTIVE');
  expect(publishPackage).not.toHaveBeenCalled();
  store.bound = false;
  for (const reason of ['JOBS_ACTIVE', 'ENOSPC']) {
    store.fail = reason;
    await expect(invoke(install)).rejects.toThrow(reason);
    expect(existsSync(join(store.home, '.purplemux', 'plugins', id))).toBe(false);
  }
  await expect(manageUpdates(install, AbortSignal.abort())).rejects.toThrow();
  expect(store.state.plugins[id].release).toEqual(current);
});

it('keeps a previously published archive when another commit fails', async () => {
  const { next, id } = fixture();
  const { release } = inspectPackage(next, 'local.pmux');
  await publishPackage(release, next, async () => {});
  await expect(publishPackage(release, next, async () => { throw Error('STALE_REVISION'); })).rejects.toThrow('STALE_REVISION');
  const file = join(store.home, '.purplemux', 'plugins', id, `${release.manifest.version}-${release.hash}`, 'package.json');
  expect(readFileSync(file, 'utf8')).toBe(next);
});

it('cancels the shared download only once the final reader leaves', async () => {
  const { id, source } = fixture();
  fetcher.mockImplementationOnce(() => new Promise(() => {}));
  const first = new AbortController();
  const second = new AbortController();
  const one = loadIndex(id, source, true, first.signal);
  const two = loadIndex(id, source, true, second.signal);
  const shared = fetcher.mock.calls[0][2]!;
  first.abort();
  await expect(one).rejects.toMatchObject({ name: 'AbortError' });
  expect(shared.aborted).toBe(false);
  second.abort();
  await expect(two).rejects.toMatchObject({ name: 'AbortError' });
  expect(shared.aborted).toBe(true);
  expect(fetcher).toHaveBeenCalledOnce();
  await expect(loadIndex(id, source, true, new AbortController().signal)).resolves.toHaveProperty('index');
});

it('deduplicates concurrent reads, isolates failures and disallows client-provided download locations', async () => {
  const { id, source, address, candidate } = fixture();
  const { signal } = new AbortController();
  await Promise.all([loadIndex(id, source, true, signal), loadIndex(id, source, true, signal)]);
  expect(fetcher).toHaveBeenCalledOnce();
  data.delete(address);
  await expect(loadIndex(id, source, true, signal)).rejects.toThrow('UNAVAILABLE');
  expect(updateRequest.safeParse({ ...candidate(), action: 'install', url: 'https://other.example/file' }).success).toBe(false);
  expect(store.state.revision).toBe(0);
});

it('restricts publisher locations and refuses local, link-local and reserved addresses', () => {
  for (const address of ['http://example.com/file', 'https://127.0.0.1/', 'https://[::1]/', 'https://user@host.com/',
    'https://a.localhost/', 'https://host.com:9090/', 'https://host.com/a?secret=1']) {
    expect(publicUrl.safeParse(address).success).toBe(false);
  }
  for (const ip of ['10.1.1.1', '192.168.0.5', '127.0.0.1', '169.254.169.254', '::1', '100.64.0.1', '172.16.0.1', '224.1.1.1']) {
    expect(publicAddress(ip)).toBe(false);
  }
  expect(publicAddress('8.8.8.8')).toBe(true);
});
