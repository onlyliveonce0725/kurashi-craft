/*
 * 暮らしクラフト 板取りツールの画面
 * 計算は packer.js、規格サイズは stock.js にまかせ、ここでは入力と表示だけを扱う。
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = KCPacker.escapeHtml;
  const fmt = (n) => String(Math.round(n * 10) / 10);
  const STORE_KEY = 'kc-tool-v1';
  const DEFAULT_PARTS = [
    { name: '天板', length: 1200, width: 600, qty: 1 },
    { name: '棚板', length: 600, width: 300, qty: 4 }
  ];

  const form = $('tool-form');
  const lenInput = $('stock-length');
  const widInput = $('stock-width');
  const kerfInput = $('kerf');
  const grainInput = $('keep-grain');
  const partsBox = $('parts');
  const errorsBox = $('tool-errors');
  const stock = { tab: 'sheet', spec: { preset: '3x6' } };
  let rowSeq = 0;

  // ---------------- 原板の規格選び ----------------
  function chip(label, sub, pressed, onClick, pill) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'kc-chip' + (pill ? ' kc-chip--pill' : '');
    b.setAttribute('aria-pressed', String(pressed));
    b.innerHTML = `<b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`;
    b.addEventListener('click', onClick);
    return b;
  }

  function applyStock(spec, tab) {
    const r = KCStock.resolve(spec);
    if (!r) return;
    stock.spec = spec;
    stock.tab = tab;
    lenInput.value = r.length;
    widInput.value = r.width;
    renderStock();
    save();
  }

  function renderStock() {
    document.querySelectorAll('.kc-tabs [role="tab"]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === stock.tab)));
    const box = $('stock-options');
    box.innerHTML = '';
    const spec = stock.spec;
    if (stock.tab === 'sheet') {
      const row = document.createElement('div'); row.className = 'kc-chips';
      KCStock.sheets.forEach((s) => row.appendChild(chip(s.name, `${s.length} × ${s.width}`, spec.preset === s.id, () => applyStock({ preset: s.id }, 'sheet'))));
      box.appendChild(row);
    } else if (stock.tab === 'lumber') {
      const sec = spec.section || '2x4', len = spec.len || '6F';
      const l1 = document.createElement('p'); l1.className = 'kc-field__label'; l1.textContent = '断面'; box.appendChild(l1);
      const r1 = document.createElement('div'); r1.className = 'kc-chips'; r1.style.margin = '6px 0 16px';
      KCStock.sections.forEach((c) => r1.appendChild(chip(c.name, `${c.thickness} × ${c.width}`, spec.section === c.id, () => applyStock({ section: c.id, len }, 'lumber'))));
      box.appendChild(r1);
      const l2 = document.createElement('p'); l2.className = 'kc-field__label'; l2.textContent = '長さ'; box.appendChild(l2);
      const r2 = document.createElement('div'); r2.className = 'kc-chips'; r2.style.marginTop = '6px';
      KCStock.lengths.forEach((g) => r2.appendChild(chip(g.id, String(g.length), spec.section && spec.len === g.id, () => applyStock({ section: sec, len: g.id }, 'lumber'), true)));
      box.appendChild(r2);
      const n = document.createElement('p'); n.className = 'tool-stock-note';
      n.textContent = 'ツーバイ材は幅が決まっているので、長さ方向にどう切り分けるかを計算します。部材の幅には材の幅（例：89）を入れてください。';
      box.appendChild(n);
    } else {
      const n = document.createElement('p'); n.className = 'tool-stock-note';
      n.textContent = '端材やカット済みの板など、手もとの材料の実寸を下の欄に入れてください。';
      box.appendChild(n);
    }
    const r = KCStock.resolve(spec);
    $('stock-selected').textContent = r ? `選択中：${r.label}。お店によって数mm違うことがあるので、実寸を測って直せます。` : '';
  }

  document.querySelectorAll('.kc-tabs [role="tab"]').forEach((t) => t.addEventListener('click', () => {
    const tab = t.dataset.tab;
    if (tab === 'sheet') applyStock({ preset: '3x6' }, 'sheet');
    else if (tab === 'lumber') applyStock({ section: '2x4', len: '6F' }, 'lumber');
    else { stock.tab = 'custom'; stock.spec = { length: Number(lenInput.value), width: Number(widInput.value) }; renderStock(); save(); }
  }));
  // 左右の矢印キーでもタブを移れるように
  document.querySelector('.kc-tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const tabs = [...document.querySelectorAll('.kc-tabs [role="tab"]')];
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus(); next.click();
  });

  [lenInput, widInput].forEach((el) => el.addEventListener('input', () => {
    const m = KCStock.match(lenInput.value, widInput.value, stock.spec);
    stock.spec = m;
    stock.tab = m.preset ? 'sheet' : m.section ? 'lumber' : 'custom';
    renderStock();
  }));

  // ---------------- 部材の行 ----------------
  function field(cls, label, input) {
    return `<label class="kc-field ${cls}"><span class="kc-field__label">${label}</span><span class="kc-field__box">${input}</span></label>`;
  }

  function addRow(p, focus) {
    const id = ++rowSeq;
    const row = document.createElement('div');
    row.className = 'part-row';
    row.innerHTML =
      field('f-name', '名前', `<input type="text" class="p-name" aria-label="部材${id}の名前" placeholder="例：側板" maxlength="30">`) +
      field('f-len', '長さ mm', `<input type="number" class="p-len" aria-label="部材${id}の長さ（mm）" inputmode="decimal" min="1" step="any" placeholder="長さ"><span class="kc-field__unit">mm</span>`) +
      field('f-wid', '幅 mm', `<input type="number" class="p-wid" aria-label="部材${id}の幅（mm）" inputmode="decimal" min="1" step="any" placeholder="幅"><span class="kc-field__unit">mm</span>`) +
      field('f-qty', '枚数', `<input type="number" class="p-qty" aria-label="部材${id}の枚数" inputmode="numeric" min="1" step="1">`) +
      `<button type="button" class="part-del" aria-label="部材${id}を削除"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button>`;
    row.querySelector('.p-name').value = p && p.name != null ? p.name : '';
    row.querySelector('.p-len').value = p && p.length != null ? p.length : '';
    row.querySelector('.p-wid').value = p && p.width != null ? p.width : '';
    row.querySelector('.p-qty').value = p && p.qty != null ? p.qty : 1;
    row.querySelector('.part-del').addEventListener('click', () => {
      // 最後の1行は消さずに中身だけ空にする
      if (partsBox.children.length <= 1) {
        row.querySelectorAll('input').forEach((i) => { i.value = i.classList.contains('p-qty') ? 1 : ''; });
        row.querySelector('.p-name').focus();
      } else {
        const next = row.nextElementSibling || row.previousElementSibling;
        row.remove();
        if (next) next.querySelector('.p-name').focus();
      }
      save();
    });
    partsBox.appendChild(row);
    if (focus) row.querySelector('.p-name').focus();
  }

  function readParts() {
    return [...partsBox.querySelectorAll('.part-row')].map((r) => ({
      name: r.querySelector('.p-name').value,
      length: r.querySelector('.p-len').value,
      width: r.querySelector('.p-wid').value,
      qty: r.querySelector('.p-qty').value
    }));
  }

  $('add-part').addEventListener('click', () => { addRow(null, true); save(); });

  // ---------------- 保存と復元（この端末のブラウザだけ） ----------------
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        tab: stock.tab, spec: stock.spec, length: lenInput.value, width: widInput.value,
        kerf: kerfInput.value, keepGrain: grainInput.checked, parts: readParts()
      }));
    } catch (e) { /* 保存できない環境では何もしない */ }
  }
  function load() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { return null; }
  }
  form.addEventListener('input', save);
  form.addEventListener('change', save);

  function restore(data) {
    partsBox.innerHTML = '';
    if (data) {
      stock.tab = data.tab || 'sheet';
      stock.spec = data.spec || { preset: '3x6' };
      lenInput.value = data.length || 1820;
      widInput.value = data.width || 910;
      kerfInput.value = data.kerf != null && data.kerf !== '' ? data.kerf : 3;
      grainInput.checked = !!data.keepGrain;
      (data.parts && data.parts.length ? data.parts : DEFAULT_PARTS).forEach((p) => addRow(p));
    } else {
      stock.tab = 'sheet'; stock.spec = { preset: '3x6' };
      lenInput.value = 1820; widInput.value = 910; kerfInput.value = 3; grainInput.checked = false;
      DEFAULT_PARTS.forEach((p) => addRow(p));
    }
    renderStock();
  }

  $('reset').addEventListener('click', () => {
    if (!window.confirm('入力した内容を消して、最初の状態に戻しますか？')) return;
    try { localStorage.removeItem(STORE_KEY); } catch (e) { /* noop */ }
    restore(null);
    errorsBox.hidden = true;
    $('results').hidden = true;
  });

  // ---------------- 計算と表示 ----------------
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const result = KCPacker.pack({
      stock: { length: lenInput.value, width: widInput.value },
      kerf: kerfInput.value,
      allowRotate: !grainInput.checked,
      parts: readParts()
    });
    if (!result.ok) {
      errorsBox.textContent = result.errors.join('\n');
      errorsBox.hidden = false;
      $('results').hidden = true;
      errorsBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    errorsBox.hidden = true;
    save();
    render(result);
    $('results').hidden = false;
    $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function render(result) {
    const r = KCStock.resolve(stock.spec);
    const lumber = r && r.kind === 'lumber';
    const unit = lumber ? '本' : '枚';
    const what = lumber ? '必要な材' : '必要な原板';
    const st = result.stats;
    const L = result.input.stockLen, W = result.input.stockWid, kerf = result.input.kerf;

    $('stats').innerHTML = `
      <div class="kc-stat kc-stat--accent"><span class="kc-label">${lumber ? 'Lumber' : 'Sheets'} — ${what}</span><div class="kc-stat__value">${st.sheetCount}<small>${unit}</small></div></div>
      <div class="kc-stat"><span class="kc-label">Yield — 歩留まり</span><div class="kc-stat__value">${(st.yield * 100).toFixed(1)}<small>%</small></div></div>
      <div class="kc-stat"><span class="kc-label">Pieces — 切り出す部材</span><div class="kc-stat__value">${st.pieceCount}<small>個</small></div></div>
      <div class="kc-stat"><span class="kc-label">Kerf — ノコ目</span><div class="kc-stat__value">${fmt(kerf)}<small>mm</small></div></div>`;
    const base = r && r.kind !== 'custom' ? r.label.replace(/（.*）/, '') : '';
    const stockName = base ? base + (lumber || /コンパネ/.test(base) ? '' : '合板') : `${fmt(L)} × ${fmt(W)} の板`;
    $('buy').innerHTML = `買うもの：<b>${esc(stockName)}</b>（${fmt(L)} × ${fmt(W)}）を <b>${st.sheetCount}${unit}</b>`;
    $('print-summary').textContent = `原板 ${fmt(L)} × ${fmt(W)} mm ／ ノコ目 ${fmt(kerf)} mm ／ ${what} ${st.sheetCount}${unit} ／ 歩留まり ${(st.yield * 100).toFixed(1)}%` + (result.input.allowRotate ? '' : ' ／ 木目の向きをそろえる');

    const thin = W / L < 0.12; // ツーバイ材など細長い材は、幅を拡大して描く
    const sheetsBox = $('sheets');
    sheetsBox.innerHTML = '';
    result.sheets.forEach((sh) => {
      const pct = (v, t) => `${(v / t) * 100}%`;
      let inner = '';
      sh.items.forEach((it) => {
        const small = (it.len / L) < 0.07 || (!thin && (it.wid / W) < 0.09);
        inner += `<div class="kc-piece${small ? ' kc-piece--small' : ''}" style="left:${pct(it.x, L)};top:${pct(it.y, W)};width:${pct(it.len, L)};height:${pct(it.wid, W)}" title="${esc(it.name)}：${fmt(it.len)} × ${fmt(it.wid)} mm${it.rotated ? '（回転）' : ''}"><span class="kc-piece__name">${esc(it.name)}</span><span class="kc-piece__dim">${fmt(it.len)} × ${fmt(it.wid)}</span></div>`;
        // ノコ目：部材の右と下（原板の端に届く場合は描かない）
        if (kerf > 0 && it.x + it.len + kerf <= L + 1e-6) inner += `<div class="kc-kerf" style="left:${pct(it.x + it.len, L)};top:${pct(it.y, W)};width:max(2px, ${pct(kerf, L)});height:${pct(it.wid, W)}"></div>`;
        if (kerf > 0 && it.y + it.wid + kerf <= W + 1e-6) inner += `<div class="kc-kerf" style="left:${pct(it.x, L)};top:${pct(it.y + it.wid, W)};width:${pct(it.len, L)};height:max(2px, ${pct(kerf, W)})"></div>`;
      });
      sh.offcuts.forEach((o) => {
        const small = (o.len / L) < 0.07 || (!thin && (o.wid / W) < 0.09);
        inner += `<div class="kc-piece kc-piece--offcut${small ? ' kc-piece--small' : ''}" style="left:${pct(o.x, L)};top:${pct(o.y, W)};width:${pct(o.len, L)};height:${pct(o.wid, W)}" title="残材：${fmt(o.len)} × ${fmt(o.wid)} mm"><span class="kc-piece__name">残材</span><span class="kc-piece__dim">${fmt(o.len)} × ${fmt(o.wid)}</span></div>`;
      });
      const card = document.createElement('article');
      card.className = 'sheet-card kc-sheet';
      card.innerHTML = `
        <div class="kc-spec"><span>${lumber ? 'Lumber' : 'Sheet'} ${String(sh.index).padStart(2, '0')} / ${String(result.sheets.length).padStart(2, '0')} — ${fmt(L)} × ${fmt(W)}</span><span>利用率 ${(sh.utilization * 100).toFixed(1)}% · ${sh.items.length}個</span></div>
        <div class="kc-sheet__frame">
          <div class="kc-dim kc-dim--h"><span>${fmt(L)}</span></div>
          <div class="kc-dim kc-dim--v"><span>${fmt(W)}</span></div>
          <div class="kc-sheet__board${thin ? ' is-thin' : ''}" style="aspect-ratio:${L} / ${W}" role="img" aria-label="${lumber ? '材' : '原板'}${sh.index}の板取り図：${sh.items.map((i) => `${i.name} ${fmt(i.len)}×${fmt(i.wid)}`).join('、')}">${inner}</div>
        </div>
        <div class="kc-legend"><span><i class="is-board"></i>${lumber ? '材' : '原板'}</span><span><i></i>部材</span><span><i class="is-kerf"></i>ノコ目</span><span><i class="is-offcut"></i>残材（短い辺 100mm 以上）</span>${thin ? '<span>※ 細長い材は、見やすいように幅を拡大して描いています</span>' : ''}</div>`;
      sheetsBox.appendChild(card);
    });

    const rotatedCount = {};
    result.sheets.forEach((sh) => sh.items.forEach((it) => { if (it.rotated) rotatedCount[it.part] = (rotatedCount[it.part] || 0) + 1; }));
    $('summary-table').innerHTML = `<thead><tr><th>部材</th><th>寸法（mm）</th><th class="num">数</th><th>メモ</th></tr></thead><tbody>${
      result.input.parts.map((p, i) => `<tr><td><b>${esc(p.name)}</b></td><td class="kc-dimension">${fmt(p.len)} × ${fmt(p.wid)}</td><td class="num">${p.qty}</td><td class="kc-small">${rotatedCount[i] ? `${rotatedCount[i]}個を90°回転して配置` : ''}</td></tr>`).join('')
    }</tbody>`;
  }

  $('print').addEventListener('click', () => window.print());

  // ---------------- 作品ページからの読み込み ----------------
  // 例：tool.html?from=shelf-3tier&title=3段シェルフ&stock=3x6&kerf=3&grain=1&p=[["側板",900,300,2],...]
  // 読み込んだら URL から外す（再読み込みで、あとから直した入力が上書きされないように）。
  function fromUrl() {
    let q;
    try { q = new URLSearchParams(window.location.search); } catch (e) { return null; }
    if (!q.has('p')) return null;
    let rows;
    try { rows = JSON.parse(q.get('p')); } catch (e) { return null; }
    if (!Array.isArray(rows) || !rows.length || rows.length > 200) return null;
    const parts = rows.filter(Array.isArray).map((r) => ({
      name: String(r[0] == null ? '' : r[0]).slice(0, 40),
      length: r[1] == null ? '' : String(r[1]).slice(0, 12),
      width: r[2] == null ? '' : String(r[2]).slice(0, 12),
      qty: r[3] == null ? 1 : String(r[3]).slice(0, 6)
    }));
    if (!parts.length) return null;
    // stock は合板なら「3x6」、角材なら「2x4-8F」の形
    const sid = q.get('stock') || '';
    const lm = /^([0-9a-z]+)-(\d+F)$/.exec(sid);
    const want = lm ? { section: lm[1], len: lm[2] } : { preset: sid };
    const r = KCStock.resolve(want);
    const kerf = q.get('kerf');
    return {
      title: (q.get('title') || '').slice(0, 40),
      from: /^[a-z0-9-]+$/.test(q.get('from') || '') ? q.get('from') : '',
      data: {
        tab: r ? r.kind : 'custom',
        spec: r ? want : {},
        length: r ? r.length : 1820,
        width: r ? r.width : 910,
        kerf: kerf != null && kerf !== '' && isFinite(kerf) ? kerf : 3,
        keepGrain: q.get('grain') === '1',
        parts
      }
    };
  }

  const imported = fromUrl();
  if (imported) {
    restore(imported.data);
    save();
    const box = $('tool-import');
    const name = imported.title ? `「${esc(imported.title)}」の` : '作品の';
    const back = imported.from ? `　<a href="plans/${imported.from}/">作品ページに戻る</a>` : '';
    box.innerHTML = `${name}部材表を読み込みました。寸法や枚数を変えて「計算する」を押してください。${back}`;
    box.hidden = false;
    try { window.history.replaceState(null, '', window.location.pathname); } catch (e) { /* noop */ }
  } else {
    restore(load());
  }
})();
