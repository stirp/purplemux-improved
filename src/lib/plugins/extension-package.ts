import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, open, readFile, realpath, rmdir, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { Script } from 'node:vm';
import { z } from 'zod';
import { packageLimitBytes, releaseSchema, webviewSchema, type TRelease } from '@/lib/plugins/extensions';
import { RpcError } from '@/lib/plugins/rpc';
import { supportsHost } from '@/lib/plugins/compatibility';
import { pluginHost } from '@/lib/plugins/plugin-host';

const archive = z.strictObject({
  formatVersion: z.literal(1), files: z.array(z.strictObject({
    path: z.enum(['plugin.json', 'dist/server.mjs', 'dist/webview.json']), content: z.string().min(1),
  })).min(2).max(3),
});
export const inspectPackage = (text: string, source: string) => {
  if (Buffer.byteLength(text) > packageLimitBytes) throw new RpcError('INVALID_INPUT');
  try {
    const { files } = archive.parse(JSON.parse(text));
    const entries = new Map(files.map((file) => [file.path, file.content]));
    if (entries.size !== files.length) throw new RpcError('INVALID_INPUT');
    const raw = entries.get('plugin.json') ?? '';
    if (Buffer.byteLength(raw) > 32768) throw new RpcError('INVALID_INPUT');
    const hash = createHash('sha256').update(text).digest('hex');
    const parsed = releaseSchema.safeParse({ hash, source, settings: {}, manifest: JSON.parse(raw) });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const reason = issue.code === 'custom'
        ? (/^[A-Z_]+$/.test(issue.message) ? issue.message : 'INVALID_MANIFEST')
        : issue.code;
      throw new RpcError('INCOMPATIBLE_API', `${issue.path.join('.').slice(0, 120)} · ${reason}`);
    }
    if (Number(process.versions.node.split('.')[0]) < 24) throw new RpcError('INCOMPATIBLE_API');
    const release = parsed.data;
    if (!supportsHost(release.manifest.engines, pluginHost)) {
      const { pluginApi, purplemux } = release.manifest.engines;
      throw new RpcError('INCOMPATIBLE_API', `purplemux-improved ${pluginHost.purplemux} · Plugin API ${pluginHost.pluginApi} · engines.pluginApi ${pluginApi}${purplemux ? ` · engines.purplemux ${purplemux}` : ''}`);
    }
    const server = entries.get('dist/server.mjs');
    if (!!server !== !!release.manifest.entry.server) throw new RpcError('INVALID_INPUT');
    const webview = webviewSchema.parse(JSON.parse(entries.get('dist/webview.json') ?? ''));
    const { script, styles } = webview;
    if (!/^\s*\(/.test(script) || !/\)\s*;?\s*$/.test(script) || /\b(?:import|Worker|SharedWorker|require)\b/.test(script) ||
      /@import|url\(\s*['"]?[^\s'"]/i.test(styles.replace(/url\(\s*['"]?data:[^)]*\)/gi, '')) || /https?:\/\//i.test(script)) {
      throw new RpcError('INCOMPATIBLE_API');
    }
    for (const [asset] of `${script}\n${styles}`.matchAll(/data:[^\s'"`)]*/gi)) {
      if (Buffer.byteLength(asset) > packageLimitBytes / 4) throw new RpcError('INVALID_INPUT');
    }
    new Script(script); // Parse only. Never evaluate plugin code in the host.
    for (const [key, field] of Object.entries(release.manifest.contributes.settings?.properties ?? {})) {
      release.settings[key] = field.default;
    }
    return { release, webview, server };
  } catch (err) {
    if (err instanceof RpcError) throw err;
    throw new RpcError('INVALID_INPUT');
  }
};

// Parse ESM with the same Node binary used for activation. --check never imports the module.
export const checkBackend = async (source?: string) => {
  if (!source) return;
  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '--check'], {
      stdio: ['pipe', 'ignore', 'ignore'], timeout: 5000,
      env: { NODE_ENV: 'production', ELECTRON_RUN_AS_NODE: '1' },
    });
    let inputFailed = false;
    child.once('error', () => reject(new RpcError('UNAVAILABLE')));
    child.stdin.on('error', () => { inputFailed = true; });
    child.once('close', (code, signal) => {
      if (signal === 'SIGTERM') return reject(new RpcError('TIMEOUT'));
      if (code === 1) return reject(new RpcError('INVALID_INPUT'));
      if (inputFailed || code !== 0) return reject(new RpcError('UNAVAILABLE'));
      resolve();
    });
    child.stdin.end(source);
  });
};

const packagePath = async (release: TRelease, created?: string[]) => {
  const base = path.join(homedir(), '.purplemux');
  let dir = await realpath(base);
  for (const segment of ['plugins', release.manifest.id, `${release.manifest.version}-${release.hash}`]) {
    dir = path.join(dir, segment);
    if (created) {
      try {
        await mkdir(dir, { mode: 0o700 });
        created.push(dir);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
    if (await realpath(dir) !== dir) throw new RpcError('PERMISSION_DENIED');
  }
  return path.join(dir, 'package.json');
};

export const readPackage = async (release: TRelease) => {
  const file = await packagePath(release);
  if (await realpath(file) !== file) throw new RpcError('PERMISSION_DENIED');
  const pkg = inspectPackage(await readFile(file, 'utf8'), release.source);
  if (pkg.release.hash !== release.hash || JSON.stringify(pkg.release.manifest) !== JSON.stringify(release.manifest)) {
    throw new RpcError('RECOVERY_REQUIRED');
  }
  return pkg;
};

export const publishPackage = async <T>(release: TRelease, text: string, commit: () => Promise<T>) => {
  const created: string[] = [];
  let newFile: string | undefined;
  try {
    const file = await packagePath(release, created);
    const handle = await open(file, 'wx', 0o600).catch((error) => {
      if (error.code !== 'EEXIST') throw error;
    });
    if (handle) {
      newFile = file;
      try { await handle.writeFile(text); } finally { await handle.close(); }
    }
    await readPackage(release);
    return await commit();
  } catch (error) {
    if (newFile) await unlink(newFile).catch(() => console.warn('Could not remove uncommitted plugin archive'));
    for (const dir of created.reverse()) await rmdir(dir).catch(() => {});
    throw error;
  }
};
