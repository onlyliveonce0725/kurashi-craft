/*
 * 暮らしクラフト トップページの動き
 * スクロールに合わせて、手順のイラストを動かす。
 *   01：板が壁に立てかかり、メジャーがすべり込む
 *   02：カットリストに1行ずつ書き込まれ、木片が落ちてくる
 *   03：丸ノコが赤い線に沿って進み、板が切れていく
 * 「動きを減らす」設定の人と、スクリプトが動かない環境では、最初から完成した状態で表示する
 * （各イラストの CSS 変数の既定値が「完成した状態」）。
 */
(function () {
  'use strict';
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const steps = [...document.querySelectorAll('.step')];
  const heroArt = document.getElementById('hero-art');
  if (!steps.length) return;

  const clamp = (t) => Math.max(0, Math.min(1, t));
  const ease = (t) => 1 - Math.pow(1 - clamp(t), 3);
  const spans = [0.55, 0.6, 0.7];
  const cutLine = steps[2] && steps[2].querySelector('.js-cut');

  function progress(el, span) {
    const vh = window.innerHeight || 800;
    return clamp((vh - el.getBoundingClientRect().top) / (vh * span));
  }

  function set(el, vars) {
    for (const k in vars) el.style.setProperty('--' + k, vars[k]);
  }

  let ticking = false;
  function update() {
    ticking = false;
    const [p1, p2, p3] = steps.map((el, i) => progress(el, spans[i]));

    // 01 板が立てかかる（奥の板ほど少し遅れて、少し浅く）
    const lean = (i) => ((16 - i * 2) * ease(p1 * 1.35 - i * 0.15)).toFixed(2);
    set(steps[0], { lean1: lean(0), lean2: lean(1), lean3: lean(2), tapeX: ((1 - ease(p1 * 1.2 - 0.2)) * 80).toFixed(1) });

    // 02 カットリストが1行ずつ埋まり、鉛筆が下りていく
    const row = (i) => clamp(p2 * 5 - i).toFixed(2);
    const pen = Math.min(3, Math.floor(p2 * 4.5));
    set(steps[1], {
      r1: row(0.2), r2: row(1.2), r3: row(2.2), r4: row(3.2),
      penX: -pen * 4, penY: -4 + pen * 37,
      drop1: (-(1 - ease(p2 * 1.6 - 0.6)) * 120).toFixed(1), rot1: (-(1 - ease(p2 * 1.6 - 0.6)) * 25).toFixed(1),
      drop2: (-(1 - ease(p2 * 1.4 - 0.2)) * 140).toFixed(1)
    });

    // 03 丸ノコが線に沿って進む（線の傾き 50/360）
    const dx = -170 + 260 * ease(p3);
    set(steps[2], { sawX: dx.toFixed(1), sawY: (-dx * 50 / 360).toFixed(1), spin: p3 > 0.02 && p3 < 0.98 ? '0.6s' : '3s' });
    if (cutLine) {
      const bx = Math.max(20, Math.min(380, 220 + dx));
      cutLine.setAttribute('x2', bx.toFixed(1));
      cutLine.setAttribute('y2', (232 - (bx - 20) * 50 / 360).toFixed(1));
    }

    // ヒーロー：後ろの水色の面が少しずれる
    if (heroArt) {
      const top = heroArt.getBoundingClientRect().top;
      heroArt.style.setProperty('--heroShift', Math.max(-40, Math.min(40, top * -0.08)).toFixed(1));
    }
  }

  function onScroll() {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  update();
})();
