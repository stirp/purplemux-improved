import { useEffect } from 'react';
import { flushSync } from 'react-dom';
import { create } from 'zustand';
import { nanoid } from 'nanoid';
import { toast } from 'sonner';
import { consumeView, platform, selectView, useExtensions, viewKey, type IViewTarget, type TViewAction } from '@/hooks/use-extensions';
import { useLayoutStore } from '@/hooks/use-layout';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import useWorkspaceLayoutStore from '@/hooks/use-workspace-layout-store';
import { withBase } from '@/lib/base-path';
import { collectAllTabs, collectPanes } from '@/lib/layout-tree';
import { resolveChain, type TExtensionSnapshot } from '@/lib/plugins/extensions';
import { request } from '@/lib/plugins/rpc-client';
import { statusPublisher } from '@/components/plugins/extension-status';
import type { ILayoutData } from '@/types/terminal';

export interface IWindowBinding extends IViewTarget {
  nodeId: string | null;
  platform: typeof platform;
  version: string;
  title: string;
}
export interface IGuest {
  binding: IWindowBinding;
  port: MessagePort;
}
interface IEntry {
  binding: IWindowBinding;
  child: Window;
  active: boolean;
  returning: boolean;
  canTransfer: () => boolean;
  prepared: (success: boolean) => void;
  dispose: () => void;
  send: (action: TViewAction | 'restore' | 'refresh') => boolean;
}
const entries = new Map<string, IEntry>();
// A hidden source can unmount before the candidate finishes loading.
export const trackSource = (key: string, check: () => boolean) => {
  const candidate = entries.get(key);
  if (candidate && !candidate.active) candidate.canTransfer = check;
  return () => {
    const entry = entries.get(key);
    if (!entry || entry.active || entry.canTransfer !== check) return;
    const safe = check();
    entry.canTransfer = () => safe;
  };
};
export const cancelCandidate = (key: string) => {
  const entry = entries.get(key);
  if (entry && !entry.active) entry.dispose();
};
export const useWindows = create<{ active: Record<string, IEntry> }>(() => ({ active: {} }));
export const versionOf = (state: TExtensionSnapshot, target: IViewTarget, host: typeof platform = platform) => {
  const chain = resolveChain(state, target.id, target.workspaceId, host);
  return JSON.stringify([...chain.values()].map(({ release }) => [release.hash, release.settings]));
};
const matches = (binding: IWindowBinding, layout?: ILayoutData) => !binding.tabId || !!layout &&
  collectAllTabs(layout.root).some((tab) => tab.id === binding.tabId && tab.panelType === 'extension' &&
    tab.extension?.pluginId === binding.id && tab.extension.viewId === binding.viewId);

export const useWindowOwner = (nodeId: string | null) => {
  useEffect(() => {
    const close = () => { for (const entry of entries.values()) entry.dispose(); };
    const check = () => {
      const { workspaces } = useWorkspaceStore.getState();
      const { layouts } = useWorkspaceLayoutStore.getState();
      const { snapshot } = useExtensions.getState();
      for (const entry of entries.values()) {
        const { binding } = entry;
        const layout = layouts[binding.workspaceId];
        if (!workspaces.some((w) => w.id === binding.workspaceId) || (layout && !matches(binding, layout))) {
          entry.dispose();
          continue;
        }
        if (!snapshot) continue;
        try {
          if (versionOf(snapshot, binding) !== binding.version) entry.dispose();
        } catch { entry.dispose(); }
      }
    };
    const refresh = () => { for (const entry of entries.values()) entry.send('refresh'); };
    const unsub = [useWorkspaceStore.subscribe(check), useWorkspaceLayoutStore.subscribe(check),
      useExtensions.subscribe((next, prior) => {
        if (next.snapshot !== prior.snapshot) { check(); refresh(); }
      })];
    window.addEventListener('pagehide', close);
    window.addEventListener('purplemux-terminals', refresh);
    return () => {
      window.removeEventListener('pagehide', close);
      window.removeEventListener('purplemux-terminals', refresh);
      unsub.forEach((stop) => stop());
      close();
    };
  }, [nodeId]);
};

export const detachView = (binding: IWindowBinding, canTransfer: () => boolean,
  labels: { blocked: string; failed: string; busy: string }, point?: { x: number; y: number }) => {
  const key = viewKey(binding);
  const existing = entries.get(key);
  if (existing) return existing.child.focus();
  if (!canTransfer()) return toast.info(labels.busy);
  const token = nanoid();
  const path = withBase(`/detached#${token}`);
  const href = new URL(path, location.href).href;
  const position = point ? `,left=${Math.round(point.x - 320)},top=${Math.round(point.y - 24)}` : '';
  const child = window.open(path, `pmux-plugin-${token}`, `popup,width=780,height=720,resizable=yes${position}`);
  if (!child) return toast.error(labels.blocked);
  const controller = new AbortController();
  const publishStatus = statusPublisher(binding.workspaceId, binding.id);
  let port: MessagePort | undefined;
  let ready = false;
  let restoreDeadline: number | undefined;
  const dispose = () => {
    if (entries.get(key) !== entry) return;
    entries.delete(key);
    publishStatus([]);
    controller.abort();
    clearInterval(watch);
    clearTimeout(deadline);
    clearTimeout(restoreDeadline);
    port?.close();
    child.close();
    if (entry.active) {
      const active = { ...useWindows.getState().active };
      delete active[key];
      useWindows.setState({ active });
    }
  };
  const fail = () => {
    if (controller.signal.aborted) return;
    if (!child.closed) toast.error(labels.failed);
    dispose();
  };
  const publish = () => useWindows.setState(({ active }) => ({ active: { ...active, [key]: { ...entry } } }));
  const cancelReturn = () => {
    clearTimeout(restoreDeadline);
    if (!entry.returning || controller.signal.aborted) return;
    entry.returning = false;
    publish();
  };
  const entry: IEntry = { child, binding, active: false, returning: false, canTransfer, dispose, prepared: (success) => {
    if (!entry.returning || controller.signal.aborted) return;
    if (success) port?.postMessage('yield');
    else {
      cancelReturn();
      toast.error(labels.failed);
    }
  }, send: (action) => {
    if (!ready || !port || controller.signal.aborted || child.closed || (entry.returning && action !== 'refresh')) {
      if (action === 'restore') toast.info(labels.busy);
      return false;
    }
    port.postMessage(action);
    return true;
  } };
  entries.set(key, entry);
  let deadline = window.setTimeout(fail, 25_000);
  const watch = window.setInterval(() => {
    try {
      if (child.closed || (entry.active && child.location.href !== href)) dispose();
    } catch { dispose(); }
  }, 350);
  const { workspaceId, nodeId } = binding;
  const receive = (event: MessageEvent) => {
    if (event.source !== child || event.origin !== location.origin || event.data?.token !== token ||
      event.data.type !== 'plugin-ready' || typeof event.data.attempt !== 'string') return;
    if (event.data.nodeId !== nodeId || child.location.href !== href) return fail();
    port?.close();
    ready = false;
    publishStatus([]);
    cancelReturn();
    clearTimeout(deadline);
    deadline = window.setTimeout(fail, 25_000);
    const { port1, port2 } = new MessageChannel();
    port = port1;
    port1.onmessage = async ({ data }) => {
      if (port !== port1 || controller.signal.aborted) return;
      if (data === 'unloading') {
        ready = false;
        publishStatus([]);
        return;
      }
      if (ready && Array.isArray(data?.statuses)) return publishStatus(data.statuses);
      if (data === 'failed') return fail();
      if (data === 'busy') return cancelReturn();
      if (data === 'return' && ready && !entry.returning) {
        const { layout, workspaceId: current } = useLayoutStore.getState();
        const { selected } = useExtensions.getState();
        const visible = binding.tabId ? current === workspaceId && layout &&
          collectPanes(layout.root).some((p) => p.activeTabId === binding.tabId) : selected && viewKey(selected) === key;
        // Inactive tabs return to their existing layout slot without mounting a renderer.
        if (!visible) return port1.postMessage('yield');
        entry.returning = true;
        publish();
        restoreDeadline = window.setTimeout(() => entry.prepared(false), 25_000);
        return;
      }
      if (data === 'closed' && ready) {
        consumeView(key);
        const { selected } = useExtensions.getState();
        if (selected && viewKey(selected) === key) selectView();
        if (binding.tabId && useLayoutStore.getState().workspaceId === workspaceId) void useLayoutStore.getState().fetchLayout();
        return dispose();
      }
      if (data !== 'prepared' || ready) return;
      try {
        const layout = binding.tabId ? await request(`/api/layout?workspace=${encodeURIComponent(workspaceId)}`, nodeId, controller.signal) : undefined;
        if (port !== port1 || controller.signal.aborted) return;
        const { snapshot } = useExtensions.getState();
        if (!matches(binding, layout) || !snapshot || versionOf(snapshot, binding) !== binding.version || child.location.href !== href) return fail();
        if (!entry.active && (!entry.canTransfer() || snapshot.frozen?.some((row) =>
          row.id === binding.id && row.workspaceId === workspaceId))) {
          toast.info(labels.busy);
          return dispose();
        }
        clearTimeout(deadline);
        if (!entry.active) {
          entry.active = true;
          flushSync(publish);
        }
        port1.postMessage('activate');
        ready = true;
        publish();
      } catch { if (port === port1) fail(); }
    };
    child.postMessage({ type: 'plugin-prepare', token, attempt: event.data.attempt, binding }, location.origin, [port2]);
  };
  window.addEventListener('message', receive, { signal: controller.signal });
};
