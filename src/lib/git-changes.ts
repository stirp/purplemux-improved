import { execFile as execFileCb } from 'child_process';
import { createHash } from 'crypto';
import { promisify } from 'util';
import { createLogger } from '@/lib/logger';

const execFile = promisify(execFileCb);
const log = createLogger('diff');
const CMD_TIMEOUT = 10000;
const FETCH_TIMEOUT = 20000;

export const getAheadBehind = async (cwd: string, signal?: AbortSignal): Promise<{ ahead: number; behind: number }> => {
  try {
    const { stdout } = await execFile(
      'git',
      ['rev-list', '--left-right', '--count', 'HEAD...@{upstream}'],
      { cwd, signal, timeout: CMD_TIMEOUT },
    );
    const parts = stdout.trim().split(/\s+/);
    return {
      ahead: parseInt(parts[0], 10) || 0,
      behind: parseInt(parts[1], 10) || 0,
    };
  } catch {
    signal?.throwIfAborted();
    return { ahead: 0, behind: 0 };
  }
};

export const computeDiffHash = async (cwd: string, signal?: AbortSignal) => {
  const [{ stdout: headOut }, { stdout: statusOut }, { stdout: shortstatOut }] = await Promise.all([
    execFile('git', ['rev-parse', 'HEAD'], { cwd, signal, timeout: CMD_TIMEOUT }),
    execFile('git', ['status', '--porcelain', '-uall'], { cwd, signal, timeout: CMD_TIMEOUT }),
    execFile('git', ['diff', 'HEAD', '--shortstat'], { cwd, signal, timeout: CMD_TIMEOUT }),
  ]);
  return createHash('sha1')
    .update(`${headOut.trim()}\n${statusOut}\n${shortstatOut}`)
    .digest('hex')
    .slice(0, 16);
};

export const prepareDiff = async (cwd: string, doFetch: boolean, signal?: AbortSignal) => {
  try {
    await execFile('git', ['rev-parse', '--is-inside-work-tree'], { cwd, signal, timeout: CMD_TIMEOUT });
  } catch {
    signal?.throwIfAborted();
    return { isGitRepo: false, fetched: false };
  }

  let fetched = false;
  if (doFetch) {
    try {
      await execFile('git', ['fetch', '--prune'], { cwd, signal, timeout: FETCH_TIMEOUT });
      fetched = true;
    } catch (err) {
      signal?.throwIfAborted();
      log.warn(`silent fetch failed: ${err instanceof Error ? err.message : err}`);
    }
  }

  return { isGitRepo: true, fetched };
};

export const readGitChanges = async (cwd: string, doFetch: boolean, signal?: AbortSignal) => {
  const { isGitRepo, fetched } = await prepareDiff(cwd, doFetch, signal);
  if (!isGitRepo) return { isGitRepo, diff: '', hash: '' } as const;
  const [hash, counts] = await Promise.all([computeDiffHash(cwd, signal), getAheadBehind(cwd, signal)]);
  return { isGitRepo, hash, ...counts, fetched };
};
