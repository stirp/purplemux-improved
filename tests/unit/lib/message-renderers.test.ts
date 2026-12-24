import { afterEach, expect, it } from 'vitest';
import {
  getMessageRenderer,
  getToolResultRendererKinds,
  MESSAGE_RENDERER_PAYLOAD_LIMIT,
  parseMessageRendererOutput,
  registerMessageRenderer,
  registerOfficialMessageRenderer,
} from '@/lib/message-renderers';
import type { IMessageRendererContext } from '@/lib/message-renderers';

const result = {
  id: 'result',
  type: 'tool-result' as const,
  timestamp: 1,
  toolUseId: 'tool',
  isError: false,
  summary: 'done',
};

const context = (kind: IMessageRendererContext['kind'], output?: string): IMessageRendererContext => ({
  kind,
  result: { ...result, output },
  presentation: output ? { blocks: [{ kind: 'raw', text: output }], isError: false } : null,
});

const disposers: (() => boolean)[] = [];
afterEach(() => {
  while (disposers.length) disposers.pop()!();
});

it('registers one renderer per kind and revokes it idempotently', () => {
  const render = () => 'custom';
  const dispose = registerMessageRenderer('tool-result', 'test.owner', render);
  disposers.push(dispose);

  expect(getMessageRenderer('tool-result', context('tool-result'))).toBe(render);
  expect(() => registerMessageRenderer('tool-result', 'other.owner', render)).toThrow('MESSAGE_RENDERER_CONFLICT');
  expect(registerMessageRenderer('tool-result', 'test.owner', render)()).toBe(false);
  expect(dispose()).toBe(true);
  expect(dispose()).toBe(false);
  expect(getMessageRenderer('tool-result', context('tool-result'))).toBeUndefined();
});

it('keeps the official renderer as a fallback without occupying the extension slot', () => {
  const official = () => 'official';
  const custom = () => 'custom';
  registerOfficialMessageRenderer('tool-result', official);
  expect(getMessageRenderer('tool-result', context('tool-result'))).toBe(official);
  const dispose = registerMessageRenderer('tool-result', 'test.owner', custom);
  disposers.push(dispose);
  expect(getMessageRenderer('tool-result', context('tool-result'))).toBe(custom);
});

it('does not expose an oversized payload to a custom renderer', () => {
  const render = () => 'custom';
  const dispose = registerMessageRenderer('tool-result', 'test.owner', render);
  disposers.push(dispose);
  const oversized = context('tool-result', 'x'.repeat(MESSAGE_RENDERER_PAYLOAD_LIMIT));

  expect(getMessageRenderer('tool-result', oversized)).toBeUndefined();
});

it('prioritizes command results while retaining the generic fallback kind', () => {
  expect(getToolResultRendererKinds({
    blocks: [{ kind: 'command', output: 'ok' }],
    isError: false,
  })).toEqual(['tool-result.command', 'tool-result']);
  expect(getToolResultRendererKinds(null)).toEqual(['tool-result']);
});

it('accepts bounded structured output and rejects arbitrary markup or oversized blocks', () => {
  expect(parseMessageRendererOutput({ type: 'markdown', value: '**ok**' })).toEqual({ type: 'markdown', value: '**ok**' });
  expect(parseMessageRendererOutput({
    type: 'blocks',
    blocks: [{ type: 'text', value: 'one' }, { type: 'markdown', value: '# two' }],
  })).toEqual({
    type: 'blocks',
    blocks: [{ type: 'text', value: 'one' }, { type: 'markdown', value: '# two' }],
  });
  expect(parseMessageRendererOutput({ type: 'html', value: '<b>bad</b>' })).toBeUndefined();
  expect(parseMessageRendererOutput({ type: 'text', value: 'x'.repeat(64 * 1024 + 1) })).toBeUndefined();
});
