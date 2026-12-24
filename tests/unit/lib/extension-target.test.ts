import { describe, expect, it } from 'vitest';
import { verifyTarget } from '@/lib/plugins/extension-target';
import type { TExtensionView } from '@/lib/plugins/extensions';

const view = (placements: TExtensionView['placements']): TExtensionView => ({
  id: 'overview',
  title: 'Overview',
  renderer: 'webview',
  placements,
  mobile: 'fullscreen',
  resource: { kind: 'none' },
});

describe('extension target validation', () => {
  it('allows resource-free views without a tab when they have a panel or sidebar entry', async () => {
    await expect(verifyTarget('workspace', 'example.plugin', view(['panel.right']))).resolves.toBeUndefined();
    await expect(verifyTarget('workspace', 'example.plugin', view(['sidebar.views']))).resolves.toBeUndefined();
    await expect(verifyTarget('workspace', 'example.plugin', view(['sidebar.primary']))).resolves.toBeUndefined();
  });

  it('requires a tab for resource-free tab-only views', async () => {
    await expect(verifyTarget('workspace', 'example.plugin', view(['tab.views']))).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });
    await expect(verifyTarget('workspace', 'example.plugin', view(['tab.views', 'window.detached']))).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });
  });
});
