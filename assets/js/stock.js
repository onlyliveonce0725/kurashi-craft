/*
 * 暮らしクラフト 原板・ツーバイ材の規格サイズ
 *
 * 寸法はお店でよく売られている呼び名と実寸（mm）。
 * 同じ規格でもお店によって数mm違うことがあるので、画面では実寸に直せるようにする。
 *   合板：サブロク 910×1820、シハチ 1220×2430、サンパチ 910×2430、コンパネ 900×1800 / 600×1800
 *   ツーバイ材の断面：1×4 19×89、1×6 19×140、2×2 38×38、2×4 38×89
 *   ツーバイ材の長さ：6F 1820、8F 2438、10F 3050、12F 3650
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KCStock = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const sheets = [
    { id: '3x6', name: 'サブロク', note: '3×6尺・いちばん定番', length: 1820, width: 910 },
    { id: '4x8', name: 'シハチ', note: '4×8尺・大きな家具に', length: 2430, width: 1220 },
    { id: '3x8', name: 'サンパチ', note: '3×8尺・長い棚板に', length: 2430, width: 910 },
    { id: 'kp', name: 'コンパネ', note: 'コンクリート型枠用', length: 1800, width: 900 },
    { id: 'kpn', name: 'コンパネ 細幅', note: '細長い部材に', length: 1800, width: 600 }
  ];

  const sections = [
    { id: '1x4', name: '1×4', thickness: 19, width: 89 },
    { id: '1x6', name: '1×6', thickness: 19, width: 140 },
    { id: '2x2', name: '2×2', thickness: 38, width: 38 },
    { id: '2x4', name: '2×4', thickness: 38, width: 89 }
  ];

  const lengths = [
    { id: '6F', length: 1820 },
    { id: '8F', length: 2438 },
    { id: '10F', length: 3050 },
    { id: '12F', length: 3650 }
  ];

  const byId = (list, id) => list.find((x) => x.id === id) || null;

  /**
   * 呼び名から寸法を求める。
   *   { preset: '3x6' }                 → 合板
   *   { section: '2x4', len: '6F' }      → ツーバイ材
   *   { length: 1820, width: 455 }        → 自由入力
   * 返り値 { kind, length, width, thickness?, label } または null
   */
  function resolve(spec) {
    if (!spec) return null;
    if (spec.preset) {
      const s = byId(sheets, spec.preset);
      return s ? { kind: 'sheet', id: s.id, length: s.length, width: s.width, label: `${s.name}（${s.length} × ${s.width}）` } : null;
    }
    if (spec.section) {
      const c = byId(sections, spec.section), g = byId(lengths, spec.len || '6F');
      return c && g ? { kind: 'lumber', id: `${c.id}-${g.id}`, length: g.length, width: c.width, thickness: c.thickness, label: `${c.name}材 ${g.id}（${c.thickness} × ${c.width} × ${g.length}）` } : null;
    }
    const L = Number(spec.length), W = Number(spec.width);
    if (L > 0 && W > 0) return { kind: 'custom', id: 'custom', length: L, width: W, label: `自由入力（${L} × ${W}）` };
    return null;
  }

  /** 寸法から呼び名を探す（入力欄を手で直したときに、どの規格かを表示し直すため） */
  function match(length, width, prefer) {
    const L = Number(length), W = Number(width);
    const s = sheets.find((x) => x.length === L && x.width === W);
    if (s) return { preset: s.id };
    // 1×4 と 2×4 は幅が同じ 89 なので、今選んでいる断面を優先する
    const order = prefer && prefer.section ? [byId(sections, prefer.section), ...sections].filter(Boolean) : sections;
    for (const c of order) for (const g of lengths) if (g.length === L && c.width === W) return { section: c.id, len: g.id };
    return { length: L, width: W };
  }

  return { sheets, sections, lengths, resolve, match };
});
