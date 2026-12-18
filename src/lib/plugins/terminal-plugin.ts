import { resolveBoundSession } from '@/lib/plugins/bound-session';
import { metadata, RpcError } from '@/lib/plugins/rpc';
import { bindRpc, type TRpcPlugin } from '@/lib/plugins/rpc-server';
import { getLastCommand, getSessionCwd } from '@/lib/tmux';

export const terminalPlugin: TRpcPlugin = {
  manifest: { id: metadata.pluginId, apiVersion: 1, methods: [metadata.method] },
  activateWorkspace: ({ register }) => {
    register(metadata.method, bindRpc(metadata, async ({ tabId }, { workspaceId, signal }) => {
      const session = await resolveBoundSession(workspaceId, tabId, signal);
      const [cwd, lastCommand] = await Promise.all([getSessionCwd(session), getLastCommand(session)]);
      if (!cwd) throw new RpcError('UNAVAILABLE');
      return { cwd, lastCommand };
    }));
  },
};
