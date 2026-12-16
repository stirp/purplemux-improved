import { EventEmitter } from 'node:events';
import type { NextApiRequest, NextApiResponse } from 'next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changes, metadata } from '@/lib/plugins/rpc';
import { createGitClient, createRpcClient, readTerminalMetadata } from '@/lib/plugins/rpc-client';
import { diffPlugin } from '@/lib/plugins/diff-plugin';
import { getPluginHost, startPlugins, stopPlugins } from '@/lib/plugins/rpc-server';
import { terminalPlugin } from '@/lib/plugins/terminal-plugin';
import handler from '@/pages/api/plugins/[id]/rpc/[method]';

const mocks = vi.hoisted(() => ({
  workspace: vi.fn((id: string) => ['A', 'B'].includes(id)),
  cwd: vi.fn(async () => '/work'),
  changes: vi.fn(async () => ({ isGitRepo: true, hash: 'abc', ahead: 1, behind: 0, fetched: false })),
  verify: vi.fn((cookie: string) => cookie === 'session-token=valid'),
}));
vi.mock('@/lib/auth', () => ({ verifyRequestSession: mocks.verify }));
vi.mock('@/lib/git-changes', () => ({ readGitChanges: mocks.changes }));
vi.mock('@/lib/cli-token', () => ({ verifyTokenValue: (value: string) => value === 'trusted' }));
vi.mock('@/lib/workspace-store', () => ({ getWorkspaceById: mocks.workspace }));
vi.mock('@/lib/layout-store', () => ({
  resolveLayoutFile: (id: string) => id,
  readLayoutFile: async (id: string) => ({
    root: { type: 'pane', tabs: [
      { id: `tab-${id}`, sessionName: `private-${id}` },
      { id: 'browser', panelType: 'web-browser', sessionName: 'fake' },
    ] },
  }),
}));
vi.mock('@/lib/tmux', () => ({
  getSessionCwd: mocks.cwd, hasSession: async () => true, getLastCommand: async () => null,
}));

const browser = { cookie: 'session-token=valid', 'sec-fetch-site': 'same-origin' };
const request = async (headers: Record<string, string>, payload: unknown = { tabId: 'tab-A' }, workspaceId = 'A',
  contract: typeof metadata | typeof changes = metadata) => {
  const req = {
    headers: { 'content-type': 'application/json', ...headers },
    method: 'POST', query: { id: contract.pluginId, method: contract.method },
    body: { protocolVersion: 1, requestId: 'read', workspaceId, payload },
  };
  let status = 0;
  let body: unknown;
  const res = Object.assign(new EventEmitter(), {
    setHeader: vi.fn(),
    status: (code: number) => { status = code; return res; },
    send: (data: string) => { body = JSON.parse(data); },
    json: (data: unknown) => { body = data; },
  });
  await handler(req as unknown as NextApiRequest, res as unknown as NextApiResponse);
  expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
  return { status, body };
};

beforeEach(() => {
  vi.clearAllMocks();
  startPlugins([terminalPlugin, diffPlugin]);
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await stopPlugins();
});

describe('plugin RPC', () => {
  it('recovers the ninth metadata read without another title event', async () => {
    vi.useFakeTimers();
    const gate = Promise.withResolvers<string>();
    for (let index = 0; index < 8; index++) mocks.cwd.mockReturnValueOnce(gate.promise);
    const busy = Array.from({ length: 8 }, () => request(browser));
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.cwd).toHaveBeenCalledTimes(8);
    const fetch = vi.fn(async () => {
      const { body, status } = await request(browser);
      return Response.json(body, { status });
    });
    vi.stubGlobal('fetch', fetch);
    const ninth = readTerminalMetadata('A', null, 'tab-A', 'term', new AbortController().signal);
    await vi.advanceTimersByTimeAsync(0);
    expect((await fetch.mock.results[0].value).status).toBe(429);
    gate.resolve('/busy');
    await Promise.all(busy);
    await vi.advanceTimersByTimeAsync(200);
    expect(await ninth).toEqual({ cwd: '/work', lastCommand: null });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('retries limited changes, cancels backoff and never replays limited syncs', async () => {
    vi.useFakeTimers();
    const limited = () => Response.json({ error: { code: 'TOO_MANY_REQUESTS' } }, { status: 429 });
    const fetch = vi.fn(async () => limited())
      .mockResolvedValueOnce(limited())
      .mockResolvedValueOnce(Response.json({ ok: true, data: { isGitRepo: false, diff: '', hash: '' } }));
    vi.stubGlobal('fetch', fetch);
    const client = createGitClient('A', null, 'tab-A', 'term');
    const controller = new AbortController();
    const read = client.changes(true, controller.signal);
    await vi.advanceTimersByTimeAsync(200);
    expect(await read).toMatchObject({ isGitRepo: false });
    await expect(client.sync(controller.signal)).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    const cancelled = expect(client.changes(false, controller.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await cancelled;
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('gives fetch checks the same longer timeout in the route and both clients', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    await request(browser, { tabId: 'tab-A', fetch: true }, 'A', changes);
    expect(timeout).toHaveBeenCalledWith(60_000);
    const data = { isGitRepo: false, diff: '', hash: '' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ ok: true, data }))
      .mockResolvedValueOnce(Response.json(data)).mockResolvedValueOnce(Response.json(data)));
    timeout.mockClear();
    const signal = new AbortController().signal;
    await createGitClient('A', null, 'tab-A', 'term').changes(true, signal);
    const remote = createGitClient('A', 'peer', 'tab-A', 'term');
    await remote.changes(true, signal);
    await remote.changes(false, signal);
    expect(timeout.mock.calls).toEqual([[60_000], [60_000], [30_000]]);
  });

  it('rejects a stale workspace lookup even when deletion found no active group', async () => {
    mocks.workspace.mockImplementationOnce((id) => {
      void getPluginHost()!.deleteWorkspace(id);
      return true;
    });
    expect((await request(browser)).status).toBe(404);
    expect(mocks.cwd).not.toHaveBeenCalled();
  });

  it('checks a Git target before executing any Git command', async () => {
    const payload = { tabId: 'tab-A', fetch: false };
    expect((await request(browser, payload, 'B', changes)).status).toBe(404);
    expect((await request(browser, { ...payload, tabId: 'browser' }, 'A', changes)).status).toBe(404);
    expect((await request(browser, { ...payload, cwd: '/other' }, 'A', changes)).status).toBe(400);
    expect(mocks.changes).not.toHaveBeenCalled();
    expect(await request(browser, payload, 'A', changes)).toMatchObject({ status: 200, body: { data: { hash: 'abc' } } });
    expect(mocks.changes).toHaveBeenCalledExactlyOnceWith('/work', false, expect.any(AbortSignal));
  });

  it('preserves remote legacy responses and never retries a failed sync', async () => {
    const result = { ok: false, errorKind: 'no-upstream' };
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ isGitRepo: false, diff: '', hash: '' }))
      .mockResolvedValueOnce(Response.json(result))
      .mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', fetch);
    const client = createGitClient('A', 'peer', 'tab-A', 'term+A');
    const signal = new AbortController().signal;
    expect(await client.changes(true, signal)).toMatchObject({ isGitRepo: false });
    expect(fetch).toHaveBeenCalledWith('/api/layout/diff?session=term%2BA&hashOnly=true&fetch=true',
      expect.objectContaining({ headers: { 'x-pmux-expected-node': 'peer' } }));
    expect(await client.sync(signal)).toEqual(result);
    await expect(client.sync(signal)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('verifies authentication and request origin before any workspace lookup', async () => {
    expect((await request({})).status).toBe(401);
    expect((await request({ 'x-pmux-token': 'invalid' })).status).toBe(401);
    expect((await request({ ...browser, 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect(mocks.workspace).not.toHaveBeenCalled();
  });

  it('supports the existing CLI and browser login without exposing credentials to the method', async () => {
    const expected = { status: 200, body: { ok: true, data: { cwd: '/work', lastCommand: null } } };
    expect(await request({ 'x-pmux-token': 'trusted' })).toEqual(expected);
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(await request(browser)).toEqual(expected);
    expect(mocks.cwd).toHaveBeenCalledWith('private-A');
  });

  it('rejects arbitrary sessions, missing workspaces, other workspaces and unbound views', async () => {
    expect((await request(browser, { tabId: 'tab-A', sessionName: 'other' })).status).toBe(400);
    expect((await request(browser, { tabId: 'tab-A' }, 'B')).status).toBe(404);
    expect((await request(browser, { tabId: 'tab-X' }, 'X')).status).toBe(404);
    expect((await request(browser, { tabId: 'browser' })).status).toBe(404);
    expect(mocks.cwd).not.toHaveBeenCalled();
  });

  it('rejects invalid output and hides internal errors', async () => {
    mocks.cwd.mockResolvedValueOnce(123 as unknown as string);
    expect((await request(browser)).status).toBe(502);
    mocks.cwd.mockRejectedValueOnce(new Error('private details'));
    const response = await request(browser);
    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain('private details');
  });

  it('binds the client to its plugin, handles expired login once and never replays a request', async () => {
    vi.useFakeTimers();
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/workbench');
    const assign = vi.fn();
    const fetch = vi.fn(async () => new Response('', { status: 401 }));
    vi.stubGlobal('window', { location: { assign } });
    vi.stubGlobal('fetch', fetch);
    const signal = new AbortController().signal;
    const call = (id: string) => createRpcClient(id, 'A', null).call(metadata, { tabId: 'tab-A' }, signal);
    await expect(call('other.plugin')).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    expect(fetch).not.toHaveBeenCalled();
    await expect(call(metadata.pluginId)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(call(metadata.pluginId)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(assign).toHaveBeenCalledExactlyOnceWith('/workbench/login');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledWith('/workbench/api/plugins/builtin.terminal/rpc/metadata.get',
      expect.objectContaining({ credentials: 'same-origin', method: 'POST' }));
    await vi.advanceTimersByTimeAsync(3100);
    await expect(call(metadata.pluginId)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(assign).toHaveBeenCalledTimes(2);
  });

  it('pins remote legacy reads and rejects stale or malformed replies', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ cwd: '/remote', lastCommand: null }))
      .mockResolvedValueOnce(Response.json({ ok: false, error: { code: 'STALE_NODE' } }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ ok: true, data: { cwd: 1 } }));
    vi.stubGlobal('fetch', fetch);
    const read = (node: string | null) => readTerminalMetadata('A', node, 'tab-A', 'a+b', new AbortController().signal);
    expect(await read('node_12345678')).toEqual({ cwd: '/remote', lastCommand: null });
    expect(fetch).toHaveBeenCalledWith('/api/layout/cwd?session=a%2Bb',
      expect.objectContaining({ headers: { 'x-pmux-expected-node': 'node_12345678' } }));
    await expect(read('node_12345678')).rejects.toMatchObject({ code: 'STALE_NODE' });
    await expect(read(null)).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
  });
});
