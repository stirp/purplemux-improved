import { useEffect } from 'react';
import { toast } from 'sonner';
import { create } from 'zustand';
import { platform, useExtensions } from '@/hooks/use-extensions';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import { t } from '@/lib/i18n';
import { request } from '@/lib/plugins/rpc-client';
import { rpcError } from '@/lib/plugins/rpc';
import { checkResult, type TCheckResult, type TUpdateRequest } from '@/lib/plugins/update-contract';
import { type TInstalled } from '@/lib/plugins/extensions';

export const updateCall = (node: string | null, signal: AbortSignal, payload: TUpdateRequest) =>
  request('/api/plugins/updates', node, signal, { method: 'POST', body: JSON.stringify(payload) });

interface ICheck {
  key: string;
  busy?: boolean;
  result?: TCheckResult;
  error?: string;
}
const useChecks = create<Record<string, ICheck>>(() => ({}));
const keyFor = (node: string | null, item: TInstalled) => JSON.stringify([node, item.release.hash, item.subscription]);
export const usePluginCheck = (node: string | null, item: TInstalled) =>
  useChecks((checks) => {
    const check = checks[item.release.manifest.id];
    return check?.key === keyFor(node, item) ? check : undefined;
  });

export const checkPlugins = async (node: string | null, signal: AbortSignal, automatic: boolean, only?: string,
  onInstalled?: (name: string) => void) => {
  const snapshot = useExtensions.getState().snapshot;
  if (!snapshot || snapshot.safeMode) return [];
  const notices: string[] = [];
  const targets = Object.entries(snapshot.plugins).filter(([id, item]) => {
    const mode = item.subscription?.mode;
    return (!only || id === only) && mode && mode !== 'locked' && !(automatic && mode === 'manual');
  });
  const mayInstall = ([, item]: [string, TInstalled]) => automatic && item.subscription?.mode === 'auto';
  const worker = async (queue: typeof targets) => {
    while (queue.length && !signal.aborted) {
      const [id, item] = queue.shift()!;
      const key = keyFor(node, item);
      const current = useExtensions.getState().snapshot;
      if (!current || current.safeMode) return;
      if (!current.plugins[id] || keyFor(node, current.plugins[id]) !== key) continue;
      const prior = useChecks.getState()[id];
      if (prior?.key === key && prior.busy) continue;
      const pending = { key, busy: true };
      useChecks.setState({ [id]: pending });
      try {
        const result = checkResult.parse(await updateCall(node, signal, {
          action: 'check', id, hash: item.release.hash, expectedRevision: current.revision, platform, automatic,
        }));
        if (signal.aborted || useChecks.getState()[id] !== pending) continue;
        useChecks.setState({ [id]: { key, result } });
        if (result.status === 'installed') {
          onInstalled?.(item.release.manifest.name);
          await useExtensions.getState().refresh();
          continue;
        }
        if (['available', 'downloaded', 'review'].includes(result.status) &&
          (prior?.key !== key || prior.result?.release?.sha256 !== result.release?.sha256)) notices.push(item.release.manifest.name);
      } catch (error) {
        if (useChecks.getState()[id] === pending) {
          const code = signal.aborted ? undefined : rpcError(error).code;
          useChecks.setState({ [id]: { key, error: code } });
          if (code === 'STALE_REVISION') await useExtensions.getState().refresh();
        }
      } finally {
        if (signal.aborted && useChecks.getState()[id] === pending) useChecks.setState({ [id]: { key } });
      }
    }
  };
  const reads = targets.filter((entry) => !mayInstall(entry));
  await Promise.all(Array.from({ length: Math.min(3, reads.length) }, () => worker(reads)));
  await worker(targets.filter(mayInstall));
  return notices;
};

export const usePluginUpdateMonitor = () => {
  const node = useActiveNodeIdStable();
  const active = useExtensions((state) => state.snapshot?.safeMode === false);
  const host = useExtensions((state) => JSON.stringify(state.snapshot?.host));
  const targets = useExtensions((state) => {
    if (!state.snapshot || state.snapshot.safeMode) return '';
    return Object.entries(state.snapshot.plugins).filter(([, item]) => item.subscription &&
      !['manual', 'locked'].includes(item.subscription.mode)).map(([id, item]) => JSON.stringify([id, item.subscription])).join('\n');
  });
  useEffect(() => {
    useChecks.setState({}, true);
    return () => useChecks.setState({}, true);
  }, [node, active, host]);
  useEffect(() => {
    if (!targets) return;
    const controller = new AbortController();
    const check = async () => {
      const notices = await checkPlugins(node, controller.signal, true, undefined,
        (name) => toast.success(`${name} · ${t('settings.pluginUpdates', 'installed')}`));
      if (!controller.signal.aborted && notices.length) {
        toast.info(t('settings.pluginUpdates', 'notice').replace('{names}', () => notices.join(', ')));
      }
    };
    const start = window.setTimeout(check, 500);
    const timer = window.setInterval(check, 6 * 60 * 60 * 1000);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(timer);
      controller.abort();
    };
  }, [node, targets, host]);
};
