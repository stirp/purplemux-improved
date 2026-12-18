import { useState } from 'react';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { usePluginList } from '@/hooks/use-plugin-list';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import { request } from '@/lib/plugins/rpc-client';
import type { TJobSummary } from '@/lib/plugins/extension-jobs';

const url = '/api/plugin-jobs';
export const JobManager = () => {
  const node = useActiveNodeIdStable();
  const t = useTranslations('settings.jobs');
  const [open, setOpen] = useState(false);
  return <div className="space-y-2">
    <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>{t('title')}</Button>
    {open && <JobList key={node} node={node} />}
  </div>;
};

const JobList = ({ node }: { node: string | null }) => {
  const t = useTranslations('settings.jobs');
  const common = useTranslations('common');
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { data, error, mutate, actionSignal } = usePluginList<TJobSummary[]>(url, node, 2500);
  const cancel = async (jobId: string) => {
    const signal = actionSignal();
    setBusy(true);
    setFailed(false);
    try {
      await request(url, node, signal, { method: 'POST', body: JSON.stringify({ action: 'cancel', jobId }) });
      if (!signal.aborted) await mutate();
    } catch { if (!signal.aborted) setFailed(true); }
    finally { if (!signal.aborted) setBusy(false); }
  };
  return <div className="max-h-[40dvh] space-y-2 overflow-auto">
    {(error || failed) && <Button variant="outline" onClick={() => void mutate().catch(() => {})}>{common('retry')}</Button>}
    {!error && !data && <p>{common('loading')}</p>}
    {data?.length === 0 && <p>{common('noResults')}</p>}
    {data?.map((job) => <section className="space-y-1 rounded border p-2 [overflow-wrap:anywhere]" key={job.jobId}>
      <p>{job.title} · {t(job.state)}</p>
      <p className="text-xs text-muted-foreground">{workspaces.find((ws) => ws.id === job.workspaceId)?.name ?? job.workspaceId}
        {' · '}{job.pluginId} · {dayjs(job.updated).format('YYYY-MM-DD HH:mm:ss')}</p>
      {['starting', 'running', 'cancelling'].includes(job.state) &&
        <Button size="sm" variant="outline" disabled={busy || job.state === 'cancelling'} onClick={() => cancel(job.jobId)}>{common('cancel')}</Button>}
    </section>)}
  </div>;
};
