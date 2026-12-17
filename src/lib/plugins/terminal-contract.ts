import { z } from 'zod';
import type { TExtensions } from '@/lib/plugins/extensions';

export const closeAction = z.enum(['ask', 'background', 'terminate']);
export type TCloseAction = z.infer<typeof closeAction>;
export const terminalDeclaration = z.strictObject({
  kind: z.literal('terminal'), binding: z.enum(['required', 'optional']),
  acquire: z.array(z.enum(['create', 'attach'])).min(1).max(2).refine((v) => new Set(v).size === v.length),
  background: z.boolean(), defaultCloseAction: closeAction,
}).refine((v) => v.background || v.defaultCloseAction !== 'background');
export const closePolicies = z.record(z.string(), z.record(z.string(), closeAction));
export const policy = (state: TExtensions, id: string, view: string, workspaceId: string) => {
  const rules = state.plugins[id]?.closePolicies?.[view];
  return rules?.[workspaceId] ?? rules?.['*'] ?? 'ask';
};
export interface ITerminalBinding {
  pluginId: string;
  viewId: string;
  owner: boolean;
  bindingId: string;
}
export interface ITerminalResource {
  id: string;
  workspaceId: string;
  name: string;
  pluginId: string;
  viewId: string;
  status: 'running' | 'exited' | 'unknown';
  bindings: ITerminalBinding[];
  retained: boolean;
  activity?: number;
}
export interface ITerminalSnapshot {
  revision: number;
  extensionRevision: number;
  resources: ITerminalResource[];
}
export const viewBinding = (resource: ITerminalResource, pluginId: string, viewId: string) =>
  resource.bindings.find((v) => v.pluginId === pluginId && v.viewId === viewId);
export const canTerminate = (resource: ITerminalResource, pluginId: string, viewId: string) =>
  !resource.retained && resource.bindings.length === 1 && !!viewBinding(resource, pluginId, viewId)?.owner;
const resourceId = z.uuid();
const target = { pluginId: z.string().max(100), viewId: z.string().max(48) };
export const terminalAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), ...target, requestId: z.string().regex(/^[a-zA-Z0-9_-]{16,64}$/) }),
  z.strictObject({ action: z.enum(['attach', 'reopen']), ...target, resourceId }),
  z.strictObject({ action: z.literal('close'), ...target, resourceId, choice: z.enum(['background', 'terminate', 'detach']), confirmed: z.boolean() }),
  z.strictObject({ action: z.literal('terminate'), resourceId, confirmed: z.literal(true) }),
  z.strictObject({ action: z.literal('forget'), resourceId }),
]);
export type TTerminalAction = z.infer<typeof terminalAction>;
