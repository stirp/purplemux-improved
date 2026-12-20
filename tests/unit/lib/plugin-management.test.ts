// @vitest-environment jsdom
import { act, createElement, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ExtensionSettings, { createIntegerSettingSchema } from '@/components/features/settings/extension-settings';
import { JobManager } from '@/components/plugins/job-manager';
import { TerminalManager } from '@/components/plugins/terminal-manager';
import { useExtensions } from '@/hooks/use-extensions';
import { useTerminalResources } from '@/hooks/use-terminal-resources';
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
  default: (select: (state: object) => unknown) => select({ activeWorkspaceId: 'A', workspaces: [] }),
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
  vi.unstubAllGlobals();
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
  expect(fetcher.mock.calls[0][0]).toContain('/api/plugins/install');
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
