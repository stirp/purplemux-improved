import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { RpcError } from '@/lib/plugins/rpc';
import { createSession } from '@/lib/tmux';

const run = promisify(execFile);
const tmux = (args: string[]) => run('tmux', ['-L', 'purple', ...args], { timeout: 5000, maxBuffer: 1024 * 1024 });
export const sessionName = (id: string) => `pmx-${id}`;
export const startTerminal = (id: string, incarnation: string, cwd: string) =>
  createSession(sessionName(id), 100, 32, cwd, undefined, incarnation);

export const inspectTerminals = async () => {
  const sessions = new Map<string, { target: string; incarnation: string; activity: number }>();
  try {
    const { stdout } = await tmux(['list-sessions', '-F', '#{session_name}\t#{session_id}\t#{PMUX_INCARNATION}\t#{session_activity}']);
    for (const line of stdout.split('\n')) {
      const [name, target, incarnation, timestamp] = line.split('\t');
      if (name.startsWith('pmx-') && /^\$\d+$/.test(target)) {
        sessions.set(name.slice(4), { target, incarnation, activity: Number(timestamp) * 1000 });
      }
    }
    return sessions;
  } catch (err) {
    const stderr = (err as { stderr?: string }).stderr ?? '';
    if (/^(?:no server running on .+|error connecting to .+(?: \(No such file or directory\)|: No such file or directory))$/m.test(stderr)) return sessions;
    return null;
  }
};

// Only validated tmux IDs, UUIDs and hex bytes are interpolated in tmux commands.
const guarded = (target: string, incarnation: string, command: string) =>
  ['if-shell', '-F', '-t', target, `#{==:#{PMUX_INCARNATION},${incarnation}}`, command, 'display-message -p stale'];
export const attachArgs = (target: string, incarnation: string) =>
  guarded(target, incarnation, `attach-session -t '${target}'`);
export const endTerminal = async (target: string, incarnation: string) => {
  await tmux(guarded(target, incarnation, `kill-session -t '${target}'`));
};
export const readOutput = async (target: string, incarnation: string) => {
  const { stdout } = await tmux(guarded(target, incarnation, `capture-pane -t '${target}' -p -S -300`));
  if (stdout === 'stale\n') throw new RpcError('STALE_REVISION');
  return stdout.trimEnd();
};
export const sendInput = async (target: string, incarnation: string, input: string) => {
  if (!input || Buffer.byteLength(input) > 16384 || input.includes('\0')) throw new RpcError('INVALID_INPUT');
  const bytes = Buffer.from(input).toString('hex').match(/../g)!.join(' ');
  const { stdout } = await tmux(guarded(target, incarnation, `send-keys -t '${target}' -H ${bytes}`));
  if (stdout) throw new RpcError('STALE_REVISION');
};
