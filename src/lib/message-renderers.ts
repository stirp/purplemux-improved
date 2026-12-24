import type { ReactNode } from 'react';
import type { ITimelineToolResult } from '@/types/timeline';
import type { IToolResultPresentation } from '@/lib/tool-result-presentation';

export const MESSAGE_RENDERER_PAYLOAD_LIMIT = 256 * 1024;

export type TMessageRendererKind = 'tool-result' | 'tool-result.command';

export type TMessageRendererOutput =
  | { type: 'text'; value: string }
  | { type: 'markdown'; value: string }
  | { type: 'blocks'; blocks: Array<
    | { type: 'text'; value: string }
    | { type: 'markdown'; value: string }
  > };

export const MESSAGE_RENDERER_TEXT_LIMIT = 64 * 1024;
export const MESSAGE_RENDERER_BLOCK_LIMIT = 32;

export interface IMessageRendererContext {
  readonly kind: TMessageRendererKind;
  readonly result: ITimelineToolResult;
  readonly presentation: IToolResultPresentation | null;
}

export type TMessageRenderer = (context: IMessageRendererContext) => ReactNode;

interface IRegisteredRenderer {
  owner: string;
  render: TMessageRenderer;
}

const renderers = new Map<TMessageRendererKind, IRegisteredRenderer>();
const officialRenderers = new Map<TMessageRendererKind, TMessageRenderer>();
const payloadEncoder = new TextEncoder();
const payloadSizeCache = new WeakMap<ITimelineToolResult, Map<TMessageRendererKind, {
  presentation: IToolResultPresentation | null;
  size: number;
}>>();

const payloadSize = (context: IMessageRendererContext) => {
  const cachedByKind = payloadSizeCache.get(context.result);
  const cached = cachedByKind?.get(context.kind);
  if (cached?.presentation === context.presentation) return cached.size;

  let size: number;
  try {
    size = payloadEncoder.encode(JSON.stringify({
      kind: context.kind,
      result: context.result,
      presentation: context.presentation,
    })).byteLength;
  } catch {
    size = Number.POSITIVE_INFINITY;
  }
  const nextByKind = cachedByKind ?? new Map();
  nextByKind.set(context.kind, { presentation: context.presentation, size });
  if (!cachedByKind) payloadSizeCache.set(context.result, nextByKind);
  return size;
};

export const parseMessageRendererOutput = (value: unknown): TMessageRendererOutput | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const output = value as Record<string, unknown>;
  const isText = (item: unknown): item is { type: 'text' | 'markdown'; value: string } => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const part = item as Record<string, unknown>;
    return (part.type === 'text' || part.type === 'markdown') &&
      typeof part.value === 'string' && part.value.length <= MESSAGE_RENDERER_TEXT_LIMIT;
  };
  if (output.type === 'text' || output.type === 'markdown') {
    return isText(value) ? value : undefined;
  }
  if (output.type !== 'blocks' || !Array.isArray(output.blocks) || output.blocks.length > MESSAGE_RENDERER_BLOCK_LIMIT ||
    !output.blocks.every(isText)) return undefined;
  const parsed = { type: 'blocks' as const, blocks: output.blocks };
  return payloadSize({
    kind: 'tool-result',
    result: { id: 'renderer', type: 'tool-result', timestamp: 0, toolUseId: 'renderer', isError: false, summary: '', output: JSON.stringify(parsed) },
    presentation: null,
  }) > MESSAGE_RENDERER_PAYLOAD_LIMIT ? undefined : parsed;
};

export const registerMessageRenderer = (
  kind: TMessageRendererKind,
  owner: string,
  render: TMessageRenderer,
) => {
  const current = renderers.get(kind);
  if (current) {
    if (current.owner === owner) return () => false;
    throw new Error(`MESSAGE_RENDERER_CONFLICT:${kind}`);
  }
  renderers.set(kind, { owner, render });
  let active = true;
  return () => {
    if (!active) return false;
    active = false;
    const current = renderers.get(kind);
    if (current?.owner !== owner || current.render !== render) return false;
    renderers.delete(kind);
    return true;
  };
};

export const registerOfficialMessageRenderer = (kind: TMessageRendererKind, render: TMessageRenderer) => {
  if (!officialRenderers.has(kind)) officialRenderers.set(kind, render);
};

export const getMessageRenderer = (kind: TMessageRendererKind, context: IMessageRendererContext) => {
  if (payloadSize(context) > MESSAGE_RENDERER_PAYLOAD_LIMIT) return undefined;
  return renderers.get(kind)?.render ?? officialRenderers.get(kind);
};

export const getToolResultRendererKinds = (
  presentation: IToolResultPresentation | null,
): TMessageRendererKind[] => [
  ...(presentation?.blocks.some((block) => block.kind === 'command') ? ['tool-result.command' as const] : []),
  'tool-result',
];
