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

    const poll = async () => {
      if (scope.signal.aborted || isRepo === false) return;
      if (!patch && isRepo === undefined) return load(false, true);
      if (check) return;
      const query = check = new AbortController();
      const remoteFetch = lastFetch === undefined || Date.now() - lastFetch >= FETCH_INTERVAL;
      if (remoteFetch) lastFetch = Date.now();
      try {
        const data = await client.changes(remoteFetch, query.signal);
        if (query.signal.aborted || !data.isGitRepo) return;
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
      isRepo = data.isGitRepo;
      hash = data.hash;
      if (!isRepo) check?.abort();
      setSnapshot(isRepo && latest ? { ...data, ahead: latest.ahead, behind: latest.behind } : data);
      setHasUpdate(!!(isRepo && latest && latest.hash !== hash));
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
      setLoading(true);
      setHasUpdate(false);
      try {
        const data = await client.diff(remoteFetch, query.signal);
        if (query.signal.aborted) return;
        applyPatch(data);
      } catch {
        // A failed initial read leaves the retry action available.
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
