import type { GetServerSideProps } from 'next';
import Head from 'next/head';
import { nanoid } from 'nanoid';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { PanelRightOpen } from 'lucide-react';
import { requireAuth } from '@/lib/require-auth';
import { loadMessagesServer } from '@/lib/load-messages';
import { withoutBase } from '@/lib/base-path';
import { request } from '@/lib/plugins/rpc-client';
import { gitTarget } from '@/lib/plugins/workbench';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import useConfigStore from '@/hooks/use-config-store';
import { Button } from '@/components/ui/button';
import DiffPanel from '@/components/features/workspace/diff-panel';
import type { IGitBinding } from '@/components/plugins/use-detached-git';
import { ExtensionGuest } from '@/components/plugins/extension-views';
import type { IGuest } from '@/components/plugins/extension-windows';
import type { IDiffSettings, ILayoutData } from '@/types/terminal';

const Detached = () => {
  const nodeId = useActiveNodeIdStable();
  const t = useTranslations('settings.workbench');
  const [activation, setActivation] = useState<{ binding: IGitBinding; settings?: IDiffSettings }>();
  const [expired, setExpired] = useState(false);
  const [guest, setGuest] = useState<IGuest>();
  useEffect(() => pinDetachedRequests(nodeId), [nodeId]);

  useEffect(() => {
    const owner = window.opener;
    const token = location.hash.slice(1);
    const attempt = nanoid();
    const invalidate = () => {
      setExpired(true);
      if (owner) window.close();
    };
    if (!owner || owner.closed || !token) return invalidate();
    const deadline = window.setTimeout(invalidate, 12_000);
    const watch = window.setInterval(() => { if (owner.closed) invalidate(); }, 1000);
    const receive = (event: MessageEvent) => {
      if (event.source !== owner || event.origin !== location.origin) return;
      if (event.data?.type === 'git-restore') return invalidate();
      if (event.data?.type === 'plugin-prepare' && event.data.attempt === attempt && event.data.token === token &&
        event.data.binding?.nodeId === nodeId && event.ports[0]) {
        clearTimeout(deadline);
        window.removeEventListener('message', receive);
        setGuest({ binding: event.data.binding, port: event.ports[0] });
        return;
      }
      if (event.data?.type !== 'git-activate' || event.data.attempt !== attempt ||
        event.data.token !== token || event.data.binding?.nodeId !== nodeId) return;
      clearTimeout(deadline);
      window.removeEventListener('message', receive);
      setActivation({ binding: event.data.binding, settings: event.data.settings });
    };
    window.addEventListener('message', receive);
    owner.postMessage({ type: 'git-ready', token, nodeId, attempt }, location.origin);
    owner.postMessage({ type: 'plugin-ready', token, nodeId, attempt }, location.origin);
    return () => {
      clearTimeout(deadline);
      clearInterval(watch);
      window.removeEventListener('message', receive);
    };
  }, [nodeId]);

  if (guest && !expired && guest.binding.nodeId === nodeId) return <ExtensionGuest guest={guest} />;
  if (!activation || expired || activation.binding.nodeId !== nodeId) {
    return <div role="status" className="p-6">{t(expired ? 'connectionFailed' : 'waiting')}</div>;
  }
  return <BoundGit {...activation} setExpired={setExpired} />;
};

const BoundGit = ({ binding, settings: initial, setExpired }: {
  binding: IGitBinding; settings?: IDiffSettings; setExpired: (expired: boolean) => void;
}) => {
  const t = useTranslations('settings.workbench');
  const [settings, setSettings] = useState(initial);
  const confirmed = useRef(initial);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const writing = useRef<AbortController | null>(null);
  const queued = useRef<Partial<IDiffSettings> | undefined>(undefined);
  const recheck = useRef<(() => void) | undefined>(undefined);
  const path = `/api/layout?workspace=${encodeURIComponent(binding.workspaceId)}`;

  useEffect(() => {
    const owner = window.opener;
    const cancel = () => {
      pending.current?.abort();
      writing.current?.abort();
      recheck.current = undefined;
    };
    const invalidate = () => {
      cancel();
      setExpired(true);
      window.close();
    };
    const check = async () => {
      if (!owner || owner.closed) return invalidate();
      if (writing.current) {
        recheck.current = check;
        return;
      }
      pending.current?.abort();
      const controller = pending.current = new AbortController();
      try {
        const response = await fetch(path, { cache: 'no-store', signal: controller.signal });
        if (controller.signal.aborted) return;
        if ([401, 404, 409].includes(response.status)) return invalidate();
        if (!response.ok) return;
        const layout: ILayoutData = await response.json();
        if (controller.signal.aborted) return;
        if (gitTarget(layout, binding.sessionName)?.id !== binding.tabId) return invalidate();
        confirmed.current = layout.diffSettings;
        setSettings(layout.diffSettings);
      } catch { /* Keep the confirmed view during a temporary disconnect. */ }
    };
    const receive = (event: MessageEvent) => {
      if (event.source !== owner || event.origin !== location.origin) return;
      if (event.data?.type === 'git-revalidate') void check();
      if (event.data?.type === 'git-config') void useConfigStore.getState().syncConfig();
    };
    window.addEventListener('message', receive);
    window.addEventListener('focus', check);
    window.addEventListener('pagehide', cancel);
    return () => {
      cancel();
      window.removeEventListener('message', receive);
      window.removeEventListener('focus', check);
      window.removeEventListener('pagehide', cancel);
    };
  }, [binding, path, setExpired]);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== window.opener || event.origin !== location.origin) return;
      if (event.data?.type === 'git-restore') {
        if (!busy && !writing.current) window.close();
        else window.focus();
      }
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [busy]);

  const update = async (patch: Partial<IDiffSettings>) => {
    if (!patch.activeTab && (busy || writing.current)) return;
    if (patch.activeTab) setSettings((current) => ({ ...current, activeTab: patch.activeTab }));
    if (writing.current) {
      queued.current = patch;
      return;
    }
    pending.current?.abort();
    const controller = writing.current = new AbortController();
    setSaving(true);
    try {
      const result = await request(path, binding.nodeId, controller.signal,
        { method: 'PATCH', body: JSON.stringify({ diffSettings: patch }) });
      if (controller.signal.aborted) return;
      confirmed.current = result.diffSettings;
      if (!queued.current) setSettings(result.diffSettings);
      if (patch.panelOpen === false) window.close();
    } catch {
      if (!controller.signal.aborted && !queued.current) {
        setSettings(confirmed.current);
        toast.error(t('failed'));
      }
    } finally {
      writing.current = null;
      if (!controller.signal.aborted) {
        const next = queued.current;
        queued.current = undefined;
        if (next && patch.panelOpen !== false) void update(next);
        else {
          setSaving(false);
          recheck.current?.();
          recheck.current = undefined;
        }
      }
    }
  };
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <Head><title>{binding.title}</title></Head>
      <div className="flex items-center gap-2 border-b px-3 py-1.5 text-sm">
        <span className="mr-auto truncate">{binding.title}</span>
        <Button variant="outline" size="sm" disabled={busy || saving} onClick={() => window.close()}>
          <PanelRightOpen />{t('restore')}
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        <DiffPanel sessionName={binding.sessionName} binding={binding} settings={settings}
          onBusyChange={setBusy} onSettingsChange={update} onClose={() => update({ panelOpen: false })} />
      </div>
    </div>
  );
};

export const getServerSideProps: GetServerSideProps = (context) => requireAuth(context, async () => ({
  props: { messages: await loadMessagesServer(), detached: true },
}), { skipPreflight: true });

// Older Git endpoints (history, file contents and commit) also belong to the source node.
const pinDetachedRequests = (nodeId: string | null) => {
  const send = window.fetch;
  window.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.origin !== location.origin || !withoutBase(url.pathname).startsWith('/api/')) return send.call(window, input, options);
    const headers = new Headers(options?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set('x-pmux-expected-node', nodeId ?? 'local');
    return send.call(window, input, { ...options, headers });
  };
  return () => { window.fetch = send; };
};

export default Detached;
