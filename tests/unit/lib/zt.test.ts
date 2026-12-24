import { describe, expect, it } from 'vitest';
import { z } from 'zod';

describe('zod optional key presence', () => {
  it('shows whether absent optional keys appear in output', () => {
    const s = z.strictObject({ a: z.string().optional(), b: z.string().nullable().optional() });
    const out = s.parse({});
    expect(Object.keys(out)).toEqual([]);
    const out2 = s.parse({ a: undefined });
    expect(Object.keys(out2)).toEqual(['a']);
  });
});
