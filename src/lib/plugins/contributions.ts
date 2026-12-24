import { isEnabled, resolveChain, type TExtensionSnapshot, type TMessageRendererDeclaration, type TPrimarySidebarDeclaration } from '@/lib/plugins/extensions';

export interface IMessageRendererCandidate {
  key: string;
  pluginId: string;
  declaration: TMessageRendererDeclaration;
  hash: string;
  viewId: string;
  title: string;
}

export interface IPrimarySidebarCandidate {
  key: string;
  pluginId: string;
  declaration: TPrimarySidebarDeclaration;
  hash: string;
  viewId: string;
  title: string;
}

const usable = (snapshot: TExtensionSnapshot, pluginId: string, workspaceId: string, platform: 'web' | 'electron') => {
  const item = snapshot.plugins[pluginId];
  if (!item || !isEnabled(item, workspaceId)) return false;
  try {
    resolveChain(snapshot, pluginId, workspaceId, platform);
    return true;
  } catch {
    return false;
  }
};

export const messageRendererCandidates = (
  snapshot: TExtensionSnapshot,
  workspaceId: string | null | undefined,
  platform: 'web' | 'electron',
  kind?: string,
): IMessageRendererCandidate[] => {
  if (!workspaceId) return [];
  return Object.entries(snapshot.plugins).flatMap(([pluginId, item]) => {
    if (!usable(snapshot, pluginId, workspaceId, platform)) return [];
    const { manifest, hash } = item.release;
    return (manifest.contributes.renderers ?? []).filter((declaration) => !kind || declaration.kind === kind).map((declaration) => ({
      key: `${pluginId}/${declaration.id}`,
      pluginId,
      declaration,
      hash,
      viewId: declaration.viewId,
      title: `${manifest.name} · ${declaration.id}`,
    }));
  });
};

export const primarySidebarCandidates = (
  snapshot: TExtensionSnapshot,
  workspaceId: string | null | undefined,
  platform: 'web' | 'electron',
): IPrimarySidebarCandidate[] => {
  if (!workspaceId) return [];
  return Object.entries(snapshot.plugins).flatMap(([pluginId, item]) => {
    if (!usable(snapshot, pluginId, workspaceId, platform)) return [];
    const declaration = item.release.manifest.contributes.sidebar?.primary;
    if (!declaration) return [];
    const view = item.release.manifest.contributes.views.find((candidate) => candidate.id === declaration.viewId);
    if (!view) return [];
    return [{
      key: `${pluginId}/${declaration.viewId}`,
      pluginId,
      declaration,
      hash: item.release.hash,
      viewId: declaration.viewId,
      title: `${item.release.manifest.name} · ${view.title ?? declaration.viewId}`,
    }];
  });
};
