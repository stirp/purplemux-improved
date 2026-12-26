import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import type { NextApiRequest, NextApiResponse } from 'next';
import { beforeEach, expect, it, vi } from 'vitest';
import handler from '@/pages/api/plugins/updates';
import plugins from '@/pages/api/plugins/index';
import install from '@/pages/api/plugins/install';
import { extensionSnapshot, readExtensions, releaseSchema } from '@/lib/plugins/extensions';
import pkg from '@/package.json';

const manage = vi.hoisted(() => vi.fn());
vi.mock('@/lib/plugins/update-service', () => ({ manageUpdates: manage }));
vi.mock('@/lib/auth', () => ({ verifyRequestSession: (cookie: string) => cookie === 'authorized' }));
vi.mock('@/lib/cli-token', () => ({ verifyCliToken: () => false }));
let state = readExtensions(undefined);
vi.mock('@/lib/workspace-store', () => ({ withExtensions: (read: (value: object) => unknown) => read(state) }));
vi.mock('@/lib/plugins/extension-runtime', () => ({ extensionRuntime: { snapshot: (state: object) => state } }));

const request = async (options: { method?: string; cookie?: string; site?: string; body?: object; format?: string } = {}, route = handler) => {
  const req = {
    method: options.method ?? 'POST',
    query: options.format ? { format: options.format } : {},
    headers: { cookie: options.cookie ?? 'authorized', 'sec-fetch-site': options.site ?? 'same-origin', 'content-type': 'application/json' },
    body: options.body ?? { action: 'catalog' },
  };
  const res = Object.assign(new EventEmitter(), {
    status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn(),
  });
  await route(req as unknown as NextApiRequest, res as unknown as NextApiResponse);
  expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
  expect(res.listenerCount('close')).toBe(0);
  return res;
};

beforeEach(() => {
  manage.mockReset();
  state = readExtensions(undefined);
  state.revision = 3;
});

it('keeps current and previous manifests readable by strict legacy clients without changing stored data', async () => {
  const archive = JSON.parse(readFileSync('examples/plugin-template/plugin-template.pmux', 'utf8'));
  const manifest = JSON.parse(archive.files[0].content);
  const source = { provider: 'github', repository: 'team/plugin', publicKey: `MCowBQYDK2VwAyEA${'A'.repeat(43)}=` } as const;
  archive.files[0].content = JSON.stringify({ ...manifest, updates: source });
  const body = { text: JSON.stringify(archive), source: 'demo.pmux' };
  const preview = await request({ body, format: '2' }, install);
  const release = releaseSchema.parse(preview.json.mock.calls[0][0]);
  expect(release.manifest.updates).toEqual(source);
  expect(release.manifest.engines.purplemux).toBeDefined();
  const legacy = releaseSchema.parse({ ...release, manifest: { ...manifest, engines: { pluginApi: '~0.1.0', node: '>=24' } } });
  expect((await request({ body }, install)).json.mock.calls[0][0]).toStrictEqual(legacy);
  const id = manifest.id;
  state.plugins[id] = { release, previous: release, enabled: false, overrides: {},
    subscription: { source, channel: 'stable', mode: 'notify' } };
  const before = structuredClone(state);
  const response = await request({ method: 'GET' }, plugins);
  expect(response.json.mock.calls[0][0]).toStrictEqual({ ...state, plugins: {
    [id]: { release: legacy, previous: legacy, enabled: false, overrides: {} },
  } });
  const full = await request({ method: 'GET', format: '2' }, plugins);
  expect(extensionSnapshot.parse(full.json.mock.calls[0][0]).plugins).toEqual(before.plugins);
  expect(state).toStrictEqual(before);
  const newer = structuredClone(release);
  newer.manifest.engines.pluginApi = '~0.2.0';
  state.plugins[id].previous = newer;
  state.plugins['team.newer'] = { release: { ...newer, manifest: { ...newer.manifest, id: 'team.newer' } }, enabled: false, overrides: {} };
  const limited = await request({ method: 'GET' }, plugins);
  expect(limited.json.mock.calls[0][0].plugins).toStrictEqual({ [id]: { release: legacy, enabled: false, overrides: {} } });
});

it('reports the running node versions and rejects client version overrides', async () => {
  const response = await request({ method: 'GET', format: '2' }, plugins);
  expect(response.json).toHaveBeenCalledWith({ ...state, host: { purplemux: pkg.version, pluginApi: pkg.pluginApiVersion } });
  const spoofed = await request({ body: { action: 'check', id: 'sample.test', hash: 'a'.repeat(64),
    expectedRevision: 3, platform: 'web', automatic: true, host: { purplemux: '999.0.0', pluginApi: '0.1.0' } } });
  expect(spoofed.status).toHaveBeenCalledWith(400);
  expect(manage).not.toHaveBeenCalled();
});

it('requires authentication, POST, same-origin access and a strict payload before contacting update services', async () => {
  expect((await request({ cookie: '' })).status).toHaveBeenCalledWith(401);
  expect((await request({ method: 'GET' })).status).toHaveBeenCalledWith(405);
  expect((await request({ site: 'cross-site' })).status).toHaveBeenCalledWith(403);
  expect((await request({ body: { action: 'catalog', url: 'https://example.org/' } })).status).toHaveBeenCalledWith(400);
  expect(manage).not.toHaveBeenCalled();
});

it('forwards validated requests and releases the abort listener after a response', async () => {
  manage.mockResolvedValue([]);
  const response = await request();
  expect(response.json).toHaveBeenCalledWith([]);
  expect(manage).toHaveBeenCalledWith({ action: 'catalog' }, expect.any(AbortSignal));
});
