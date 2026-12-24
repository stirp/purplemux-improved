import { nanoid } from 'nanoid';
import { platform } from '@/hooks/use-extensions';
import { request } from '@/lib/plugins/rpc-client';
import { webviewSchema, type TMessageRendererDeclaration } from '@/lib/plugins/extensions';
import { parseMessageRendererOutput, type IMessageRendererContext, type TMessageRendererOutput } from '@/lib/message-renderers';

interface IOptions {
  id: string;
  node: string | null;
  workspaceId: string;
  viewId: string;
  declaration: TMessageRendererDeclaration;
  context: IMessageRendererContext;
  hash: string;
  expectedRevision: number;
  platform?: typeof platform;
  ready?: () => void;
  result: (value: TMessageRendererOutput) => void;
  failed: () => void;
}

export const connectMessageRenderer = (target: Window, options: IOptions) => {
  const { id, node, workspaceId, viewId, declaration, context, hash, expectedRevision } = options;
  const path = `/api/plugins/${id}`;
  const challenge = nanoid(32);
  const { port1: port, port2 } = new MessageChannel();
  const controller = new AbortController();
  const { signal } = controller;
  let token: string | undefined;
  let loaded = false;
  let finished = false;
  let deadline: number | undefined;
  let renew: number | undefined;

  const manage = (action: 'release' | 'renew') => request(`${path}/grants`, node, signal, {
    method: 'POST', grant: token, body: JSON.stringify({ action }),
  });
  const dispose = () => {
    if (signal.aborted) return;
    const grant = token;
    if (grant) {
      void request(`${path}/grants`, node, new AbortController().signal, {
        method: 'POST', grant, body: JSON.stringify({ action: 'release' }),
      }).catch(() => {});
    }
    controller.abort();
    if (deadline !== undefined) window.clearTimeout(deadline);
    if (renew !== undefined) window.clearInterval(renew);
    port.close();
  };
  const fail = () => {
    if (signal.aborted || finished) return;
    finished = true;
    dispose();
    options.failed();
  };
  const start = async () => {
    const grant = await request(`${path}/grants`, node, signal, {
      method: 'POST',
      body: JSON.stringify({
        workspaceId, viewId, platform: options.platform ?? platform, hash, expectedRevision,
      }),
    });
    token = grant.token;
    const pkg = await request(`${path}/webview-package/${hash}`, node, signal, { grant: token });
    if (pkg.hash !== hash || grant.binding.contentRevision !== hash) return fail();
    port.postMessage({
      type: 'load',
      mode: 'message-renderer',
      renderer: { id: declaration.id, kind: declaration.kind, context },
      webview: webviewSchema.parse(pkg.webview),
    });
    deadline = window.setTimeout(fail, 25_000);
    renew = window.setInterval(() => { void manage('renew').catch(fail); }, 45_000);
  };
  const receive = ({ data }: MessageEvent) => {
    if (signal.aborted || !data) return;
    if (data.type === 'render' && !finished) {
      const result = parseMessageRendererOutput(data.value);
      if (!result) return fail();
      finished = true;
      options.result(result);
      dispose();
      return;
    }
    if (!loaded && data.type === 'ready') {
      loaded = true;
      window.clearTimeout(deadline);
      deadline = window.setTimeout(fail, 10_000);
      options.ready?.();
      return;
    }
  };
  port.onmessage = receive;
  window.addEventListener('pagehide', dispose, { signal });
  target.postMessage({ challenge }, '*', [port2]);
  void start().catch(fail);
  return { dispose };
};
