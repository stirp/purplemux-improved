import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { inspectPackage } from '@/lib/plugins/extension-package';
import { applyChange } from '@/lib/plugins/extension-management';
import { readExtensions, type TSlot } from '@/lib/plugins/extensions';
import { emptyWorkbench, mergeWorkbench, orderedSlots, resolveWorkbench, updateSchema, validateViewLayout } from '@/lib/plugins/workbench';

const text = readFileSync('examples/workspace-overview/overview.pmux', 'utf8');
const inspect = (slots?: unknown[]) => {
  const pkg = JSON.parse(text);
  const manifest = JSON.parse(pkg.files[0].content);
  manifest.contributes.slots = slots;
  pkg.files[0].content = JSON.stringify(manifest);
  return inspectPackage(JSON.stringify(pkg), 'test.pmux').release;
};
const sample = inspectPackage(text, 'overview.pmux').release;
const id = sample.manifest.id;
const action = { id: 'refresh', title: 'Refresh', slot: 'tab.actions', commandId: 'refresh' } as const;
const install = (slots: TSlot[]) => {
  const state = readExtensions(undefined);
  state.plugins[id] = { release: inspect(slots), enabled: false, overrides: {} };
  return state;
};

it('accepts old manifests and rejects foreign, ambiguous and executable slot payloads at inspection', () => {
  expect(inspect().manifest.contributes.slots).toBeUndefined();
  const group = { id: 'display', title: 'Display', slot: 'settings.sections', schemaRef: ['count'] };
  for (const slots of [
    [action, action], [{ ...action, commandId: 'missing' }], [{ ...action, icon: 'trash' }],
    [{ ...action, slot: 'sidebar.primary' }], [{ ...action, slot: 'core.delete' }], [{ ...action, html: '<div>' }],
    [{ ...action, slot: 'status.items', title: '<img>' }], [group, { ...group, id: 'again' }],
    [{ ...group, schemaRef: ['closePolicies'] }], [{ ...group, viewId: 'overview' }], [{ ...group, schemaRef: undefined, viewId: 'other' }],
  ]) expect(() => inspect(slots)).toThrow(/INCOMPATIBLE_API.*contributes.slots/);
});

it('validates every setting before applying any change and round-trips typed values', () => {
  const state = install([]);
  const { release } = state.plugins[id];
  const save = (settings: typeof release.settings) => applyChange(state, {
    id, hash: release.hash, expectedRevision: state.revision, change: { action: 'settings', settings },
  }, []);
  for (const invalid of [0, 1001, 1.5, '1', true]) expect(() => save({ count: false, warning: invalid })).toThrow('INVALID_INPUT');
  expect(() => save({ density: 'other' })).toThrow('INVALID_INPUT');
  expect(release.settings.count).toBe(true);
  expect(state.revision).toBe(0);
  save({ count: false, warning: 1, density: '紧凑' });
  expect(readExtensions(state).plugins[id].release.settings).toEqual({ count: false, warning: 1, density: '紧凑' });
});

it('keeps order and visibility scoped to the declared slot and device, including temporarily missing contributions', () => {
  const state = install([action, { ...action, id: 'two', order: 10 }, { ...action, id: 'three' }]);
  const a = `${id}/refresh`, b = `${id}/two`, c = `${id}/three`;
  const rows = (data = emptyWorkbench, mobile = false) =>
    orderedSlots(state, resolveWorkbench(data, 'ws-a', mobile ? 'mobile' : 'desktop').slots, 'tab.actions', mobile);
  expect(rows().map((row) => row.key)).toEqual([b, a, c]);
  const update = updateSchema.parse({ scope: 'global', expectedRevision: 0,
    patch: { slots: { 'tab.actions': { order: [c, b, a], visible: { [a]: false } } } } });
  validateViewLayout(state, update);
  const sorted = mergeWorkbench(emptyWorkbench, update);
  const mobile = mergeWorkbench(sorted, { scope: 'mobile', expectedRevision: 1, patch: { slots: { 'tab.actions': { visible: { [a]: true } } } } });
  expect(rows(mobile).at(-1)?.visible).toBe(false);
  expect(rows(mobile, true).at(-1)?.visible).toBe(true);
  const next = mergeWorkbench(sorted, { scope: 'global', expectedRevision: 1, patch: { slots: { 'tab.actions': { order: [a, c] } } } });
  expect(rows(next).map((row) => row.key)).toEqual([a, b, c]);
  expect(() => validateViewLayout(state, { ...update, patch: { slots: { 'workspace.actions': { order: [a] } } } })).toThrow('INVALID_INPUT');
  state.plugins[id].release.manifest.contributes.views[0].mobile = 'hidden';
  expect(rows(next, true)).toEqual([]);
  expect(() => validateViewLayout(state, { ...update, scope: 'mobile' })).toThrow('INVALID_INPUT');
});
