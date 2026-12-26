// @vitest-environment jsdom
import { act, createElement, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { SWRConfig } from 'swr';
import { toast } from 'sonner';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ExtensionSettings, { createIntegerSettingSchema } from '@/components/features/settings/extension-settings';
import { JobManager } from '@/components/plugins/job-manager';
import { TerminalManager } from '@/components/plugins/terminal-manager';
import { useExtensions, useExtensionSync } from '@/hooks/use-extensions';
import { checkPlugins, usePluginUpdateMonitor } from '@/hooks/use-plugin-updates';
import { useTerminalResources } from '@/hooks/use-terminal-resources';
import { setMessages, t } from '@/lib/i18n';
import { readExtensions, releaseSchema } from '@/lib/plugins/extensions';
import manifest from '../../../examples/plugin-jobs/plugin.json';
import overviewManifest from '../../../examples/workspace-overview/plugin.json';
import settings from '../../../messages/zh-CN/settings.json';
import common from '../../../messages/zh-CN/common.json';

const context = vi.hoisted(() => ({ node: 'first' }));
vi.mock('@/hooks/use-remote-node-context', () => ({ useActiveNodeIdStable: () => context.node }));
vi.mock('@/hooks/use-is-mobile', () => ({ default: () => false }));
vi.mock('next/router', () => ({ useRouter: () => ({ pathname: '/' }) }));
vi.mock('@/hooks/use-workspace-store', () => ({
  default: Object.assign((select: (state: object) => unknown) => select({ activeWorkspaceId: 'A', workspaces: [] }),
    { subscribe: () => () => {} }),
}));
vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ children }: { children: ReactNode }) => children, DialogContent: 'div', DialogTitle: 'h2',
}));

const release = releaseSchema.parse({ manifest, source: 'jobs.pmux', hash: 'a'.repeat(64), settings: {} });
const timestamp = new Date(2026, 9, 3, 15, 4, 5).getTime();
const snapshot = { revision: 1, extensionRevision: 0, resources: [] };
const pending = (_url: string, { signal }: RequestInit) => new Promise<Response>((_resolve, reject) => {
  signal!.addEventListener('abort', () => reject(signal!.reason), { once: true });
});
const fetcher = vi.fn(pending);
const signalAt = (index: number) => fetcher.mock.calls[index][1].signal!;
const respond = (value: unknown) => fetcher.mockResolvedValueOnce(Response.json(value));
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = (children: ReactNode) => act(async () => {
  const intl = { locale: 'zh-CN', timeZone: 'Asia/Shanghai', messages: { settings, common }, children };
  root.render(createElement(StrictMode, null, createElement(SWRConfig, { value: { provider: () => new Map() } },
    createElement(NextIntlClientProvider, intl))));
});
const click = (label: string) => act(async () => {
  const button = [...container.querySelectorAll('button')].find((item) => item.textContent === label);
  expect(button).toBeDefined();
  button!.click();
});
const enterKey = (value: string) => act(async () => {
  const input = container.querySelector('input[autocomplete="off"][dir="ltr"]')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetcher.mockReset());
  context.node = 'first';
  useExtensions.setState({ snapshot: readExtensions(undefined) });
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  useExtensions.setState(useExtensions.getInitialState(), true);
  vi.useRealTimers();
  vi.restoreAllMocks();
  setMessages({});
  vi.unstubAllGlobals();
});

it('displays the remote host and API and withholds incompatible marketplace installs', async () => {
  const state = readExtensions(undefined);
  const host = { purplemux: '0.5.25', pluginApi: '0.1.0' };
  useExtensions.setState({ snapshot: { ...state, host } });
  const entry = {
    schemaVersion: 1, pluginId: 'author.example', name: 'Demo', publicKey: `MCowBQYDK2VwAyEA${'A'.repeat(43)}=`,
    signature: `${'A'.repeat(86)}==`, releases: [{
      version: '1.2.0', channel: 'stable', pluginApi: '~0.1.0', purplemux: '>=0.5.26', platforms: ['web'],
      downloadUrl: 'https://example.org/demo.pmux', sha256: 'a'.repeat(64), changelog: [],
    }],
  };
  respond([entry]);
  await render(createElement(ExtensionSettings, { onNavigate: () => {} }));
  await click(settings.pluginUpdates.catalog);
  expect(container.textContent).toContain('purplemux-improved 0.5.25');
  expect(container.textContent).toContain('Plugin API 0.1.0');
  expect(container.textContent).toContain('>=0.5.26');
  expect(container.textContent).toContain(settings.pluginUpdates.incompatible);
  expect(container.textContent).not.toContain(settings.pluginUpdates.preview);
  await act(async () => { useExtensions.setState({ snapshot: { ...state, host: { ...host, purplemux: '0.5.26' } } }); });
  expect(container.textContent).toContain(settings.pluginUpdates.preview);
  await act(async () => { useExtensions.setState({ snapshot: state }); });
  expect(container.textContent).toContain(settings.pluginUpdates.unknownHost);
  expect(container.textContent).toContain(settings.pluginUpdates.preview);
  expect(container.textContent).not.toContain(settings.pluginUpdates.incompatible);
  const installed = structuredClone(release);
  installed.manifest.id = entry.pluginId;
  const button = (label: string) => [...container.querySelectorAll('button')].find((item) => item.textContent?.startsWith(label));
  for (const [code, label] of [['INCOMPATIBLE_API', settings.pluginUpdates.incompatible], ['PLUGIN_DISABLED', settings.pluginUpdates.disabled]]) {
    fetcher.mockResolvedValueOnce(Response.json({ error: { code, message: `${code} · team.library` } }, { status: 422 }));
    await click(settings.pluginUpdates.preview);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(label);
    expect(container.textContent).not.toContain(settings.extensions.missing);
  }
  respond({ release: installed, reset: [], conflicts: [], added: [], workspaces: [], changelog: [] });
  await click(settings.pluginUpdates.preview);
  expect(button(settings.extensions.install)?.disabled).toBe(true);
  await enterKey('wrong');
  expect(container.textContent).toContain(settings.pluginUpdates.keyMismatch);
  expect(button(settings.extensions.install)?.disabled).toBe(true);
  await enterKey(` ${entry.publicKey} `);
  expect(button(settings.extensions.install)?.disabled).toBe(false);
  respond({ status: 'installed' });
  await click(settings.extensions.install);
  expect(JSON.parse(String(fetcher.mock.calls.at(-1)![1].body))).toMatchObject({ action: 'install', publicKey: entry.publicKey });
  installed.manifest.engines.purplemux = '>=999.0.0';
  state.plugins[entry.pluginId] = { release: installed, previous: installed, enabled: false, overrides: {} };
  await act(async () => { useExtensions.setState({ snapshot: { ...state } }); });
  expect(button(settings.pluginUpdates.subscribe)?.disabled).toBe(true);
  await enterKey(entry.publicKey);
  expect(button(settings.pluginUpdates.subscribe)?.disabled).toBe(false);
  respond({ ok: true });
  await click(settings.pluginUpdates.subscribe);
  expect(JSON.parse(String(fetcher.mock.calls.at(-1)![1].body))).toMatchObject({ action: 'subscribe', publicKey: entry.publicKey });
  for (const label of [settings.extensions.enable, settings.extensions.rollback]) expect(button(label)?.disabled).toBe(false);
  await act(async () => { useExtensions.setState({ snapshot: { ...state, host } }); });
  for (const label of [settings.extensions.enable, settings.extensions.rollback]) expect(button(label)?.disabled).toBe(true);
});

const automaticPlugins = (ids: string[]) => {
  const state = readExtensions(undefined);
  for (const id of ids) {
    const target = structuredClone(release);
    target.manifest.id = id;
    state.plugins[id] = {
      release: target, enabled: false, overrides: {},
      subscription: { source: { provider: 'official', publicKey: `MCowBQYDK2VwAyEA${'A'.repeat(43)}=` }, channel: 'stable', mode: 'auto' },
    };
  }
  return state;
};

it('finishes the batch across automatic installs and uses the refreshed revision each time', async () => {
  vi.useFakeTimers();
  const ids = ['demo.one', 'demo.two', 'demo.three', 'demo.four', 'demo.five'];
  let state = automaticPlugins(ids);
  const refresh = vi.fn(async () => {
    state = structuredClone(state);
    state.plugins[ids[state.revision++]].release.hash = 'b'.repeat(64);
    useExtensions.setState({ snapshot: state });
  });
  useExtensions.setState({ snapshot: state, refresh });
  fetcher.mockImplementation(async () => Response.json({ status: 'installed', checkedAt: timestamp }));
  const Monitor = () => {
    usePluginUpdateMonitor();
    return null;
  };
  await render(createElement(Monitor));
  await act(() => vi.advanceTimersByTimeAsync(1500));
  expect(fetcher.mock.calls.map(([, options]) => JSON.parse(String(options.body))))
    .toMatchObject(ids.map((id, expectedRevision) => ({ id, expectedRevision, automatic: true })));
  expect(refresh).toHaveBeenCalledTimes(ids.length);
});

it('waits for a replacement sync read before checking the next automatic install', async () => {
  const state = automaticPlugins(['sync.one', 'sync.two']);
  const Sync = () => {
    useExtensionSync();
    return null;
  };
  fetcher.mockImplementation(async () => Response.json(state));
  await render(createElement(Sync));
  expect(fetcher.mock.calls[0][0]).toContain('/api/plugins?format=2');
  expect(useExtensions.getState().snapshot?.plugins).toEqual(state.plugins);
  const replacement = Promise.withResolvers<Response>();
  fetcher.mockReset();
  respond({ status: 'installed', checkedAt: timestamp });
  fetcher.mockImplementationOnce(pending).mockImplementationOnce(() => replacement.promise);
  respond({ status: 'current', checkedAt: timestamp });
  const batch = checkPlugins(context.node, new AbortController().signal, true);
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  window.dispatchEvent(new Event('purplemux-extensions'));
  expect(signalAt(1).aborted).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  replacement.resolve(Response.json({ ...state, revision: 1 }));
  await batch;
  expect(JSON.parse(String(fetcher.mock.calls[3][1].body))).toMatchObject({ id: 'sync.two', expectedRevision: 1 });
});

it('shows localized channels and lets users preview and install a skipped version directly', async () => {
  const id = 'demo.skipped';
  const state = automaticPlugins([id]);
  const item = state.plugins[id];
  item.subscription!.channel = 'beta';
  item.subscription!.skipped = '0.2.0';
  useExtensions.setState({ snapshot: state });
  await render(createElement(ExtensionSettings, { onNavigate: () => {} }));
  const channel = container.querySelector(`[aria-label="${settings.pluginUpdates.channel}"]`);
  expect(channel?.textContent).toContain(settings.pluginUpdates.beta);
  respond({ status: 'skipped', checkedAt: timestamp, release: {
    version: '0.2.0', channel: 'beta', pluginApi: '~0.1.0', platforms: ['web'], downloadUrl: 'https://example.org/jobs.pmux',
    sha256: 'b'.repeat(64), changelog: [],
  } });
  await click(settings.appUpdate.check);
  expect(container.textContent).toContain(settings.appUpdate.skipped.replace('{version}', '0.2.0'));
  expect(container.textContent).toContain(settings.pluginUpdates.restore);
  expect([...container.querySelectorAll('button')].some((button) => button.textContent === settings.appUpdate.skip)).toBe(false);
  const candidate = structuredClone(item.release);
  candidate.hash = 'b'.repeat(64);
  candidate.manifest.version = '0.2.0';
  respond({ release: candidate, reset: [], conflicts: [], added: [], workspaces: [], changelog: [] });
  await click(settings.pluginUpdates.preview);
  respond({ status: 'installed' });
  await click(settings.extensions.update);
  expect(fetcher.mock.calls.map(([, options]) => JSON.parse(String(options.body)).action)).toEqual(['check', 'preview', 'install']);
});

it('checks subscribed plugins periodically, clears old results and cancels requests on disconnect', async () => {
  vi.useFakeTimers();
  setMessages({ en: { settings, common } });
  expect(t('settings', 'pluginUpdates')).toBe('pluginUpdates');
  expect(t('common', 'cancel')).toBe(common.cancel);
  const notice = vi.spyOn(toast, 'info');
  const state = readExtensions(undefined);
  const id = release.manifest.id;
  state.plugins[id] = {
    release, enabled: false, overrides: {},
    subscription: { source: { provider: 'official', publicKey: 'test' }, channel: 'stable', mode: 'notify' },
  };
  const Editor = () => {
    usePluginUpdateMonitor();
    return createElement(ExtensionSettings, { onNavigate: () => {} });
  };
  useExtensions.setState({ snapshot: state });
  respond({ status: 'available', checkedAt: timestamp, release: {
    version: '0.2.0', channel: 'stable', pluginApi: '~0.1.0', platforms: ['web'], downloadUrl: 'https://example.org/jobs.pmux',
    sha256: 'b'.repeat(64), changelog: [],
  } });
  await render(createElement(Editor));
  await act(() => vi.advanceTimersByTimeAsync(501));
  expect(fetcher).toHaveBeenCalledOnce();
  expect(JSON.parse(String(fetcher.mock.calls[0][1].body))).toMatchObject({ action: 'check', id, automatic: true });
  expect(container.textContent).toContain(settings.pluginUpdates.preview);
  expect(notice).toHaveBeenCalledWith(settings.pluginUpdates.notice.replace('{names}', release.manifest.name));
  expect(container.querySelector(`[aria-label="${settings.pluginUpdates.policy}"]`)?.getAttribute('role')).toBe('combobox');
  expect(container.querySelector(`[aria-label="${settings.pluginUpdates.channel}"]`)?.getAttribute('role')).toBe('combobox');
  expect(container.querySelector(`[aria-label="${settings.pluginUpdates.channel}"]`)?.textContent).toContain(settings.pluginUpdates.stable);
  await act(() => vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000));
  expect(fetcher).toHaveBeenCalledTimes(2);
  await act(async () => { useExtensions.setState({ snapshot: undefined }); });
  expect(signalAt(1).aborted).toBe(true);
  await act(async () => { useExtensions.setState({ snapshot: { ...state, safeMode: true } }); });
  await act(() => vi.advanceTimersByTimeAsync(501));
  expect(container.textContent).not.toContain(settings.pluginUpdates.preview);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('keeps shared reads alive but aborts private changes and drops the last reader on workspace or node change', async () => {
  const Reader = ({ workspace }: { workspace: string }) => {
    const { change } = useTerminalResources(workspace);
    return createElement('button', { onClick: () => {
      void change({ action: 'forget', resourceId: 'old' }, snapshot).catch(() => {});
    } }, workspace);
  };
  const reader = (key: string, workspace: string) => createElement(Reader, { key, workspace });
  await render([reader('one', 'A'), reader('two', 'A')]);
  expect(fetcher).toHaveBeenCalledOnce();
  await click('A');
  expect(fetcher.mock.calls[1][1].method).toBe('POST');
  await render([reader('two', 'A')]);
  expect(signalAt(0).aborted).toBe(false);
  expect(signalAt(1).aborted).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(2);
  await render([reader('two', 'B')]);
  expect(signalAt(0).aborted).toBe(true);
  expect(fetcher.mock.calls[2][0]).toContain('workspaceId=B');
  context.node = 'second';
  await render([reader('two', 'B')]);
  expect(signalAt(2).aborted).toBe(true);
  expect(fetcher.mock.calls[3][1].headers).toMatchObject({ 'x-pmux-expected-node': 'second' });
  expect(signalAt(3).aborted).toBe(false);
  await render(null);
  expect(signalAt(3).aborted).toBe(true);
});

it('cancels job reads and actions on collapse and can reopen without showing the aborted read as an error', async () => {
  await render(createElement(JobManager));
  await click(settings.jobs.title);
  await click(settings.jobs.title);
  expect(signalAt(0).aborted).toBe(true);
  respond([{ jobId: 'job', title: 'Timer', state: 'running', updated: timestamp }]);
  await click(settings.jobs.title);
  expect(container.textContent).toContain('2026-10-03 15:04:05');
  expect(container.textContent).not.toContain(common.retry);
  await click(common.cancel);
  expect(fetcher.mock.calls[2][1].method).toBe('POST');
  await click(settings.jobs.title);
  expect(signalAt(2).aborted).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('formats terminal activity and cancels an outstanding output read without refreshing the old node', async () => {
  respond({ ...snapshot, resources: [{ id: 'term', name: 'Shell', activity: timestamp, status: 'running', bindings: [] }] });
  await render(createElement(TerminalManager));
  await click(settings.terminals.title);
  expect(container.textContent).toContain('2026-10-03 15:04:05');
  await click(settings.terminals.output);
  expect(fetcher.mock.calls[1][0]).toContain('resourceId=term');
  context.node = 'second';
  await render(createElement(TerminalManager));
  expect(signalAt(1).aborted).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it('rejects an oversized package before reading it and allows exactly 8 MiB through preview', async () => {
  await render(createElement(ExtensionSettings, { onNavigate: vi.fn() }));
  const input = container.querySelector('input[type="file"]')!;
  const text = vi.fn().mockResolvedValue('archive');
  const select = (size: number) => act(async () => {
    Object.defineProperty(input, 'files', { configurable: true, value: [{ size, text, name: 'jobs.pmux' }] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await select(8388609);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('不超过 8 MiB');
  expect(text).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
  respond(release);
  await select(8388608);
  expect(text).toHaveBeenCalledOnce();
  expect(fetcher.mock.calls[0][0]).toContain('/api/plugins/install?format=2');
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.textContent).toContain(settings.extensions.install);
});

it('validates plugin integer settings locally before saving', async () => {
  const integerRelease = releaseSchema.parse({
    manifest: overviewManifest, source: 'overview.pmux', hash: 'b'.repeat(64), settings: { count: true, warning: 10, density: '标准' },
  });
  const field = integerRelease.manifest.contributes.settings!.properties.warning;
  if (field.type !== 'integer') throw new Error('Expected warning to be an integer setting');
  const schema = createIntegerSettingSchema(field, '请输入 1 到 1000 之间的安全整数。');
  for (const value of [NaN, 1.5, 0, 1001, Number.MAX_SAFE_INTEGER + 1]) {
    expect(schema.safeParse({ value }).success).toBe(false);
  }
  expect(schema.safeParse({ value: 11 }).success).toBe(true);
});

it('cancels stop status polling but sends a separate bounded release on unmount', async () => {
  vi.useFakeTimers();
  const state = readExtensions(undefined);
  state.plugins[manifest.id] = { enabled: true, trusted: release.hash, overrides: {}, release };
  useExtensions.setState({ snapshot: state });
  await render(createElement(ExtensionSettings, { onNavigate: vi.fn() }));
  respond({ operationId: 'pending', rows: [], remaining: 120 });
  await click(settings.extensions.disable);
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  expect(fetcher.mock.calls[1][1].body).toContain('"status"');
  await render(null);
  expect(signalAt(1).aborted).toBe(true);
  expect(fetcher.mock.calls[2][1].body).toBe(JSON.stringify({ action: 'abort', operationId: 'pending' }));
  expect(signalAt(2).aborted).toBe(false);
});
