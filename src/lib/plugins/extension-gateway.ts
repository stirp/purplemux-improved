import type { NextApiRequest, NextApiResponse } from 'next';
import { z } from 'zod';
import { verifyRequestAuth } from '@/lib/request-auth';
import { verifyCliToken } from '@/lib/cli-token';
import { isProcessActionRequestAllowed } from '@/lib/process-action-request';
import { withExtensions } from '@/lib/workspace-store';
import { collectAllTabs, readLayoutFile, resolveLayoutFile } from '@/lib/layout-store';
import { usesTerminal } from '@/lib/plugins/panels';
import { verifyTarget } from '@/lib/plugins/extension-target';
import { extensionTabId } from '@/lib/plugins/terminal-contract';
import { resourceForView, withTerminalLock } from '@/lib/plugins/terminal-resources';
import { extensionRuntime } from '@/lib/plugins/extension-runtime';
import { extensionId, hashSchema, instanceSchema } from '@/lib/plugins/extensions';
import { resolveHostChain } from '@/lib/plugins/plugin-host';
import { readPackage } from '@/lib/plugins/extension-package';
import { RpcError, rpcError } from '@/lib/plugins/rpc';

export const api = (methods: string[], run: (req: NextApiRequest, res: NextApiResponse) => Promise<unknown>) =>
  async (req: NextApiRequest, res: NextApiResponse) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      if (!await verifyRequestAuth(req)) throw new RpcError('UNAUTHORIZED');
      if (!methods.includes(req.method ?? '')) throw new RpcError('METHOD_NOT_ALLOWED');
      if (req.method !== 'GET') {
        assertOrigin(req);
        if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new RpcError('INVALID_INPUT');
      }
      const result = await run(req, res);
      if (!res.destroyed) res.json(result);
    } catch (err) {
      if (res.destroyed) return;
      const { code, status, message, retryable } = rpcError(err instanceof z.ZodError ? 'INVALID_INPUT' : err);
      res.status(status).json({ ok: false, error: { code, message, retryable } });
    }
  };

export const assertOrigin = (req: NextApiRequest) => {
  const site = req.headers['sec-fetch-site'];
  if ((site && site !== 'same-origin') || (!verifyCliToken(req) && !isProcessActionRequestAllowed(req.headers))) {
    throw new RpcError('PERMISSION_DENIED');
  }
};
export const grantToken = (req: NextApiRequest) => {
  const token = req.headers['x-pmux-plugin-grant'];
  if (typeof token !== 'string') throw new RpcError('PERMISSION_DENIED');
  return token;
};
const openSchema = z.strictObject({
  tabId: extensionTabId.optional(), detached: z.boolean().optional(),
  id: extensionId, workspaceId: z.string().min(1).max(128), viewId: z.string(), hash: hashSchema,
  bindingId: z.uuid().optional(), platform: z.enum(['web', 'electron']), expectedRevision: z.int(),
});
export const openView = async (input: unknown) => {
  const { id, workspaceId, viewId, platform, hash, expectedRevision, bindingId, tabId, detached } = openSchema.parse(input);
  const chain = await withExtensions((state, workspaces) => {
    if (!workspaces.some((ws) => ws.id === workspaceId)) throw new RpcError('NOT_FOUND');
    if (state.revision !== expectedRevision) throw new RpcError('STALE_REVISION');
    const items = resolveHostChain(extensionRuntime.snapshot(state), id, workspaceId, platform);
    extensionRuntime.admit(id, workspaceId);
    const { release } = state.plugins[id];
    if (release.hash !== hash || !release.manifest.contributes.views.some((v) => v.id === viewId)) throw new RpcError('NOT_FOUND');
    return items;
  });
  const view = chain.get(id)!.release.manifest.contributes.views.find((v) => v.id === viewId)!;
  if (detached && !view.placements.includes('window.detached')) throw new RpcError('PERMISSION_DENIED');
  const declaration = view.resource;
  const verifyBinding = async () => {
    await verifyTarget(workspaceId, id, view, tabId);
    if (declaration.kind === 'none') {
      if (bindingId) throw new RpcError('PERMISSION_DENIED');
      return;
    }
    const actual = await resourceForView(workspaceId, id, viewId, tabId);
    if ((declaration.binding === 'required' && !actual) || actual?.bindingId !== bindingId) throw new RpcError('PERMISSION_DENIED');
  };
  await withTerminalLock(verifyBinding);
  for (const [key, { release }] of chain) {
    const { server } = await readPackage(release);
    // Register the scope while holding the revision lock, then wait for user code outside it.
    const { activation } = await withExtensions((state) => {
      if (state.revision !== expectedRevision) throw new RpcError('STALE_REVISION');
      resolveHostChain(state, id, workspaceId, platform);
      return { activation: extensionRuntime.activate(state, release, workspaceId, platform, server) };
    });
    const active = await activation;
    if (key === id) return withTerminalLock(async () => {
      await verifyBinding();
      return extensionRuntime.grant(id, workspaceId, hash, active, viewId, bindingId, tabId);
    });
  }
  throw new RpcError('NOT_FOUND');
};

export const retrySchema = openSchema.omit({ viewId: true, hash: true, bindingId: true, tabId: true, detached: true }).extend({ action: z.literal('activate') });
export const retryActivation = async ({ id, workspaceId, platform, expectedRevision }: z.infer<typeof retrySchema>) => {
  const chain = await withExtensions((state, workspaces) => {
    if (state.revision !== expectedRevision) throw new RpcError('STALE_REVISION');
    if (!workspaces.some((ws) => ws.id === workspaceId)) throw new RpcError('NOT_FOUND');
    const items = resolveHostChain(state, id, workspaceId, platform);
    if (!extensionRuntime.snapshot(state).failures.some((f) => f.workspaceId === workspaceId && items.has(f.id))) {
      throw new RpcError('CONFLICT');
    }
    return items;
  });
  for (const { release } of chain.values()) {
    const { server } = await readPackage(release);
    const { activation } = await withExtensions((state) => {
      if (state.revision !== expectedRevision) throw new RpcError('STALE_REVISION');
      return { activation: extensionRuntime.activate(state, release, workspaceId, platform, server, true) };
    });
    await activation;
  }
  return { ok: true };
};

const callSchema = instanceSchema.extend({ requestId: z.string().min(1).max(100), payload: z.json() });
export const callExtension = async (req: NextApiRequest, id: string, method: string, signal: AbortSignal) => {
  assertOrigin(req);
  const request = callSchema.safeParse(req.body);
  if (!request.success) throw new RpcError('INVALID_INPUT');
  const token = grantToken(req);
  const { workspaceId } = extensionRuntime.verify(id, token, request.data);
  const summary = await withExtensions((state, workspaces) => {
    resolveHostChain(state, id, workspaceId);
    const ws = workspaces.find((row) => row.id === workspaceId);
    if (!ws) throw new RpcError('NOT_FOUND');
    return state.plugins[id].release.manifest.permissions.includes('workspace.read') ? { name: ws.name, sessionCount: 0 } : undefined;
  });
  if (summary) {
    const layout = await readLayoutFile(resolveLayoutFile(workspaceId));
    if (layout) summary.sessionCount = new Set(collectAllTabs(layout.root).filter((t) => usesTerminal(t.panelType)).map((t) => t.sessionName)).size;
  }
  return extensionRuntime.call(id, token, method, request.data, signal, summary);
};
