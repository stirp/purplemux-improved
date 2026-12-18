import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import { request } from '@/lib/plugins/rpc-client';
import { RpcError } from '@/lib/plugins/rpc';
import { emptyWorkbench, resolveWorkbench, workbenchSchema, type TDevice, type TUpdate, type TWorkbench } from '@/lib/plugins/workbench';

interface IWorkbenchStore {
  snapshot: TWorkbench;
  status: 'loading' | 'ready' | 'unavailable';
  refresh: () => Promise<void>;
  save: (update: TUpdate) => Promise<void>;
}

const initial: IWorkbenchStore = {
  snapshot: emptyWorkbench, status: 'loading',
  refresh: async () => {}, save: async () => { throw new Error('Unavailable'); },
};
export const useWorkbenchStore = create<IWorkbenchStore>(() => initial);

export const connectWorkbench = (nodeId: string | null) => {
  const lifetime = new AbortController();
  let pending: AbortController | undefined;
  const accept = (body: unknown, readFrom?: TWorkbench) => {
    if (lifetime.signal.aborted) throw new RpcError('CANCELLED');
    const snapshot = workbenchSchema.parse(body);
    const current = useWorkbenchStore.getState().snapshot;
    // A fresh read can observe a restored backup. A concurrent write still wins over an older read.
    if (readFrom === current || snapshot.revision >= current.revision) {
      useWorkbenchStore.setState({ snapshot, status: 'ready' });
    }
  };
  const refresh = async () => {
    window.clearTimeout(fallback);
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    const readFrom = useWorkbenchStore.getState().snapshot;
    try {
      const body = await request('/api/workbench', nodeId, controller.signal);
      if (!controller.signal.aborted) accept(body, readFrom);
    } catch {
      if (!controller.signal.aborted) useWorkbenchStore.setState({ status: 'unavailable' });
    }
  };
  const save = async (update: TUpdate) => {
    const result = await request('/api/workbench', nodeId, lifetime.signal, {
      method: 'PATCH', body: JSON.stringify(update),
    });
    accept(result);
  };
  // The first sync connection normally supplies the initial refresh.
  const fallback = window.setTimeout(refresh, 250);
  useWorkbenchStore.setState({ ...initial, refresh, save });
  window.addEventListener('online', refresh);
  return () => {
    window.removeEventListener('online', refresh);
    window.clearTimeout(fallback);
    lifetime.abort();
    pending?.abort();
    useWorkbenchStore.setState(initial);
  };
};

export const useWorkbenchSync = () => {
  const node = useActiveNodeIdStable();
  useEffect(() => connectWorkbench(node), [node]);
};

export const useWorkbench = (device: TDevice) => {
  const workspace = useWorkspaceStore((s) => s.activeWorkspaceId);
  const snapshot = useWorkbenchStore((s) => s.snapshot);
  const loading = useWorkbenchStore((s) => s.status === 'loading');
  return useMemo(() => {
    const preferences = resolveWorkbench(snapshot, workspace, device);
    if (loading) preferences.visible.git = false;
    return preferences;
  }, [snapshot, workspace, device, loading]);
};
