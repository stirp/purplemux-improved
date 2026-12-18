import type { NextApiRequest, NextApiResponse } from 'next';
import { randomBytes } from 'node:crypto';

// This document contains no package data. Only its direct, same-URL-origin parent can transfer a port.
const bootstrap = String.raw`
(() => {
  if (parent === window) return;
  const nonce = document.currentScript.nonce;
  const connect = event => {
    if (event.source !== parent || event.origin !== location.origin || !event.ports[0] || !event.data?.challenge) return;
    removeEventListener('message', connect);
    const port = event.ports[0], commands = new Map(), pending = new Map();
    let loaded = false, instance;
    const post = data => port.postMessage(data);
    const fail = () => post({ type: 'failed' });
    addEventListener('error', fail);
    addEventListener('unhandledrejection', fail);
    port.onmessage = async ({ data }) => {
      if (data.type === 'result') {
        const call = pending.get(data.requestId);
        if (!call) return;
        pending.delete(data.requestId);
        call.cleanup();
        if (data.error) call.reject(Error(data.error));
        else call.resolve(data.value);
      }
      if (data.type === 'command' && instance && data.instanceId === instance.instanceId) {
        try {
          const handler = commands.get(data.id);
          if (!handler) throw Error();
          await handler();
          post({ type: 'complete', invocationId: data.invocationId });
        } catch { fail(); }
      }
      if (loaded || data.type !== 'load') return;
      loaded = true;
      instance = data.binding;
      const { script, styles, formatVersion } = data.webview;
      if (formatVersion !== 1 || typeof script !== 'string' || typeof styles !== 'string' ||
        new Blob([script, styles]).size > 8388608) return fail();
      const terminal = (method, payload) => new Promise((resolve, reject) => {
        const requestId = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
        post({ type: 'terminal', method, payload, requestId });
        pending.set(requestId, { resolve, reject, cleanup() {} });
      });
      window.pmux = Object.freeze({
        terminal: data.bound ? Object.freeze({
          read: () => terminal('read'), send: input => terminal('send', input),
          requestClose: () => terminal('requestClose'), requestTerminate: () => terminal('requestTerminate'),
        }) : undefined,
        viewId: data.viewId, tabId: data.tabId,
        setDirty: value => post({ type: 'dirty', value: !!value }),
        settings: { get: () => ({ ...data.settings }) },
        commands: { register(id, handler) {
          if (!data.commands.includes(id) || commands.has(id) || typeof handler !== 'function') throw Error();
          commands.set(id, handler);
          return () => commands.delete(id);
        } },
        rpc: { call(method, payload, options = {}) {
          return new Promise((resolve, reject) => {
            const signal = options.signal;
            signal?.throwIfAborted();
            const requestId = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
            const cancel = () => {
              pending.delete(requestId);
              post({ type: 'cancel', requestId });
              reject(Error('CANCELLED'));
            };
            post({ type: 'rpc', requestId, method, payload });
            pending.set(requestId, { resolve, reject, cleanup: () => signal?.removeEventListener('abort', cancel) });
            signal?.addEventListener('abort', cancel, { once: true });
          });
        } }
      });
      for (const [tag, text] of [['style', styles], ['script', script]]) {
        const element = document.createElement(tag);
        element.nonce = nonce;
        element.textContent = text;
        document.head.append(element);
      }
      if (!data.commands.every(id => commands.has(id))) return fail();
      post({ type: 'ready' });
    };
    post({ type: 'challenge', challenge: event.data.challenge });
  };
  addEventListener('message', connect);
})();`;

const handler = (req: NextApiRequest, res: NextApiResponse) => {
  if (req.method !== 'GET') return res.status(405).end();
  const nonce = randomBytes(24).toString('base64');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', [
    `sandbox allow-scripts; default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`,
    "script-src 'unsafe-inline'; style-src 'unsafe-inline'",
  ].join(', '));
  res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><main id="root"></main><script nonce="${nonce}">${bootstrap}</script>`);
};
export default handler;
