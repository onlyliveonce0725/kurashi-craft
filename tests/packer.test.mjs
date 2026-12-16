// 実行: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { oldPack } from './old-packer.mjs';

const require = createRequire(import.meta.url);
const { pack, escapeHtml } = require('../assets/js/packer.js');

const STOCK = { length: 1820, width: 910 };

/** 重なり・はみ出し・ノコ目より狭いすき間がないかを調べる */
function geometryProblems(result) {
  const probs = [];
  const { stockLen: L, stockWid: W, kerf } = result.input;
  for (const sh of result.sheets) {
    const it = sh.items;
    for (const a of it) {
      if (a.x < -1e-6 || a.y < -1e-6 || a.x + a.len > L + 1e-6 || a.y + a.wid > W + 1e-6) probs.push(`sheet${sh.index} ${a.name} はみ出し`);
    }
    for (let i = 0; i < it.length; i++) for (let j = i + 1; j < it.length; j++) {
      const a = it[i], b = it[j];
      const gx = Math.max(b.x - (a.x + a.len), a.x - (b.x + b.len));
      const gy = Math.max(b.y - (a.y + a.wid), a.y - (b.y + b.wid));
      if (gx < -1e-6 && gy < -1e-6) probs.push(`sheet${sh.index} 重なり ${a.name}/${b.name}`);
      else if (Math.max(gx, gy) < kerf - 1e-6) probs.push(`sheet${sh.index} すき間不足 ${a.name}/${b.name} ${Math.max(gx, gy)}`);
    }
  }
  return probs;
}

/** 新旧で同じ配置になるかを比べる（以前のコードは x が幅方向） */
function sameAsOld(parts, kerf = 3, stock = STOCK) {
  const cut = [];
  parts.forEach((p, i) => { for (let k = 0; k < p.qty; k++) cut.push({ name: p.name || `部材 ${i + 1}`, l: p.length, w: p.width, area: p.length * p.width }); });
  const old = oldPack(stock.length, stock.width, kerf, cut);
  const now = pack({ stock, kerf, parts });
  assert.ok(now.ok, now.errors.join(' '));
  assert.equal(now.sheets.length, old.bins.length, 'シート枚数');
  old.bins.forEach((bin, bi) => {
    const a = bin.items.map((it) => [it.name, it.node.y, it.node.x, it.node.l, it.node.w].join(':')).sort();
    const b = now.sheets[bi].items.map((it) => [it.name, it.x, it.y, it.len, it.wid].join(':')).sort();
    assert.deepEqual(b, a, `シート${bi + 1} の配置`);
  });
  return now;
}

test('初期値（天板1・棚板4）は以前と同じ配置', () => {
  const r = sameAsOld([{ name: '天板', length: 1200, width: 600, qty: 1 }, { name: '棚板', length: 600, width: 300, qty: 4 }]);
  assert.equal(r.stats.sheetCount, 1);
  assert.deepEqual(geometryProblems(r), []);
});

test('混在パターン・回転・ぴったり系も以前と同じ', () => {
  sameAsOld([{ name: '側板', length: 900, width: 300, qty: 2 }, { name: '棚', length: 600, width: 280, qty: 5 }, { name: '天板', length: 620, width: 320, qty: 1 }, { name: '背板', length: 900, width: 600, qty: 1 }]);
  sameAsOld([{ name: 'Tall', length: 900, width: 1800, qty: 1 }]);
  sameAsOld([{ name: 'Half', length: 910, width: 910, qty: 2 }]);
  sameAsOld([{ name: 'H', length: 908, width: 910, qty: 2 }]);
  sameAsOld([{ name: 'S', length: 300, width: 300, qty: 40 }]);
});

test('ランダムな入力 300 通りで以前と同じ配置、重なりなし', () => {
  let seed = 42;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let t = 0; t < 300; t++) {
    const n = 1 + Math.floor(rnd() * 6);
    const parts = Array.from({ length: n }, (_, i) => ({ name: `P${i}`, length: 50 + Math.floor(rnd() * 1700), width: 30 + Math.floor(rnd() * 870), qty: 1 + Math.floor(rnd() * 6) }));
    const r = sameAsOld(parts, [0, 2.5, 3, 5][t % 4]);
    assert.deepEqual(geometryProblems(r), [], `ケース ${t}`);
  }
});

test('小数（刃厚 2.5mm、部材 450.5mm）を受け付ける', () => {
  const r = pack({ stock: STOCK, kerf: '2.5', parts: [{ name: 'A', length: '450.5', width: '300', qty: '2' }] });
  assert.ok(r.ok);
  assert.equal(r.input.kerf, 2.5);
  assert.equal(r.sheets[0].items[0].len, 450.5);
});

test('部材が多くても止まらない（50 × 50 を 1200 枚）', () => {
  const r = pack({ stock: STOCK, kerf: 3, parts: [{ name: 'C', length: 50, width: 50, qty: 1200 }] });
  assert.ok(r.ok);
  assert.equal(r.stats.pieceCount, 1200);
  assert.deepEqual(geometryProblems(r), []);
  // 1枚に 34 × 17 = 578 個入るので 3 枚
  assert.equal(r.stats.sheetCount, 3);
});

test('原板より大きい部材はわかりやすいエラーにする', () => {
  const r = pack({ stock: STOCK, kerf: 3, parts: [{ name: 'Big', length: 1900, width: 600, qty: 1 }] });
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /「Big」.*原板.*より大きい/);
});

test('空の行は無視し、半端な行はエラーにする', () => {
  const ok = pack({ stock: STOCK, kerf: 3, parts: [{ name: 'A', length: 600, width: 300, qty: 1 }, { name: '', length: '', width: '', qty: '' }, { name: '', length: '', width: '', qty: '1' }] });
  assert.ok(ok.ok);
  const ng = pack({ stock: STOCK, kerf: 3, parts: [{ name: 'A', length: 600, width: '', qty: 1 }] });
  assert.equal(ng.ok, false);
  const none = pack({ stock: STOCK, kerf: 3, parts: [] });
  assert.equal(none.ok, false);
});

test('枚数は整数のみ・刃厚はマイナス不可', () => {
  assert.equal(pack({ stock: STOCK, kerf: 3, parts: [{ name: 'A', length: 600, width: 300, qty: 1.5 }] }).ok, false);
  assert.equal(pack({ stock: STOCK, kerf: -1, parts: [{ name: 'A', length: 600, width: 300, qty: 1 }] }).ok, false);
});

test('全角数字も受け付ける', () => {
  const r = pack({ stock: { length: '１８２０', width: '９１０' }, kerf: '３', parts: [{ name: 'A', length: '６００', width: '３００', qty: '２' }] });
  assert.ok(r.ok);
  assert.equal(r.stats.pieceCount, 2);
});

test('ツーバイ材（2×4・6F）も長さ方向の切り分けとして計算できる', () => {
  const r = pack({ stock: { length: 1820, width: 89 }, kerf: 3, parts: [{ name: '脚', length: 450, width: 89, qty: 4 }, { name: '貫', length: 300, width: 89, qty: 2 }] });
  assert.ok(r.ok);
  assert.deepEqual(geometryProblems(r), []);
  // 450×4 + 300×2 + ノコ目 = 2400 を超えるので 2 本
  assert.equal(r.stats.sheetCount, 2);
});

test('名前欄の HTML は文字として表示される', () => {
  assert.equal(escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
});

test('回転させない設定：部材は向きを変えずに置く', () => {
  const r = pack({ stock: STOCK, kerf: 3, allowRotate: false, parts: [{ name: 'A', length: 300, width: 600, qty: 4 }, { name: 'B', length: 800, width: 200, qty: 3 }] });
  assert.ok(r.ok);
  for (const sh of r.sheets) for (const it of sh.items) assert.equal(it.rotated, false);
  assert.deepEqual(geometryProblems(r), []);
});

test('回転させないと入らない部材はわかりやすいエラーにする', () => {
  const r = pack({ stock: STOCK, kerf: 3, allowRotate: false, parts: [{ name: '縦長', length: 900, width: 1500, qty: 1 }] });
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /回転させないと/);
  assert.ok(pack({ stock: STOCK, kerf: 3, parts: [{ name: '縦長', length: 900, width: 1500, qty: 1 }] }).ok);
});

test('使える残材は部材と重ならず、原板の中にある', () => {
  const r = pack({ stock: STOCK, kerf: 3, parts: [{ name: '天板', length: 1200, width: 600, qty: 1 }] });
  const sh = r.sheets[0];
  assert.ok(sh.offcuts.length >= 1);
  for (const o of sh.offcuts) {
    assert.ok(Math.min(o.len, o.wid) >= 100);
    assert.ok(o.x + o.len <= 1820 + 1e-6 && o.y + o.wid <= 910 + 1e-6);
    for (const it of sh.items) {
      const gx = Math.max(o.x - (it.x + it.len), it.x - (o.x + o.len));
      const gy = Math.max(o.y - (it.y + it.wid), it.y - (o.y + o.wid));
      assert.ok(!(gx < -1e-6 && gy < -1e-6), '残材が部材と重なっている');
    }
  }
});

// ---------------- 切る順番 ----------------
/** 切る順番どおりに、板を本当に切っていけるか（お店の人が図のとおりに切れるか）を確かめる。
 *  ・どのカットも「いま手もとにある1枚の板」をまるごと横断している
 *  ・最後には、部材が1つずつ別々の板になっている（余りはノコ目より狭い切れ端だけ） */
function cutProblems(result) {
  const probs = [];
  const { kerf } = result.input;
  const eq = (a, b) => Math.abs(a - b) < 1e-6;
  for (const sh of result.sheets) {
    let boards = [{ x0: 0, y0: 0, x1: sh.length, y1: sh.width }];
    sh.cuts.forEach((c, i) => {
      if (c.no !== i + 1) probs.push(`sheet${sh.index} 番号の飛び：${c.no}`);
      const k = boards.findIndex((b) => eq(b.x0, c.x0) && eq(b.y0, c.y0) && eq(b.x1, c.x1) && eq(b.y1, c.y1));
      if (k < 0) { probs.push(`sheet${sh.index} カット${c.no}：切る板が手もとにない`); return; }
      const b = boards[k];
      const parts = c.dir === 'h'
        ? [{ ...b, y1: c.at }, { ...b, y0: c.at + kerf }]
        : [{ ...b, x1: c.at }, { ...b, x0: c.at + kerf }];
      if (!eq(c.offset, c.dir === 'h' ? c.at - b.y0 : c.at - b.x0)) probs.push(`sheet${sh.index} カット${c.no}：端からの距離が違う`);
      boards.splice(k, 1, ...parts.filter((p) => p.x1 - p.x0 > 1e-6 && p.y1 - p.y0 > 1e-6));
    });
    for (const it of sh.items) {
      const inside = boards.filter((b) => it.x >= b.x0 - 1e-6 && it.y >= b.y0 - 1e-6 && it.x + it.len <= b.x1 + 1e-6 && it.y + it.wid <= b.y1 + 1e-6);
      if (inside.length !== 1) { probs.push(`sheet${sh.index} ${it.name}：切り離されていない`); continue; }
      const b = inside[0];
      const others = sh.items.filter((o) => o !== it && o.x < b.x1 && o.x + o.len > b.x0 && o.y < b.y1 && o.y + o.wid > b.y0);
      if (others.length) probs.push(`sheet${sh.index} ${it.name}：ほかの部材とつながったまま`);
      if (b.x1 - (it.x + it.len) > kerf + 1e-6 || b.y1 - (it.y + it.wid) > kerf + 1e-6 || it.x - b.x0 > 1e-6 || it.y - b.y0 > 1e-6) probs.push(`sheet${sh.index} ${it.name}：寸法どおりに切れない（${b.x1 - b.x0}×${b.y1 - b.y0}）`);
    }
  }
  return probs;
}

test('3段シェルフ：13回のカットで、全部の部材が寸法どおりに切り出せる', () => {
  const r = pack({ stock: STOCK, kerf: 3, allowRotate: false, parts: [
    { code: 'A', name: '側板', length: 900, width: 300, qty: 2 },
    { code: 'B', name: '棚板', length: 570, width: 300, qty: 4 },
    { code: 'C', name: '幕板', length: 570, width: 80, qty: 2 }
  ] });
  assert.equal(r.stats.sheetCount, 1);
  assert.equal(r.sheets[0].cuts.length, 13);
  assert.deepEqual(cutProblems(r), []);
  assert.deepEqual({ dir: r.sheets[0].cuts[0].dir, offset: r.sheets[0].cuts[0].offset, length: r.sheets[0].cuts[0].length }, { dir: 'h', offset: 300, length: 1820 });
});

test('切る順番：ランダムな部材表 300通りでも、図のとおりに切っていける', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let t = 0; t < 300; t++) {
    const parts = Array.from({ length: 1 + Math.floor(rnd() * 6) }, (_, i) => ({ name: `p${i}`, length: 40 + Math.floor(rnd() * 1200), width: 30 + Math.floor(rnd() * 600), qty: 1 + Math.floor(rnd() * 4) }));
    const kerf = [0, 1.5, 3, 5][Math.floor(rnd() * 4)];
    const r = pack({ stock: STOCK, kerf, allowRotate: rnd() < 0.7, parts });
    if (!r.ok) continue;
    assert.deepEqual(cutProblems(r), [], `ケース${t}：${JSON.stringify({ kerf, parts })}`);
  }
});
