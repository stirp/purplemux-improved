import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const officialBase = 'https://blog.shrp.me/purplemux-improved/downloads/';
const publicKeyOf = (key) => {
  if (key.asymmetricKeyType !== 'ed25519') throw Error('Expected an Ed25519 key');
  return createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64');
};

const parseAddress = (address) => {
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.href !== address || address.length > 1024 || url.port || url.username ||
    url.password || url.hash || url.search || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname) || url.hostname.endsWith('.localhost')) {
    throw Error('Expected a public HTTPS address without credentials, query or fragment');
  }
  return url;
};

const validVersion = (value) => typeof value === 'string' && value.length <= 32 && /^\d+\.\d+\.\d+$/.test(value) &&
  value.split('.').every((part) => Number.isSafeInteger(Number(part)) && String(Number(part)) === part);

const validateHostRange = (range) => {
  if (range === undefined) return;
  const match = typeof range === 'string' && /^>=(\d+\.\d+\.\d+)(?: <(\d+\.\d+\.\d+))?$/.exec(range);
  if (!match || !validVersion(match[1]) || (match[2] && !validVersion(match[2]))) throw Error('Invalid engines.purplemux');
  if (!match[2]) return;
  const minimum = match[1].split('.').map(Number);
  const maximum = match[2].split('.').map(Number);
  const first = minimum.findIndex((part, index) => part !== maximum[index]);
  if (first < 0 || minimum[first] > maximum[first]) throw Error('Empty engines.purplemux range');
};

const validateSource = (source, downloadUrl, publicKey) => {
  const url = parseAddress(downloadUrl);
  if (!url.pathname.endsWith('.pmux')) throw Error('Expected a .pmux download URL');
  if (!source && downloadUrl.startsWith(officialBase)) return;
  if (!source || source.publicKey !== publicKey) throw Error('Missing updates declaration or publisher key mismatch');
  if (source.channel !== undefined && !['stable', 'beta'].includes(source.channel)) throw Error('Invalid update channel');
  if (source.provider === 'manifest' && parseAddress(source.url).origin === url.origin) return;
  if (source.provider === 'github' && source.repository?.length <= 160 &&
    /^[a-zA-Z0-9-]+\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(source.repository) &&
    downloadUrl.startsWith(`https://github.com/${source.repository}/releases/download/`)) return;
  throw Error('Download does not match the declared update source');
};

const readManifest = (bytes) => {
  if (bytes.length > 8 * 1024 * 1024) throw Error('Plugin exceeds 8 MiB');
  const { files, formatVersion } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const raw = files.find((file) => file.path === 'plugin.json')?.content;
  if (formatVersion !== 1 || !raw || Buffer.byteLength(raw) > 32768 ||
    new Set(files.map((file) => file.path)).size !== files.length) throw Error('Invalid package');
  return JSON.parse(raw);
};

const signRelease = (bytes, manifest, downloadUrl, key, changelog = [], channel = 'stable') => {
  const publicKey = publicKeyOf(key);
  const { id, name, version, engines, platforms } = manifest;
  if (typeof id !== 'string' || id.length > 100 || !/^(?!core\.|builtin\.)[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/.test(id) ||
    !validVersion(version) ||
    !engines?.pluginApi?.startsWith('~') || !validVersion(engines.pluginApi.slice(1)) || !Array.isArray(platforms) || !platforms.length ||
    new Set(platforms).size !== platforms.length || !platforms.every((platform) => ['web', 'electron'].includes(platform))) {
    throw Error('Invalid plugin ID, version, API or platforms');
  }
  if (!['stable', 'beta'].includes(channel) || !Array.isArray(changelog) || changelog.length > 20 ||
    ![name, ...changelog].every((line) => typeof line === 'string' && line.trim() && line.length <= 200 && !/[\p{Cc}\p{Cf}]/u.test(line))) {
    throw Error('Invalid name, channel or changelog');
  }
  validateSource(manifest.updates, downloadUrl, publicKey);
  validateHostRange(engines.purplemux);
  const releases = [{
    version, channel, pluginApi: engines.pluginApi, ...(engines.purplemux && { purplemux: engines.purplemux }), platforms, downloadUrl,
    sha256: createHash('sha256').update(bytes).digest('hex'), changelog,
  }];
  const index = { schemaVersion: 1, pluginId: id, name, publicKey, releases };
  const signature = sign(null, Buffer.from(JSON.stringify(index)), key).toString('base64');
  return { ...index, signature };
};

export const signPackage = (bytes, downloadUrl, key, changelog, channel) =>
  signRelease(bytes, readManifest(bytes), downloadUrl, key, changelog, channel);

const writeJSON = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n');

export const buildRegistry = (downloads, output, key) => {
  const catalog = [];
  mkdirSync(output, { recursive: true });
  if (!key && readdirSync(output).some((name) => name !== 'index.json')) {
    throw Error('Existing release indexes found. Use a fresh site output for offline publishing.');
  }
  for (const filename of readdirSync(downloads).sort()) {
    if (!key) break;
    if (!/^[\w.-]+\.pmux$/.test(filename)) throw Error('Unexpected download');
    const bytes = readFileSync(join(downloads, filename));
    const manifest = readManifest(bytes);
    if (manifest.id === 'your-company.example-plugin') continue;
    const entry = signRelease(bytes, manifest, officialBase + filename, key);
    if (catalog.some((item) => item.pluginId === entry.pluginId)) throw Error('Duplicate plugin ID');
    const directory = join(output, entry.pluginId);
    mkdirSync(directory, { recursive: true });
    writeJSON(join(directory, 'releases.json'), entry);
    catalog.push(entry);
  }
  writeJSON(join(output, 'index.json'), catalog);
  return catalog;
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, file, url, channel, ...notes] = process.argv.slice(2);
  if (command === 'official') {
    const secret = process.env.PMUX_PLUGIN_SIGNING_KEY;
    if (!secret) console.warn('No signing key configured. Publishing offline downloads only.');
    buildRegistry('_site/downloads', '_site/registry', secret && createPrivateKey(secret));
  } else if (command === 'public-key' || command === 'publish') {
    const key = createPrivateKey(readFileSync(0));
    if (command === 'public-key') console.log(publicKeyOf(key));
    else writeJSON('releases.json', signPackage(readFileSync(file), url, key, notes, channel));
  } else {
    throw Error('Expected public-key, publish <file.pmux> <url> [stable|beta] [notes...] or official');
  }
}
