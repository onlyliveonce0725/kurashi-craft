// 実行: node --test tests/build.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlans, renderMenu, renderPlan, describeCuts, packPlan, planSteps, loadShop, shopBlock, injectShop, renderAds } from '../tools/build.mjs';
import { createRequire } from 'node:module';
const { pack } = createRequire(import.meta.url)('../assets/js/packer.js');
import { readFileSync, existsSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function sandbox(index, files) {
  const d = mkdtempSync(join(tmpdir(), 'kc-'));
  mkdirSync(join(d, 'plans'));
  cpSync(join(ROOT, 'assets'), join(d, 'assets'), { recursive: true });
  writeFileSync(join(d, 'plans/index.json'), JSON.stringify(index));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(d, 'plans', name), typeof body === 'string' ? body : JSON.stringify(body));
  return d;
}
const ok = { id: 'a', title: 'A', status: 'soon', category: '収納・棚', material: '合板', summary: 's', image: 'assets/img/illust/m_box.svg' };

test('いまの作品データはすべて正しい', () => {
  const r = loadPlans();
  assert.deepEqual(r.errors, []);
  assert.equal(r.plans.length, 6);
});

test('書き間違いはファイル名つきの日本語で知らせる', () => {
  const d = sandbox(['a', 'b', 'c', 'a', 'Bad_ID'], {
    'a.json': ok,
    'b.json': { ...ok, id: 'x', status: 'later', category: '照明' },
    'c.json': '{ "id": "c", ',
  });
  const errs = loadPlans(d).errors.join('\n');
  assert.match(errs, /plans\/b\.json：中の id（x）がファイル名と違います/);
  assert.match(errs, /plans\/b\.json：status は/);
  assert.match(errs, /plans\/b\.json：category は/);
  assert.match(errs, /plans\/c\.json：JSON の書き方に誤り/);
  assert.match(errs, /「a」が2回/);
  assert.match(errs, /「Bad_ID」は id に使えません/);
});

test('画像がない・必要な項目が空', () => {
  const d = sandbox(['a'], { 'a.json': { ...ok, image: 'assets/img/none.svg', summary: '' } });
  const errs = loadPlans(d).errors.join('\n');
  assert.match(errs, /画像 assets\/img\/none\.svg が見つかりません/);
  assert.match(errs, /「summary」が空です/);
});

test('メニュー：準備中は帯つき・リンクなし、公開はリンク、非表示（draft）は出さない', () => {
  const html = renderMenu([ok, { ...ok, id: 'b', title: 'B', status: 'published' }, { ...ok, id: 'c', title: 'C', status: 'draft' }]);
  assert.match(html, /kc-soon__band/);
  assert.match(html, /href="plans\/b\/"/);
  assert.doesNotMatch(html, /class="kc-heading">C</);
  assert.match(html, /class="kc-heading">B</);
  assert.match(html, /2件/);
});

test('メニュー：名前に書いた HTML は文字として出す', () => {
  const html = renderMenu([{ ...ok, title: '<script>alert(1)</script>' }]);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;/);
});

// ---------------- 作品ページ ----------------
const shelf = () => JSON.parse(readFileSync(join(ROOT, 'plans/shelf-3tier.json'), 'utf8'));

test('作品ページ：3段シェルフの設計図・木取り図・材料・つくり方がそろう', () => {
  const { plans } = loadPlans();
  const html = renderPlan(shelf(), plans);
  assert.match(html, /<h1[^>]*>3段シェルフ<\/h1>/);
  assert.equal((html.match(/<li(?: class="is-stack")?><span class="cut-no"/g) || []).length, 10, '切る順番が10工程（重ねて切る3工程を含む）');
  assert.equal((html.match(/<li class="is-stack">/g) || []).length, 3);
  assert.match(html, /13回<span[^>]*>（重ねて切れば 10回）/);
  assert.equal((html.match(/class="cut-badge"/g) || []).length, 13, '図の番号が13個');
  assert.match(html, /ラワン合板 15mm（サブロク 1820 × 910） <span style="white-space: nowrap">× 1枚<\/span>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/kurashi-craft.com\/plans\/shelf-3tier\/">/);
  assert.equal((html.match(/class="step-card"/g) || []).length, 6);
  // 部材表の数と、木取り図に並んだ数が合っている
  const r = packPlan(shelf());
  assert.equal(r.stats.pieceCount, shelf().parts.reduce((a, p) => a + p.qty, 0));
});

test('作品ページ：リンクと画像はすべて実在するファイルを指す', () => {
  const { plans } = loadPlans();
  const html = renderPlan(shelf(), plans);
  const here = join(ROOT, 'plans/shelf-3tier');
  const refs = [...html.matchAll(/(?:href|src)="([^"#]+)/g)].map((m) => m[1].replace(/&amp;/g, '&')).filter((u) => !/^https?:/.test(u));
  assert.ok(refs.length > 10);
  for (const u of refs) {
    const path = join(here, u.split('?')[0]);
    assert.ok(existsSync(path.endsWith('/') ? join(path, 'index.html') : path), `見つからない：${u}`);
  }
});

test('作品ページ：ツールへのリンクに部材表がそのまま入る', () => {
  const html = renderPlan(shelf(), []);
  const href = html.match(/href="(\.\.\/\.\.\/tool\.html\?[^"]+)"/)[1].replace(/&amp;/g, '&');
  const q = new URLSearchParams(href.split('?')[1]);
  assert.equal(q.get('stock'), '3x6');
  assert.equal(q.get('grain'), '1');
  assert.deepEqual(JSON.parse(q.get('p')), [['A 側板', 900, 300, 2], ['B 棚板', 570, 300, 4], ['C 幕板', 570, 80, 2]]);
});

test('切る順番の文：最初は原板を横に、端の切りそろえには注記がつく', () => {
  const r = packPlan(shelf());
  const cuts = describeCuts(r.sheets[0], 3);
  assert.equal(cuts[0].text, '原板（1820 × 910）を、上の端から');
  assert.ok(cuts.filter((c) => c.trim).length >= 2);
  assert.ok(cuts.filter((c) => !c.trim).every((c) => c.note === ''));
});

test('公開する作品に必要な項目が足りないと止まる', () => {
  const bad = { ...ok, status: 'published' };
  const big = { ...shelf(), id: 'b', drawing: 'assets/img/plans/nai.svg', parts: [{ code: 'A', name: '大きすぎ', length: 3000, width: 300, qty: 1 }] };
  const d = sandbox(['a', 'b'], { 'a.json': bad, 'b.json': big });
  const r = loadPlans(d);
  const all = r.errors.join('\n');
  assert.match(all, /plans\/a\.json：公開（published）には「size/);
  assert.match(all, /plans\/a\.json：公開（published）には「parts」/);
  assert.match(all, /plans\/b\.json：設計図 assets\/img\/plans\/nai\.svg が見つかりません/);
  assert.match(all, /plans\/b\.json：部材が原板に入りません/);
});

test('重ねて切る工程：どの工程でも、重ねる板がすべて手もとにそろっている（300通り）', () => {
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const eq = (a, b) => Math.abs(a - b) < 1e-6;
  let stacked = 0;
  for (let t = 0; t < 300; t++) {
    const parts = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, i) => ({ name: `p${i}`, length: 100 + Math.floor(rnd() * 900), width: 50 + Math.floor(rnd() * 400), qty: 1 + Math.floor(rnd() * 6) }));
    const kerf = [0, 3, 5][Math.floor(rnd() * 3)];
    const r = pack({ stock: { length: 1820, width: 910 }, kerf, allowRotate: rnd() < 0.5, parts });
    if (!r.ok) continue;
    for (const sh of r.sheets) {
      const steps = planSteps(sh, kerf);
      assert.equal(steps.reduce((a, g) => a + g.cuts.length, 0), sh.cuts.length, `ケース${t}：カットの数が合わない`);
      let boards = [{ x0: 0, y0: 0, x1: sh.length, y1: sh.width }];
      for (const g of steps) {
        if (g.cuts.length > 1) stacked++;
        const sig = new Set(g.cuts.map((c) => [c.dir, c.offset, c.x1 - c.x0, c.y1 - c.y0].join('|')));
        assert.equal(sig.size, 1, `ケース${t}：同じ工程に違う切り方が混ざっている`);
        for (const c of g.cuts) {
          const k = boards.findIndex((b) => eq(b.x0, c.x0) && eq(b.y0, c.y0) && eq(b.x1, c.x1) && eq(b.y1, c.y1));
          assert.ok(k >= 0, `ケース${t} 工程${g.step}：板がまだ手もとにない`);
          const b = boards.splice(k, 1)[0];
          const a = c.dir === 'h' ? [{ ...b, y1: c.at }, { ...b, y0: c.at + kerf }] : [{ ...b, x1: c.at }, { ...b, x0: c.at + kerf }];
          boards.push(...a.filter((p) => p.x1 - p.x0 > 1e-6 && p.y1 - p.y0 > 1e-6));
        }
      }
    }
  }
  assert.ok(stacked > 20, '重ねて切る工程が実際に出てくる');
});

// ---------------- 道具の紹介（アフィリエイト） ----------------
test('いまの道具リストと、作品からの参照はすべて正しい', () => {
  const { plans } = loadPlans();
  const r = loadShop(undefined, plans);
  assert.deepEqual(r.errors, []);
  assert.ok(r.byId.size >= 10);
});

test('道具リストの書き間違いは、ファイル名つきで知らせる', () => {
  const d = sandbox(['a'], { 'a.json': { ...ok, recommend: ['nai'] } });
  mkdirSync(join(d, 'data'));
  writeFileSync(join(d, 'data/shop.json'), JSON.stringify({
    slots: { home: { items: ['x', 'missing'] } },
    products: [
      { id: 'x', name: 'X', category: '測る', why: 'w', keyword: 'k', amazon: 'https://evil.example.com/?tag=1', rakuten: 'http://hb.afl.rakuten.co.jp/x' },
      { id: 'x', name: 'X2', category: 'その他', why: 'w', keyword: 'k' }
    ]
  }));
  const { plans } = loadPlans(d);
  const all = loadShop(d, plans).errors.join('\n');
  assert.match(all, /amazon は Amazon の https のリンク/);
  assert.match(all, /rakuten は 楽天 の https のリンク/);
  assert.match(all, /id「x」が重なっています/);
  assert.match(all, /category は/);
  assert.match(all, /slots\.home：商品「missing」/);
  assert.match(all, /plans\/a\.json：recommend：商品「nai」/);
});

test('紹介ブロック：PRの印・広告の説明・rel="sponsored" がつく。商品がなければ自サイト案内', () => {
  const { byId } = loadShop();
  const html = shopBlock({ title: 'T', items: ['level', 'clamp'], byId });
  assert.match(html, /class="kc-shop__pr">PR</);
  assert.match(html, /広告（アフィリエイトリンク）です/);
  const links = html.match(/<a [^>]*target="_blank"[^>]*>/g);
  assert.equal(links.length, 4);
  links.forEach((a) => assert.match(a, /rel="sponsored nofollow noopener"/));
  // 未設定のあいだは、紹介料のつかない検索ページ
  assert.match(html, /https:\/\/www\.amazon\.co\.jp\/s\?k=/);
  const empty = shopBlock({ title: 'T', items: [], byId });
  assert.match(empty, /class="kc-ad"/);
  assert.doesNotMatch(empty, /sponsored/);
});

test('アフィリエイトリンクを貼ると、そのリンクがそのまま使われる', () => {
  const byId = new Map([['m', { id: 'm', name: 'M', category: '測る', why: 'w', keyword: 'k', amazon: 'https://amzn.to/abc', rakuten: 'https://hb.afl.rakuten.co.jp/hgc/xyz/' }]]);
  const html = shopBlock({ title: 'T', items: ['m'], byId });
  assert.match(html, /href="https:\/\/amzn\.to\/abc"/);
  assert.match(html, /href="https:\/\/hb\.afl\.rakuten\.co\.jp\/hgc\/xyz\/"/);
});

test('手書きページの広告枠は、何度書き出しても1つだけ', () => {
  const base = '<main>\n<!-- kc:shop:home -->\n<!-- /kc:shop -->\n</main>';
  const once = injectShop(base, 'home', '<aside>A</aside>');
  const twice = injectShop(once, 'home', '<aside>A</aside>');
  assert.equal(once, twice);
  assert.throws(() => injectShop('<main></main>', 'home', 'x'), /kc:shop:home/);
  for (const f of ['index.html', 'tool.html']) assert.equal((readFileSync(join(ROOT, f), 'utf8').match(/<!-- kc:shop:/g) || []).length, 1, f);
});

test('Amazonの決まった文言は、参加を有効にしたときだけ出る', () => {
  assert.doesNotMatch(renderAds({ live: true, programs: { amazon: { enabled: false } } }), /適格販売により収入を得ています/);
  assert.match(renderAds({ live: true, programs: { amazon: { enabled: true } } }), /Amazonのアソシエイトとして、暮らしクラフトは適格販売により収入を得ています。/);
});

test('作品ページ（紹介をオンにしたとき）：材料と道具に購入リンク、ページ上部に広告の表示', () => {
  const { plans } = loadPlans();
  const sd = loadShop(undefined, plans);
  const html = renderPlan(shelf(), plans, { ...sd, active: sd.byId, live: true });
  assert.match(html, /このページには広告（アフィリエイトリンク）を含みます/);
  assert.ok((html.match(/class="kc-buy__a"/g) || []).length >= 16);
  assert.match(html, /class="kc-shop"/);
});

test('紹介がオフ（live: false）のあいだは、どのページにも広告リンクが出ない', () => {
  const { plans } = loadPlans();
  const sd = loadShop(undefined, plans);
  assert.equal(sd.live, false, '公開時はオフ');
  assert.equal(sd.warnings.length, 0);
  const pages = [renderPlan(shelf(), plans, sd), readFileSync(join(ROOT, 'index.html'), 'utf8'), readFileSync(join(ROOT, 'tool.html'), 'utf8')];
  for (const html of pages) {
    assert.doesNotMatch(html, /sponsored|kc-shop__item|kc-buy__a|アフィリエイトリンク/);
  }
  assert.match(pages[0], /class="kc-ad"/);
  assert.match(renderAds(sd.shop), /現在、暮らしクラフトに広告は掲載していません/);
});
