import { create } from 'zustand';
import type { TStatusUpdate } from '@/lib/plugins/extensions';

interface IPublication {
  workspaceId: string;
  pluginId: string;
  values: TStatusUpdate[];
}

export const usePublications = create<Map<symbol, IPublication>>(() => new Map());

// Each bridge owns its publications, including during a window handoff.
export const statusPublisher = (workspaceId: string, pluginId: string) => {
  const owner = Symbol();
  return (values: TStatusUpdate[]) => {
    const current = usePublications.getState();
    if (!values.length && !current.has(owner)) return;
    const next = new Map(current);
    next.delete(owner);
    if (values.length) next.set(owner, { workspaceId, pluginId, values });
    usePublications.setState(next, true);
  };
};
