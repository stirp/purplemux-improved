import { describe, expect, it } from 'vitest';
import { actions, emptyWorkbench, mergeWorkbench, presetPatch, resolveWorkbench, updateSchema, workbenchSchema } from '@/lib/plugins/workbench';

describe('S02 workbench preferences', () => {
  it('preserves default order and limits presets to optional controls', () => {
    expect(resolveWorkbench(emptyWorkbench).order).toEqual(actions);
    for (const preset of ['default', 'focus', 'reading'] as const) {
      const patch = presetPatch(preset, false);
      const data = mergeWorkbench(emptyWorkbench, { scope: 'global', expectedRevision: 0, patch });
      expect(resolveWorkbench(data).visible.splitRight).toBe(preset !== 'reading');
      expect(resolveWorkbench(data).visible.git).toBe(preset === 'default');
      expect(updateSchema.safeParse({ scope: 'mobile', expectedRevision: 0, patch: presetPatch(preset, true) }).success).toBe(true);
    }
  });

  it('merges individual fields and restores only the edited scope', () => {
    const global = mergeWorkbench(emptyWorkbench, { expectedRevision: 0, scope: 'global',
      patch: { visible: { editor: false, git: false }, dock: 'panel.bottom' } });
    const local = mergeWorkbench(global, { expectedRevision: 1, scope: 'workspace:ws-a', patch: { visible: { git: true } } });
    const phone = mergeWorkbench(local, { expectedRevision: 2, scope: 'mobile', patch: { dock: 'sidebar.views' } });
    expect(resolveWorkbench(phone, 'ws-a', 'mobile')).toMatchObject({ visible: { git: true, editor: false }, dock: 'sidebar.views' });
    expect(resolveWorkbench(phone, 'ws-b', 'desktop')).toMatchObject({ visible: { git: false }, dock: 'panel.bottom' });
    expect(mergeWorkbench(phone, { expectedRevision: 3, scope: 'mobile', patch: null }).scopes).toEqual(local.scopes);
    expect(phone.scopes.mobile).toBeDefined();
  });

  it.each([{ visible: { settings: false } }, { order: ['git', 'git'] }, { order: ['other'] },
    { dock: 'window.detached' }, { dock: 'tab.views' }, { panelOpen: false }, { visible: {} }])(
    'rejects undeclared or invalid edits %j', (patch) => {
      expect(updateSchema.safeParse({ expectedRevision: 0, scope: 'global', patch }).success).toBe(false);
    });

  it('preserves unavailable entries on reorder and appends newly introduced controls', () => {
    const saved = workbenchSchema.parse({ revision: 3, scopes: { global: {
      visible: { 'legacy.action': false }, order: ['git', 'legacy.action', 'editor'],
    } } });
    expect(resolveWorkbench(saved).order).toEqual(['git', 'editor', 'splitRight', 'splitDown', 'equalize']);
    const next = mergeWorkbench(saved, { expectedRevision: 3, scope: 'global', patch: {
      order: ['editor', 'git'], visible: { git: false },
    } });
    expect(next.scopes.global).toEqual({
      order: ['editor', 'legacy.action', 'git'], visible: { 'legacy.action': false, git: false },
    });
  });

  it('persists primary sidebar and renderer selections by scope', () => {
    const global = mergeWorkbench(emptyWorkbench, {
      expectedRevision: 0, scope: 'global',
      patch: { primary: 'demo/sidebar', renderers: { 'tool-result': 'demo/renderer' } },
    });
    const mobile = mergeWorkbench(global, {
      expectedRevision: 1, scope: 'mobile',
      patch: { primary: null, renderers: { 'tool-result': null, 'tool-result.command': 'demo/command' } },
    });
    expect(resolveWorkbench(mobile, 'ws-a', 'desktop')).toMatchObject({
      primary: 'demo/sidebar',
      rendererSelections: { 'tool-result': 'demo/renderer' },
    });
    expect(resolveWorkbench(mobile, 'ws-a', 'mobile')).toMatchObject({
      primary: null,
      rendererSelections: { 'tool-result.command': 'demo/command' },
    });
  });
});
