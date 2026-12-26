import { z } from 'zod';
import { isStableVersion } from '@/lib/app-update-version';

export const updateChannel = z.enum(['stable', 'beta']);
export const updateMode = z.enum(['manual', 'notify', 'download', 'auto', 'locked']);
export const signingKey = z.string().regex(/^MCowBQYDK2VwAyEA[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/);
export const publicUrl = z.string().max(1024).refine((address) => {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && url.href === address && !url.port && !url.username && !url.password &&
      !url.hash && !url.search && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname) && !url.hostname.endsWith('.localhost');
  } catch { return false; }
});
const publisher = { publicKey: signingKey, channel: updateChannel.optional() };
const repository = z.string().max(160).regex(/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/);
const github = z.strictObject({ ...publisher, provider: z.literal('github'), repository });
const manifest = z.strictObject({ ...publisher, provider: z.literal('manifest'), url: publicUrl });
export const declaredUpdates = z.discriminatedUnion('provider', [github, manifest]);
export const updateSource = z.discriminatedUnion('provider', [
  github, manifest, z.strictObject({ provider: z.literal('official'), publicKey: signingKey }),
]);
export const subscription = z.strictObject({
  source: updateSource, mode: updateMode, channel: updateChannel,
  skipped: z.string().max(32).refine(isStableVersion).optional(),
});
export type TSubscription = z.infer<typeof subscription>;
export type TUpdateSource = z.infer<typeof updateSource>;
export const registryBase = 'https://blog.shrp.me/purplemux-improved/';
export const indexUrl = (source: TUpdateSource, id: string) => {
  switch (source.provider) {
    case 'official': return `${registryBase}registry/${id}/releases.json`;
    case 'manifest': return source.url;
    case 'github': return `https://github.com/${source.repository}/releases/latest/download/releases.json`;
  }
};
