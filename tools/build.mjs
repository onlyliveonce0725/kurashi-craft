// 暮らしクラフト ページの書き出し
// 作品データ（plans/*.json）から、DIYメニューのページ（menu.html）を書き出す。
// 使い方：リポジトリの一番上で  node tools/build.mjs
//   作品を足したら：plans/<id>.json を作り、plans/index.json に id を1行足してから実行する。
//   データに書き間違いがあれば、どのファイルの何が問題かを表示して止まる（ページは書き換えない）。
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadNotes, renderNotesIndex, renderNote, homeNotes, photoList, jsonLd, breadcrumb } from './notes.mjs';

// 板取りの計算は、ツール（ブラウザ）と同じファイルを使う
const require = createRequire(import.meta.url);
const KCPacker = require('../assets/js/packer.js');
const KCStock = require('../assets/js/stock.js');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STATUSES = ['published', 'soon', 'draft'];
const CATEGORIES = ['収納・棚', 'いす・テーブル', '植物まわり'];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------- データの読み込みと確認 ----------------
export function loadPlans(root = ROOT) {
  const errors = [];
  let ids;
  try {
    ids = JSON.parse(readFileSync(join(root, 'plans/index.json'), 'utf8'));
    if (!Array.isArray(ids)) throw new Error('配列ではありません');
  } catch (e) {
    return { plans: [], errors: [`plans/index.json が読めません（${e.message}）。["shelf-3tier", "stool"] のように id を並べてください。`] };
  }
  const seen = new Set();
  const plans = [];
  ids.forEach((id) => {
    const file = `plans/${id}.json`;
    if (seen.has(id)) { errors.push(`plans/index.json：「${id}」が2回書かれています。`); return; }
    seen.add(id);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) { errors.push(`plans/index.json：「${id}」は id に使えません（英小文字・数字・ハイフンだけ）。`); return; }
    if (!existsSync(join(root, file))) { errors.push(`${file} がありません。`); return; }
    let p;
    try { p = JSON.parse(readFileSync(join(root, file), 'utf8')); }
    catch (e) { errors.push(`${file}：JSON の書き方に誤りがあります（${e.message}）。`); return; }
    const need = (k) => { if (p[k] == null || String(p[k]).trim() === '') errors.push(`${file}：「${k}」が空です。`); };
    ['id', 'title', 'status', 'category', 'material', 'summary', 'image'].forEach(need);
    if (p.id && p.id !== id) errors.push(`${file}：中の id（${p.id}）がファイル名と違います。`);
    if (p.status && !STATUSES.includes(p.status)) errors.push(`${file}：status は ${STATUSES.join(' / ')} のどれかにしてください（今は「${p.status}」）。`);
    if (p.category && !CATEGORIES.includes(p.category)) errors.push(`${file}：category は ${CATEGORIES.join(' / ')} のどれかにしてください（今は「${p.category}」）。`);
    if (p.image && !existsSync(join(root, p.image))) errors.push(`${file}：画像 ${p.image} が見つかりません。`);
    if (p.status === 'published') checkPublished(p, file, root, errors);
    plans.push(p);
  });
  return { plans, errors };
}

// 公開する作品は、作品ページを書き出すのに必要な項目がそろっているかも確かめる
function checkPublished(p, file, root, errors) {
  const need = (k, ok) => { if (!ok) errors.push(`${file}：公開（published）には「${k}」が必要です。`); };
  need('size（w・d・h）', p.size && [p.size.w, p.size.d, p.size.h].every((n) => Number(n) > 0));
  need('stock（preset か section）', p.stock && stockSpec(p.stock) && KCStock.resolve(stockSpec(p.stock)));
  need('parts', Array.isArray(p.parts) && p.parts.length);
  need('materials', Array.isArray(p.materials) && p.materials.length);
  need('steps', Array.isArray(p.steps) && p.steps.length);
  need('drawing', p.drawing);
  if (p.drawing && !existsSync(join(root, p.drawing))) errors.push(`${file}：設計図 ${p.drawing} が見つかりません。`);
  if (Array.isArray(p.parts)) {
    const codes = new Set();
    p.parts.forEach((pt, i) => {
      if (!pt.code || !pt.name) errors.push(`${file}：parts の ${i + 1} 行目に code と name を書いてください。`);
      if (codes.has(pt.code)) errors.push(`${file}：parts の記号「${pt.code}」が重なっています。`);
      codes.add(pt.code);
    });
    const r = packPlan(p);
    if (r && !r.ok) errors.push(`${file}：部材が原板に入りません（${r.errors.join(' ')}）`);
  }
}

// 作品データの stock を、KCStock の指定に直す（合板：preset、角材：section と len）
function stockSpec(s) {
  if (!s) return null;
  if (s.preset) return { preset: s.preset };
  if (s.section) return { section: s.section, len: s.len || '6F' };
  return null;
}

/** 作品の部材表を、ツールと同じ計算で板に並べる */
export function packPlan(p, kerf) {
  const r = KCStock.resolve(stockSpec(p.stock));
  if (!r || !Array.isArray(p.parts)) return null;
  return KCPacker.pack({
    stock: { length: r.length, width: r.width },
    kerf: kerf != null ? kerf : p.kerf != null ? p.kerf : 3,
    allowRotate: !p.keepGrain,
    parts: p.parts.map((x) => ({ code: x.code, name: x.name, length: x.length, width: x.width, qty: x.qty }))
  });
}

// 材料の大まかな分類（絞り込み用）：合板か、ツーバイ材などの角材か
const materialGroup = (m) => (/合板|コンパネ|ボード/.test(m) ? 'sheet' : 'lumber');

// ---------------- 共通の部品 ----------------
export const LOGO = '<svg viewBox="0 0 64 64" width="48" height="48" aria-hidden="true"><path d="M32 30 C 22 30 15 24 12 13 C 24 13 31 19 32 30 Z" fill="#5e6630"/><path d="M32 25 C 41 24 48 18 51 8 C 40 8 33 14 32 25 Z" fill="#5e6630"/><line x1="32" y1="38" x2="32" y2="24" stroke="#2e1a12" stroke-width="3"/><rect x="6" y="38" width="52" height="11" fill="#e2c69a" stroke="#8a5a2b" stroke-width="3"/><g stroke="#3d6a99" stroke-width="3"><line x1="6" y1="57" x2="58" y2="57"/><line x1="6" y1="53" x2="6" y2="61"/><line x1="58" y1="53" x2="58" y2="61"/></g></svg>';
const LOGO_MONO = '<svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true"><g fill="currentColor"><path d="M32 30 C 22 30 15 24 12 13 C 24 13 31 19 32 30 Z"/><path d="M32 25 C 41 24 48 18 51 8 C 40 8 33 14 32 25 Z"/></g><g stroke="currentColor" stroke-width="3" fill="none"><line x1="32" y1="38" x2="32" y2="24"/><rect x="6" y="38" width="52" height="11"/><line x1="6" y1="57" x2="58" y2="57"/><line x1="6" y1="53" x2="6" y2="61"/><line x1="58" y1="53" x2="58" y2="61"/></g></svg>';

/** <head> の共通部分。base はサイトの一番上への相対パス（例：'' や '../../'） */
export function head({ title, description, path, base = '' }) {
  const url = `https://kurashi-craft.com/${path}`;
  return `<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
<link rel="icon" href="${base}favicon.ico" sizes="48x48">
<link rel="icon" href="${base}assets/img/favicon.svg" type="image/svg+xml">
<link rel="icon" href="${base}assets/img/icon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="${base}apple-touch-icon.png">
<link rel="manifest" href="${base}site.webmanifest">
<meta name="theme-color" content="#f3eddf">
<meta property="og:type" content="website">
<meta property="og:site_name" content="暮らしクラフト">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:opsz,wght@6..96,500;6..96,600;6..96,700&family=Shippori+Mincho+B1:wght@600;700;800&family=Zen+Kaku+Gothic+New:wght@400;500;700&family=DM+Mono:wght@400;500&display=swap">
<link rel="stylesheet" href="${base}assets/css/style.css">`;
}

export function header({ active, base = '' }) {
  const cur = (k) => (k === active ? ' aria-current="page"' : '');
  return `<header class="kc-header">
  <div class="kc-container kc-header__inner">
    <a class="kc-logo" href="${base}index.html">
      ${LOGO}
      <span class="kc-logo__name"><span class="kc-logo__ja">暮らしクラフト</span><span class="kc-logo__en">Kurashi Craft</span></span>
    </a>
    <nav class="kc-nav" aria-label="メイン">
      <a href="${base}tool.html"${cur('tool')}>板取りツール</a>
      <a href="${base}menu.html"${cur('menu')}>DIYメニュー</a>
      <a href="${base}notes/"${cur('notes')}>読みもの</a>
      <a href="${base}index.html#about">このサイトについて</a>
    </nav>
    <a class="kc-btn kc-btn--primary kc-btn--sm kc-header__cta" href="${base}tool.html">板取り図をつくる</a>
  </div>
</header>`;
}

export function footer({ base = '' }) {
  return `<footer class="kc-footer">
  <div class="kc-container kc-footer__inner">
    <a class="kc-logo" href="${base}index.html" style="color: var(--on-dark)">
      ${LOGO_MONO}
      <span class="kc-logo__name"><span class="kc-logo__ja">暮らしクラフト</span><span class="kc-small" style="color: var(--on-dark-muted); margin-top: 4px">工房の設計図に、木と植物の温かさを。</span></span>
    </a>
    <nav class="kc-footer__nav" aria-label="フッター"><a href="${base}tool.html">板取りツール</a><a href="${base}menu.html">DIYメニュー</a><a href="${base}notes/">読みもの</a><a href="${base}index.html#about">このサイトについて</a><a href="${base}ads.html">広告について</a></nav>
  </div>
  <div class="kc-container kc-footer__copy">© 2026 Kurashi Craft</div>
</footer>`;
}

// ---------------- DIYメニュー（menu.html） ----------------
function card(p) {
  const tags = `<div class="kc-row" style="gap: 8px"><span class="kc-tag kc-tag--olive">${esc(p.category)}</span><span class="kc-tag kc-tag--wood">${esc(p.material)}</span></div>`;
  const attrs = `data-cat="${esc(p.category)}" data-mat="${materialGroup(p.material)}"`;
  if (p.status === 'published') {
    return `<li ${attrs}><a class="kc-card kc-card--link plan-card" href="plans/${esc(p.id)}/">
      <img class="kc-card__media" src="${esc(p.image)}" alt="${esc(p.imageAlt || p.title)}" width="400" height="280" loading="lazy">
      <div class="kc-card__body">${tags}<h2 class="kc-heading">${esc(p.title)}</h2><p class="kc-small">${esc(p.summary)}</p>
        <p class="plan-card__go">設計図と木取り図を見る →</p></div></a></li>`;
  }
  return `<li ${attrs}><article class="kc-card plan-card">
      <div class="kc-soon"><img class="kc-card__media" src="${esc(p.image)}" alt="${esc(p.imageAlt || p.title)}" width="400" height="280" loading="lazy">
        <div class="kc-soon__band" aria-hidden="true"><b>準備中</b><span class="kc-label">Coming soon</span></div></div>
      <div class="kc-card__body">${tags}<h2 class="kc-heading">${esc(p.title)}<span class="kc-visually-hidden">（準備中）</span></h2><p class="kc-small">${esc(p.summary)}</p>
        <div class="kc-soon-note"><b>公開準備中</b><span class="kc-label kc-muted">設計図 · 木取り図 · 材料</span></div></div></article></li>`;
}

export function renderMenu(plans) {
  const shown = plans.filter((p) => p.status !== 'draft');
  const cats = CATEGORIES.filter((c) => shown.some((p) => p.category === c));
  const chip = (label, attr, pressed) => `<button type="button" class="kc-chip kc-chip--pill" ${attr} aria-pressed="${pressed}">${label}</button>`;
  return `<!DOCTYPE html>
<html lang="ja">
<head>
${head({ title: 'DIY・家具の設計図メニュー | 暮らしクラフト', description: 'シェルフ、スツール、サイドテーブル。組み立ての設計図と、ホームセンターのカットサービスにそのまま渡せる木取り図をセットで用意しています。', path: 'menu.html' })}
${jsonLd({ '@context': 'https://schema.org', ...breadcrumb([['トップ', ''], ['DIYメニュー', 'menu.html']]) })}
<style>
  .menu-intro { display: flex; flex-wrap: wrap; gap: 48px; align-items: flex-end; justify-content: space-between; padding: 40px 0 56px; border-bottom: var(--line-w) solid var(--ink); }
  .menu-intro__text { flex: 1 1 520px; min-width: 0; }
  .menu-intro .kc-lead { margin-top: 24px; max-width: 560px; }
  .menu-includes { flex: 0 1 380px; display: grid; gap: 12px; margin: 0; padding: 0; list-style: none; }
  .menu-includes li { display: flex; gap: 14px; align-items: center; background: var(--paper-raised); border: var(--line-w) solid var(--ink); padding: 14px 18px; box-shadow: var(--shadow-sm); }
  .menu-includes li:nth-child(2) { margin-left: 24px; } .menu-includes li:nth-child(3) { margin-left: 48px; }
  .menu-includes .kc-num { font-size: 34px; -webkit-text-stroke-width: 1.5px; }
  .menu-includes small { display: block; color: var(--ink-muted); font-size: 13px; }
  .menu-filter { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 28px 0 12px; }
  .menu-filter .sep { width: 2px; height: 28px; background: var(--line-strong); margin: 0 8px; }
  .menu-count { margin-bottom: 28px; font-size: 13px; color: var(--ink-muted); }
  .plan-grid { list-style: none; margin: 0; padding: 0 0 104px; display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 40px 36px; }
  .plan-grid li[hidden] { display: none; }
  .plan-card { height: 100%; }
  .plan-card .kc-heading { font-size: 25px; font-weight: 800; }
  .plan-card__go { font-weight: 700; color: var(--burgundy); }
  .menu-empty { padding: 32px; text-align: center; border: var(--line-w) dashed var(--line-strong); margin-bottom: 104px; }
  .shop { display: flex; flex-wrap: wrap; gap: 56px; align-items: center; padding: 72px 56px; margin-bottom: 104px; background: var(--sky); border: var(--line-w) solid var(--ink); box-shadow: var(--shadow-lg); }
  .shop__text { flex: 1 1 400px; min-width: 0; }
  .shop__text .kc-lead { margin-top: 20px; }
  .shop__sheet { flex: 1 1 460px; min-width: 0; background: var(--paper-raised); border: var(--line-w) solid var(--ink); padding: 24px; transform: rotate(-2deg); box-shadow: var(--shadow); }
  .shop__body { display: flex; gap: 16px; margin-top: 16px; align-items: flex-start; }
  .shop__body .kc-sheet__board { flex: 1 1 0; aspect-ratio: 1820 / 910; }
  .shop__list { flex: 0 0 176px; font-size: 13px; }
  .shop__list .kc-label { white-space: nowrap; letter-spacing: .04em; font-size: 10px; }
  .shop__list div { display: flex; justify-content: space-between; border-bottom: 1px solid var(--line); padding: 4px 0; }
  @media (max-width: 640px) {
    .menu-intro { padding-top: 24px; gap: 32px; }
    .menu-includes li:nth-child(n) { margin-left: 0; }
    .menu-filter .sep { display: none; } /* スマホでは区切り線が行末に取り残されるため */
    .plan-grid { grid-template-columns: 1fr; }
    .shop { padding: 36px 20px; gap: 32px; }
    .shop__sheet { transform: none; padding: 16px; }
    .shop__body { flex-direction: column; } .shop__list { flex: none; width: 100%; }
  }
</style>
</head>
<body>

${header({ active: 'menu' })}

<main class="kc-container">
  <p class="kc-label kc-muted" style="margin-top: 28px"><a href="index.html" style="color: inherit">Top</a> / DIY Menu</p>

  <section class="menu-intro">
    <div class="menu-intro__text">
      <p class="kc-label">Plans &amp; Cut Lists</p>
      <h1 class="kc-display-xl" style="margin-top: 16px">DIY・家具の<br><span class="kc-accent">設計図メニュー</span></h1>
      <p class="kc-lead">つくりたいものを選ぶだけ。組み立ての設計図と、ホームセンターのカットサービスにそのまま渡せる木取り図を、ひとつずつ用意していきます。</p>
    </div>
    <ol class="menu-includes" aria-label="ひとつの作品に入っているもの">
      <li><span class="kc-num" aria-hidden="true">01</span><span><b>設計図</b><small>完成寸法と組み立ての順番</small></span></li>
      <li><span class="kc-num" aria-hidden="true">02</span><span><b>木取り図</b><small>お店に渡せるカット指示</small></span></li>
      <li><span class="kc-num" aria-hidden="true">03</span><span><b>材料・道具リスト</b><small>買うもの、使うもの</small></span></li>
    </ol>
  </section>

  <div class="menu-filter" role="group" aria-label="絞り込み">
    <span class="kc-label kc-muted" style="margin-right: 6px">Filter</span>
    ${chip('すべて', 'data-filter-cat=""', 'true')}
    ${cats.map((c) => chip(esc(c), `data-filter-cat="${esc(c)}"`, 'false')).join('\n    ')}
    <span class="sep" aria-hidden="true"></span>
    ${chip('合板でつくる', 'data-filter-mat="sheet"', 'false')}
    ${chip('2×4・1×4材でつくる', 'data-filter-mat="lumber"', 'false')}
  </div>
  <p class="menu-count" id="menu-count" aria-live="polite">${shown.length}件</p>

  <ul class="plan-grid" id="plan-grid">
    ${shown.map(card).join('\n    ')}
  </ul>
  <p class="menu-empty" id="menu-empty" hidden>この条件の作品は、まだありません。<button type="button" class="kc-btn kc-btn--text" id="menu-clear">絞り込みを外す</button></p>

  <section class="shop" aria-labelledby="h-shop">
    <div class="shop__text">
      <p class="kc-label">Take it to the store</p>
      <h2 id="h-shop" class="kc-display" style="margin-top: 14px">お店に持っていく<br>だけで、切れる。</h2>
      <p class="kc-lead">木取り図は、ホームセンターのカットサービスにそのまま渡せる形で印刷できます。どの板から、どの順番で、何ミリに切るかが1枚にまとまっています。</p>
      <p class="kc-small" style="margin-top: 14px; color: var(--ink)">※ カットの受付条件や料金は、お店によって異なります。</p>
    </div>
    <div class="shop__sheet" aria-hidden="true">
      <div class="kc-spec"><span>Cut order — 見本</span><span>Sheet 1 / 1</span></div>
      <div class="shop__body">
        <div class="kc-sheet__board">
          <div class="kc-piece" style="left: 0; top: 0; width: 49%; height: 64%">A</div>
          <div class="kc-piece" style="left: 50%; top: 0; width: 50%; height: 34%">B</div>
          <div class="kc-piece" style="left: 0; top: 65%; width: 49%; height: 35%">C</div>
          <div class="kc-kerf" style="left: 49.2%; top: 0; width: 3px; height: 100%"></div>
          <span class="kc-cut-no" style="left: 49.5%; top: 0">1</span>
        </div>
        <div class="shop__list">
          <div><b>A</b><span class="kc-dimension">900 × 600</span></div>
          <div><b>B</b><span class="kc-dimension">900 × 300</span></div>
          <div><b>C</b><span class="kc-dimension">900 × 300</span></div>
          <p class="kc-label kc-muted" style="margin-top: 10px">Cut order 1 → 2 → 3</p>
        </div>
      </div>
    </div>
  </section>
</main>

${footer({})}

<script>
  // 絞り込み：カテゴリと材料は組み合わせて使える
  (function () {
    var state = { cat: '', mat: '' };
    var items = [].slice.call(document.querySelectorAll('#plan-grid > li'));
    var catBtns = [].slice.call(document.querySelectorAll('[data-filter-cat]'));
    var matBtns = [].slice.call(document.querySelectorAll('[data-filter-mat]'));
    function apply() {
      var n = 0;
      items.forEach(function (li) {
        var ok = (!state.cat || li.dataset.cat === state.cat) && (!state.mat || li.dataset.mat === state.mat);
        li.hidden = !ok; if (ok) n++;
      });
      catBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.filterCat === state.cat)); });
      matBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.filterMat === state.mat)); });
      document.getElementById('menu-count').textContent = n + '件';
      document.getElementById('menu-empty').hidden = n > 0;
    }
    catBtns.forEach(function (b) { b.addEventListener('click', function () { state.cat = b.dataset.filterCat; apply(); }); });
    matBtns.forEach(function (b) { b.addEventListener('click', function () { state.mat = state.mat === b.dataset.filterMat ? '' : b.dataset.filterMat; apply(); }); });
    document.getElementById('menu-clear').addEventListener('click', function () { state = { cat: '', mat: '' }; apply(); });
  })();
</script>
</body>
</html>
`;
}

// ---------------- 道具・材料の紹介（アフィリエイト） ----------------
// 設定は data/shop.json。リンクが空の商品は、ふつうの検索ページへのリンクになる（紹介料は入らない）。
const SHOP_CATS = ['測る', '切る', '留める', '仕上げる', '壁・内装'];
const AMAZON_HOST = /^(www\.)?amazon\.co\.jp$|^amzn\.(to|asia)$/;
const RAKUTEN_HOST = /(^|\.)rakuten\.co\.jp$|^a\.r10\.to$/;

/** data/shop.json を読んで確かめる。plans を渡すと、作品の product / recommend の参照も確かめる */
export function loadShop(root = ROOT, plans = []) {
  const errors = [], warnings = [];
  const file = 'data/shop.json';
  let shop;
  try { shop = JSON.parse(readFileSync(join(root, file), 'utf8')); } catch (e) {
    return { shop: { programs: {}, slots: {}, products: [] }, byId: new Map(), errors: [`${file} を読めません（${e.message}）`], warnings };
  }
  const byId = new Map();
  (shop.products || []).forEach((p, i) => {
    const at = `${file}：products の ${i + 1} 番目`;
    if (!p.id || !/^[a-z0-9-]+$/.test(p.id)) errors.push(`${at}：id は半角の小文字・数字・ハイフンで書いてください。`);
    if (byId.has(p.id)) errors.push(`${at}：id「${p.id}」が重なっています。`);
    if (!p.name || !p.why || !p.keyword) errors.push(`${at}（${p.id}）：name・why・keyword が必要です。`);
    if (!SHOP_CATS.includes(p.category)) errors.push(`${at}（${p.id}）：category は ${SHOP_CATS.join('・')} のどれかにしてください。`);
    for (const [k, re, label] of [['amazon', AMAZON_HOST, 'Amazon'], ['rakuten', RAKUTEN_HOST, '楽天']]) {
      if (!p[k]) { warnings.push(`${p.id}：${label}のアフィリエイトリンクが未設定（検索ページへのリンクになります）`); continue; }
      let u; try { u = new URL(p[k]); } catch (e) { u = null; }
      if (!u || u.protocol !== 'https:' || !re.test(u.hostname)) errors.push(`${at}（${p.id}）：${k} は ${label} の https のリンクを貼ってください。`);
    }
    byId.set(p.id, p);
  });
  const ref = (where, id) => { if (!byId.has(id)) errors.push(`${where}：商品「${id}」が data/shop.json にありません。`); };
  for (const [k, s] of Object.entries(shop.slots || {})) (s.items || []).forEach((id) => ref(`${file}：slots.${k}`, id));
  for (const p of plans) {
    (p.materials || []).forEach((m) => m.product && ref(`plans/${p.id}.json：materials`, m.product));
    (p.tools || []).forEach((t) => t && t.product && ref(`plans/${p.id}.json：tools`, t.product));
    (p.recommend || []).forEach((id) => ref(`plans/${p.id}.json：recommend`, id));
  }
  // live が true になるまでは、サイトに道具の紹介を出さない（active は空）
  const live = shop.live === true;
  return { shop, byId, active: live ? byId : new Map(), live, errors, warnings: live ? warnings : [] };
}

function shopHrefs(p) {
  const kw = encodeURIComponent(p.keyword);
  return {
    amazon: p.amazon || `https://www.amazon.co.jp/s?k=${kw}`,
    rakuten: p.rakuten || `https://search.rakuten.co.jp/search/mall/${kw}/`
  };
}
// 外部のお店へのリンク：広告であることを検索エンジンにも伝える（rel="sponsored"）
const shopA = (href, label, cls = 'kc-btn kc-btn--sm') => `<a class="${cls}" href="${esc(href)}" target="_blank" rel="sponsored nofollow noopener">${label}<span class="kc-visually-hidden">（新しいタブで開きます）</span></a>`;

/** 表の中に置く小さな購入リンク */
function buyLinks(p) {
  const h = shopHrefs(p);
  return `<span class="kc-buy">${shopA(h.amazon, 'Amazon', 'kc-buy__a')}${shopA(h.rakuten, '楽天', 'kc-buy__a')}</span>`;
}

/** 道具の紹介ブロック（広告枠）。商品がなければ、いままでの自サイト案内を出す */
export function shopBlock({ title, lead, items = [], byId, base = '', house }) {
  const list = items.map((id) => byId.get(id)).filter(Boolean);
  if (!list.length) {
    return `<aside class="kc-ad" aria-label="広告">
      <span class="kc-ad__label">広告</span>
      ${house || `<a class="kc-ad__house" href="${base}menu.html"><span><b>何をつくるか迷ったら</b><br><span class="kc-small">DIY・家具の設計図メニューから選べます</span></span><span class="kc-btn kc-btn--sm">見てみる →</span></a>`}
    </aside>`;
  }
  return `<aside class="kc-shop" aria-label="広告：道具の紹介">
      <div class="kc-shop__head">
        <div><span class="kc-shop__pr">PR</span><h2 class="kc-shop__title">${esc(title)}</h2></div>
        ${lead ? `<p class="kc-small">${esc(lead)}</p>` : ''}
      </div>
      <ul class="kc-shop__list">
        ${list.map((p) => { const h = shopHrefs(p); return `<li class="kc-shop__item"><span class="kc-tag kc-tag--${p.category === '測る' ? 'sky' : p.category === '仕上げる' ? 'wood' : p.category === '壁・内装' ? 'apple' : 'olive'}">${esc(p.category)}</span><h3>${esc(p.name)}</h3><p>${esc(p.why)}</p><div class="kc-shop__links">${shopA(h.amazon, 'Amazonで見る')}${shopA(h.rakuten, '楽天市場で見る')}</div></li>`; }).join('\n        ')}
      </ul>
      <p class="kc-shop__note">※ 広告（アフィリエイトリンク）です。リンク先で購入されると、暮らしクラフトに紹介料が入ることがあります。価格や在庫はリンク先でご確認ください。<a href="${base}ads.html">広告について</a></p>
    </aside>`;
}

// 手書きのページ（トップ・ツール）の広告枠を、印と印のあいだだけ書き換える
//   <!-- kc:shop:home --> … <!-- /kc:shop -->
// 手書きのページの一部を、印と印のあいだだけ書き換える（<!-- kc:<name> --> … <!-- /kc:<name> -->）
export function injectBlock(html, name, block) {
  const re = new RegExp(`(<!-- kc:${name} -->)[\\s\\S]*?(<!-- /kc:${name} -->)`);
  if (!re.test(html)) throw new Error(`書き換えの印（kc:${name}）が見つかりません`);
  return html.replace(re, `$1\n    ${block}\n    $2`);
}

export function injectShop(html, slot, block) {
  const re = new RegExp(`(<!-- kc:shop:${slot} -->)[\\s\\S]*?(<!-- /kc:shop -->)`);
  if (!re.test(html)) throw new Error(`広告枠の印（kc:shop:${slot}）が見つかりません`);
  return html.replace(re, `$1\n    ${block}\n    $2`);
}

export function renderAds(shop) {
  const on = shop.programs || {};
  const names = [on.amazon && on.amazon.enabled && 'Amazonアソシエイト・プログラム', on.rakuten && on.rakuten.enabled && '楽天アフィリエイト'].filter(Boolean);
  return `<!DOCTYPE html>
<html lang="ja">
<head>
${head({ title: '広告・プライバシーについて | 暮らしクラフト', description: '暮らしクラフトの広告と、プライバシー（入力した寸法の扱いなど）について。', path: 'ads.html', base: '' })}
<style>
  .doc { max-width: 760px; padding: 48px 0 96px; }
  .doc h1 { margin-top: 16px; }
  .doc h2 { font-size: 20px; margin: 48px 0 12px; padding-left: 14px; border-left: var(--line-w) solid var(--burgundy); }
  .doc p, .doc li { font-size: 15px; line-height: 1.95; }
  .doc .box { background: var(--paper-raised); border: var(--line-w) solid var(--ink); padding: 18px 22px; margin-top: 16px; }
</style>
</head>
<body>
${header({ active: '', base: '' })}
<main class="kc-container">
  <div class="doc">
    <p class="kc-label kc-muted"><a href="index.html" style="color: inherit">Top</a> / About ads</p>
    <h1 class="kc-display">広告・プライバシーについて</h1>
    <p style="margin-top: 20px">暮らしクラフトは、板取りツールと設計図を無料で使っていただくために、一部のページで道具や材料を紹介しています。</p>

    ${shop.live === true ? `    <h2>アフィリエイト（紹介料）について</h2>
    <p>「PR」の印がついた道具の紹介と、作品ページの材料・道具の表にある「Amazon」「楽天」のリンクは広告です。リンク先で商品を購入されると、暮らしクラフトに紹介料が入ることがあります。購入される方の支払う金額は変わりません。</p>
    ${names.length ? `<p>暮らしクラフトは、${names.join('、')}に参加しています。</p>` : '<p>参加しているプログラム：Amazonアソシエイト・プログラム、楽天アフィリエイト（準備中）</p>'}
    ${on.amazon && on.amazon.enabled ? '<p class="box">Amazonのアソシエイトとして、暮らしクラフトは適格販売により収入を得ています。</p>' : ''}

    <h2>紹介する道具の選び方</h2>
    <p>紹介する道具は、設計図の作業に実際に必要なもの、あると作業がしやすくなるものから選んでいます。紹介料の有無で、設計図や木取り図の内容を変えることはありません。価格・在庫・仕様は変わることがあるため、リンク先のお店でご確認ください。</p>

` : `<h2>広告について</h2>
    <p>現在、暮らしクラフトに広告は掲載していません。今後、道具や材料の紹介（アフィリエイト）を掲載するときは、紹介の部分に「PR」の印をつけ、このページでお知らせします。</p>

    `}
    <h2>Cookie（クッキー）について</h2>
    ${shop.live === true ? '<p>Amazon・楽天のリンクを経由すると、どの紹介から購入されたかを記録するために、各社がCookieを使用することがあります。Cookieはブラウザの設定で無効にできます。</p>' : ''}
    <p>板取りツールに入力した寸法は、お使いのブラウザの中（localStorage）にだけ保存され、暮らしクラフトのサーバーには送られません。</p>
  </div>
</main>
${footer({ base: '' })}
</body>
</html>
`;
}

// 404ページ：どの階層で表示されてもよいように、リンクはサイトの根（/）から書く
export function render404() {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
${head({ title: 'ページが見つかりません | 暮らしクラフト', description: 'お探しのページは見つかりませんでした。', path: '404.html', base: '/' })}
<meta name="robots" content="noindex">
</head>
<body>
${header({ active: '', base: '/' })}
<main class="kc-container" style="padding: 96px 0 128px; max-width: 720px">
  <p class="kc-label kc-muted">404 — Not found</p>
  <h1 class="kc-display" style="margin-top: 16px">ページが見つかりません</h1>
  <p class="kc-lead" style="margin-top: 20px">移動したか、なくなったページかもしれません。下のリンクからお探しください。</p>
  <div class="kc-row" style="margin-top: 32px; gap: 16px; flex-wrap: wrap">
    <a class="kc-btn kc-btn--primary" href="/tool.html">板取り図をつくる</a>
    <a class="kc-btn" href="/menu.html">設計図メニューを見る</a>
    <a class="kc-btn kc-btn--text" href="/">トップへ</a>
  </div>
</main>
${footer({ base: '/' })}
</body>
</html>
`;
}

// ---------------- 作品ページ（plans/<id>/index.html） ----------------
const n = (v) => String(Math.round(Number(v) * 10) / 10);

/** 木取り図の「切る順番」を、お店の人に伝わる文に直す */
export function describeCuts(sheet, kerf) {
  const L = sheet.length, W = sheet.width;
  return sheet.cuts.map((c) => {
    const rw = c.x1 - c.x0, rh = c.y1 - c.y0;
    const whole = c.x0 === 0 && c.y0 === 0 && rw === L && rh === W;
    const board = whole ? `原板（${n(rw)} × ${n(rh)}）` : `${n(rw)} × ${n(rh)} の板`;
    const horiz = c.dir === 'h';
    // 切ったあと、向こう側に残る幅。部材がなく 20mm 未満なら「切りそろえ」
    const rest = horiz ? c.y1 - (c.at + kerf) : c.x1 - (c.at + kerf);
    const restHasItem = sheet.items.some((it) => (horiz
      ? it.y >= c.at + kerf - 1e-6 && it.y < c.y1 && it.x < c.x1 && it.x + it.len > c.x0
      : it.x >= c.at + kerf - 1e-6 && it.x < c.x1 && it.y < c.y1 && it.y + it.wid > c.y0));
    const trim = rest >= 0 && rest < 20 && !restHasItem;
    return {
      no: c.no, dir: c.dir, offset: c.offset, length: c.length, trim,
      text: `${board}を、${horiz ? '上' : '左'}の端から`,
      note: trim ? `${horiz ? '幅' : '長さ'}を ${n(c.offset)}mm にそろえる切りそろえです（端に細い切れ端が出ます）。` : ''
    };
  });
}

/** 同じ大きさの板を、同じ位置で切るカットは「重ねて一度に切れる」1つの工程にまとめる。
 *  工程の順番は、手もとに板がそろった順（元の順番にできるだけ近く）。
 *  返り値：[{ step, cuts:[元のカット…], desc（describeCuts の1行） }] */
export function planSteps(sheet, kerf) {
  const desc = describeCuts(sheet, kerf);
  const eq = (a, b) => Math.abs(a - b) < 1e-6;
  const sig = (c) => [c.dir, n(c.offset), n(c.x1 - c.x0), n(c.y1 - c.y0)].join('|');
  const groups = [];
  const bySig = new Map();
  sheet.cuts.forEach((c, i) => {
    const k = sig(c);
    if (!bySig.has(k)) { bySig.set(k, { cuts: [], desc: desc[i], last: i }); groups.push(bySig.get(k)); }
    const g = bySig.get(k); g.cuts.push(c); g.last = i;
  });
  // 板を切り進めながら、全部の板がそろった工程から順に並べる
  let boards = [{ x0: 0, y0: 0, x1: sheet.length, y1: sheet.width }];
  const has = (c) => boards.findIndex((b) => eq(b.x0, c.x0) && eq(b.y0, c.y0) && eq(b.x1, c.x1) && eq(b.y1, c.y1));
  const pending = [...groups].sort((a, b) => a.last - b.last);
  const out = [];
  while (pending.length) {
    const i = pending.findIndex((g) => g.cuts.every((c) => has(c) >= 0));
    if (i < 0) throw new Error('切る順番を組み立てられません');
    const g = pending.splice(i, 1)[0];
    g.cuts.forEach((c) => {
      const b = boards.splice(has(c), 1)[0];
      const a = c.dir === 'h' ? [{ ...b, y1: c.at }, { ...b, y0: c.at + kerf }] : [{ ...b, x1: c.at }, { ...b, x0: c.at + kerf }];
      boards.push(...a.filter((p) => p.x1 - p.x0 > 1e-6 && p.y1 - p.y0 > 1e-6));
    });
    out.push({ step: out.length + 1, cuts: g.cuts, desc: g.desc });
  }
  return out;
}

/** 刃がもう少し厚いお店でも、同じ枚数・同じ切り方で収まるか（何 mm まで大丈夫か） */
function kerfMargin(p, base) {
  const k0 = Number(p.kerf != null ? p.kerf : 3);
  let ok = k0;
  for (let k = k0 + 1; k <= k0 + 3; k++) {
    const r = packPlan(p, k);
    if (!r || !r.ok || r.stats.sheetCount !== base.stats.sheetCount || r.sheets.some((s, i) => s.cuts.length !== base.sheets[i].cuts.length)) break;
    ok = k;
  }
  return ok;
}

// 板の上の絵（HTML）。部材は記号を大きく、切る線と番号を重ねる。
function sheetDiagram(sh, kerf, stepOf) {
  const L = sh.length, W = sh.width;
  const pct = (v, t) => `${+((v / t) * 100).toFixed(3)}%`;
  const REF = 520 / L; // スマホで描く最小の幅（520px）での 1mm あたりの px。文字や番号が重ならないかの目安
  let html = '';
  const labels = [];
  sh.items.forEach((it) => {
    const thin = it.wid * REF < 44 || it.len * REF < 44;
    labels.push({ x: it.x + it.len / 2, y: it.y + it.wid / 2, w: thin ? 80 : 70, h: thin ? 16 : 36 });
    html += `<div class="pc${thin ? ' pc--thin' : ''}" style="left:${pct(it.x, L)};top:${pct(it.y, W)};width:${pct(it.len, L)};height:${pct(it.wid, W)}"><b class="pc__code">${esc(it.code)}</b><span class="pc__dim">${n(it.len)} × ${n(it.wid)}</span></div>`;
  });
  sh.offcuts.forEach((o) => {
    const thin = o.wid * REF < 44 || o.len * REF < 44;
    labels.push({ x: o.x + o.len / 2, y: o.y + o.wid / 2, w: 70, h: thin ? 16 : 36 });
    html += `<div class="pc pc--off${thin ? ' pc--thin' : ''}" style="left:${pct(o.x, L)};top:${pct(o.y, W)};width:${pct(o.len, L)};height:${pct(o.wid, W)}"><b class="pc__code">残り</b><span class="pc__dim">${n(o.len)} × ${n(o.wid)}</span></div>`;
  });
  // 切る線（ノコ目の幅で描く。細すぎるときは 2px）
  sh.cuts.forEach((c) => {
    html += c.dir === 'h'
      ? `<div class="cut-line" style="left:${pct(c.x0, L)};top:${pct(c.at, W)};width:${pct(c.x1 - c.x0, L)};height:max(2px, ${pct(kerf, W)})"></div>`
      : `<div class="cut-line" style="left:${pct(c.at, L)};top:${pct(c.y0, W)};width:max(2px, ${pct(kerf, L)});height:${pct(c.y1 - c.y0, W)}"></div>`;
  });
  // 番号：線の上で、ほかの番号や部材の文字とぶつからない位置を選ぶ
  //   ・短い線から先に場所を決める（短い線は置ける場所が少ないため）
  //   ・ほかの線との交わり（角）の上には置かない（どの線の番号か分かりにくいため）
  const placed = [];
  const crosses = (c, x, y) => sh.cuts.some((o) => o !== c && o.dir !== c.dir && (o.dir === 'v'
    ? Math.abs((o.at + kerf / 2 - x) * REF) < 14 && y >= o.y0 - 2 && y <= o.y1 + 2
    : Math.abs((o.at + kerf / 2 - y) * REF) < 14 && x >= o.x0 - 2 && x <= o.x1 + 2));
  const hits = (c, x, y) => placed.some((q) => Math.hypot((q.x - x) * REF, (q.y - y) * REF) < 24)
    || labels.some((b) => Math.abs((b.x - x) * REF) < b.w / 2 + 11 && Math.abs((b.y - y) * REF) < b.h / 2 + 11)
    || crosses(c, x, y);
  const spanOf = (c) => (c.dir === 'h' ? c.x1 - c.x0 : c.y1 - c.y0);
  const pos = {};
  [...sh.cuts].sort((a, b) => spanOf(a) - spanOf(b) || a.no - b.no).forEach((c) => {
    const span = c.dir === 'h' ? [c.x0, c.x1] : [c.y0, c.y1];
    const mid = c.at + kerf / 2;
    let best = null;
    for (const f of [0.5, 0.25, 0.75, 0.12, 0.88, 0.38, 0.62]) {
      const t = span[0] + (span[1] - span[0]) * f;
      const pt = c.dir === 'h' ? { x: t, y: mid } : { x: mid, y: t };
      if (!best) best = pt;
      if (!hits(c, pt.x, pt.y)) { best = pt; break; }
    }
    placed.push(best);
    pos[c.no] = best;
  });
  sh.cuts.forEach((c) => {
    html += `<span class="cut-badge" style="left:${pct(pos[c.no].x, L)};top:${pct(pos[c.no].y, W)}">${stepOf[c.no]}</span>`;
  });
  return html;
}

export function renderPlan(p, plans = [], shopData = loadShop(ROOT, plans)) {
  const base = '../../';
  const { shop, active: byId } = shopData;
  const prod = (id) => (id ? byId.get(id) : null);
  const hasBuy = p.materials.some((m) => prod(m.product)) || (p.tools || []).some((t) => t && prod(t.product));
  const planSlot = (shop.slots && shop.slots.plan) || {};
  const r = KCStock.resolve(stockSpec(p.stock));
  const lumber = r.kind === 'lumber';
  const unit = lumber ? '本' : '枚';
  const res = packPlan(p);
  const kerf = res.input.kerf;
  const st = res.stats;
  const cutCount = res.sheets.reduce((a, s) => a + s.cuts.length, 0);
  const allSteps = res.sheets.map((s) => planSteps(s, kerf));
  const stepCount = allSteps.reduce((a, s) => a + s.length, 0);
  // 例：「13回（重ねて切れば 10回）」
  const cutText = stepCount < cutCount ? `${cutCount}回<span class="kc-small" style="font-weight: 400">（重ねて切れば ${stepCount}回）</span>` : `${cutCount}回`;
  const stockShort = r.label.replace(/（.*）/, '');
  const stockLine = `${esc(p.stock.name || stockShort)}${p.stock.thickness ? ` ${n(p.stock.thickness)}mm` : ''}（${esc(stockShort)} ${n(r.length)} × ${n(r.width)}）`;
  const margin = kerfMargin(p, res);
  const size = `W${n(p.size.w)} × D${n(p.size.d)} × H${n(p.size.h)}`;
  const toolParams = new URLSearchParams({
    from: p.id, title: p.title,
    stock: p.stock.preset || `${p.stock.section}-${p.stock.len || '6F'}`,
    kerf: String(kerf), grain: p.keepGrain ? '1' : '0',
    p: JSON.stringify(p.parts.map((x) => [`${x.code} ${x.name}`, x.length, x.width, x.qty]))
  });
  const toolHref = `${base}tool.html?${toolParams.toString().replace(/\+/g, '%20')}`;
  const desc = `${p.title}（${size} mm）の設計図と木取り図。${p.stock.name || stockShort}${p.stock.thickness ? ` ${p.stock.thickness}mm` : ''}を ${st.sheetCount}${unit}。ホームセンターのカットサービスにそのまま渡せる木取り図を、A4 で印刷できます。`;
  const others = plans.filter((x) => x.id !== p.id && x.status !== 'draft').slice(0, 3);

  const sheets = res.sheets.map((sh, si) => {
    const steps = allSteps[si];
    const stepOf = {};
    steps.forEach((g) => g.cuts.forEach((c) => { stepOf[c.no] = g.step; }));
    const ids = {};
    sh.items.forEach((it) => { ids[it.code] = (ids[it.code] || 0) + 1; });
    return `<div class="cutsheet__sheet kc-sheet">
        <div class="kc-spec"><span>${lumber ? 'Lumber' : 'Sheet'} ${String(sh.index).padStart(2, '0')} / ${String(res.sheets.length).padStart(2, '0')} — ${n(sh.length)} × ${n(sh.width)}</span><span>カット ${sh.cuts.length}回${steps.length < sh.cuts.length ? `（重ねて ${steps.length}回）` : ''}</span></div>
        <div class="cutsheet__scroll">
          <div class="kc-sheet__frame">
            <div class="kc-dim kc-dim--h"><span>${n(sh.length)}</span></div>
            <div class="kc-dim kc-dim--v"><span>${n(sh.width)}</span></div>
            <div class="kc-sheet__board" style="aspect-ratio:${sh.length} / ${sh.width}" role="img" aria-label="${lumber ? '材' : '原板'}${sh.index}の木取り図。${sh.items.map((i) => `${i.code} ${n(i.len)}×${n(i.wid)}`).join('、')}。切る順番は図の右の表のとおり。">${sheetDiagram(sh, kerf, stepOf)}</div>
          </div>
        </div>
        <p class="cutsheet__hint">← 図は横にスクロールできます</p>
        <div class="kc-legend"><span><i></i>部材（記号は設計図と同じ）</span><span><i class="is-kerf"></i>切る線・番号は切る順番（同じ番号は重ねて一度に）</span><span><i class="is-offcut"></i>残り（使わない部分）</span></div>
        <div class="cutsheet__body">
          <div>
            <h4>切る順番（一例）<span class="kc-label">Cut order</span></h4>
            <ol class="cutlist">
              ${steps.map((g) => { const c = g.desc; const k = g.cuts.length; const text = k > 1 ? c.text.replace('の板を、', `の板 ${k}枚を重ねて、`) : c.text; return `<li${k > 1 ? ' class="is-stack"' : ''}><span class="cut-no" aria-hidden="true">${g.step}</span><div><span class="kc-visually-hidden">${g.step}．</span><span class="dir">${c.dir === 'h' ? '横に切る' : '縦に切る'}</span>${text} <span class="mm">${n(c.offset)}</span>mm<small>${k > 1 ? `<b class="stack">重ねて1回</b>　` : ''}切る長さ ${n(c.length)}mm${c.note ? `　${c.note}` : ''}</small></div></li>`; }).join('\n              ')}
            </ol>
          </div>
          <div>
            <h4>できあがる部材<span class="kc-label">Pieces</span></h4>
            <table class="kc-table">
              <thead><tr><th>記号</th><th>寸法（mm）</th><th class="num">数</th><th>確認</th></tr></thead>
              <tbody>${p.parts.filter((x) => ids[x.code]).map((x) => `<tr><td><span class="part-code">${esc(x.code)}</span></td><td class="kc-dimension">${n(x.length)} × ${n(x.width)}</td><td class="num">${ids[x.code]}</td><td><span class="check" aria-hidden="true"></span></td></tr>`).join('')}</tbody>
            </table>
            <div class="shop-notes">
              <b>お店の方へ</b>
              <ul>
                <li>寸法は、切り終わった部材の寸法です。</li>
                <li>番号は切る順番の一例です。同じ番号の線は、板を重ねて一度に切れます。やりやすい順番で切ってもらって大丈夫です。</li>
                <li>ノコ目（刃の厚み）は ${n(kerf)}mm で計算しています。${margin > kerf ? `${n(margin)}mm までなら、同じ切り方で収まります。` : ''}</li>
              </ul>
            </div>
          </div>
        </div>
      </div>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="ja">
<head>
${head({ title: `${p.title}の設計図と木取り図 | 暮らしクラフト`, description: desc, path: `plans/${p.id}/`, base })}
<link rel="stylesheet" href="${base}assets/css/plan.css">
${jsonLd({ '@context': 'https://schema.org', ...breadcrumb([['トップ', ''], ['DIYメニュー', 'menu.html'], [p.title, `plans/${p.id}/`]]) })}
</head>
<body>

${header({ active: 'menu', base })}

<main>
  <div class="kc-container">
    <div class="plan-crumb"><p class="kc-label kc-muted"><a href="${base}index.html">Top</a> / <a href="${base}menu.html">DIY Menu</a> / ${esc(p.title)}</p>${hasBuy || (p.recommend || []).some((id) => byId.has(id)) ? `<p class="plan-pr">このページには広告（アフィリエイトリンク）を含みます。<a href="${base}ads.html">広告について</a></p>` : ''}</div>

    <section class="plan-hero" aria-labelledby="h-plan">
      <div>
        <div class="kc-row" style="gap: 8px"><span class="kc-tag kc-tag--olive">${esc(p.category)}</span><span class="kc-tag kc-tag--wood">${esc(p.material)}</span>${p.level ? `<span class="kc-tag kc-tag--sky">${esc(p.level)}</span>` : ''}</div>
        <h1 id="h-plan" class="kc-display-xl plan-hero__title">${esc(p.title)}</h1>
        <p class="kc-lead">${esc(p.summary)}</p>
        <dl class="plan-specs">
          <div><dt>Size — 完成サイズ</dt><dd class="kc-dimension" style="font-size: 16px; white-space: nowrap">${size} mm</dd></div>
          <div><dt>Cuts — カット</dt><dd>${cutText}</dd></div>
          <div class="wide"><dt>Material — 材料</dt><dd>${stockLine} <span style="white-space: nowrap">× ${st.sheetCount}${unit}</span></dd></div>
          ${p.level ? `<div><dt>Level — むずかしさ</dt><dd>${esc(p.level)}</dd></div>` : ''}
          ${p.time ? `<div><dt>Time — 時間のめやす</dt><dd>${esc(p.time)}</dd></div>` : ''}
        </dl>
        <div class="plan-actions">
          <a class="kc-btn kc-btn--primary" href="#cut">木取り図を見る ↓</a>
          <button type="button" class="kc-btn" data-print="cut">お店用の木取り図を印刷</button>
        </div>
      </div>
      <div class="plan-hero__art">
        <img src="${base}${esc(p.image)}" alt="${esc(p.imageAlt || p.title)}" width="400" height="280">
        <div class="kc-stamp" aria-hidden="true"><span class="kc-stamp__big">${st.sheetCount}${unit}で</span><span class="kc-label">${lumber ? 'from lumber' : 'from 1 sheet'}</span></div>
      </div>
    </section>
  </div>

  <nav class="plan-toc" aria-label="このページの目次">
    <div class="kc-container">
      <ol>
        <li><a href="#drawing"><span class="kc-label">01</span>設計図</a></li>
        <li><a href="#cut"><span class="kc-label">02</span>木取り図</a></li>
        <li><a href="#materials"><span class="kc-label">03</span>材料・道具</a></li>
        <li><a href="#steps"><span class="kc-label">04</span>つくり方</a></li>
      </ol>
    </div>
  </nav>

  <section class="kc-section" id="drawing" aria-labelledby="h-drawing">
    <div class="kc-container">
      <div class="kc-section-head">
        <div class="kc-section-head__title"><span class="kc-label">01 — Drawing</span><h2 id="h-drawing" class="kc-display">設計図</h2></div>
        <p class="kc-section-head__lead">完成したときの寸法です。<br>数字はすべてミリ（mm）。</p>
      </div>
      <figure class="plan-drawing">
        <div class="plan-drawing__scroll"><img src="${base}${esc(p.drawing)}" alt="${esc(p.drawingAlt || `${p.title}の設計図`)}" width="720" height="470"></div>
        <figcaption>点線は、手前からは見えない部材です。丸の記号（${p.parts.map((x) => esc(x.code)).join('・')}）は、下の部材表と木取り図の記号と同じです。</figcaption>
      </figure>

      <div class="plan-parts plan-table-wrap">
        <table class="kc-table">
          <thead><tr><th>記号</th><th>部材</th><th>寸法（mm）</th><th class="num">数</th><th>メモ</th></tr></thead>
          <tbody>${p.parts.map((x) => `<tr><td><span class="part-code">${esc(x.code)}</span></td><td><b>${esc(x.name)}</b></td><td class="kc-dimension">${n(x.length)} × ${n(x.width)}${p.stock.thickness ? ` × ${n(p.stock.thickness)}` : ''}</td><td class="num">${esc(x.qty)}</td><td class="kc-small">${esc(x.note || '')}</td></tr>`).join('')}</tbody>
        </table>
      </div>

      ${Array.isArray(p.reasons) && p.reasons.length ? `<div class="reasons-head">
        <p class="kc-label kc-muted">Why this size</p>
        <h3 class="kc-heading" style="margin-top: 10px; font-size: 26px">この寸法にした理由</h3>
      </div>
      <ul class="reasons">
        ${p.reasons.map((x) => `<li class="reason"><div class="reason__head"><b>${esc(x.label)}</b><span class="reason__value">${esc(x.value)}<small>mm</small></span></div><p>${esc(x.text)}</p></li>`).join('\n        ')}
      </ul>` : ''}
    </div>
  </section>

  <section class="kc-section kc-section--dark" id="cut" aria-labelledby="h-cut">
    <div class="kc-container">
      <div class="kc-section-head">
        <div class="kc-section-head__title"><span class="kc-label">02 — Cut list</span><h2 id="h-cut" class="kc-display">木取り図</h2></div>
        <p class="kc-section-head__lead">ホームセンターのカットサービスに、<br>この1枚をそのまま渡せます。</p>
      </div>
      <article class="cutsheet" aria-label="お店用の木取り図">
        <header class="cutsheet__head">
          <div><p class="kc-label kc-muted">暮らしクラフト — 木取り図</p><h3>${esc(p.title)}</h3></div>
          <dl class="cutsheet__facts">
            <div><dt>Board</dt><dd>${stockLine} <span style="white-space: nowrap">× ${st.sheetCount}${unit}</span></dd></div>
            <div><dt>Kerf</dt><dd>${n(kerf)}mm</dd></div>
            <div><dt>Cuts</dt><dd>${cutText}</dd></div>
            ${p.keepGrain ? '<div><dt>Grain</dt><dd>木目の向きをそろえる</dd></div>' : ''}
          </dl>
        </header>
        ${sheets}
      </article>
      <div class="cut-after">
        <p>切る順番は一例です。機械や、板を重ねて切れるかどうかはお店によって違うので、このシートを見せながらお店の人と相談して進めてみてください。カットの受付条件（回数・最小の幅など）や料金もお店ごとに異なります。</p>
        <div class="kc-row">
          <button type="button" class="kc-btn kc-btn--on-dark" data-print="cut">この木取り図を印刷（A4）</button>
          <a class="kc-btn kc-btn--text" style="color: var(--on-dark)" href="${esc(toolHref)}">寸法を変えて計算する →</a>
        </div>
      </div>
    </div>
  </section>

  <section class="kc-section" id="materials" aria-labelledby="h-materials">
    <div class="kc-container">
      <div class="kc-section-head">
        <div class="kc-section-head__title"><span class="kc-label">03 — Materials &amp; Tools</span><h2 id="h-materials" class="kc-display">材料・道具</h2></div>
      </div>
      <div class="plan-mats">
        <div>
          <h3>買うもの</h3>
          <div class="plan-table-wrap"><table class="kc-table mats-table" style="min-width: 0">
            <thead><tr><th>材料</th><th class="num">量</th>${hasBuy ? '<th class="buy-pc">買える場所<span class="kc-shop__pr kc-shop__pr--sm">PR</span></th>' : ''}</tr></thead>
            <tbody>${p.materials.map((x) => { const pr = prod(x.product); return `<tr><td>${esc(x.name)}${pr ? buyLinks(pr).replace('class="kc-buy"', 'class="kc-buy buy-sp"') : ''}</td><td class="num" style="white-space: nowrap">${esc(x.qty)}</td>${hasBuy ? `<td class="buy-pc">${pr ? buyLinks(pr) : '<span class="kc-small kc-muted">ホームセンターで</span>'}</td>` : ''}</tr>`; }).join('')}</tbody>
          </table></div>
        </div>
        ${Array.isArray(p.tools) && p.tools.length ? `<div>
          <h3>使う道具</h3>
          <ul class="tool-list">${p.tools.map((x) => { const t = typeof x === 'string' ? { name: x } : x; return `<li><span class="tool-list__name">${esc(t.name)}</span>${prod(t.product) ? buyLinks(prod(t.product)) : ''}</li>`; }).join('')}</ul>
        </div>` : ''}
      </div>
    </div>
  </section>

  <section class="kc-section" id="steps" aria-labelledby="h-steps" style="padding-top: 0">
    <div class="kc-container">
      <div class="kc-section-head">
        <div class="kc-section-head__title"><span class="kc-label">04 — How to make</span><h2 id="h-steps" class="kc-display">つくり方</h2></div>
        <p class="kc-section-head__lead">お店で切ってもらったあとの、<br>組み立ての順番です。</p>
      </div>
      <ol class="steps">
        ${p.steps.map((x, i) => `<li class="step-card"><div class="step-card__head"><span class="kc-num" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span><h3><span class="kc-visually-hidden">${i + 1}．</span>${esc(x.title)}</h3></div><p>${esc(x.text)}</p></li>`).join('\n        ')}
      </ol>
    </div>
  </section>

  <section class="kc-section" style="padding-top: 0">
    <div class="kc-container">
      <div class="plan-cta">
        <div style="max-width: 560px">
          <p class="kc-label">Make it your size</p>
          <h2 class="kc-display">置き場所に合わせて、<br>寸法を変えたいときは。</h2>
          <p>部材表をそのまま板取りツールに読み込みます。幅や高さを変えて、何枚いるかを計算できます。</p>
        </div>
        <a class="kc-btn kc-btn--on-dark kc-btn--lg" href="${esc(toolHref)}">寸法を変えて計算する →</a>
      </div>

      <div style="margin-top: 72px">
      ${shopBlock({ title: planSlot.title || 'あると便利な道具', lead: planSlot.lead, items: p.recommend || [], byId, base,
    house: `<a class="kc-ad__house" href="${base}menu.html"><span><b>ほかの作品も見る</b><br><span class="kc-small">${others.length ? others.map((x) => esc(x.title)).join('・') + ' など' : 'DIY・家具の設計図メニュー'}</span></span><span class="kc-btn kc-btn--sm">メニューへ →</span></a>` })}
      </div>

      <p class="plan-back"><a class="kc-btn kc-btn--text" href="${base}menu.html">← 設計図メニューに戻る</a></p>
    </div>
  </section>
</main>

${footer({ base })}

<script>
  // 「お店用の木取り図を印刷」は木取り図の1枚だけ、ブラウザの印刷はページ全体
  (function () {
    [].forEach.call(document.querySelectorAll('[data-print]'), function (b) {
      b.addEventListener('click', function () {
        document.body.classList.add('print-cut-only');
        window.print();
      });
    });
    window.addEventListener('afterprint', function () { document.body.classList.remove('print-cut-only'); });
  })();
</script>
</body>
</html>
`;
}

// ---------------- 実行 ----------------
export function build(root = ROOT) {
  const { plans, errors } = loadPlans(root);
  const shopData = loadShop(root, plans);
  errors.push(...shopData.errors);
  const { notes, errors: noteErrors } = loadNotes(root);
  errors.push(...noteErrors);
  if (errors.length) return { ok: false, errors, written: [], warnings: [] };
  const { shop, active: byId } = shopData;
  writeFileSync(join(root, 'menu.html'), renderMenu(plans));
  const written = ['menu.html'];
  // トップとツールの広告枠（手書きのページは、印のあいだだけ書き換える）
  for (const [file, slot] of [['index.html', 'home'], ['tool.html', 'tool']]) {
    const s = (shop.slots && shop.slots[slot]) || {};
    let html = readFileSync(join(root, file), 'utf8');
    html = injectShop(html, slot, shopBlock({ ...s, byId, base: '' }));
    if (file === 'index.html') html = injectBlock(html, 'notes', homeNotes(notes));
    writeFileSync(join(root, file), html);
    written.push(file);
  }
  // 読みもの：一覧、記事ページ、写真の撮影リスト
  const published = notes.filter((n) => n.status === 'published');
  mkdirSync(join(root, 'notes'), { recursive: true });
  writeFileSync(join(root, 'notes', 'index.html'), renderNotesIndex(notes, { head, header, footer }));
  written.push('notes/index.html');
  for (const n of published) {
    mkdirSync(join(root, 'notes', n.slug), { recursive: true });
    writeFileSync(join(root, 'notes', n.slug, 'index.html'), renderNote(n, notes, { head, header, footer, root }));
    written.push(`notes/${n.slug}/index.html`);
  }
  writeFileSync(join(root, 'data', 'photo-shotlist.md'), photoList(notes, root));
  writeFileSync(join(root, 'ads.html'), renderAds(shop));
  written.push('ads.html');
  // 公開用の小さなファイル：検索エンジン向けの一覧、404ページ、GitHub Pages の設定
  const pages = ['', 'tool.html', 'menu.html', ...plans.filter((p) => p.status === 'published').map((p) => `plans/${p.id}/`), 'notes/', ...published.map((n) => `notes/${n.slug}/`), 'ads.html'];
  const lastmod = Object.fromEntries(published.map((n) => [`notes/${n.slug}/`, n.updated || n.date]));
  writeFileSync(join(root, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((u) => `  <url><loc>https://kurashi-craft.com/${u}</loc>${lastmod[u] ? `<lastmod>${lastmod[u]}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`);
  writeFileSync(join(root, 'robots.txt'), 'User-agent: *\nDisallow: /styleguide.html\nDisallow: /tests/\nDisallow: /tools/\n\nSitemap: https://kurashi-craft.com/sitemap.xml\n');
  writeFileSync(join(root, '404.html'), render404());
  writeFileSync(join(root, '.nojekyll'), '');
  written.push('sitemap.xml', 'robots.txt', '404.html', '.nojekyll');
  plans.filter((p) => p.status === 'published').forEach((p) => {
    const dir = join(root, 'plans', p.id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), renderPlan(p, plans, shopData));
    written.push(`plans/${p.id}/index.html`);
  });
  return { ok: true, errors: [], written, warnings: shopData.warnings };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = build();
  if (!r.ok) {
    console.error('書き出しを中止しました。次の点を直してください：\n- ' + r.errors.join('\n- '));
    process.exit(1);
  }
  console.log('書き出しました：' + r.written.join(', '));
  // アフィリエイトリンクの未設定は、止めずにまとめて知らせる
  const unset = r.warnings.filter((w) => w.includes('未設定'));
  if (unset.length) console.log(`お知らせ：アフィリエイトリンクが未設定の商品が ${new Set(unset.map((w) => w.split('：')[0])).size} 件あります（未設定のリンク ${unset.length} 本。いまは検索ページへのリンクで、紹介料は入りません）。data/shop.json に貼ってください。`);
}
