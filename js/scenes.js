// 動く背景。動画ファイルは使わず、その場で絵を描くので、通信量がかからず圏外でも動く。
// 今見ているページにだけ1枚のキャンバスを差し込み、カードごとに違う景色を出す。
import * as db from './store.js';

const R = Math.random, TAU = Math.PI * 2;
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const bg = (c, w, h, ...cs) => { const g = c.createLinearGradient(0, 0, w * 0.3, h); cs.forEach((x, i) => g.addColorStop(i / (cs.length - 1), x)); c.fillStyle = g; c.fillRect(0, 0, w, h); };
const glow = (c, x, y, r, rgb, a) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgb(${rgb} / ${a})`); g.addColorStop(1, `rgb(${rgb} / 0)`); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); };
const dot = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };
const wrap = (v, m) => ((v % m) + m) % m;

/** 名前 → (幅, 高さ) を受け取り、(描画先, 秒) で1コマ描く関数を返す */
export const SCENES = {
  オーロラ: (w, h) => {
    const st = many(60, () => [R() * w, R() * h, R() * 1.3 + 0.3, R() * TAU]);
    return (c, t) => {
      bg(c, w, h, '#071a3a', '#0b2f4f', '#0a1530');
      c.fillStyle = '#fff'; for (const [x, y, r, p] of st) { c.globalAlpha = 0.35 + 0.3 * Math.sin(t + p); dot(c, x, y, r); } c.globalAlpha = 1;
      ['52 211 153', '45 180 220', '167 110 250'].forEach((rgb, k) => {
        for (let x = -10; x < w; x += 9) {
          const y = h * (0.2 + k * 0.13) + Math.sin(x / 70 + t * 0.6 + k * 2) * 46 + Math.sin(x / 31 - t * 0.4) * 16, l = 170 + 60 * Math.sin(x / 45 + t + k);
          const g = c.createLinearGradient(0, y - l, 0, y + 50); g.addColorStop(0, `rgb(${rgb} / 0)`); g.addColorStop(0.75, `rgb(${rgb} / .34)`); g.addColorStop(1, `rgb(${rgb} / 0)`);
          c.fillStyle = g; c.fillRect(x, y - l, 9, l + 50);
        }
      });
    };
  },
  桜吹雪: (w, h) => {
    const ps = many(46, () => [R() * w, R() * h, R() * 6 + 5, R() * 34 + 26, R() * TAU]);
    return (c, t) => {
      bg(c, w, h, '#8e2f63', '#b3486f', '#5b2a6b'); glow(c, w * 0.8, h * 0.12, w * 0.7, '255 214 170', 0.35);
      for (const [x, y, s, v, p] of ps) {
        c.save(); c.translate(wrap(x + t * v * 0.5 + Math.sin(t + p) * 24, w + 40) - 20, wrap(y + t * v, h + 40) - 20); c.rotate(t * 0.9 + p); c.scale(1, 0.45 + 0.4 * Math.sin(t * 1.6 + p));
        c.fillStyle = 'rgb(255 205 222 / .7)'; c.beginPath(); c.moveTo(0, -s); c.bezierCurveTo(s, -s * 0.6, s * 0.8, s * 0.7, 0, s); c.bezierCurveTo(-s * 0.8, s * 0.7, -s, -s * 0.6, 0, -s); c.fill(); c.restore();
      }
    };
  },
  海の中: (w, h) => {
    const bs = many(34, () => [R() * w, R() * h, R() * 9 + 2, R() * 40 + 20, R() * TAU]);
    const fish = many(5, () => [R() * w, h * (0.3 + R() * 0.6), R() * 24 + 18, R() * 6 + 8]);
    return (c, t) => {
      bg(c, w, h, '#0e86a8', '#0a5f8f', '#062a55');
      for (let i = 0; i < 6; i++) { const x = w * (i / 5) + Math.sin(t * 0.3 + i) * 40; c.fillStyle = `rgb(190 245 255 / ${0.05 + 0.03 * Math.sin(t * 0.7 + i)})`; c.beginPath(); c.moveTo(x, -10); c.lineTo(x + 46, -10); c.lineTo(x + 150, h); c.lineTo(x - 40, h); c.fill(); }
      c.fillStyle = 'rgb(255 190 110 / .5)'; for (const [x, y, v, s] of fish) { const X = wrap(x + t * v, w + 80) - 40, Y = y + Math.sin(t + x) * 12; c.beginPath(); c.ellipse(X, Y, s * 1.5, s * 0.8, 0, 0, TAU); c.moveTo(X - s, Y); c.lineTo(X - s * 2.4, Y - s * 0.8); c.lineTo(X - s * 2.4, Y + s * 0.8); c.fill(); }
      c.strokeStyle = 'rgb(255 255 255 / .4)'; c.lineWidth = 1.5; for (const [x, y, r, v, p] of bs) { c.beginPath(); c.arc(x + Math.sin(t + p) * 10, wrap(y - t * v, h + 40) - 20, r, 0, TAU); c.stroke(); }
    };
  },
  夜の街: (w, h) => {
    const ls = many(38, () => [R() * w, h * (0.15 + R() * 0.8), R() * 34 + 10, ['255 190 90', '255 110 140', '110 190 255', '255 235 170'][(R() * 4) | 0], R() * TAU, R() * 12 - 6]);
    return (c, t) => {
      bg(c, w, h, '#16143a', '#2c1f55', '#0c0d24');
      for (const [x, y, r, rgb, p, v] of ls) { c.fillStyle = `rgb(${rgb} / ${0.13 + 0.09 * Math.sin(t * 0.8 + p)})`; dot(c, wrap(x + t * v, w + 80) - 40, y + Math.sin(t * 0.3 + p) * 14, r); }
    };
  },
  宇宙旅行: (w, h) => {
    const st = many(130, () => [R() * 2 - 1, R() * 2 - 1, R()]);
    return (c, t) => {
      bg(c, w, h, '#150b35', '#251052', '#070716'); glow(c, w * 0.25, h * 0.7, w * 0.8, '190 70 200', 0.22); glow(c, w * 0.9, h * 0.2, w * 0.6, '60 120 255', 0.24);
      for (const [x, y, z] of st) { const d = 1 - wrap(z + t * 0.07, 1), X = w / 2 + (x / (d + 0.06)) * w * 0.3, Y = h * 0.42 + (y / (d + 0.06)) * h * 0.3; c.fillStyle = `rgb(255 255 255 / ${Math.min(1, (1 - d) * 1.2)})`; dot(c, X, Y, (1 - d) ** 2 * 4 + 0.4); }
    };
  },
  ネオン道路: (w, h) => (c, t) => {
    const y0 = h * 0.52; bg(c, w, h, '#2a0f52', '#7a1f6e', '#1c0a3a');
    const g = c.createLinearGradient(0, y0 - 190, 0, y0); g.addColorStop(0, '#ffb347'); g.addColorStop(1, '#ff3d81');
    c.globalAlpha = 0.6; c.fillStyle = g; c.beginPath(); c.arc(w / 2, y0 - 20, w * 0.32, Math.PI, 0); c.fill(); c.globalAlpha = 1;
    c.fillStyle = '#1b0b3b'; c.fillRect(0, y0 - 20, w, h);
    c.strokeStyle = 'rgb(255 90 200 / .5)'; c.lineWidth = 1.5; c.beginPath();
    for (let i = -12; i <= 12; i++) { c.moveTo(w / 2 + i * 14, y0 - 20); c.lineTo(w / 2 + i * w * 0.32, h); }
    for (let i = 0; i < 12; i++) { const p = wrap(i / 12 + t * 0.07, 1), y = y0 - 20 + (h - y0 + 20) * p * p * p; c.moveTo(0, y); c.lineTo(w, y); }
    c.stroke();
  },
  花火: (w, h) => {
    const fs = many(6, (i) => ({ o: i * 0.9, s: 0 }));
    return (c, t) => {
      bg(c, w, h, '#0b1238', '#1a1f58', '#0a0a22');
      fs.forEach((f, i) => {
        const q = (t + f.o) / 5.4, k = Math.floor(q), a = q - k, seed = Math.sin((k * 7 + i) * 12.9) * 9999, r1 = wrap(seed, 1), r2 = wrap(seed * 7, 1);
        const x = w * (0.12 + r1 * 0.76), y = h * (0.12 + r2 * 0.5), col = `${(r1 * 360) | 0}`;
        if (a < 0.25) { c.fillStyle = `hsl(${col} 90% 80% / .7)`; dot(c, x, h - (h - y) * (a / 0.25), 2.4); return; }
        const p = (a - 0.25) / 0.75, r = 185 * (1 - (1 - p) ** 3); c.fillStyle = `hsl(${col} 95% 72% / ${(1 - p) ** 0.6})`; glow(c, x, y, 150 * (1 - p) + 1, '255 235 200', 0.35 * (1 - p));
        c.fillStyle = `hsl(${col} 95% 72% / ${(1 - p) ** 0.6})`;
        for (let j = 0; j < 44; j++) { const th = (j / 22) * TAU, rr = r * (j < 22 ? 1 : 0.58); dot(c, x + Math.cos(th) * rr, y + Math.sin(th) * rr + p * p * 60, 3.8 * (1 - p * 0.5)); }
      });
    };
  },
  ほたるの森: (w, h) => {
    const fl = many(34, () => [R() * w, h * (0.2 + R() * 0.75), R() * TAU, R() * 0.5 + 0.3]), tr = many(9, (i) => [(i / 8) * w + R() * 30 - 15, R() * 16 + 12]);
    return (c, t) => {
      bg(c, w, h, '#0b4a43', '#0a3334', '#04171b');
      c.fillStyle = 'rgb(2 18 20 / .5)'; for (const [x, s] of tr) { c.beginPath(); c.moveTo(x - s * 0.5, -5); c.lineTo(x + s * 0.5, -5); c.lineTo(x + s, h); c.lineTo(x - s, h); c.fill(); }
      for (const [x, y, p, v] of fl) { const X = x + Math.sin(t * v + p) * 50, Y = y + Math.cos(t * v * 0.8 + p) * 36, a = 0.5 + 0.5 * Math.sin(t * 1.4 + p); glow(c, X, Y, 24, '214 255 120', a * 0.5); c.fillStyle = `rgb(244 255 190 / ${a})`; dot(c, X, Y, 2); }
    };
  },
  雪の夜: (w, h) => {
    const s = many(90, () => [R() * w, R() * h, R() * 3 + 1, R() * 30 + 16, R() * TAU]);
    return (c, t) => {
      bg(c, w, h, '#1d3d73', '#2f5a94', '#142a55'); glow(c, w * 0.78, h * 0.16, 130, '255 250 220', 0.4);
      ['#22467d', '#193767'].forEach((k, i) => { c.fillStyle = k; c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= w + 12; x += 12) c.lineTo(x, h * (0.76 + i * 0.09) + Math.sin(x / (80 - i * 24) + i * 2) * 26); c.lineTo(w + 12, h); c.fill(); });
      c.fillStyle = 'rgb(255 255 255 / .75)'; for (const [x, y, r, v, p] of s) dot(c, wrap(x + Math.sin(t * 0.7 + p) * 20, w), wrap(y + t * v, h), r);
    };
  },
  シャボン玉: (w, h) => {
    const bs = many(16, () => [R() * w, R() * h, R() * 38 + 16, R() * 18 + 10, R() * TAU]);
    return (c, t) => {
      bg(c, w, h, '#1b7a8c', '#4b5fb5', '#7a3f94');
      for (const [x, y, r, v, p] of bs) { const X = x + Math.sin(t * 0.5 + p) * 26, Y = wrap(y - t * v, h + 140) - 70, g = c.createRadialGradient(X - r * 0.3, Y - r * 0.3, r * 0.2, X, Y, r); g.addColorStop(0, 'rgb(255 255 255 / .03)'); g.addColorStop(0.8, `hsl(${(t * 30 + p * 57) % 360} 90% 78% / .14)`); g.addColorStop(1, 'rgb(255 255 255 / .42)'); c.fillStyle = g; dot(c, X, Y, r); c.fillStyle = 'rgb(255 255 255 / .55)'; dot(c, X - r * 0.4, Y - r * 0.45, r * 0.09); }
    };
  },
};
const NAMES = Object.keys(SCENES);
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const cv = document.createElement('canvas');
cv.className = 'scene'; cv.setAttribute('aria-hidden', 'true');
let ctx, draw, raf = 0, last = 0, t0 = 0, card, bag = [], name, on = true;
function frame(now) {
  raf = requestAnimationFrame(frame);
  if (now - last < 32) return; // 1秒30コマまで。電池の節約
  last = now; draw(ctx, (now - t0) / 1000);
}
function stop() { cancelAnimationFrame(raf); raf = 0; }
function run() { stop(); if (draw && cv.isConnected && !document.hidden && !calm.matches) raf = requestAnimationFrame(frame); }
document.addEventListener('visibilitychange', run);

const pick = () => { if (!bag.length) bag = NAMES.filter((n) => n !== name).sort(() => R() - 0.5); return bag.pop(); };
function prepare(c, w, h) {
  const d = Math.min(devicePixelRatio || 1, 1.5);
  c.width = w * d; c.height = h * d;
  const x = c.getContext('2d'); x.scale(d, d);
  return x;
}
/** 横スワイプで見えてくるとなりのページに、止まった景色を置く。めくり終わると、show がそのまま動かす */
let near = null;
export function peek(el, key, w, h) {
  if (!on) return;
  const size = `${w}x${h}`;
  if (near?.key !== key || near.size !== size) { const n = pick(); near = { key, size, name: n, draw: SCENES[n](w, h) }; }
  const c = document.createElement('canvas');
  c.className = 'scene'; near.draw(prepare(c, w, h), 4);
  el.prepend(c);
}

/** 今のページの後ろに景色を置く。同じカードの続きページでは、同じ景色のまま */
export function show(el, key, quiet) {
  if (!on || !el) { stop(); cv.remove(); draw = null; card = null; return; }
  const w = el.clientWidth, h = el.clientHeight, size = `${w}x${h}`;
  if (card !== key || cv.dataset.size !== size) {
    // 全部の景色をひと回りするまで、同じ景色は出さない
    const seen = near?.key === key && near.size === size ? near : null;
    if (seen) name = seen.name; else if (card !== key || !name) name = pick();
    near = null;
    ctx = prepare(cv, w, h); cv.dataset.size = size; cv.dataset.scene = name;
    draw = seen?.draw || SCENES[name](w, h); t0 = performance.now() - 4000; card = key;
  }
  if (cv.parentNode !== el) { el.classList.toggle('quiet', !!quiet); cv.classList.remove('in'); el.prepend(cv); void cv.offsetWidth; cv.classList.add('in'); }
  draw(ctx, (performance.now() - t0) / 1000);
  run();
}
/** 「動く背景」のスイッチ */
export async function setup() {
  on = (await db.get('scenes')) !== false;
  const b = document.getElementById('btn-scene');
  const draw1 = () => { b.setAttribute('aria-checked', on); b.textContent = `🎬 動く背景：${on ? 'オン' : 'オフ'}`; };
  b.onclick = async () => {
    on = !on; draw1();
    const el = document.querySelector('.page.now'); // 次のカードを待たずに切り替える
    if (on) show(el, card || 'on'); else show(null);
    await db.set('scenes', on);
  };
  draw1();
}
