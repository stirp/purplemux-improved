import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { nanoid } from 'nanoid';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import useIsMobileDevice from '@/hooks/use-is-mobile-device';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import useRemoteNodeStore from '@/hooks/use-remote-node-store';
import useConfigStore from '@/hooks/use-config-store';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import useWorkspaceLayoutStore from '@/hooks/use-workspace-layout-store';
import { withBase } from '@/lib/base-path';
import { request } from '@/lib/plugins/rpc-client';
import { gitPlacements, gitTarget, resolveWorkbench } from '@/lib/plugins/workbench';
import { useWorkbenchStore } from '@/hooks/use-workbench';
import type { ILayoutData } from '@/types/terminal';

export interface IGitBinding {
  workspaceId: string;
  tabId: string;
  sessionName: string;
  title: string;
  nodeId: string | null;
}

interface IWindowEntry {
  child: Window;
  binding: IGitBinding;
  dispose: () => void;
  ready: boolean;
}

export const useDetachedGit = (workspaceId: string | null, sessionName?: string) => {
  const t = useTranslations('settings.workbench');
  const nodeId = useActiveNodeIdStable();
  const mobile = useIsMobileDevice();
  const entries = useRef(new Map<string, IWindowEntry>());
  const [windows, setWindows] = useState<Record<string, Window>>({});
  const active = workspaceId ? windows[workspaceId] : undefined;
  const busy = useRef(false);
  const setBusy = useCallback((value: boolean) => { busy.current = value; }, []);
  const source = useRef({ workspaceId, sessionName });
  useEffect(() => {
    source.current = { workspaceId, sessionName };
  }, [workspaceId, sessionName]);

  useEffect(() => {
    const all = entries.current;
    const close = () => {
      for (const entry of all.values()) entry.dispose();
    };
    const check = () => {
      const { workspaces } = useWorkspaceStore.getState();
      const { layouts } = useWorkspaceLayoutStore.getState();
      for (const [key, entry] of all) {
        if (!workspaces.some((ws) => ws.id === key)
          || gitTarget(layouts[key], entry.binding.sessionName)?.id !== entry.binding.tabId) entry.dispose();
      }
    };
    const stopLayout = useWorkspaceLayoutStore.subscribe(check);
    const stopWorkspace = useWorkspaceStore.subscribe(check);
    const stopConfig = useConfigStore.subscribe(() => {
      for (const entry of all.values()) {
        if (entry.ready) entry.child.postMessage({ type: 'git-config' }, location.origin);
      }
    });
    const revalidate = () => {
      for (const entry of all.values()) {
        if (entry.ready) entry.child.postMessage({ type: 'git-revalidate' }, location.origin);
      }
    };
    window.addEventListener('purplemux-sync-connected', revalidate);
    window.addEventListener('pagehide', close);
    return () => {
      window.removeEventListener('pagehide', close);
      window.removeEventListener('purplemux-sync-connected', revalidate);
      stopLayout();
      stopWorkspace();
      stopConfig();
      close();
    };
  }, [nodeId]);

  const open = (point?: { x: number; y: number }) => {
    if (mobile || !workspaceId || !sessionName || !gitPlacements.includes('window.detached')) return;
    const existing = entries.current.get(workspaceId);
    if (existing) return existing.child.focus();
    const workspace = useWorkspaceStore.getState().workspaces.find((ws) => ws.id === workspaceId);
    const layout = useWorkspaceLayoutStore.getState().layouts[workspaceId];
    const tab = gitTarget(layout, sessionName);
    if (!workspace || !tab || busy.current) return;
    const token = nanoid();
    const path = withBase(`/detached#${token}`);
    const href = new URL(path, location.href).href;
    const position = point ? `,left=${Math.round(point.x - 320)},top=${Math.round(point.y - 24)}` : '';
    const child = window.open(path, `pmux-git-${token}`,
      `popup,width=780,height=720,resizable=yes${position}`);
    if (!child) {
      toast.error(t('popupFailed'), { position: 'bottom-center' });
      return;
    }
    const nodeName = useRemoteNodeStore.getState().activeNode?.name;
    const binding = { workspaceId, tabId: tab.id, sessionName, nodeId,
      title: [nodeName, workspace.name, t('git')].filter(Boolean).join(' · ') };
    const controller = new AbortController();
    let verification: AbortController | undefined;
    const entry: IWindowEntry = { child, binding, ready: false, dispose: () => {
      if (entries.current.get(workspaceId) !== entry) return;
      entries.current.delete(workspaceId);
      controller.abort();
      verification?.abort();
      clearInterval(watch);
      clearTimeout(deadline);
      child.close();
      if (entry.ready) setWindows((current) => {
        const next = { ...current };
        delete next[workspaceId];
        return next;
      });
    } };
    entries.current.set(workspaceId, entry);
    const canTransfer = () => entry.ready || (!busy.current && source.current.workspaceId === workspaceId
      && source.current.sessionName === sessionName);
    const fail = () => {
      if (controller.signal.aborted) return;
      const report = !child.closed && canTransfer();
      entry.dispose();
      if (report) toast.error(t('connectionFailed'), { position: 'bottom-center' });
    };
    const deadline = window.setTimeout(fail, 10_000);
    const watch = window.setInterval(() => {
      if (!child.closed && canTransfer()) {
        if (!entry.ready) return;
        try {
          if (child.location.href === href) return;
        } catch { /* A navigated popup no longer owns this view. */ }
      }
      entry.dispose();
      if (!entry.ready) return;
      const prefs = resolveWorkbench(useWorkbenchStore.getState().snapshot, workspaceId, 'desktop');
      if (!prefs.visible.git) toast.info(t('hiddenReturn'));
    }, 350);
    const ready = async (event: MessageEvent) => {
      if (event.source !== child || event.origin !== location.origin || event.data?.token !== token
        || event.data?.type !== 'git-ready' || typeof event.data.attempt !== 'string') return;
      if (event.data.nodeId !== nodeId || !canTransfer()) return entry.dispose();
      // The WindowProxy survives a reload. Only the latest document may activate.
      verification?.abort();
      const query = verification = new AbortController();
      try {
        const current: ILayoutData = await request(`/api/layout?workspace=${encodeURIComponent(workspaceId)}`,
          nodeId, query.signal, { timeoutMs: 10_000 });
        if (query.signal.aborted) return;
        if (child.closed || !canTransfer() || child.location.href !== href ||
          gitTarget(current, sessionName)?.id !== tab.id) return entry.dispose();
        if (!entry.ready) {
          entry.ready = true;
          clearTimeout(deadline);
          flushSync(() => setWindows((prior) => ({ ...prior, [workspaceId]: child })));
        }
        child.postMessage({ type: 'git-activate', token, attempt: event.data.attempt,
          binding, settings: current.diffSettings }, location.origin);
      } catch {
        if (!query.signal.aborted) fail();
      }
    };
    window.addEventListener('message', ready, { signal: controller.signal });
  };

  return {
    active, open, enabled: !mobile,
    setBusy,
    focus: () => active?.focus(),
    restore: () => active?.postMessage({ type: 'git-restore' }, location.origin),
  };
};
