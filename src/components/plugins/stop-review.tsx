import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import type { TStopImpact } from '@/lib/plugins/extension-stop';
import type { TStopSelection } from '@/lib/plugins/extensions';
import { request } from '@/lib/plugins/rpc-client';

export const lifecycle = (node: string | null, body: object, signal: AbortSignal) =>
  request('/api/plugins/lifecycle', node, signal, { method: 'POST', body: JSON.stringify(body) });

export interface IReview { selection: TStopSelection; initial: TStopImpact }
export const StopReview = ({ review, node, onFinish }: {
  review: IReview; node: string | null; onFinish: (cancelActive?: boolean) => void;
}) => {
  const t = useTranslations('settings.stop');
  const common = useTranslations('common');
  const jobs = useTranslations('settings.jobs');
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const [impact, setImpact] = useState(review.initial);
  const [failed, setFailed] = useState(false);
  const { operationId, rows, remaining } = impact;
  const busy = rows.some((row) => row.requests || row.jobs.length);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    const update = async () => {
      try {
        const next = await lifecycle(node, { action: 'status', operationId }, controller.signal);
        if (controller.signal.aborted) return;
        setImpact(next);
        timer = window.setTimeout(update, 1000);
      } catch { if (!controller.signal.aborted) setFailed(true); }
    };
    timer = window.setTimeout(update, 1000);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [operationId, node]);
  return <div className="space-y-2 rounded-md border border-amber-500/50 p-3 text-sm [overflow-wrap:anywhere]">
    <strong>{t(review.selection.mode)}</strong>
    {failed ? <p role="alert">{t('expired')}</p> : <p>{t('wait', { seconds: remaining })}</p>}
    {rows.map((row) => <div key={row.workspaceId} className="space-y-1 border-t pt-2 text-xs">
      <strong>{workspaces.find((ws) => ws.id === row.workspaceId)?.name ?? row.workspaceId}</strong>
      <p>{row.plugins.join(' · ')}</p>
      <p>{t('impact', { jobs: row.jobs.length, requests: row.requests, terminals: row.terminals.length })}</p>
      {row.jobs.map((job) => <p key={job.jobId}>{job.title} · {jobs(job.state)}</p>)}
      {!!row.terminals.length && <p>{row.terminals.join(' · ')}</p>}
    </div>)}
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={() => onFinish()}>{common('cancel')}</Button>
      {!failed && <Button className="h-auto min-h-9 whitespace-normal" variant={busy ? 'destructive' : 'default'}
        onClick={() => onFinish(busy)}>{busy ? t('cancelActive') : common('confirm')}</Button>}
    </div>
  </div>;
};
