import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import extensionPackage from '@/lib/plugins/extension-package';

const base = new URL('https://stirp.github.io/purplemux-improved/');
const page = (name) => new JSDOM(readFileSync(`_site/${name}index.html`, 'utf8'), {
  url: new URL(name, base).href,
}).window.document;
const project = page('project/');
const guide = page('plugins/');

test('the guide contains the counter tutorial and its navigation targets', () => {
  const manifest = guide.querySelector('article code.language-json');
  assert.equal(JSON.parse(manifest.textContent).id, 'studio.counter');
  assert.match(guide.querySelector('article').textContent, /rpc\.register/);
  for (const document of [project, guide]) {
    for (const link of document.querySelectorAll('a[href], link[href]')) {
      const target = new URL(link.href);
      if (target.origin !== base.origin) continue;
      assert.ok(link.href.startsWith(base.href), link.href);
      const path = target.pathname.slice(base.pathname.length);
      assert.ok(existsSync(`_site/${path}${target.pathname.endsWith('/') ? 'index.html' : ''}`), link.href);
      if (target.hash) assert.ok(page(path).getElementById(target.hash.slice(1)), link.href);
    }
  }
});

test('gallery downloads match the examples, displayed permissions and SHA-256', async () => {
  const downloads = [...project.querySelectorAll('a[download]')];
  assert.ok(downloads.length >= 6);
  assert.deepEqual(readdirSync('_site/downloads').sort(), downloads.map((link) => link.href.split('/').at(-1)).sort());
  for (const link of downloads) {
    const card = link.closest('article');
    const directory = card.querySelector('a:not([download])').href.split('/').at(-1);
    const source = `examples/${directory}`;
    const filename = link.href.split('/').at(-1);
    const bytes = readFileSync(`_site/downloads/${filename}`);
    assert.deepEqual(bytes, readFileSync(`${source}/${filename}`));
    const text = bytes.toString('utf8');
    const { release, server, webview } = extensionPackage.inspectPackage(text, filename);
    await extensionPackage.checkBackend(server);
    const manifest = JSON.parse(text).files.find((file) => file.path === 'plugin.json');
    assert.equal(manifest.content, readFileSync(`${source}/plugin.json`, 'utf8'));
    assert.equal(webview.script, readFileSync(`${source}/view.js`, 'utf8'));
    if (server) assert.equal(server, readFileSync(`${source}/server.mjs`, 'utf8'));
    if (existsSync(`${source}/view.css`)) assert.equal(webview.styles, readFileSync(`${source}/view.css`, 'utf8'));
    assert.equal(card.querySelector('.hash').textContent, release.hash);
    assert.equal(card.querySelector('summary').textContent.includes('含 Node 后端'), Boolean(server));
    for (const permission of release.manifest.permissions) {
      assert.ok(card.querySelector('details').textContent.includes(permission), permission);
    }
  }
});
