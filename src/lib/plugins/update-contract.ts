import { z } from 'zod';
import { isNewerVersion, isStableVersion } from '@/lib/app-update-version';
import { extensionId, hashSchema, releaseSchema } from '@/lib/plugins/extensions';
import { publicUrl, signingKey, updateChannel, updateMode } from '@/lib/plugins/update-source';
import { hostCompatibility, hostRange, type TPluginHost } from '@/lib/plugins/compatibility';

const label = z.string().min(1).max(200).regex(/^[^\p{Cc}\p{Cf}]+$/u);
const version = z.string().max(32).refine(isStableVersion);
export const publishedVersion = z.strictObject({
  version, channel: updateChannel, pluginApi: label, purplemux: hostRange.optional(),
  platforms: z.array(z.enum(['web', 'electron'])).min(1).max(2),
  downloadUrl: publicUrl, sha256: hashSchema, changelog: z.array(label).max(20),
});
export const signedIndex = z.strictObject({
  schemaVersion: z.literal(1), pluginId: extensionId, name: label, publicKey: signingKey,
  releases: z.array(publishedVersion).min(1).max(64).refine((rows) =>
    new Set(rows.map((row) => row.version)).size === rows.length),
  signature: z.string().regex(/^[A-Za-z0-9+/]{86}==$/),
});
export type TPublishedVersion = z.infer<typeof publishedVersion>;
export type TSignedIndex = z.infer<typeof signedIndex>;
export const latestRelease = (releases: TPublishedVersion[], channel: TPublishedVersion['channel'],
  platform: 'web' | 'electron', current: string | undefined, host: TPluginHost | undefined) => {
  const newer = releases.filter((row) => row.channel === channel && (!current || isNewerVersion(row.version, current)))
    .sort((left, right) => isNewerVersion(left.version, right.version) ? -1 : 1);
  const release = newer.find((row) => row.platforms.includes(platform) && hostCompatibility(row, host) !== 'incompatible');
  return { release, newest: newer[0] };
};
export const catalogSchema = z.array(signedIndex).max(64);
const target = { id: extensionId, expectedRevision: z.int().nonnegative() };
const installed = { ...target, hash: hashSchema };
const platform = z.enum(['web', 'electron']);
const candidate = {
  ...target, hash: hashSchema.optional(), platform, sha256: hashSchema, publicKey: signingKey,
};
export const updateRequest = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('catalog') }),
  z.strictObject({ action: z.literal('subscribe'), ...installed, official: z.boolean(), publicKey: signingKey }),
  z.strictObject({ action: z.literal('configure'), ...installed, policy: z.strictObject({
    mode: updateMode, channel: updateChannel, skipped: version.optional(),
  }).nullable() }),
  z.strictObject({ action: z.literal('check'), ...installed, platform, automatic: z.boolean() }),
  z.strictObject({ action: z.literal('preview'), ...candidate }),
  z.strictObject({ action: z.literal('install'), ...candidate }),
]);
export type TUpdateRequest = z.infer<typeof updateRequest>;
export const checkResult = z.strictObject({
  status: z.enum(['current', 'incompatible', 'skipped', 'available', 'downloaded', 'installed', 'review']),
  release: publishedVersion.optional(), blocked: publishedVersion.optional(), checkedAt: z.int(),
});
export type TCheckResult = z.infer<typeof checkResult>;
export const updatePreview = z.strictObject({
  release: releaseSchema, reset: z.array(z.string()), conflicts: z.array(z.string()),
  added: z.array(z.string()), workspaces: z.array(z.string()), changelog: z.array(label),
});
export type TUpdatePreview = z.infer<typeof updatePreview>;
