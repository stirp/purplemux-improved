import { readGitChanges } from '@/lib/git-changes';
import { resolveBoundSession } from '@/lib/plugins/bound-session';
import { changes, RpcError } from '@/lib/plugins/rpc';
import { bindRpc, type TRpcPlugin } from '@/lib/plugins/rpc-server';
import { getSessionCwd } from '@/lib/tmux';

export const diffPlugin: TRpcPlugin = {
  manifest: { id: changes.pluginId, apiVersion: 1, methods: [changes.method] },
  activateWorkspace: ({ register }) => {
    register(changes.method, bindRpc(changes, async ({ tabId, fetch }, { workspaceId, signal }) => {
      const session = await resolveBoundSession(workspaceId, tabId, signal);
      const cwd = await getSessionCwd(session);
      if (!cwd) throw new RpcError('UNAVAILABLE');
      signal.throwIfAborted();
      return readGitChanges(cwd, fetch, signal);
    }));
  },
};
