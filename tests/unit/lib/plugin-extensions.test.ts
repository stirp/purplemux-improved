import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { readExtensions, resolveChain, type TRelease } from '@/lib/plugins/extensions';
import { checkBackend, inspectPackage } from '@/lib/plugins/extension-package';
import { applyChange, type TChange } from '@/lib/plugins/extension-management';
import { ExtensionRuntime } from '@/lib/plugins/extension-runtime';

const file = readFileSync('examples/workspace-overview/overview.pmux', 'utf8');
const sample = (text = file) => inspectPackage(text, 'example.pmux');
const { release, server } = sample();
const id = release.manifest.id;
const invalidManifest = (mutate: (manifest: Record<string, unknown>) => void) => {
  const pkg = JSON.parse(file);
  const manifest = JSON.parse(pkg.files[0].content) as Record<string, unknown>;
  mutate(manifest);
  pkg.files[0].content = JSON.stringify(manifest);
  return JSON.stringify(pkg);
};
const install = () => {
  const state = readExtensions(undefined);
  const save = (change: TChange['change'], incoming?: TRelease) => applyChange(state, {
    expectedRevision: state.revision, id, hash: incoming?.hash ?? state.plugins[id].release.hash, change,
  }, ['A', 'B'], incoming);
  save({ action: 'install', source: release.source, text: file }, structuredClone(release));
  return { state, save };
};
const runtime = new ExtensionRuntime();
afterEach(async () => { await runtime.shutdown(); });

describe('external plugin preview', () => {
  it('reports stable manifest reasons for cross-field validation failures', () => {
    const cases = [
      ['activation', (manifest: Record<string, unknown>) => { manifest.activation = []; }],
      ['commands', (manifest: Record<string, unknown>) => {
        const contributes = manifest.contributes as Record<string, unknown>;
        const commands = contributes.commands as Array<Record<string, unknown>>;
        commands[0].viewId = 'missing';
      }],
      ['entry', (manifest: Record<string, unknown>) => {
        const entry = manifest.entry as Record<string, unknown>;
        delete entry.server;
        manifest.permissions = ['workspace.read'];
      }],
      ['views', (manifest: Record<string, unknown>) => {
        const contributes = manifest.contributes as Record<string, unknown>;
        const views = contributes.views as Array<Record<string, unknown>>;
        manifest.permissions = [];
        views[0].resource = {
          kind: 'terminal', binding: 'required', acquire: ['attach'], background: false, defaultCloseAction: 'ask',
        };
      }],
      ['dependencies', (manifest: Record<string, unknown>) => {
        const dependencies = manifest.dependencies as Record<string, string>;
        dependencies[id] = '0.1.0';
      }],
      ['settings.properties.warning', (manifest: Record<string, unknown>) => {
        const contributes = manifest.contributes as Record<string, unknown>;
        const settings = contributes.settings as Record<string, unknown>;
        const properties = settings.properties as Record<string, Record<string, unknown>>;
        properties.warning.default = 1001;
      }],
    ] as const;
    const reasons = ['ACTIVATION_MISMATCH', 'COMMAND_VIEW_MISSING', 'ENTRY_PERMISSION_CONFLICT',
      'RESOURCE_PERMISSION_MISMATCH', 'DEPENDENCY_SELF', 'SETTINGS_DEFAULT_INVALID'];
    cases.forEach(([path, mutate], index) => {
      expect(() => sample(invalidManifest(mutate))).toThrow(new RegExp(`${path}.*${reasons[index]}`));
    });
  });

  it('accepts tab-only views and treats detachment as an additional capability', () => {
    const inspect = (placements: string[]) => {
      const pkg = JSON.parse(file);
      const manifest = JSON.parse(pkg.files[0].content);
      manifest.contributes.views[0].placements = placements;
      pkg.files[0].content = JSON.stringify(manifest);
      return sample(JSON.stringify(pkg));
    };
    for (const values of [['window.detached'], ['sidebar.views', 'window.detached'], ['tab.views', 'tab.views'], ['tab.actions']]) {
      expect(() => inspect(values)).toThrow('INCOMPATIBLE_API');
    }
    for (const values of [['tab.views'], ['tab.views', 'window.detached'], ['sidebar.views', 'panel.bottom']]) {
      expect(inspect(values).release.manifest.contributes.views[0].placements).toEqual(values);
    }
  });

  it('validates message renderer declarations and activation events', () => {
    const pkg = JSON.parse(file);
    const manifest = JSON.parse(pkg.files[0].content) as Record<string, unknown>;
    const contributes = manifest.contributes as Record<string, unknown>;
    contributes.renderers = [{ id: 'command', kind: 'tool-result.command', viewId: 'overview' }];
    manifest.activation = ['onView:overview', 'onCommand:refresh', 'onRenderer:command'];
    pkg.files[0].content = JSON.stringify(manifest);
    expect(sample(JSON.stringify(pkg)).release.manifest.contributes.renderers).toEqual([{
      id: 'command', kind: 'tool-result.command', viewId: 'overview',
    }]);

    const missingActivation = JSON.parse(JSON.stringify(pkg));
    const missingActivationManifest = JSON.parse(missingActivation.files[0].content) as Record<string, unknown>;
    missingActivationManifest.activation = ['onView:overview'];
    missingActivation.files[0].content = JSON.stringify(missingActivationManifest);
    expect(() => sample(JSON.stringify(missingActivation))).toThrow('ACTIVATION_MISMATCH');

    const missingView = JSON.parse(JSON.stringify(pkg));
    const missingViewManifest = JSON.parse(missingView.files[0].content) as Record<string, unknown>;
    (missingViewManifest.contributes as Record<string, unknown>).renderers = [{
      id: 'command', kind: 'tool-result.command', viewId: 'missing',
    }];
    missingView.files[0].content = JSON.stringify(missingViewManifest);
    expect(() => sample(JSON.stringify(missingView))).toThrow('RENDERER_VIEW_MISSING');
  });

  it('validates primary sidebar declarations and keeps them resource-free', () => {
    const pkg = JSON.parse(file);
    const manifest = JSON.parse(pkg.files[0].content) as Record<string, unknown>;
    const contributes = manifest.contributes as Record<string, unknown>;
    const views = contributes.views as Array<Record<string, unknown>>;
    views[0].placements = ['sidebar.primary'];
    contributes.sidebar = { primary: { viewId: 'overview' } };
    pkg.files[0].content = JSON.stringify(manifest);
    expect(sample(JSON.stringify(pkg)).release.manifest.contributes.sidebar).toEqual({ primary: { viewId: 'overview' } });

    const terminal = JSON.parse(JSON.stringify(pkg));
    const terminalManifest = JSON.parse(terminal.files[0].content) as Record<string, unknown>;
    const terminalContributes = terminalManifest.contributes as Record<string, unknown>;
    const terminalViews = terminalContributes.views as Array<Record<string, unknown>>;
    terminalViews[0].resource = {
      kind: 'terminal', binding: 'required', acquire: ['attach'], background: false, defaultCloseAction: 'ask',
    };
    terminal.files[0].content = JSON.stringify(terminalManifest);
    expect(() => sample(JSON.stringify(terminal))).toThrow('PRIMARY_RESOURCE_MISMATCH');

    const missingPlacement = JSON.parse(JSON.stringify(pkg));
    const missingManifest = JSON.parse(missingPlacement.files[0].content) as Record<string, unknown>;
    const missingContributes = missingManifest.contributes as Record<string, unknown>;
    (missingContributes.views as Array<Record<string, unknown>>)[0].placements = ['sidebar.views', 'panel.right'];
    missingPlacement.files[0].content = JSON.stringify(missingManifest);
    expect(() => sample(JSON.stringify(missingPlacement))).toThrow('PRIMARY_PLACEMENT_MISMATCH');
  });

  it('revokes every window of a closed tab without revoking the panel or another tab', async () => {
    const { state, save } = install();
    save({ action: 'enable', scope: null, trust: true });
    const active = await runtime.activate(state, release, 'A', 'web', server);
    const open = (tabId?: string) => runtime.grant(id, 'A', release.hash, active, 'overview', undefined, tabId);
    const tabs = [open('tab-111111'), open('tab-111111'), open('tab-222222'), open()];
    runtime.revokeTab('A', 'tab-111111');
    for (const { token } of tabs.slice(0, 2)) expect(() => runtime.verify(id, token)).toThrow('PERMISSION_DENIED');
    for (const { token } of tabs.slice(2)) expect(runtime.verify(id, token).workspaceId).toBe('A');
  });
  it('rejects traversal, duplicate files, unsupported capabilities and oversized packages', () => {
    const duplicate = JSON.parse(file);
    duplicate.files.push(duplicate.files[0]);
    for (const invalid of [file.replace('plugin.json', '../plugin.json'), JSON.stringify(duplicate),
      file.replaceAll(id, 'builtin.overview'), file.replace('workspace.read', 'terminal.send'),
      file.replace('~0.1.0', '~2.0.0'), file.replace('none', 'terminal'), file.replace('() =>', '() => import(1) ||'),
      file.replace('refresh', 'another'), file + ' '.repeat(8388608)]) expect(() => sample(invalid)).toThrow();
  });

  it('parses the backend without evaluating top-level code', async () => {
    await expect(checkBackend('throw Error(); export const activate = () => {};')).resolves.toBeUndefined();
    await expect(checkBackend('export const activate = ;')).rejects.toThrow('INVALID_INPUT');
  });

  it('uses explicit updates, retains matching settings and requires trust again after rollback', () => {
    const { state, save } = install();
    const next = sample(file.replace('0.1.0', '0.1.1')).release;
    const change = { action: 'install', source: release.source, text: file } as const;
    save(change, release);
    expect(state.revision).toBe(1);
    expect(() => resolveChain(state, id, 'A')).toThrow('PLUGIN_DISABLED');
    expect(() => save(change, next)).toThrow('CONFLICT');
    expect(() => applyChange(state, { change, expectedRevision: 0 }, [])).toThrow('STALE_REVISION');
    save({ action: 'enable', scope: 'A', trust: true });
    save({ action: 'settings', settings: { count: false } });
    expect(() => save({ action: 'settings', settings: { unknown: true } })).toThrow('INVALID_INPUT');
    save({ ...change, action: 'update' }, next);
    expect(state.plugins[id].release.settings.count).toBe(false);
    save({ action: 'settings', settings: { count: true } });
    expect(() => resolveChain(state, id, 'A')).toThrow('PLUGIN_DISABLED');
    save({ action: 'rollback' });
    expect(state.plugins[id].release.settings.count).toBe(false);
    expect(() => resolveChain(state, id, 'A')).toThrow('PLUGIN_DISABLED');
    save({ action: 'uninstall' });
    expect(state.plugins).toEqual({});
  });

  it('checks transitive dependencies for the actual workspace and rejects cycles', () => {
    const { state, save } = install();
    save({ action: 'enable', scope: null, trust: true });
    const dep = structuredClone(state.plugins[id]);
    dep.release.manifest.id = 'test.dep';
    state.plugins[id].release.manifest.dependencies = { 'test.dep': '0.1.0' };
    expect(() => resolveChain(state, id, 'B')).toThrow('DEPENDENCY_MISSING');
    state.plugins['test.dep'] = dep;
    dep.overrides.A = false;
    expect(() => resolveChain(state, id, 'A')).toThrow('DEPENDENCY_MISSING');
    expect([...resolveChain(state, id, 'B').keys()]).toEqual(['test.dep', id]);
    dep.release.manifest.dependencies[id] = '0.1.0';
    expect(() => resolveChain(state, id, 'B')).toThrow('CONFLICT');
  });

  it('coalesces real backend activation, checks schemas and revokes only the affected workspace', async () => {
    const { state, save } = install();
    save({ action: 'enable', scope: null, trust: true });
    const open = async (ws: string) => runtime.grant(id, ws, release.hash, await runtime.activate(state, release, ws, 'web', server));
    const [a, second, b] = await Promise.all([open('A'), open('A'), open('B')]);
    expect(a.binding.workspaceGeneration).toBe(second.binding.workspaceGeneration);
    expect(a.binding.processGeneration).toBe(b.binding.processGeneration);
    expect(() => runtime.verify(id, a.token, second.binding)).toThrow('PERMISSION_DENIED');
    expect(() => runtime.verify('test.other', a.token)).toThrow('PERMISSION_DENIED');
    const summary = { name: 'B', sessionCount: 3 };
    const call = (payload: unknown) => runtime.call(id, b.token, 'overview.get', { ...b.binding, requestId: 'rpc', payload }, new AbortController().signal, summary);
    await expect(call({ workspaceId: 'A' })).rejects.toThrow('INVALID_INPUT');
    save({ action: 'disable', scope: 'A' });
    await runtime.reconcile(state);
    expect(() => runtime.verify(id, a.token)).toThrow('PERMISSION_DENIED');
    await expect(call({})).resolves.toEqual(summary);
    save({ action: 'safeMode', value: true });
    await runtime.reconcile(state);
    await expect(call({})).rejects.toThrow('PERMISSION_DENIED');
  });

  it('cancels pending calls at deletion and blocks late results', async () => {
    const { state, save } = install();
    save({ action: 'enable', scope: 'A', trust: true });
    const slow = server!.replace('(_, ctx) =>', 'async (_, ctx) => { await new Promise(resolve => setTimeout(resolve, 1000)); return').replace('getSummary());', 'getSummary(); });');
    const active = await runtime.activate(state, release, 'A', 'web', slow);
    const { token, binding } = runtime.grant(id, 'A', release.hash, active);
    const call = runtime.call(id, token, 'overview.get', { ...binding, requestId: 'test', payload: {} }, new AbortController().signal);
    const stopped = runtime.reconcile(state, 'A');
    await expect(call).rejects.toThrow('CANCELLED');
    await stopped;
  });
});
