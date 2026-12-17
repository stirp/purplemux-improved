import { nanoid } from 'nanoid';
import { platform } from '@/hooks/use-extensions';
import { request } from '@/lib/plugins/rpc-client';
import { rpcError } from '@/lib/plugins/rpc';
import { webviewSchema, type TInstance } from '@/lib/plugins/extensions';

interface IOptions {
  id: string;
  node: string | null;
  workspaceId: string;
  viewId: string;
  commands: string[];
  hash: string;
  bindingId?: string;
  close: (end: boolean) => void;
  expectedRevision: number;
  ready: () => void;
  busy: () => void;
  failed: () => void;
}
export const connectView = (target: Window, options: IOptions) => {
  const { id, node, workspaceId, viewId, hash, expectedRevision, commands } = options;
  const path = `/api/plugins/${id}`;
  const challenge = nanoid(32);
  const { port1: port, port2 } = new MessageChannel();
  const controller = new AbortController();
  const { signal } = controller;
  let token: string | undefined;
  let binding: TInstance | undefined;
  let started = false;
  let loaded = false;
  let invocation: string | undefined;
  let renew: number | undefined;
  const manage = (action: string, requestId?: string) => request(`${path}/grants`, node, new AbortController().signal, {
    method: 'POST', grant: token, body: JSON.stringify({ action, requestId }),
  });
  const dispose = () => {
    if (signal.aborted) return;
    controller.abort();
    window.clearTimeout(deadline);
    window.clearInterval(renew);
    port.close();
    if (token) void manage('release').catch(() => {});
  };
  const fail = () => {
    if (signal.aborted) return;
    dispose();
    options.failed();
  };
  let deadline = window.setTimeout(fail, 25_000);
  const start = async () => {
    const grant = await request(`${path}/grants`, node, signal, {
      method: 'POST', body: JSON.stringify({ workspaceId, viewId, platform, hash, expectedRevision, bindingId: options.bindingId }),
    });
    token = grant.token;
    binding = grant.binding;
    const pkg = await request(`${path}/webview-package/${hash}`, node, signal, { grant: token });
    if (pkg.hash !== hash || binding?.contentRevision !== hash) return fail();
    port.postMessage({ type: 'load', binding, bound: !!options.bindingId, commands, viewId, settings: pkg.settings, webview: webviewSchema.parse(pkg.webview) });
    renew = window.setInterval(() => { void manage('renew').catch(fail); }, 45_000);
  };
  const calls = new Map<string, AbortController>();
  port.onmessage = async ({ data }) => {
    if (signal.aborted || !data) return;
    if (!started && data.type === 'challenge' && data.challenge === challenge) {
      started = true;
      return start().catch(fail);
    }
    if (!binding || !token) return;
    if (data.type === 'failed') return fail();
    if (data.type === 'ready' && !loaded) {
      loaded = true;
      window.clearTimeout(deadline);
      options.ready();
    }
    if (data.type === 'complete' && invocation && invocation === data.invocationId) {
      const completed = invocation;
      invocation = undefined;
      window.clearTimeout(deadline);
      await manage('complete', completed).then(options.ready, fail);
    }
    const { method, requestId, payload } = data;
    if (typeof requestId !== 'string' || requestId.length > 100) return;
    if (data.type === 'cancel' && calls.has(requestId)) {
      calls.get(requestId)?.abort();
      void manage('cancel', requestId).catch(() => {});
    }
    if (data.type === 'terminal') {
      if (calls.has(requestId)) return;
      if (!options.bindingId || calls.size >= 8) {
        return port.postMessage({ type: 'result', requestId, error: options.bindingId ? 'TOO_MANY_REQUESTS' : 'PERMISSION_DENIED' });
      }
      const call = new AbortController();
      calls.set(requestId, call);
      try {
        if (!['read', 'send', 'requestClose', 'requestTerminate'].includes(method)) throw 'INVALID_INPUT';
        const result = await request('/api/terminal-resources', node, AbortSignal.any([signal, call.signal]), {
          grant: token, method: 'POST', body: JSON.stringify({ pluginId: id, action: method, input: payload }),
        });
        if (signal.aborted) return;
        if (method === 'requestClose' || method === 'requestTerminate') options.close(method === 'requestTerminate');
        port.postMessage({ type: 'result', requestId, value: result.value });
      } catch (err) {
        if (!signal.aborted) port.postMessage({ type: 'result', requestId, error: rpcError(err).code });
      } finally { calls.delete(requestId); }
      return;
    }
    if (data.type !== 'rpc' || calls.has(requestId)) return;
    if (typeof method !== 'string' || !/^[a-z][a-z0-9.-]{0,79}$/.test(method) || calls.size >= 8) {
      return port.postMessage({ type: 'result', requestId, error: 'INVALID_INPUT' });
    }
    const call = new AbortController();
    calls.set(requestId, call);
    try {
      const body = JSON.stringify({ ...binding, requestId, payload });
      if (new Blob([body]).size > 1048576) throw 'INVALID_INPUT';
      const result = await request(`${path}/rpc/${method}`, node, AbortSignal.any([signal, call.signal]), {
        grant: token, method: 'POST', body, timeoutMs: 31_000,
      });
      if (!signal.aborted) port.postMessage({ type: 'result', requestId, value: result.data });
    } catch (err) {
      if (!signal.aborted) port.postMessage({ type: 'result', requestId, error: rpcError(err).code });
    } finally { calls.delete(requestId); }
  };
  target.postMessage({ challenge }, '*', [port2]);
  return { dispose, invoke: (id: string) => {
    if (!loaded || invocation || !commands.includes(id) || signal.aborted) return;
    options.busy();
    invocation = nanoid();
    deadline = window.setTimeout(fail, 32_000);
    const invocationId = invocation;
    void manage('command', invocationId).then(() => {
      if (!signal.aborted) port.postMessage({ type: 'command', id, invocationId, ...binding });
    }, (error) => {
      if (signal.aborted) return;
      if (rpcError(error).code !== 'CONFLICT') return fail();
      window.clearTimeout(deadline);
      invocation = undefined;
      options.ready();
    });
  } };
};
