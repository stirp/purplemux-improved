import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { checkBackend } from '@/lib/plugins/extension-package';

const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn }));

it.each([
  { code: 1, signal: null, error: 'INVALID_INPUT', status: 400 },
  { code: null, signal: 'SIGTERM', error: 'TIMEOUT', status: 504 },
  { code: 0, signal: null, error: 'UNAVAILABLE', status: 503 },
])('classifies an early stdin failure using the checker result $error', async ({ code, signal, error, status }) => {
  const stdin = Object.assign(new EventEmitter(), { end: vi.fn() });
  const child = Object.assign(new EventEmitter(), { stdin });
  spawn.mockReturnValueOnce(child);
  const result = checkBackend('export const activate = ;');
  stdin.emit('error', Object.assign(new Error('broken pipe'), { code: 'EPIPE' }));
  child.emit('close', code, signal);
  await expect(result).rejects.toMatchObject({ code: error, status });
});

it('reports a failed syntax checker launch as unavailable', async () => {
  const child = Object.assign(new EventEmitter(), { stdin: Object.assign(new EventEmitter(), { end: vi.fn() }) });
  spawn.mockReturnValueOnce(child);
  const result = checkBackend('export const activate = () => {};');
  child.emit('error', new Error('spawn failed'));
  await expect(result).rejects.toMatchObject({ code: 'UNAVAILABLE', status: 503 });
});
