import pkg from '@/package.json';
import { resolveChain, type TExtensionSnapshot, type TRelease } from '@/lib/plugins/extensions';

export const pluginHost = { purplemux: pkg.version, pluginApi: pkg.pluginApiVersion };

export const legacyRelease = (release: TRelease) => {
  const { updates, engines, ...manifest } = release.manifest;
  const { pluginApi, node } = engines;
  if (pluginApi !== '~0.1.0') return;
  return { ...release, manifest: { ...manifest, engines: { pluginApi, node } } };
};

export const legacySnapshot = ({ host, plugins, ...snapshot }: TExtensionSnapshot) => {
  const visible: TExtensionSnapshot['plugins'] = {};
  for (const [id, { subscription, release, previous, ...item }] of Object.entries(plugins)) {
    const current = legacyRelease(release);
    if (!current) continue;
    const rollback = previous && legacyRelease(previous);
    visible[id] = { ...item, release: current, ...(rollback && { previous: rollback }) };
  }
  return { ...snapshot, plugins: visible };
};

export const resolveHostChain = (state: TExtensionSnapshot, id: string, workspaceId?: string,
  platform?: 'web' | 'electron', trace?: string[]) =>
  resolveChain({ ...state, host: pluginHost }, id, workspaceId, platform, trace);
