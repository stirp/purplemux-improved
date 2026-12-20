import { z } from 'zod';
const viewKey = z.string().regex(/^[a-z][a-z0-9.-]{1,99}\/[a-z][a-z0-9-]{0,47}$/);
const rec = z.record(viewKey, z.boolean());
console.log('record parse:', rec.safeParse({ 'acme.plugin/my-slot': true }));
const obj = z.strictObject({ visible: z.record(viewKey, z.boolean()).optional(), order: z.array(viewKey).min(1).optional() });
const parsed = obj.parse({ visible: { 'a.b/c': false } });
console.log('strictObject optional absent key present?', 'order' in parsed, JSON.stringify(parsed));
const parsed2 = obj.parse({ order: ['a.b/c'] });
console.log('visible absent present?', 'visible' in parsed2, JSON.stringify(parsed2));
