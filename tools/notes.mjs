// 暮らしクラフト 読みもの（notes/）の書き出し
//
// 記事の原稿は content/notes/<slug>.md に1記事1ファイルで書く。
// 先頭の --- と --- のあいだに、タイトルやカテゴリなどを書く（下の FIELDS）。
// 本文で使える書き方は renderMarkdown の説明を見る。
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const NOTE_CATEGORIES = ['木と材料', '道具', 'アイデア帳', 'つくるコツ', 'つくった人の話'];
export const NOTE_DEPTHS = ['はじめて', 'もう一歩', 'マニアック'];
const CAT_TAG = { '木と材料': 'wood', '道具': 'sky', 'アイデア帳': 'olive', 'つくるコツ': 'apple', 'つくった人の話': 'burgundy' };
const DEPTH_STEP = { 'はじめて': 1, 'もう一歩': 2, 'マニアック': 3 };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------- 原稿を読む ----------------
function frontMatter(src) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(src.replace(/\r\n/g, '\n'));
  if (!m) return null;
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map((x) => x.trim()).filter(Boolean);
    meta[kv[1]] = v;
  }
  return { meta, body: m[2] };
}

/** content/notes/*.md を読んで確かめる。errors はファイル名つきの日本語 */
export function loadNotes(root) {
  const dir = join(root, 'content/notes');
  const errors = [], notes = [];
  if (!existsSync(dir)) return { notes, errors };
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.md')).sort()) {
    const file = `content/notes/${f}`;
    const slug = f.replace(/\.md$/, '');
    if (!/^[a-z0-9-]+$/.test(slug)) { errors.push(`${file}：ファイル名は半角の小文字・数字・ハイフンにしてください。`); continue; }
    const fm = frontMatter(readFileSync(join(dir, f), 'utf8'));
    if (!fm) { errors.push(`${file}：先頭の --- で囲んだ部分（タイトルなど）が見つかりません。`); continue; }
    const n = { slug, ...fm.meta, body: fm.body };
    n.tags = Array.isArray(n.tags) ? n.tags : n.tags ? [n.tags] : [];
    n.status = n.status || 'published';
    for (const k of ['title', 'category', 'depth', 'date', 'summary']) if (!n[k]) errors.push(`${file}：「${k}」を書いてください。`);
    if (n.category && !NOTE_CATEGORIES.includes(n.category)) errors.push(`${file}：category は ${NOTE_CATEGORIES.join('・')} のどれかにしてください。`);
    if (n.depth && !NOTE_DEPTHS.includes(n.depth)) errors.push(`${file}：depth は ${NOTE_DEPTHS.join('・')} のどれかにしてください。`);
    if (n.date && !/^\d{4}-\d{2}-\d{2}$/.test(n.date)) errors.push(`${file}：date は 2026-12-16 の形で書いてください。`);
    if (!['published', 'draft'].includes(n.status)) errors.push(`${file}：status は published か draft にしてください。`);
    if (n.image && !existsSync(join(root, n.image))) errors.push(`${file}：画像 ${n.image} が見つかりません。`);
    // 本文の画像・サイト内リンクの行き先
    for (const m of n.body.matchAll(/!\[[^\]]*\]\(([^)\s]+)/g)) {
      if (!existsSync(join(root, m[1].replace(/^\//, '')))) errors.push(`${file}：本文の画像 ${m[1]} が見つかりません。`);
    }
    notes.push(n);
  }
  const slugs = new Set(notes.map((n) => n.slug));
  for (const n of notes) {
    for (const m of n.body.matchAll(/(?<!!)\[[^\]]*\]\((\/[^)\s]*)\)/g)) {
      const u = m[1].split('#')[0];
      const nm = /^\/notes\/([a-z0-9-]+)\/$/.exec(u);
      const ok = nm ? slugs.has(nm[1]) : existsSync(join(root, u.endsWith('/') ? `${u}index.html` : u)) || ['/tool.html', '/menu.html', '/index.html', '/ads.html', '/'].includes(u) || /^\/plans\/[a-z0-9-]+\/$/.test(u);
      if (!ok) errors.push(`content/notes/${n.slug}.md：リンク先 ${m[1]} が見つかりません。`);
    }
  }
  // 新しい順。同じ日付なら order（小さいほど先）、なければファイル名順
  const ord = (n) => (Number.isFinite(Number(n.order)) ? Number(n.order) : 999);
  notes.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : ord(a) - ord(b) || a.slug.localeCompare(b.slug)));
  return { notes, errors };
}

// ---------------- 本文（Markdown のサブセット） ----------------
// ## 見出し / ### 小見出し / 段落 / - 箇条書き / 1. 番号つき / | 表 |
// ![説明](/assets/img/x.svg "キャプション")  … 1行で置くと図になる（SVGはページに埋め込む）
// > **ポイント** … 囲み（引用の形で書く）
// {{写真: 撮りたい写真の説明}} … ページには出さず、撮影リストに入る
// **太字** / [リンク](/tool.html)（/ から始めるとサイト内）
function inline(s, base) {
  let h = esc(s);
  h = h.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  h = h.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, url) => {
    const u = url.replace(/&amp;/g, '&');
    if (u.startsWith('/')) return `<a href="${esc(base + u.slice(1))}">${text}</a>`;
    return `<a href="${esc(u)}" target="_blank" rel="noopener">${text}</a>`;
  });
  return h;
}

function figure(alt, src, cap, ctx) {
  const path = src.replace(/^\//, '');
  let media;
  if (/\.svg$/.test(path) && ctx.root && existsSync(join(ctx.root, path))) {
    // SVG はページに埋め込む（サイトの文字が使え、拡大しても読める）。id は記事ごとに重ならないよう名前をつけ直す
    const pre = `${ctx.slug}-${ctx.fig++}-`;
    media = readFileSync(join(ctx.root, path), 'utf8').replace(/<\?xml[^>]*>/, '').trim()
      .replace(/\bid="([^"]+)"/g, `id="${pre}$1"`).replace(/url\(#([^)]+)\)/g, `url(#${pre}$1)`)
      .replace(/aria-label="[^"]*"/, `aria-label="${esc(alt)}"`);
  } else {
    media = `<img src="${esc(ctx.base + path)}" alt="${esc(alt)}" loading="lazy">`;
  }
  return `<figure class="note-figure">${media}${cap ? `<figcaption>${inline(cap, ctx.base)}</figcaption>` : ''}</figure>`;
}

export function renderMarkdown(md, { base = '', root = '', slug = 'note' } = {}) {
  const ctx = { base, root, slug, fig: 1 };
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out = [], toc = [], photos = [];
  let i = 0, h2n = 0;
  const isBlockStart = (l) => /^(#{2,3} |> ?|- |\d+\. |\||!\[|\{\{)/.test(l) || l.trim() === '';
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = /^\{\{写真[:：]\s*(.+?)\s*\}\}\s*$/.exec(l))) { photos.push(m[1]); i++; continue; }
    if ((m = /^## (.+)$/.exec(l))) { const id = `s${++h2n}`; toc.push({ id, text: m[1] }); out.push(`<h2 id="${id}">${inline(m[1], base)}</h2>`); i++; continue; }
    if ((m = /^### (.+)$/.exec(l))) { out.push(`<h3>${inline(m[1], base)}</h3>`); i++; continue; }
    if ((m = /^!\[([^\]]*)\]\((\S+?)(?:\s+"([^"]*)")?\)\s*$/.exec(l))) { out.push(figure(m[1], m[2], m[3], ctx)); i++; continue; }
    if (/^> ?/.test(l)) {
      const buf = [];
      while (i < lines.length && /^> ?/.test(lines[i])) buf.push(lines[i++].replace(/^> ?/, ''));
      let title = '';
      if (/^\*\*(.+)\*\*\s*$/.test(buf[0] || '')) title = buf.shift().replace(/^\*\*|\*\*\s*$/g, '');
      const inner = renderMarkdown(buf.join('\n'), { base, root, slug: `${slug}-q` }).html;
      out.push(`<aside class="note-point">${title ? `<p class="note-point__title">${inline(title, base)}</p>` : ''}${inner}</aside>`);
      continue;
    }
    if (/^- /.test(l) || /^\d+\. /.test(l)) {
      const ordered = /^\d+\. /.test(l);
      const re = ordered ? /^\d+\. / : /^- /;
      const items = [];
      while (i < lines.length && re.test(lines[i])) {
        let item = lines[i++].replace(re, '');
        while (i < lines.length && /^ {2,}\S/.test(lines[i])) item += ' ' + lines[i++].trim();
        items.push(`<li>${inline(item, base)}</li>`);
      }
      out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`);
      continue;
    }
    if (/^\|/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(rows[0]);
      const body = rows.slice(/^\|\s*:?-{2,}/.test(rows[1] || '') ? 2 : 1).map(cells);
      out.push(`<div class="note-table"><table class="kc-table"><thead><tr>${head.map((c) => `<th>${inline(c, base)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c, k) => (k === 0 && head[0] === '' ? `<th scope="row">${inline(c, base)}</th>` : `<td>${inline(c, base)}</td>`)).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    const buf = [l];
    i++;
    while (i < lines.length && !isBlockStart(lines[i])) buf.push(lines[i++]);
    out.push(`<p>${inline(buf.join(''), base)}</p>`);
  }
  return { html: out.join('\n'), toc, photos };
}

const plain = (md) => md.replace(/\{\{写真[^}]*\}\}|!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[\s|#>*\-]/g, '');
export const readMinutes = (md) => Math.max(1, Math.round(plain(md).length / 500));
const ymd = (d) => d.replace(/-/g, '.');
const SITE = 'https://kurashi-craft.com/';
// 検索エンジン向けの構造化データ（JSON-LD）。</script> が中に入らないよう < を逃がす
export const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
export const breadcrumb = (items) => ({ '@type': 'BreadcrumbList', itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })) });

// ---------------- 部品 ----------------
function depthMark(d) {
  const k = DEPTH_STEP[d] || 1;
  return `<span class="note-depth" title="深さ：${esc(d)}"><span class="note-depth__bars" aria-hidden="true">${[1, 2, 3].map((x) => `<i${x <= k ? ' class="on"' : ''}></i>`).join('')}</span>${esc(d)}</span>`;
}
function catTag(c) { return `<span class="kc-tag kc-tag--${CAT_TAG[c] || 'olive'}">${esc(c)}</span>`; }

export function noteCard(n, base = '', heading = 'h2') {
  return `<a class="kc-card kc-card--link note-card" href="${base}notes/${esc(n.slug)}/">
      ${n.image ? `<img class="kc-card__media" src="${base}${esc(n.image)}" alt="${esc(n.imageAlt || '')}" width="720" height="400" loading="lazy">` : ''}
      <div class="kc-card__body"><div class="note-card__meta">${catTag(n.category)}${depthMark(n.depth)}</div>
        <${heading} class="kc-heading note-card__title">${esc(n.title)}</${heading}>
        <p class="kc-small">${esc(n.summary)}</p>
        <p class="note-card__tags">${n.tags.map((t) => `<span>#${esc(t)}</span>`).join('')}</p></div></a>`;
}

/** トップページの「読みもの」に入れる、新しい記事3本 */
export function homeNotes(notes) {
  const list = notes.filter((n) => n.status === 'published').slice(0, 3);
  if (!list.length) return '<p class="kc-small">読みものは準備中です。</p>';
  return `<div class="notes">
      ${list.map((n) => noteCard(n, '', 'h3')).join('\n      ')}
    </div>
    <p class="notes__more"><a class="kc-btn" href="notes/">読みものをすべて見る →</a></p>`;
}

// ---------------- 一覧ページ（notes/index.html） ----------------
export function renderNotesIndex(notes, { head, header, footer }) {
  const base = '../';
  const list = notes.filter((n) => n.status === 'published');
  const cats = NOTE_CATEGORIES.filter((c) => list.some((n) => n.category === c));
  const tags = [...new Set(list.flatMap((n) => n.tags))].sort((a, b) => list.filter((n) => n.tags.includes(b)).length - list.filter((n) => n.tags.includes(a)).length || a.localeCompare(b, 'ja'));
  const chip = (label, attr, pressed) => `<button type="button" class="kc-chip kc-chip--pill" ${attr} aria-pressed="${pressed}">${label}</button>`;
  return `<!DOCTYPE html>
<html lang="ja">
<head>
${head({ title: '読みもの | 暮らしクラフト', description: '木と材料、道具、つくるコツ。DIYと家具づくりの「なるほど」を、図と写真で読みやすくまとめています。', path: 'notes/', base })}
${jsonLd({ '@context': 'https://schema.org', ...breadcrumb([['トップ', ''], ['読みもの', 'notes/']]) })}
<link rel="stylesheet" href="${base}assets/css/notes.css">
</head>
<body>

${header({ active: 'notes', base })}

<main class="kc-container">
  <p class="kc-label kc-muted" style="margin-top: 28px"><a href="${base}index.html" style="color: inherit">Top</a> / Notes</p>

  <section class="notes-intro">
    <div>
      <p class="kc-label">Notes</p>
      <h1 class="kc-display-xl" style="margin-top: 16px">読みもの</h1>
    </div>
    <p class="kc-lead">木のこと、道具のこと、つくるときのコツ。家具づくりがもう少し楽しくなる「なるほど」を集めています。はじめての人向けから、ちょっとマニアックな話まで。</p>
  </section>

  <div class="notes-filter" role="group" aria-label="絞り込み">
    <div class="notes-filter__row"><span class="kc-label kc-muted">Category</span>
      ${chip('すべて', 'data-f="cat" data-v=""', 'true')}
      ${cats.map((c) => chip(esc(c), `data-f="cat" data-v="${esc(c)}"`, 'false')).join('\n      ')}
    </div>
    <div class="notes-filter__row"><span class="kc-label kc-muted">Depth</span>
      ${NOTE_DEPTHS.map((d) => chip(esc(d), `data-f="depth" data-v="${esc(d)}"`, 'false')).join('\n      ')}
    </div>
    <div class="notes-filter__row notes-filter__tags"><span class="kc-label kc-muted">Tag</span>
      ${tags.map((t) => chip(`#${esc(t)}`, `data-f="tag" data-v="${esc(t)}"`, 'false')).join('\n      ')}
    </div>
  </div>
  <p class="notes-count" id="notes-count" aria-live="polite">${list.length}件</p>

  <ul class="notes-grid" id="notes-grid">
    ${list.map((n) => `<li data-cat="${esc(n.category)}" data-depth="${esc(n.depth)}" data-tags="${esc(n.tags.join('|'))}">${noteCard(n, base)}</li>`).join('\n    ')}
  </ul>
  <p class="notes-empty" id="notes-empty" hidden>この条件の記事は、まだありません。<button type="button" class="kc-btn kc-btn--text" id="notes-clear">絞り込みを外す</button></p>
</main>

${footer({ base })}

<script>
  // 絞り込み：カテゴリ・深さ・タグを組み合わせて使える。?cat=…&depth=…&tag=… で開くと、その条件で表示
  (function () {
    var state = { cat: '', depth: '', tag: '' };
    try { var q = new URLSearchParams(location.search); ['cat', 'depth', 'tag'].forEach(function (k) { if (q.get(k)) state[k] = q.get(k); }); } catch (e) {}
    var items = [].slice.call(document.querySelectorAll('#notes-grid > li'));
    var btns = [].slice.call(document.querySelectorAll('[data-f]'));
    function apply() {
      var n = 0;
      items.forEach(function (li) {
        var ok = (!state.cat || li.dataset.cat === state.cat) && (!state.depth || li.dataset.depth === state.depth) && (!state.tag || li.dataset.tags.split('|').indexOf(state.tag) >= 0);
        li.hidden = !ok; if (ok) n++;
      });
      btns.forEach(function (b) { b.setAttribute('aria-pressed', String(state[b.dataset.f] === b.dataset.v)); });
      document.getElementById('notes-count').textContent = n + '件';
      document.getElementById('notes-empty').hidden = n > 0;
    }
    btns.forEach(function (b) {
      b.addEventListener('click', function () {
        var f = b.dataset.f;
        state[f] = (f === 'cat') ? b.dataset.v : (state[f] === b.dataset.v ? '' : b.dataset.v);
        apply();
      });
    });
    document.getElementById('notes-clear').addEventListener('click', function () { state = { cat: '', depth: '', tag: '' }; apply(); });
    apply();
  })();
</script>
</body>
</html>
`;
}

// ---------------- 記事ページ（notes/<slug>/index.html） ----------------
export function renderNote(n, notes, { head, header, footer, root }) {
  const base = '../../';
  const { html, toc } = renderMarkdown(n.body, { base, root, slug: n.slug });
  const others = notes.filter((x) => x.slug !== n.slug && x.status === 'published');
  const score = (x) => x.tags.filter((t) => n.tags.includes(t)).length * 2 + (x.category === n.category ? 1 : 0);
  const related = others.map((x) => [score(x), x]).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, x]) => x);
  return `<!DOCTYPE html>
<html lang="ja">
<head>
${head({ title: `${n.title} | 暮らしクラフト`, description: n.summary, path: `notes/${n.slug}/`, base })}
<meta property="og:type" content="article">
<meta property="article:published_time" content="${esc(n.date)}">
${jsonLd({ '@context': 'https://schema.org', '@graph': [
    { '@type': 'Article', headline: n.title, description: n.summary, datePublished: n.date, dateModified: n.updated || n.date, inLanguage: 'ja',
      mainEntityOfPage: SITE + `notes/${n.slug}/`, articleSection: n.category, keywords: n.tags.join(', '),
      author: { '@type': 'Organization', name: '暮らしクラフト', url: SITE }, publisher: { '@id': SITE + '#organization' } },
    breadcrumb([['トップ', ''], ['読みもの', 'notes/'], [n.title, `notes/${n.slug}/`]]) ] })}
<link rel="stylesheet" href="${base}assets/css/notes.css">
</head>
<body>

${header({ active: 'notes', base })}

<main class="kc-container">
  <p class="kc-label kc-muted" style="margin-top: 28px"><a href="${base}index.html" style="color: inherit">Top</a> / <a href="${base}notes/" style="color: inherit">Notes</a> / <a href="${base}notes/?cat=${encodeURIComponent(n.category)}" style="color: inherit">${esc(n.category)}</a></p>

  <article class="note">
    <header class="note__head">
      <div class="note-card__meta">${catTag(n.category)}${depthMark(n.depth)}</div>
      <h1 class="kc-display note__title">${esc(n.title)}</h1>
      <p class="kc-lead note__lead">${esc(n.summary)}</p>
      <p class="note__info"><time datetime="${esc(n.date)}">${ymd(n.date)}</time><span>読む時間 約${readMinutes(n.body)}分</span></p>
    </header>

    ${toc.length >= 3 ? `<nav class="note-toc" aria-label="この記事の目次"><p class="kc-label">Contents</p><ol>${toc.map((t) => `<li><a href="#${t.id}">${esc(t.text.replace(/\*\*/g, ''))}</a></li>`).join('')}</ol></nav>` : ''}

    <div class="note__body">
${html}
    </div>

    <footer class="note__foot">
      <p class="note-card__tags">${n.tags.map((t) => `<a href="${base}notes/?tag=${encodeURIComponent(t)}">#${esc(t)}</a>`).join('')}</p>
    </footer>
  </article>

  <aside class="note-cta">
    <div><p class="kc-label">Try it</p><p class="note-cta__title">寸法が決まったら、板取り図へ。</p><p class="kc-small">部材の寸法を入れるだけで、必要な板の枚数と切り方がわかります。</p></div>
    <div class="kc-row" style="gap: 12px; flex-wrap: wrap"><a class="kc-btn kc-btn--primary" href="${base}tool.html">板取り図をつくる →</a><a class="kc-btn" href="${base}menu.html">設計図メニュー</a></div>
  </aside>

  ${related.length ? `<section class="note-related" aria-labelledby="h-related">
    <h2 id="h-related" class="kc-heading">あわせて読みたい</h2>
    <ul class="notes-grid">${related.map((x) => `<li>${noteCard(x, base, 'h3')}</li>`).join('')}</ul>
  </section>` : ''}

  <p style="margin: 40px 0 96px"><a class="kc-btn kc-btn--text" href="${base}notes/">← 読みもの一覧へ</a></p>
</main>

${footer({ base })}
</body>
</html>
`;
}

/** 写真の撮影リスト（記事ごと） */
export function photoList(notes, root) {
  const lines = ['# 読みもの 写真の撮影リスト', '', '`node tools/build.mjs` で自動で作られます。撮った写真は assets/img/notes/ に置き、記事の {{写真: …}} の行を ![説明](/assets/img/notes/ファイル名.jpg) に書き換えてください。', ''];
  for (const n of notes) {
    const { photos } = renderMarkdown(n.body, { root, slug: n.slug });
    if (!photos.length) continue;
    lines.push(`## ${n.title}（content/notes/${n.slug}.md）`, '');
    photos.forEach((p) => lines.push(`- [ ] ${p}`));
    lines.push('');
  }
  return lines.join('\n');
}
