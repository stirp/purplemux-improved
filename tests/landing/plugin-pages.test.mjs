import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import extensionPackage from '@/lib/plugins/extension-package';
import registry from '@/lib/plugins/update-registry';
import { buildRegistry, signPackage } from '../../scripts/plugin-registry.mjs';
import site from '../../landing-src/_data/site.js';
import i18n from '../../landing-src/_data/i18n.js';

const base = new URL('https://stirp.github.io/purplemux-improved/');
const page = (name) => new JSDOM(readFileSync(`_site/${name}index.html`, 'utf8'), {
  url: new URL(name, base).href,
}).window.document;
const project = page('project/');
const guide = page('plugins/');

test('the marketplace distinguishes the website build, host requirement and plugin API', () => {
  const { version, pluginApiVersion } = JSON.parse(readFileSync('package.json', 'utf8'));
  const catalog = project.getElementById('examples');
  assert.ok(catalog.textContent.includes(`purplemux-improved ${version}`));
  assert.ok(catalog.textContent.includes(`插件 API ${pluginApiVersion}`));
  const requirements = [...catalog.querySelectorAll('.example .requirements')];
  assert.ok(requirements.length >= 6);
  assert.ok(requirements.some((item) => item.textContent.includes('未声明')));
  assert.ok(requirements.some((item) => item.textContent.includes('>=0.5.26')));
  for (const item of requirements) {
    const url = item.closest('article').querySelector('[download]').href;
    const archive = JSON.parse(readFileSync(`_site/downloads/${url.split('/').at(-1)}`, 'utf8'));
    const { engines } = JSON.parse(archive.files.find((file) => file.path === 'plugin.json').content);
    assert.ok(item.textContent.includes(`插件 API ${engines.pluginApi}`));
    assert.ok(item.textContent.includes(engines.purplemux ?? '未声明'));
  }
});

test('the plugin catalog combines runtime changes with title and ID searches', () => {
  const { window } = new JSDOM(project.querySelector('#examples').outerHTML, { runScripts: 'outside-only' });
  const { document } = window;
  window.eval(document.querySelector('script').textContent);
  const search = document.querySelector('input');
  const runtime = document.querySelector('select');
  const visible = () => [...document.querySelectorAll('.example:not([hidden])')];
  const total = visible().length;
  runtime.value = 'server';
  runtime.dispatchEvent(new window.Event('change'));
  assert.ok(visible().length > 0 && visible().length < total);
  assert.ok(visible().every((card) => card.dataset.runtime === 'server'));
  search.value = 'TEAM.workspace-overview';
  search.dispatchEvent(new window.Event('input'));
  assert.deepEqual(visible().map((card) => card.id), ['team.workspace-overview']);
  runtime.value = 'web';
  runtime.dispatchEvent(new window.Event('change'));
  assert.equal(visible().length, 0);
  assert.equal(document.querySelector('[role="status"]').textContent, `显示 0 / ${total}`);
  window.close();
});

test('official releases verify against the published downloads and independent update guide', (context) => {
  assert.ok(guide.getElementById('updates'));
  const { privateKey } = generateKeyPairSync('ed25519');
  const output = mkdtempSync(join(tmpdir(), 'pmux-registry-'));
  context.after(() => rmSync(output, { recursive: true, force: true }));
  const generated = buildRegistry('_site/downloads', output, privateKey);
  const published = existsSync('_site/registry/index.json') ? JSON.parse(readFileSync('_site/registry/index.json', 'utf8')) : [];
  const downloads = readdirSync('_site/downloads').filter((filename) => filename !== 'plugin-template.pmux');
  const catalog = published.length ? published : generated;
  const directory = published.length ? '_site/registry' : output;
  assert.equal(generated.length, downloads.length);
  assert.equal(catalog.length, downloads.length);
  assert.ok(!existsSync(`${output}/your-company.example-plugin`));
  assert.ok(!existsSync('_site/registry/your-company.example-plugin'));
  for (const filename of downloads) {
    const bytes = readFileSync(`_site/downloads/${filename}`);
    const url = `https://blog.shrp.me/purplemux-improved/downloads/${filename}`;
    const sample = signPackage(bytes, url, privateKey);
    const entry = catalog.find((row) => row.pluginId === sample.pluginId);
    assert.ok(entry, filename);
    assert.deepEqual(JSON.parse(readFileSync(`${directory}/${sample.pluginId}/releases.json`, 'utf8')), entry);
    const signed = registry.verifyIndex(entry, sample.pluginId, { provider: 'official', publicKey: entry.publicKey });
    assert.deepEqual(signed.releases, sample.releases);
  }
});

test('localized home pages and manuals link to the plugin guide and examples', () => {
  const guideUrl = new URL('plugins/', base).href;
  const examplesUrl = new URL('project/#examples', base).href;
  assert.equal(project.querySelector('header a[href$="/plugins/"]').href, guideUrl);
  assert.ok(project.getElementById('examples'));
  for (const { code, path } of site.locales) {
    const prefix = path.slice(1);
    const home = page(prefix);
    const { pluginGuide, pluginExamples } = i18n[code];
    assert.ok(pluginGuide && pluginExamples, code);
    assert.equal(home.querySelector('.foot-links a[hreflang="zh-CN"]').href, guideUrl);
    for (const nav of [
      home.querySelector('.plugin-nav'),
      page(`${prefix}docs/`).querySelector('.doc-sidebar-inner'),
      page(`${prefix}docs/quickstart/`).querySelector('.doc-sidebar-inner'),
    ]) {
      const [guideLink, examplesLink] = nav.querySelectorAll('a[hreflang="zh-CN"]');
      assert.equal(guideLink.href, guideUrl, code);
      assert.ok(guideLink.textContent.includes(pluginGuide), code);
      assert.equal(Boolean(guideLink.querySelector('[lang="zh-CN"]')), code !== 'zh-CN', code);
      assert.equal(examplesLink.href, examplesUrl, code);
      assert.ok(examplesLink.textContent.includes(pluginExamples), code);
    }
  }
});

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

test('the counter manifest accepts the help view, reset action and settings together', () => {
  const fragments = Array.from(guide.querySelectorAll('article code.language-json'), (block) => JSON.parse(block.textContent));
  const counter = fragments.find((part) => part.id === 'studio.counter');
  const help = fragments.find((part) => part.id === 'help');
  const actions = fragments.find((part) => part.commands);
  const config = fragments.find((part) => part.settings);
  counter.activation.push('onView:help', 'onCommand:reset');
  counter.contributes.views.push(help);
  Object.assign(counter.contributes, actions, config, { slots: [...actions.slots, ...config.slots] });
  const script = guide.querySelector('article code.language-js').textContent;
  const files = [
    { path: 'plugin.json', content: JSON.stringify(counter) },
    { path: 'dist/webview.json', content: JSON.stringify({ formatVersion: 1, script, styles: '' }) },
  ];
  const { release } = extensionPackage.inspectPackage(JSON.stringify({ formatVersion: 1, files }), 'counter.pmux');
  assert.deepEqual(release.settings, { step: 1 });
  const sections = release.manifest.contributes.slots.filter((slot) => slot.slot === 'settings.sections');
  assert.ok(sections.some((section) => section.schemaRef?.includes('step')));
  assert.ok(sections.some((section) => section.viewId === 'main'));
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
