import { setTimeout as delay } from 'node:timers/promises';

const input = { parse(key) {
  if (typeof key !== 'string' || !/^\d{1,20}$/.test(key)) throw Error();
  return key;
} };
const output = { parse(jobId) {
  if (typeof jobId !== 'string') throw Error();
  return jobId;
} };
export const activate = ({ rpc }) => {
  rpc.register('timer.start', { input, output }, (idempotencyKey, ctx) =>
    ctx.jobs.start({ title: '两分钟计时', idempotencyKey }, ({ signal }) => delay(120000, undefined, { signal })));
};
