import { describe, expect, it, vi } from 'vitest';
import { PluginHost, type IBuiltinPlugin } from '@/lib/plugins/host';
import { PluginScope } from '@/lib/plugins/scope';
import { PanelRegistry, resolvePanel, usesTerminal } from '@/lib/plugins/panels';
import { RpcHost, type TRpcPlugin } from '@/lib/plugins/rpc-server';

const plugin = (id: string, dependencies: string[] = [], events: string[] = []): IBuiltinPlugin<string> => ({
  manifest: { id, apiVersion: 1, methods: ['test.read'], dependencies },
  activate: ({ add }) => {
    events.push(`start ${id}`);
    add(() => events.push(`stop ${id}`));
  },
  activateWorkspace: ({ register, add, workspaceId }) => {
    events.push(`open ${id} ${workspaceId}`);
    register('test.read', workspaceId);
    add(() => events.push(`close ${id} ${workspaceId}`));
  },
});

describe('built-in plugin host', () => {
  it('revokes only the owned view and rejects undeclared or conflicting contributions', () => {
    const registry = new PanelRegistry();
    const a = new PluginScope();
    const b = new PluginScope();
    registry.register(a, { type: 'diff', View: 'A' });
    expect(() => registry.register(b, { type: 'diff', View: 'B' })).toThrow(/Duplicate/);
    expect(() => registry.register(b, { type: 'missing' as 'diff', View: 'B' })).toThrow(/Undeclared/);
    expect(registry.resolve('diff')?.View).toBe('A');
    a.dispose();
    expect(registry.resolve('diff')).toBeUndefined();
    registry.register(b, { type: 'diff', View: 'B' });
    a.dispose();
    expect(registry.resolve('diff')?.View).toBe('B');
  });

  it('rejects invalid manifests and dependency graphs before activation', () => {
    const a = plugin('test.a', ['test.b']);
    const b = plugin('test.b', ['test.a']);
    expect(() => new PluginHost([a])).toThrow(/Missing/);
    expect(() => new PluginHost([a, b])).toThrow(/Circular/);
    expect(() => new PluginHost([a, a])).toThrow(/Duplicate/);
    expect(() => new PluginHost([plugin('../bad')])).toThrow();
    expect(() => new PluginHost([{ ...a, manifest: { ...a.manifest, apiVersion: 2 as 1 } }])).toThrow();
  });

  it('coalesces activation across workspaces and tears down dependents first', async () => {
    const events: string[] = [];
    const host = new PluginHost([plugin('test.a', ['test.b'], events), plugin('test.b', [], events)]);
    const resolve = (id: string) => host.resolve('test.a', id, 'test.read');
    const [a, duplicate, b] = await Promise.all([resolve('A'), resolve('A'), resolve('B')]);
    expect(duplicate.workspaceGeneration).toBe(a.workspaceGeneration);
    expect(a.processGeneration).toBe(b.processGeneration);
    expect(events.filter((e) => e.startsWith('start'))).toEqual(['start test.b', 'start test.a']);
    expect(events.filter((e) => e.endsWith(' A'))).toEqual(['open test.b A', 'open test.a A']);
    await Promise.all([host.stopWorkspace('A'), host.stopWorkspace('A')]);
    expect(events.slice(-2)).toEqual(['close test.a A', 'close test.b A']);
    expect(a.signal.aborted).toBe(true);
    expect(b.signal.aborted).toBe(false);
    expect((await resolve('A')).workspaceGeneration).not.toBe(a.workspaceGeneration);
    await host.stop();
    expect(events.slice(-2)).toEqual(['stop test.a', 'stop test.b']);
    await expect(resolve('A')).rejects.toThrow();
  });

  it('rolls back unpublished contributions and allows a fresh activation', async () => {
    const definition = plugin('test.a');
    const release = vi.fn();
    let attempt = 0;
    definition.activateWorkspace = ({ register, add }) => {
      register('test.read', 'value');
      add(release);
      if (++attempt === 1) register('unexpected.method', 'invalid');
      if (attempt === 2) register('test.read', 'duplicate');
    };
    const host = new PluginHost([definition]);
    const resolve = () => host.resolve('test.a', 'A', 'test.read');
    await expect(resolve()).rejects.toThrow(/Undeclared/);
    await expect(resolve()).rejects.toThrow(/Duplicate/);
    expect(release).toHaveBeenCalledTimes(2);
    expect((await resolve()).handler).toBe('value');
    await host.stop();
    expect(release).toHaveBeenCalledTimes(3);
  });

  it('revokes a pending activation and disposes late resources exactly once', async () => {
    const definition = plugin('test.a');
    const started = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const cleanup = vi.fn();
    definition.activateWorkspace = async ({ add, register }) => {
      started.resolve();
      await gate.promise;
      add(cleanup);
      register('test.read', 'late');
    };
    const host = new PluginHost([definition]);
    const pending = expect(host.resolve('test.a', 'A', 'test.read')).rejects.toMatchObject({ name: 'AbortError' });
    await started.promise;
    await host.stopWorkspace('A');
    gate.resolve();
    await pending;
    expect(cleanup).toHaveBeenCalledOnce();
    await host.stop();
  });

  it.each(['process', 'workspace'])('cleans up a timed-out %s hook before another activation', async (level) => {
    const definition = plugin('test.a');
    const gate = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const timeout = new AbortController();
    const nativeTimeout = AbortSignal.timeout;
    const clock = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
      ms === 10_000 ? timeout.signal : nativeTimeout(ms));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const activate = vi.fn(async () => {
      started.resolve();
      await gate.promise;
    });
    const deactivate = vi.fn();
    if (level === 'process') {
      definition.activate = activate;
      definition.deactivate = deactivate;
    } else {
      definition.activateWorkspace = async ({ register }) => {
        register('test.read', 'A');
        await activate();
      };
      definition.deactivateWorkspace = deactivate;
    }
    const host = new PluginHost([definition]);
    const resolve = () => host.resolve('test.a', 'A', 'test.read');
    try {
      const failed = expect(resolve()).rejects.toMatchObject({ name: 'TimeoutError' });
      await started.promise;
      timeout.abort(new DOMException('timeout', 'TimeoutError'));
      await failed;
      clock.mockRestore();
      await expect(resolve()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
      expect(activate).toHaveBeenCalledOnce();
      gate.resolve();
      await new Promise<void>((done) => setImmediate(done));
      expect(deactivate).toHaveBeenCalledOnce();
      expect((await resolve()).handler).toBe('A');
      expect(activate).toHaveBeenCalledTimes(2);
      await host.stop();
      expect(deactivate).toHaveBeenCalledTimes(2);
      expect(logged).toHaveBeenCalledWith('Plugin activation failed', 'test.a');
      expect(logged).not.toHaveBeenCalledWith('Plugin deactivation failed');
    } finally {
      clock.mockRestore();
      logged.mockRestore();
    }
  });

  it('keeps deleted workspace scopes closed after teardown completes', async () => {
    const events: string[] = [];
    const host = new PluginHost([plugin('test.a', [], events)]);
    const first = await host.resolve('test.a', 'A', 'test.read');
    await host.deleteWorkspace('A');
    expect(first.signal.aborted).toBe(true);
    await expect(host.resolve('test.a', 'A', 'test.read')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(events.filter((entry) => entry === 'open test.a A')).toHaveLength(1);
    expect((await host.resolve('test.a', 'B', 'test.read')).handler).toBe('B');
    await host.stop();
  });

  it('cancels in-flight calls, limits each workspace separately and ignores late results', async () => {
    const gate = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const definition: TRpcPlugin = {
      manifest: plugin('test.a').manifest,
      activateWorkspace: ({ register }) => {
        register('test.read', async (_, context) => {
          if (context.workspaceId === 'A') {
            started.resolve();
            await gate.promise;
          }
          return context.workspaceId;
        });
      },
    };
    const host = new RpcHost([definition]);
    const call = (workspaceId: string) => host.call('test.a', 'test.read', {}, {
      workspaceId, requestId: 'read', signal: new AbortController().signal,
    });
    const pending = Promise.allSettled(Array.from({ length: 8 }, () => call('A')));
    await started.promise;
    await expect(call('A')).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    expect(await call('B')).toBe('B');
    await host.stopWorkspace('A');
    expect((await pending).every((result) => result.status === 'rejected')).toBe(true);
    gate.resolve();
    expect(await call('B')).toBe('B');
    await host.stop();
  });

  it('runs cleanup in reverse order even with early removal', () => {
    const scope = new PluginScope();
    const events: number[] = [];
    scope.add(() => events.push(1));
    const dispose = scope.add(() => events.push(2));
    scope.add(() => events.push(3));
    dispose();
    dispose();
    scope.dispose();
    scope.dispose();
    expect(events).toEqual([2, 3, 1]);
  });

  it('distinguishes omitted, non-terminal and unknown panel types', () => {
    expect(resolvePanel()?.id).toBe('builtin.terminal');
    expect(['terminal', 'claude-code', 'codex-cli', 'agent-sessions', 'diff'].every(usesTerminal)).toBe(true);
    expect(usesTerminal('web-browser')).toBe(false);
    expect(usesTerminal('future.panel')).toBe(false);
    expect(resolvePanel('constructor')).toBeUndefined();
  });
});
