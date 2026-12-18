import { useCallback, useEffect, useRef, useState } from 'react';
import type { createGitClient } from '@/lib/plugins/rpc-client';
import { PluginRegistry, PluginScope } from '@/lib/plugins/scope';

const POLL_INTERVAL = 10_000;
const FETCH_INTERVAL = 3 * 60_000;
type TClient = ReturnType<typeof createGitClient>;
type TRefresh = (remoteFetch: boolean) => void;

export const useGitView = (client: TClient) => {
  const [commands] = useState(() => new PluginRegistry<TRefresh>());
  const scopeRef = useRef<PluginScope | null>(null);
  const [snapshot, setSnapshot] = useState<Awaited<ReturnType<TClient['diff']>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasUpdate, setHasUpdate] = useState(false);
  const [historyRefreshToken, setHistoryRefreshToken] = useState(0);

  useEffect(() => {
    const scope = new PluginScope();
    scopeRef.current = scope;
    let patch: AbortController | undefined;
    let check: AbortController | undefined;
    let hash: string | undefined;
    let lastFetch: number | undefined;
    let isRepo: boolean | undefined;
    let latest: { hash: string; ahead: number; behind: number } | undefined;
    let retryAt = 0;
    let retryDelay = POLL_INTERVAL;

    const leaveRepo = () => {
      patch?.abort();
      patch = undefined;
      check?.abort();
      check = undefined;
      latest = hash = undefined;
      isRepo = false;
      retryAt = 0;
      retryDelay = POLL_INTERVAL;
      setSnapshot({ isGitRepo: false, diff: '', hash: '' });
      setHasUpdate(false);
      setLoading(false);
    };

    const poll = async () => {
      if (scope.signal.aborted || check) return;
      if (!patch && isRepo === undefined) {
        if (Date.now() >= retryAt) return load(false, true);
        return;
      }
      const query = check = new AbortController();
      const remoteFetch = lastFetch === undefined || Date.now() - lastFetch >= FETCH_INTERVAL;
      if (remoteFetch) lastFetch = Date.now();
      try {
        const data = await client.changes(remoteFetch, query.signal);
        if (query.signal.aborted) return;
        if (!data.isGitRepo) return leaveRepo();
        if (isRepo === false && !patch) {
          isRepo = undefined;
          return load(false, true);
        }
        latest = data;
        setSnapshot((current) => current && { ...current, ahead: data.ahead, behind: data.behind });
        if (hash !== undefined && data.hash !== hash) setHasUpdate(true);
      } catch {
        // Keep the last patch until the next successful check.
      } finally {
        if (check === query) check = undefined;
      }
    };

    const applyPatch = (data: Awaited<ReturnType<TClient['diff']>>) => {
      if (!data.isGitRepo) return leaveRepo();
      isRepo = true;
      retryAt = 0;
      retryDelay = POLL_INTERVAL;
      hash = data.hash;
      setSnapshot(latest ? { ...data, ahead: latest.ahead, behind: latest.behind } : data);
      setHasUpdate(!!latest && latest.hash !== hash);
    };

    const load = async (remoteFetch: boolean, initial = false): Promise<void> => {
      if (scope.signal.aborted) return;
      patch?.abort();
      if (!initial) {
        check?.abort();
        check = undefined;
      }
      latest = undefined;
      const query = patch = new AbortController();
      if (remoteFetch) lastFetch = Date.now();
      if (!initial || !retryAt) setLoading(true);
      setHasUpdate(false);
      try {
        const data = await client.diff(remoteFetch, query.signal);
        if (query.signal.aborted) return;
        applyPatch(data);
      } catch {
        if (!query.signal.aborted && isRepo === undefined) {
          retryAt = Date.now() + retryDelay;
          retryDelay = Math.min(retryDelay * 2, 5 * 60_000);
        }
      } finally {
        if (patch === query && !query.signal.aborted) {
          patch = undefined;
          setLoading(false);
          if (initial && isRepo && !latest) void poll();
        }
      }
    };
    scope.add(() => patch?.abort());
    scope.add(() => check?.abort());
    commands.register(scope, 'diff.refresh', (remoteFetch) => {
      void load(remoteFetch);
      setHistoryRefreshToken((value) => value + 1);
    });
    const timer = window.setInterval(poll, POLL_INTERVAL);
    scope.add(() => window.clearInterval(timer));
    const visible = () => { if (document.visibilityState === 'visible') void poll(); };
    document.addEventListener('visibilitychange', visible);
    scope.add(() => document.removeEventListener('visibilitychange', visible));
    void load(false, true);
    return scope.dispose;
  }, [client, commands]);

  const refresh = useCallback((remoteFetch = false) => commands.get('diff.refresh')?.(remoteFetch), [commands]);
  const getSignal = useCallback(() => scopeRef.current?.signal, []);
  return { snapshot, loading, hasUpdate, historyRefreshToken, refresh, getSignal };
};
