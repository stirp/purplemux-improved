import { readFileSync, writeFileSync } from 'node:fs';
const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const webview = { formatVersion: 1, script: read('view.js'), styles: ':root { color-scheme: light dark; font: 14px/1.6 system-ui; } button { padding: 8px 14px; } p { overflow-wrap: anywhere; }' };
const files = [
  { path: 'plugin.json', content: read('plugin.json') },
  { path: 'dist/server.mjs', content: read('server.mjs') },
  { path: 'dist/webview.json', content: JSON.stringify(webview) },
];
writeFileSync(new URL('plugin-jobs.pmux', import.meta.url), JSON.stringify({ formatVersion: 1, files }, null, 2) + '\n');
