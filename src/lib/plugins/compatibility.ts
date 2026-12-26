import { z } from 'zod';
import { isNewerVersion, isStableVersion } from '@/lib/app-update-version';

export const hostSchema = z.strictObject({ purplemux: z.string(), pluginApi: z.string() });
export type TPluginHost = z.infer<typeof hostSchema>;

const bounds = (range: string) => {
  const match = /^>=(\d+\.\d+\.\d+)(?: <(\d+\.\d+\.\d+))?$/.exec(range);
  if (!match || match[1].length > 32 || !isStableVersion(match[1])) return;
  const [, minimum, maximum] = match;
  if (maximum && (maximum.length > 32 || !isNewerVersion(maximum, minimum))) return;
  return { minimum, maximum };
};

export const hostRange = z.string().max(70).refine((value) => !!bounds(value), { message: 'INVALID_HOST_RANGE' });
type TRequirements = { pluginApi: string; purplemux?: string };
export const supportsHost = (requirements: TRequirements, host: TPluginHost) => {
  const minimumApi = requirements.pluginApi.slice(1);
  if (!requirements.pluginApi.startsWith('~') || !isStableVersion(minimumApi) || !isStableVersion(host.pluginApi) ||
    !host.pluginApi.startsWith(minimumApi.slice(0, minimumApi.lastIndexOf('.') + 1)) || isNewerVersion(minimumApi, host.pluginApi)) return false;
  if (requirements.purplemux === undefined) return true;
  const range = bounds(requirements.purplemux);
  const match = /^(\d+\.\d+\.\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(host.purplemux);
  if (!range || !match || !isStableVersion(match[1])) return false;
  const [, version, prerelease] = match;
  if (prerelease?.split('.').some((part) => /^0\d+$/.test(part))) return false;
  const below = (boundary: string) => isNewerVersion(boundary, version) || (version === boundary && !!prerelease);
  return !below(range.minimum) && (!range.maximum || below(range.maximum));
};

export const hostCompatibility = (requirements: TRequirements, host: TPluginHost | undefined) => {
  if (!host) return 'unknown';
  return supportsHost(requirements, host) ? 'compatible' : 'incompatible';
};
