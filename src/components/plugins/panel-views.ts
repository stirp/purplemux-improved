import AgentSessionsPanel from '@/components/features/workspace/agent-sessions-panel';
import WebBrowserPanel from '@/components/features/workspace/web-browser-panel';
import DiffPanel from '@/components/features/workspace/diff-panel';
import TerminalContainer from '@/components/features/workspace/terminal-container';
import { ExtensionTab } from '@/components/plugins/extension-views';
import { PanelRegistry } from '@/lib/plugins/panels';
import { PluginScope } from '@/lib/plugins/scope';
import type { TPanelType } from '@/types/terminal';

const sharedViews = {
  extension: { type: 'extension', View: ExtensionTab },
  terminal: { type: 'terminal', View: TerminalContainer },
  'web-browser': { type: 'web-browser', View: WebBrowserPanel },
  'agent-sessions': { type: 'agent-sessions', View: AgentSessionsPanel },
  diff: { type: 'diff', View: DiffPanel },
} as const;

export const GitView = sharedViews.diff.View;

export const createPanelViews = <Claude, Codex>(claude: Claude, codex: Codex) => {
  const views = {
    ...sharedViews,
    'claude-code': { type: 'claude-code', View: claude },
    'codex-cli': { type: 'codex-cli', View: codex },
  } satisfies { [K in TPanelType]: { type: K; View: unknown } };
  const scope = new PluginScope();
  const registry = new PanelRegistry<typeof views[TPanelType]>();
  for (const view of Object.values(views)) registry.register(scope, view);
  return { Terminal: views.terminal.View, resolve: registry.resolve, dispose: scope.dispose };
};
