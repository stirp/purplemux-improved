import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { extensionId, hashSchema } from '@/lib/plugins/extensions';
import { RpcError } from '@/lib/plugins/rpc';

const spec = z.strictObject({
  title: z.string().trim().min(1).max(120).regex(/^[^\p{Cc}\p{Cf}]+$/u),
  idempotencyKey: z.string().regex(/^[\w.:-]{1,128}$/),
});
const ledger = z.strictObject({ version: z.literal(1), jobs: z.array(spec.extend({
  jobId: z.uuid(), pluginId: extensionId, workspaceId: z.string(), contentRevision: hashSchema,
  processGeneration: z.int(), workspaceGeneration: z.int(), runtimeEpoch: z.uuid(),
  state: z.enum(['starting', 'running', 'cancelling', 'succeeded', 'failed', 'cancelled', 'interrupted']),
  created: z.number(), updated: z.number(),
})) });
type TJob = z.infer<typeof ledger>['jobs'][number];
type TScope = Pick<TJob, 'pluginId' | 'workspaceId' | 'contentRevision' | 'processGeneration' | 'workspaceGeneration' | 'runtimeEpoch'>;
export type TJobSummary = Pick<TJob, 'jobId' | 'pluginId' | 'workspaceId' | 'title' | 'state' | 'updated'>;
const active = (job: TJob) => ['starting', 'running', 'cancelling'].includes(job.state);
const setState = (job: TJob, state: TJob['state']) => { job.state = state; job.updated = Date.now(); };
interface IWorker {
  alive: () => boolean;
  cancel: () => void;
  result?: 'succeeded' | 'failed' | 'interrupted';
}

// One owner per host runtime. The process and the standalone API share it via extensionRuntime.
export class ExtensionJobs {
  private pending = Promise.resolve();
  private workers = new Map<string, IWorker>();
  private file = path.join(os.homedir(), '.purplemux', 'plugin-jobs', 'index.json');

  private save = async (jobs: TJob[]) => {
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    await fs.writeFile(`${this.file}.tmp`, JSON.stringify({ version: 1, jobs }), { mode: 0o600 });
    await fs.rename(`${this.file}.tmp`, this.file);
  };

  private read = async (): Promise<TJob[]> => {
    let jobs: TJob[];
    try { jobs = ledger.parse(JSON.parse(await fs.readFile(this.file, 'utf8'))).jobs; } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw new RpcError('RECOVERY_REQUIRED');
    }
    const finished = [];
    for (const job of jobs) {
      if (!active(job)) continue;
      const worker = this.workers.get(job.jobId);
      if (worker?.result) setState(job, job.state === 'cancelling' ? 'cancelled' : worker.result);
      else if (!worker?.alive()) setState(job, 'interrupted');
      else continue;
      finished.push(job.jobId);
    }
    if (finished.length) {
      await this.save(jobs);
      for (const id of finished) this.workers.delete(id);
    }
    return jobs;
  };

  private serial = <T>(fn: (jobs: TJob[]) => Promise<T>) => {
    const operation = this.pending.then(this.read).then(fn);
    this.pending = operation.then(() => {}, () => {});
    return operation;
  };

  // Let any start already writing its ticket finish before closing admission.
  barrier = <T>(freeze: () => T) => this.serial(async () => freeze());

  // Hold admission until the caller commits the new configuration or workspace deletion.
  protect = <T>(affected: (pluginId: string, workspaceId: string) => boolean, commit: () => Promise<T>) =>
    this.serial(async (jobs) => {
      if (jobs.some((job) => active(job) && affected(job.pluginId, job.workspaceId))) throw new RpcError('JOBS_ACTIVE');
      return commit();
    });

  start = (scope: TScope, input: unknown, check: () => void, worker: IWorker) => this.serial(async (jobs) => {
    check();
    const parsed = spec.safeParse(input);
    if (!parsed.success) throw new RpcError('INVALID_INPUT');
    const { title, idempotencyKey } = parsed.data;
    const matches = jobs.filter((j) => j.pluginId === scope.pluginId && j.workspaceId === scope.workspaceId);
    const previous = matches.find((j) => j.contentRevision === scope.contentRevision && j.idempotencyKey === idempotencyKey);
    if (previous) return { jobId: previous.jobId, run: false };
    if (matches.filter(active).length >= 8 || jobs.filter(active).length >= 128) throw new RpcError('TOO_MANY_REQUESTS');
    const job: TJob = { ...scope, title, idempotencyKey, jobId: randomUUID(), state: 'starting', created: Date.now(), updated: Date.now() };
    const retained = new Set(jobs.filter((j) => !active(j)).slice(-999));
    const next = [...jobs.filter((j) => active(j) || retained.has(j)), job];
    await this.save(next);
    check();
    setState(job, 'running');
    await this.save(next);
    check();
    this.workers.set(job.jobId, worker);
    return { jobId: job.jobId, run: true };
  });

  finish = (jobId: string, worker: IWorker, result: NonNullable<IWorker['result']>) => {
    if (this.workers.get(jobId) !== worker) return;
    worker.result = result;
    this.recover();
  };
  recover = () => { void this.serial(async () => {}).catch(() => { /* Retry on the next ledger access. */ }); };
  list = () => this.serial(async (jobs): Promise<TJobSummary[]> => jobs.reverse().map(({ jobId, title, pluginId, workspaceId, state, updated }) =>
    ({ jobId, title, pluginId, workspaceId, state, updated })));
  cancel = (jobId: string) => this.serial(async (jobs) => {
    const job = jobs.find((j) => j.jobId === jobId);
    if (!job) throw new RpcError('NOT_FOUND');
    if (active(job)) {
      if (job.state !== 'cancelling') {
        setState(job, 'cancelling');
        await this.save(jobs);
      }
      this.workers.get(jobId)?.cancel();
    }
    return { state: job.state };
  });
}
