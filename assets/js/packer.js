/*
 * 暮らしクラフト 板取り計算（ツールと作品ページで共通）
 *
 * 座標の決まり：
 *   x = 原板の「長さ」方向（左 → 右）、y = 原板の「幅」方向（上 → 下）、単位 mm
 *   部材の len は x 方向、wid は y 方向の寸法（回転したときは入れ替わる）
 *
 * 配置のしかた（以前の index.html と同じ結果になるように移植）：
 *   1. 部材を面積の大きい順に並べる
 *   2. 1枚目の原板から順に、入る部材を大きい順に入れていく
 *   3. どの原板にも入らない部材が残ったら、新しい原板を足す
 *   空き領域の選び方は「余りが最も小さい場所」、切り分けはギロチンカット
 *   （端から端まで一直線に切れる配置）で、切った側にノコ目の幅を空ける。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KCPacker = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EPS = 1e-9;

  /** 入力の数値を読む。全角数字・カンマ付きもそのまま受ける */
  function toNumber(v) {
    if (typeof v === 'number') return v;
    if (v == null) return NaN;
    const s = String(v).trim()
      .replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/,/g, '');
    if (s === '') return NaN;
    return Number(s);
  }

  /** 画面に出す文字を安全にする（名前欄に HTML を書かれても実行されない） */
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /**
   * 入力を確かめて、計算できる形にそろえる。
   * 問題があれば errors に日本語の文を入れて返す（例外は投げない）。
   */
  function validate(input) {
    const errors = [];
    const stockLen = toNumber(input.stock && input.stock.length);
    const stockWid = toNumber(input.stock && input.stock.width);
    const kerf = input.kerf == null || input.kerf === '' ? 3 : toNumber(input.kerf);
    const allowRotate = input.allowRotate !== false; // 木目をそろえたいときは false

    if (!(stockLen > 0)) errors.push('原板の長さを正しく入れてください。');
    if (!(stockWid > 0)) errors.push('原板の幅を正しく入れてください。');
    if (!(kerf >= 0)) errors.push('刃厚（ノコ目）は 0 以上の数で入れてください。');
    else if (kerf > 20) errors.push('刃厚（ノコ目）が大きすぎます（20mm 以下で入れてください）。');

    const parts = [];
    (input.parts || []).forEach((p, i) => {
      const name = String(p.name || '').trim() || `部材 ${i + 1}`;
      const blank = (v) => v == null || String(v).trim() === '';
      if (blank(p.length) && blank(p.width)) return; // 長さも幅も空の行は無視する（枚数の初期値 1 だけ入った行も）
      const len = toNumber(p.length);
      const wid = toNumber(p.width);
      const qty = toNumber(p.qty == null || p.qty === '' ? 1 : p.qty);
      if (!(len > 0) || !(wid > 0)) { errors.push(`「${name}」の長さと幅を正しく入れてください。`); return; }
      if (!(qty >= 1) || Math.floor(qty) !== qty) { errors.push(`「${name}」の枚数は 1 以上の整数で入れてください。`); return; }
      if (stockLen > 0 && stockWid > 0) {
        const straight = len <= stockLen + EPS && wid <= stockWid + EPS;
        const turned = wid <= stockLen + EPS && len <= stockWid + EPS;
        if (!straight && !turned) { errors.push(`「${name}」（${len} × ${wid}）は原板（${stockLen} × ${stockWid}）より大きいため配置できません。`); return; }
        if (!straight && !allowRotate) { errors.push(`「${name}」（${len} × ${wid}）は回転させないと原板に入りません。「木目の向きをそろえる」を外すか、長さと幅を入れ替えてください。`); return; }
      }
      parts.push({ code: p.code || '', name, len, wid, qty });
    });
    if (parts.length === 0 && errors.length === 0) errors.push('切り出したい部材を1つ以上入れてください。');

    return { errors, stockLen, stockWid, kerf, allowRotate, parts };
  }

  function newSheet(index, L, W) {
    return { index, length: L, width: W, free: [{ x: 0, y: 0, len: L, wid: W, depth: 0 }], items: [], cuts: [] };
  }

  /** 1枚の原板に1つの部材を入れてみる。入れば true */
  function placeInto(sheet, item, kerf, allowRotate) {
    let best = -1, bestScore = Infinity, node = null;
    for (let i = 0; i < sheet.free.length; i++) {
      const f = sheet.free[i];
      const leftover = f.len * f.wid - item.len * item.wid;
      // 回転なし：部材の len を原板の長さ方向へ
      if (item.len <= f.len + EPS && item.wid <= f.wid + EPS && leftover < bestScore) {
        bestScore = leftover; best = i; node = { x: f.x, y: f.y, len: item.len, wid: item.wid, rotated: false };
      }
      // 90° 回転
      if (allowRotate && item.wid <= f.len + EPS && item.len <= f.wid + EPS && leftover < bestScore) {
        bestScore = leftover; best = i; node = { x: f.x, y: f.y, len: item.wid, wid: item.len, rotated: true };
      }
    }
    if (best < 0) return false;

    const f = sheet.free[best];
    sheet.items.push(Object.assign({}, item, node));

    // ギロチン分割：残りを大きく残せる向きで2つに分ける
    const restLen = f.len - node.len; // 部材の右側
    const restWid = f.wid - node.wid; // 部材の下側
    const a1 = { right: { x: node.x + node.len, y: f.y, len: restLen, wid: f.wid }, below: { x: f.x, y: node.y + node.wid, len: node.len, wid: restWid } };
    const a2 = { right: { x: node.x + node.len, y: node.y, len: restLen, wid: node.wid }, below: { x: f.x, y: node.y + node.wid, len: f.len, wid: restWid } };
    const big = (o) => Math.max(o.right.len * o.right.wid, o.below.len * o.below.wid);
    // 同じ大きさなら「下側を端まで通す」切り方を選ぶ（以前のコードと同じ）
    const pick = big(a2) >= big(a1) ? a2 : a1;
    const right = pick.right, below = pick.below;

    // 切る線を記録する（切る順番の説明に使う）。ノコ目以下の残りは切らずに端として扱う
    const hasV = right.len > kerf;  // 部材の右を縦に切る
    const hasH = below.wid > kerf;  // 部材の下を横に切る
    const d = f.depth || 0;
    const ex = node.x + node.len, ey = node.y + node.wid;
    const cut = (dir, at, x0, y0, x1, y1, depth) => sheet.cuts.push({ dir, at, x0, y0, x1, y1, depth, seq: sheet.cuts.length });
    if (pick === a2) {
      // 先に横へ端まで通して切り、上の帯から部材を縦に切り離す
      if (hasH) cut('h', ey, f.x, f.y, f.x + f.len, f.y + f.wid, d + 1);
      if (hasV) cut('v', ex, f.x, f.y, f.x + f.len, hasH ? ey : f.y + f.wid, d + (hasH ? 2 : 1));
      below.depth = d + 1; right.depth = d + (hasH ? 2 : 1);
    } else {
      if (hasV) cut('v', ex, f.x, f.y, f.x + f.len, f.y + f.wid, d + 1);
      if (hasH) cut('h', ey, f.x, f.y, hasV ? ex : f.x + f.len, f.y + f.wid, d + (hasV ? 2 : 1));
      right.depth = d + 1; below.depth = d + (hasV ? 2 : 1);
    }

    // 切った側にノコ目の幅を空ける。ノコ目より狭い残りは捨てる
    if (hasV) { right.x += kerf; right.len -= kerf; } else right.len = 0;
    if (hasH) { below.y += kerf; below.wid -= kerf; } else below.wid = 0;

    sheet.free.splice(best, 1);
    if (below.len > EPS && below.wid > EPS) sheet.free.push(below);
    if (right.len > EPS && right.wid > EPS) sheet.free.push(right);
    return true;
  }

  /**
   * 板取りを計算する。
   * input = { stock: {length, width}, kerf, parts: [{code?, name, length, width, qty}] }
   * 返り値 = { ok, errors, sheets, stats }
   */
  function pack(input) {
    const v = validate(input);
    if (v.errors.length) return { ok: false, errors: v.errors, sheets: [], stats: null };

    const items = [];
    v.parts.forEach((p, pi) => {
      for (let k = 0; k < p.qty; k++) items.push({ part: pi, code: p.code, name: p.name, len: p.len, wid: p.wid, area: p.len * p.wid, seq: items.length });
    });
    // 面積の大きい順（同じ面積なら入力順）
    items.sort((a, b) => b.area - a.area || a.seq - b.seq);

    const sheets = [];
    const placed = new Array(items.length).fill(false);
    let remaining = items.length;
    let s = 0;
    while (remaining > 0) {
      if (s === sheets.length) sheets.push(newSheet(sheets.length + 1, v.stockLen, v.stockWid));
      const sheet = sheets[s];
      const before = remaining;
      for (let i = 0; i < items.length; i++) {
        if (placed[i]) continue;
        if (placeInto(sheet, items[i], v.kerf, v.allowRotate)) { placed[i] = true; remaining--; }
      }
      // 空の原板に1つも入らないことは validate で防いでいるが、念のため
      if (sheet.items.length === 0 && before === remaining) {
        return { ok: false, errors: ['配置できない部材があります。寸法を確認してください。'], sheets: [], stats: null };
      }
      s++;
    }

    const stockArea = v.stockLen * v.stockWid;
    const minOffcut = toNumber(input.minOffcut) > 0 ? toNumber(input.minOffcut) : 100;
    sheets.forEach((sh) => {
      sh.usedArea = sh.items.reduce((a, it) => a + it.len * it.wid, 0);
      sh.utilization = sh.usedArea / stockArea;
      // 使える残材：短い辺が minOffcut（既定 100mm）以上の空き。ギロチン分割の空きは重ならない
      sh.offcuts = sh.free
        .filter((f) => Math.min(f.len, f.wid) >= minOffcut - EPS)
        .map((f) => ({ x: f.x, y: f.y, len: f.len, wid: f.wid }))
        .sort((a, b) => b.len * b.wid - a.len * a.wid);
      delete sh.free;
      // 切る順番：先に切らないと切れない線が先にくるよう、深さ → 記録順で並べる
      sh.cuts.sort((a, b) => a.depth - b.depth || a.seq - b.seq);
      sh.cuts.forEach((c, i) => {
        c.no = i + 1;
        // 切る範囲（いま手もとにある板）の端から、何 mm の位置か
        c.offset = c.dir === 'h' ? c.at - c.y0 : c.at - c.x0;
        c.length = c.dir === 'h' ? c.x1 - c.x0 : c.y1 - c.y0;
        delete c.seq;
      });
    });
    const partsArea = items.reduce((a, it) => a + it.area, 0);
    const totalArea = stockArea * sheets.length;
    return {
      ok: true,
      errors: [],
      input: { stockLen: v.stockLen, stockWid: v.stockWid, kerf: v.kerf, allowRotate: v.allowRotate, parts: v.parts },
      sheets,
      stats: {
        sheetCount: sheets.length,
        pieceCount: items.length,
        totalArea,
        partsArea,
        lossRate: totalArea ? (totalArea - partsArea) / totalArea : 0,
        yield: totalArea ? partsArea / totalArea : 0
      }
    };
  }

  return { pack, validate, toNumber, escapeHtml };
});
