// 実行: node --test tests/stock.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../assets/js/stock.js');
const { pack } = require('../assets/js/packer.js');

test('合板の規格サイズ', () => {
  assert.deepEqual([S.resolve({ preset: '3x6' }).length, S.resolve({ preset: '3x6' }).width], [1820, 910]);
  assert.deepEqual([S.resolve({ preset: '4x8' }).length, S.resolve({ preset: '4x8' }).width], [2430, 1220]);
  assert.deepEqual([S.resolve({ preset: '3x8' }).length, S.resolve({ preset: '3x8' }).width], [2430, 910]);
  assert.deepEqual([S.resolve({ preset: 'kp' }).length, S.resolve({ preset: 'kp' }).width], [1800, 900]);
  assert.deepEqual([S.resolve({ preset: 'kpn' }).length, S.resolve({ preset: 'kpn' }).width], [1800, 600]);
  assert.equal(S.resolve({ preset: 'nope' }), null);
});

test('ツーバイ材は長さ × 材の幅', () => {
  const r = S.resolve({ section: '2x4', len: '8F' });
  assert.deepEqual([r.kind, r.length, r.width, r.thickness], ['lumber', 2438, 89, 38]);
  assert.equal(S.resolve({ section: '1x6', len: '12F' }).width, 140);
});

test('寸法から規格を探す（1×4 と 2×4 は選択中を優先）', () => {
  assert.deepEqual(S.match(2430, 1220), { preset: '4x8' });
  assert.deepEqual(S.match(1820, 89), { section: '1x4', len: '6F' });
  assert.deepEqual(S.match(1820, 89, { section: '2x4' }), { section: '2x4', len: '6F' });
  assert.deepEqual(S.match(1500, 455), { length: 1500, width: 455 });
});

test('どの規格でも計算できる', () => {
  for (const s of S.sheets) assert.ok(pack({ stock: S.resolve({ preset: s.id }), kerf: 3, parts: [{ name: 'A', length: 500, width: 300, qty: 3 }] }).ok);
  for (const c of S.sections) for (const g of S.lengths) {
    const st = S.resolve({ section: c.id, len: g.id });
    assert.ok(pack({ stock: st, kerf: 3, parts: [{ name: 'A', length: 400, width: st.width, qty: 3 }] }).ok);
  }
});
