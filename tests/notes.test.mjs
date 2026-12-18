// 読みもの（content/notes → notes/）のテスト
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadNotes, renderMarkdown, renderNotesIndex, renderNote, homeNotes, photoList, readMinutes } from '../tools/notes.mjs';
import { head, header, footer } from '../tools/build.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const parts = { head, header, footer, root: ROOT };

test('いまの4本は、書き間違いなく読める', () => {
  const { notes, errors } = loadNotes(ROOT);
  assert.deepEqual(errors, []);
  assert.deepEqual(notes.map((n) => n.slug), ['plywood-types', 'board-sizes', 'two-by-four', 'solid-wood']);
  for (const n of notes) {
    const m = readMinutes(n.body);
    assert.ok(m >= 3 && m <= 8, `${n.slug} の長さ（約${m}分）`);
  }
});

test('本文：見出し・図・表・囲み・リンクになり、写真の予定はページに出ない', () => {
  const md = [
    '## 見出し', '本文 **太字** と [ツール](/tool.html) と [外](https://example.com)。',
    '', '![断面図](/assets/img/notes/twobyfour-section.svg "キャプション")',
    '', '| | A | B |', '| --- | --- | --- |', '| 行 | 1 | 2 |',
    '', '> **ポイント**', '>', '> 1. ひとつめ', '> 2. ふたつめ',
    '', '{{写真: 木口のアップ}}', '', '- いち', '- に'
  ].join('\n');
  const { html, toc, photos } = renderMarkdown(md, { base: '../../', root: ROOT, slug: 't' });
  assert.match(html, /<h2 id="s1">見出し<\/h2>/);
  assert.match(html, /<strong>太字<\/strong>/);
  assert.match(html, /<a href="\.\.\/\.\.\/tool\.html">ツール<\/a>/);
  assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener">外<\/a>/);
  assert.match(html, /<figure class="note-figure"><svg [^>]*aria-label="断面図"/, 'SVGはページに埋め込む');
  assert.match(html, /clip-path="url\(#t-1-sec\)"/, '埋め込んだSVGのidは記事ごとに名前をつけ直す');
  assert.match(html, /<th scope="row">行<\/th><td>1<\/td>/);
  assert.match(html, /<aside class="note-point"><p class="note-point__title">ポイント<\/p><ol><li>ひとつめ/);
  assert.doesNotMatch(html, /木口のアップ|\{\{/);
  assert.deepEqual(photos, ['木口のアップ']);
  assert.deepEqual(toc, [{ id: 's1', text: '見出し' }]);
});

test('本文の文字は、そのままでは HTML にならない', () => {
  const { html } = renderMarkdown('<script>alert(1)</script> & "引用"', {});
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;引用&quot;/);
});

test('一覧：カテゴリ・深さ・タグで絞り込める。記事ページ：目次・タグ・関連記事', () => {
  const { notes } = loadNotes(ROOT);
  const index = renderNotesIndex(notes, parts);
  assert.equal((index.match(/<li data-cat=/g) || []).length, 4);
  assert.match(index, /data-f="depth" data-v="マニアック"/);
  assert.match(index, /data-f="tag" data-v="合板"/);
  assert.match(index, /<a href="\.\.\/notes\/" aria-current="page">読みもの<\/a>/);
  const page = renderNote(notes.find((n) => n.slug === 'two-by-four'), notes, parts);
  assert.match(page, /<nav class="note-toc"/);
  assert.match(page, /href="\.\.\/\.\.\/notes\/\?tag=%E8%B3%83%E8%B2%B8OK">#賃貸OK<\/a>/);
  assert.match(page, /あわせて読みたい/);
  assert.match(page, /<link rel="canonical" href="https:\/\/kurashi-craft.com\/notes\/two-by-four\/">/);
});

test('記事ページのリンクと画像は、すべて実在するファイルを指す', () => {
  const { notes } = loadNotes(ROOT);
  for (const n of notes) {
    const html = renderNote(n, notes, parts);
    const here = join(ROOT, 'notes', n.slug);
    for (const [, u] of html.matchAll(/(?:href|src)="([^"#?]+)/g)) {
      if (/^https?:/.test(u)) continue;
      const p = join(here, u);
      assert.ok(existsSync(p.endsWith('/') ? join(p, 'index.html') : p), `${n.slug}：${u}`);
    }
  }
});

test('トップには新しい3本、撮影リストには写真の予定が記事ごとに並ぶ', () => {
  const { notes } = loadNotes(ROOT);
  const home = homeNotes(notes);
  assert.equal((home.match(/class="kc-card kc-card--link note-card"/g) || []).length, 3);
  const top = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.equal((top.match(/<!-- kc:notes -->/g) || []).length, 1);
  const list = photoList(notes, ROOT);
  assert.match(list, /## ラワン、シナ、OSB。合板の選び方/);
  assert.ok((list.match(/^- \[ \] /gm) || []).length >= 10);
});

test('原稿の書き間違いは、ファイル名つきで知らせる', () => {
  const d = mkdtempSync(join(tmpdir(), 'kc-notes-'));
  mkdirSync(join(d, 'content/notes'), { recursive: true });
  mkdirSync(join(d, 'assets/img/notes'), { recursive: true });
  cpSync(join(ROOT, 'assets/img/notes/shaku.svg'), join(d, 'assets/img/notes/shaku.svg'));
  writeFileSync(join(d, 'content/notes/ok-one.md'), '---\ntitle: T\ncategory: 道具\ndepth: はじめて\ndate: 2026-12-01\nsummary: S\n---\n本文\n');
  writeFileSync(join(d, 'content/notes/bad.md'), '---\ntitle: T\ncategory: その他\ndepth: ふつう\ndate: 12/1\nsummary: S\nimage: assets/img/nai.svg\n---\n![x](/assets/img/notes/nai.svg)\n[ok](/notes/ok-one/) [ng](/notes/nai/)\n');
  writeFileSync(join(d, 'content/notes/Bad_Name.md'), '---\ntitle: T\n---\n');
  writeFileSync(join(d, 'content/notes/nohead.md'), 'タイトルなし\n');
  const all = loadNotes(d).errors.join('\n');
  assert.match(all, /content\/notes\/bad\.md：category は/);
  assert.match(all, /bad\.md：depth は/);
  assert.match(all, /bad\.md：date は 2026-12-16 の形/);
  assert.match(all, /bad\.md：画像 assets\/img\/nai\.svg が見つかりません/);
  assert.match(all, /bad\.md：本文の画像 \/assets\/img\/notes\/nai\.svg/);
  assert.match(all, /bad\.md：リンク先 \/notes\/nai\/ が見つかりません/);
  assert.doesNotMatch(all, /\/notes\/ok-one\//);
  assert.match(all, /Bad_Name\.md：ファイル名は/);
  assert.match(all, /nohead\.md：先頭の ---/);
});

test('検索結果用：全ページにアイコン、トップにサイト名、記事に Article の情報', () => {
  const pages = ['index.html', 'tool.html', 'menu.html', 'ads.html', '404.html', 'notes/index.html', 'plans/shelf-3tier/index.html', 'notes/two-by-four/index.html'];
  for (const f of pages) {
    const s = readFileSync(join(ROOT, f), 'utf8');
    assert.match(s, /<link rel="icon" href="[^"]*favicon\.ico" sizes="48x48">/, `${f}：favicon.ico`);
    assert.match(s, /<link rel="apple-touch-icon" href="[^"]*apple-touch-icon\.png">/, `${f}：apple-touch-icon`);
    for (const [, b] of s.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(b);
  }
  for (const f of ['favicon.ico', 'apple-touch-icon.png', 'assets/img/icon-192.png', 'assets/img/icon-512.png', 'site.webmanifest']) assert.ok(existsSync(join(ROOT, f)), f);
  const top = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const site = JSON.parse(top.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'].find((x) => x['@type'] === 'WebSite');
  assert.equal(site.name, '暮らしクラフト');
  assert.equal(site.url, 'https://kurashi-craft.com/');
  assert.match(top, /<meta property="og:site_name" content="暮らしクラフト">/);
  const art = readFileSync(join(ROOT, 'notes/two-by-four/index.html'), 'utf8');
  assert.match(art, /"@type":"Article","headline":"ツーバイ材の「2×4」は、2インチ×4インチじゃない"/);
});
