import { createPublicKey, verify } from 'node:crypto';
import { isStableVersion } from '@/lib/app-update-version';
import { checkBackend, inspectPackage } from '@/lib/plugins/extension-package';
import { packageLimitBytes, type TInstalled } from '@/lib/plugins/extensions';
import { pluginHost } from '@/lib/plugins/plugin-host';
import { RpcError } from '@/lib/plugins/rpc';
import { withSignal } from '@/lib/plugins/scope';
import { catalogSchema, latestRelease, signedIndex, type TPublishedVersion, type TSignedIndex } from '@/lib/plugins/update-contract';
import { download } from '@/lib/plugins/update-download';
import { indexUrl, registryBase, type TSubscription, type TUpdateSource } from '@/lib/plugins/update-source';

const ttl = 6 * 60 * 60 * 1000;
const globals = globalThis as typeof globalThis & {
  __ptPluginIndexes?: Map<string, { index: TSignedIndex; checkedAt: number }>;
  __ptPluginPackages?: Map<string, { text: string; expires: number }>;
  __ptPluginRequests?: Map<string, { task: Promise<string>; controller: AbortController; readers: number }>;
};
const indexes = globals.__ptPluginIndexes ??= new Map();
const packages = globals.__ptPluginPackages ??= new Map();
const requests = globals.__ptPluginRequests ??= new Map();
const fetchOnce = async (url: string, limit: number, signal: AbortSignal) => {
  signal.throwIfAborted();
  const key = `${limit}:${url}`;
  let pending = requests.get(key);
  if (!pending) {
    if (requests.size >= 8) throw new RpcError('TOO_MANY_REQUESTS');
    const controller = new AbortController();
    pending = { task: download(url, limit, controller.signal), controller, readers: 0 };
    requests.set(key, pending);
  }
  pending.readers++;
  try {
    return await withSignal(signal, () => pending.task);
  } finally {
    if (--pending.readers === 0) {
      requests.delete(key);
      if (signal.aborted) pending.controller.abort();
    }
  }
};

const parseJSON = (input: string) => {
  try { return JSON.parse(input); } catch { throw new RpcError('INVALID_OUTPUT'); }
};

export const verifyIndex = (input: unknown, id: string, source: TUpdateSource) => {
  const parsed = signedIndex.safeParse(input);
  if (!parsed.success) throw new RpcError('INVALID_OUTPUT');
  const index = parsed.data;
  const { signature, ...body } = index;
  if (body.pluginId !== id || body.publicKey !== source.publicKey) throw new RpcError('PERMISSION_DENIED');
  const key = createPublicKey({ key: Buffer.from(source.publicKey, 'base64'), type: 'spki', format: 'der' });
  if (key.asymmetricKeyType !== 'ed25519' ||
    !verify(null, Buffer.from(JSON.stringify(body)), key, Buffer.from(signature, 'base64'))) throw new RpcError('PERMISSION_DENIED');
  for (const release of index.releases) {
    const url = new URL(release.downloadUrl);
    const allowed = source.provider === 'official' ? release.downloadUrl.startsWith(`${registryBase}downloads/`)
      : source.provider === 'github' ? release.downloadUrl.startsWith(`https://github.com/${source.repository}/releases/download/`)
        : url.origin === new URL(source.url).origin;
    if (!allowed || !url.pathname.endsWith('.pmux')) throw new RpcError('PERMISSION_DENIED');
  }
  return index;
};

const readCatalog = async (signal: AbortSignal) => {
  const entries = catalogSchema.safeParse(parseJSON(await fetchOnce(`${registryBase}registry/index.json`, 512 * 1024, signal)));
  if (!entries.success ||
    new Set(entries.data.map((entry) => entry.pluginId)).size !== entries.data.length) throw new RpcError('INVALID_OUTPUT');
  return entries.data;
};

export const officialCatalog = async (signal: AbortSignal) =>
  (await readCatalog(signal)).map((entry) =>
    verifyIndex(entry, entry.pluginId, { provider: 'official', publicKey: entry.publicKey }));

export const catalogEntry = async (id: string, publicKey: string, signal: AbortSignal) => {
  const entry = (await readCatalog(signal)).find((entry) => entry.pluginId === id);
  if (!entry) throw new RpcError('PERMISSION_DENIED');
  const index = verifyIndex(entry, id, { provider: 'official', publicKey });
  return { index, checkedAt: Date.now() };
};

export const loadIndex = async (id: string, source: TUpdateSource, refresh: boolean, signal: AbortSignal) => {
  signal.throwIfAborted();
  const url = indexUrl(source, id);
  const key = JSON.stringify([id, source]);
  const cached = indexes.get(key);
  if (!refresh && cached && Date.now() - cached.checkedAt < ttl) return cached;
  const index = verifyIndex(parseJSON(await fetchOnce(url, 128 * 1024, signal)), id, source);
  const result = { index, checkedAt: Date.now() };
  if (indexes.size >= 64) indexes.delete(indexes.keys().next().value!);
  indexes.set(key, result);
  return result;
};

export const validateCurrent = (index: TSignedIndex, item: TInstalled) => {
  const current = item.release.manifest.version;
  if (!isStableVersion(current)) throw new RpcError('INCOMPATIBLE_API');
  if (index.releases.some((row) => row.version === current && row.sha256 !== item.release.hash)) throw new RpcError('CONFLICT');
};

export const selectRelease = (index: TSignedIndex, policy: TSubscription, platform: 'web' | 'electron', item?: TInstalled) => {
  if (item) validateCurrent(index, item);
  const { release, newest } = latestRelease(index.releases, policy.channel, platform, item?.release.manifest.version, pluginHost);
  if (!release) return newest ? { status: 'incompatible', release: newest } as const : { status: 'current' } as const;
  return { status: policy.skipped === release.version ? 'skipped' : 'available', release,
    blocked: newest !== release ? newest : undefined } as const;
};

export const loadCandidate = async (id: string, source: TUpdateSource, row: TPublishedVersion, signal: AbortSignal) => {
  signal.throwIfAborted();
  const cached = packages.get(row.sha256);
  const text = cached && cached.expires > Date.now() ? cached.text : await fetchOnce(row.downloadUrl, packageLimitBytes, signal);
  const { release, server } = inspectPackage(text, `${source.provider} · ${row.version}`);
  const { manifest } = release;
  if (release.hash !== row.sha256 || manifest.id !== id || manifest.version !== row.version ||
    manifest.engines.pluginApi !== row.pluginApi || manifest.engines.purplemux !== row.purplemux ||
    JSON.stringify(manifest.platforms) !== JSON.stringify(row.platforms) ||
    (source.provider !== 'official' && (manifest.updates?.provider !== source.provider ||
      manifest.updates.publicKey !== source.publicKey || indexUrl(manifest.updates, id) !== indexUrl(source, id)))) {
    throw new RpcError('PERMISSION_DENIED');
  }
  await checkBackend(server);
  if (packages.size >= 4) packages.delete(packages.keys().next().value!);
  packages.set(row.sha256, { text, expires: Date.now() + ttl });
  return { release, text };
};
