import type { TPanelType } from '@/types/terminal';
import { PluginRegistry, type PluginScope } from '@/lib/plugins/scope';

export const panels = {
  terminal: { id: 'builtin.terminal', binding: 'required' },
  'claude-code': { id: 'builtin.claude-code', binding: 'required' },
  'codex-cli': { id: 'builtin.codex-cli', binding: 'required' },
  'agent-sessions': { id: 'builtin.agent-sessions', binding: 'required' },
  'web-browser': { id: 'builtin.web-browser', binding: 'none' },
  diff: { id: 'builtin.diff', binding: 'required' },
  extension: { id: 'builtin.extension', binding: 'none' },
} as const satisfies Record<TPanelType, { id: string; binding: 'required' | 'none' }>;

export const resolvePanel = (type: string = 'terminal') =>
  typeof type === 'string' && Object.hasOwn(panels, type) ? panels[type as TPanelType] : undefined;

export const usesTerminal = (type?: string) => resolvePanel(type)?.binding === 'required';

export const canSwitchMode = (type: TPanelType = 'terminal') =>
  type === 'terminal' || type === 'claude-code' || type === 'codex-cli';

export class PanelRegistry<T extends { type: TPanelType; View: unknown }> {
  private readonly views = new PluginRegistry<T>();

  register = (scope: PluginScope, view: T) => {
    const declaration = resolvePanel(view.type);
    if (!declaration) throw new Error(`Undeclared panel: ${view.type}`);
    return this.views.register(scope, declaration.id, view);
  };

  resolve = (type: TPanelType = 'terminal') => {
    const declaration = resolvePanel(type);
    return declaration && this.views.get(declaration.id);
  };
}
