import { lookup } from 'node:dns/promises';
import { get } from 'node:https';
import { BlockList, isIPv4 } from 'node:net';
import { RpcError } from '@/lib/plugins/rpc';
import { withSignal } from '@/lib/plugins/scope';
import { publicUrl } from '@/lib/plugins/update-source';

const blocked = new BlockList();
for (const network of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4',
]) {
  const [address, prefix] = network.split('/');
  blocked.addSubnet(address, Number(prefix));
}
export const publicAddress = (ip: string) => isIPv4(ip) && !blocked.check(ip);

const read = async (url: URL, limit: number, signal: AbortSignal, redirects: number): Promise<string> => {
  const addresses = await lookup(url.hostname, { family: 4, all: true });
  signal.throwIfAborted();
  if (!addresses.length || addresses.some(({ address }) => !publicAddress(address))) throw new RpcError('PERMISSION_DENIED');
  return new Promise((resolve, reject) => {
    const request = get(url, {
      signal, family: 4, agent: false, headers: { 'Accept-Encoding': 'identity', 'User-Agent': 'purplemux-plugin-updates' },
      lookup: (_hostname, _options, callback) => callback(null, addresses[0].address, 4),
    }, (response) => {
      response.on('error', reject);
      const { location } = response.headers;
      if (redirects && location && [301, 302, 303, 307, 308].includes(response.statusCode ?? 0)) {
        response.destroy();
        try {
          const next = new URL(location, url);
          const asset = next.origin === 'https://release-assets.githubusercontent.com';
          const repository = url.pathname.split('/').slice(0, 3).join('/');
          if (next.username || next.password || (!asset &&
            (next.origin !== url.origin || !next.pathname.startsWith(`${repository}/releases/download/`)))) {
            throw new RpcError('PERMISSION_DENIED');
          }
          resolve(read(next, limit, signal, asset ? 0 : redirects - 1));
        } catch (error) { reject(error); }
        return;
      }
      if (response.statusCode !== 200 || Number(response.headers['content-length']) > limit) {
        reject(new RpcError('INVALID_OUTPUT'));
        response.destroy();
        return;
      }
      let size = 0;
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > limit) response.destroy(new RpcError('INVALID_OUTPUT'));
        else chunks.push(chunk);
      });
      response.on('end', () => {
        try {
          if (!response.complete || size > limit) throw new RpcError('INVALID_OUTPUT');
          resolve(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks)));
        } catch (error) { reject(error); }
      });
    });
    request.on('error', reject);
  });
};

export const download = async (address: string, limit: number, caller?: AbortSignal) => {
  const url = new URL(publicUrl.parse(address));
  const timeout = AbortSignal.timeout(10_000);
  const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
  const redirects = url.hostname === 'github.com' && /^\/[^/]+\/[^/]+\/releases\//.test(url.pathname) ? 2 : 0;
  try {
    return await withSignal(signal, () => read(url, limit, signal, redirects));
  } catch (error) {
    if (timeout.aborted) throw new RpcError('TIMEOUT');
    throw error;
  }
};
