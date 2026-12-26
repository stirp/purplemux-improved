import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { beforeEach, expect, it, vi } from 'vitest';
import { download } from '@/lib/plugins/update-download';

const network = vi.hoisted(() => ({ resolve: vi.fn(), get: vi.fn() }));
vi.mock('node:dns/promises', () => ({ lookup: network.resolve }));
vi.mock('node:https', () => ({ get: network.get }));
const github = 'https://github.com/author/widget/releases/latest/download/releases.json';
const version = 'https://github.com/author/widget/releases/download/v1.0.0/releases.json';
const asset = 'https://release-assets.githubusercontent.com/github-production-release-asset/file?key=temporary';
const reply = (chunks: string[], location?: string, length?: number) => {
  network.get.mockImplementationOnce((_url, options, callback) => {
    const response = Object.assign(Readable.from(chunks.map((part) => Buffer.from(part))), {
      headers: { location, 'content-length': length }, complete: true, statusCode: location ? 302 : 200,
    });
    options.lookup('host', {}, (error: Error | null, address: string) => {
      expect(error).toBeNull();
      expect(address).toBe('8.8.8.8');
    });
    queueMicrotask(() => callback(response));
    return new EventEmitter();
  });
};

beforeEach(() => {
  network.get.mockReset();
  network.resolve.mockReset().mockResolvedValue([{ address: '8.8.8.8' }]);
});

it('honors cancellation before lookup, during DNS and during an HTTPS request', async () => {
  await expect(download(github, 5, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
  expect(network.resolve).not.toHaveBeenCalled();
  network.resolve.mockImplementationOnce(() => new Promise(() => {}));
  const dns = new AbortController();
  const resolving = download(github, 5, dns.signal);
  dns.abort();
  await expect(resolving).rejects.toMatchObject({ name: 'AbortError' });
  expect(network.get).not.toHaveBeenCalled();
  const http = new AbortController();
  network.get.mockReturnValueOnce(new EventEmitter());
  const loading = download(github, 5, http.signal);
  await vi.waitFor(() => expect(network.get).toHaveBeenCalledOnce());
  http.abort();
  await expect(loading).rejects.toMatchObject({ name: 'AbortError' });
  expect(network.get.mock.calls[0][1].signal.aborted).toBe(true);
});

it('pins the public IPv4 address on each GitHub release redirect without forwarding credentials', async () => {
  reply([], version);
  reply([], asset);
  reply(['in', 'dex']);
  await expect(download(github, 5)).resolves.toBe('index');
  expect(network.resolve.mock.calls.map(([host]) => host)).toEqual(['github.com', 'github.com', 'release-assets.githubusercontent.com']);
  for (const [, options] of network.get.mock.calls) {
    expect(options.agent).toBe(false);
    expect(Object.keys(options.headers).sort()).toEqual(['Accept-Encoding', 'User-Agent']);
  }
});

it('rejects mixed DNS answers, cross-repository redirects and non-GitHub redirects', async () => {
  network.resolve.mockResolvedValueOnce([{ address: '8.8.8.8' }, { address: '127.0.0.1' }]);
  await expect(download(github, 5)).rejects.toThrow('PERMISSION_DENIED');
  expect(network.get).not.toHaveBeenCalled();
  reply([], version.replace('/author/', '/other/'));
  await expect(download(github, 5)).rejects.toThrow('PERMISSION_DENIED');
  reply([], asset);
  await expect(download('https://plugins.example.org/releases.json', 5)).rejects.toThrow('INVALID_OUTPUT');
  expect(network.get).toHaveBeenCalledTimes(2);
});

it('limits content-length and streamed bytes independently', async () => {
  reply([], undefined, 10);
  await expect(download(github, 5)).rejects.toThrow('INVALID_OUTPUT');
  reply(['123', '456']);
  await expect(download(github, 5)).rejects.toThrow('INVALID_OUTPUT');
});
