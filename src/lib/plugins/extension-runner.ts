// Executed only by the trusted backend child. Keep the bootstrap independent of the Next bundle.
export const runner = String.raw`
const handlers = new Map(), workspaces = new Map(), requests = new Map();
const tickets = new Map(), tasks = new Map();
const startJob = (seq, ws, spec, run) => new Promise((resolve, reject) => {
  if (typeof run !== 'function' || !requests.has(seq)) throw Error('INVALID_INPUT');
  const ticket = crypto.randomUUID();
  tickets.set(ticket, ({ error, jobId, run: accepted }) => {
    tickets.delete(ticket);
    if (error) return reject(Error(error));
    if (accepted) {
      const controller = new AbortController();
      tasks.set(ticket, controller);
      const signal = AbortSignal.any([controller.signal, ws.scope.signal]);
      const finish = error => {
        tasks.delete(ticket);
        if (process.connected) process.send({ type: 'jobDone', ticket, data: jobId, error: ws.scope.signal.aborted ? 'interrupted' : error });
      };
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return run({ jobId, signal, workspaceId: ws.workspaceId, settings: ws.settings });
      }).then(() => finish(), () => finish('failed'));
    }
    resolve(jobId);
  });
  process.send({ type: 'jobStart', ticket, seq, data: spec });
});
const scope = () => {
  const controller = new AbortController(), cleanups = new Set();
  const add = fn => {
    if (controller.signal.aborted) throw Error();
    const dispose = async () => {
      if (!cleanups.delete(dispose)) return;
      try { return await fn(); } catch (error) { cleanups.add(dispose); throw error; }
    };
    cleanups.add(dispose);
    return dispose;
  };
  return { signal: controller.signal, add, async close() {
    controller.abort();
    for (const dispose of [...cleanups].reverse()) await dispose();
  }};
};
const main = scope();
let plugin;
const closing = new Map();
const closeWorkspace = id => {
  if (closing.has(id)) return closing.get(id);
  const ctx = workspaces.get(id);
  if (!ctx) return;
  const operation = Promise.resolve().then(async () => {
    await ctx.opened;
    await ctx.scope.close();
    await plugin.deactivateWorkspace?.(ctx);
    workspaces.delete(id);
  }).finally(() => closing.delete(id));
  closing.set(id, operation);
  return operation;
};
const execute = async (msg) => {
  const { workspaceId, type } = msg;
  if (type === 'activate') {
    plugin = await import('data:text/javascript;base64,' + Buffer.from(msg.source).toString('base64'));
    await plugin.activate({ scope: main, rpc: { register(name, schemas, handler) {
      if (!/^[a-z][a-z0-9.-]{0,79}$/.test(name) || handlers.has(name) ||
          !schemas.input?.parse || !schemas.output?.parse || typeof handler !== 'function') throw Error();
      handlers.set(name, { schemas, handler });
      return main.add(() => handlers.delete(name));
    } } });
    return [...handlers.keys()];
  }
  if (type === 'open') {
    if (workspaces.has(workspaceId)) throw Error();
    const ctx = { workspaceId, scope: scope(), settings: { get: () => ({ ...msg.settings }) } };
    workspaces.set(workspaceId, ctx);
    const activation = Promise.resolve().then(() => plugin.activateWorkspace?.(ctx));
    ctx.opened = activation.then(() => {}, () => {});
    try {
      await activation;
    } catch (err) {
      if (workspaces.get(workspaceId) === ctx) await closeWorkspace(workspaceId);
      throw err;
    }
    return null;
  }
  if (type === 'close') { await closeWorkspace(workspaceId); return null; }
  if (type === 'stop') {
    for (const id of workspaces.keys()) await closeWorkspace(id);
    await main.close();
    await plugin?.deactivate?.();
    return null;
  }
  const ws = workspaces.get(workspaceId), method = handlers.get(msg.method);
  if (!ws || !method) throw Error();
  const controller = new AbortController();
  requests.set(msg.seq, controller);
  const signal = AbortSignal.any([controller.signal, ws.scope.signal]);
  const ctx = { ...msg.context, workspaceId, signal, settings: ws.settings,
    jobs: { start: (spec, run) => startJob(msg.seq, ws, spec, run) }, host: { workspace: {
    getSummary() {
      signal.throwIfAborted();
      if (!msg.summary) throw Error('PERMISSION_DENIED');
      return { ...msg.summary };
    }
  } } };
  let input;
  try { input = method.schemas.input.parse(msg.payload); } catch { throw Error('INVALID_INPUT'); }
  const result = await method.handler(input, ctx);
  signal.throwIfAborted();
  try { return method.schemas.output.parse(result); } catch { throw Error('INVALID_OUTPUT'); }
};
process.on('disconnect', () => process.exit());
process.on('message', async msg => {
  const { seq } = msg;
  if (msg.type === 'ticket') { tickets.get(msg.ticket)?.(msg); return; }
  if (msg.type === 'cancelJob') { tasks.get(msg.ticket)?.abort(); return; }
  if (msg.type === 'cancel') { requests.get(seq)?.abort(); return; }
  try {
    const data = await execute(msg);
    if (data === undefined || Buffer.byteLength(JSON.stringify(data)) > 1048576) throw Error('INVALID_OUTPUT');
    process.send({ seq, data });
  } catch (err) {
    const error = ['INVALID_INPUT', 'INVALID_OUTPUT', 'PERMISSION_DENIED', 'TOO_MANY_REQUESTS', 'CANCELLED'].includes(err?.message) ? err.message : 'UNAVAILABLE';
    process.send({ seq, error });
  } finally { requests.delete(seq); }
});
`;
