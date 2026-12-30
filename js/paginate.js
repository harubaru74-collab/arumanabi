// 長文を画面に収まるページへ分ける。推定ではなく、表示と同じDOMを組んで実際の高さを測る。
import { sentences } from './parse.js';

export const CAT = {
  labor: { name: '労務ニュース', em: '🧑‍💼' }, news: { name: '日々のニュース', em: '📰' },
  english: { name: '英語', em: '💬' }, sharoshi: { name: '社労士勉強', em: '📚' },
  fitness: { name: 'フィットネス', em: '🏃‍♀️' }, ai: { name: 'AI情報', em: '🤖' },
  flash: { name: 'ニュース', em: '⚡' },
};
const GENRE = {
  nation: { name: '国内', em: '🗾' }, world: { name: '国際', em: '🌏' }, business: { name: '経済', em: '💴' },
  tech: { name: 'テック', em: '💻' }, science: { name: '科学', em: '🔬' }, health: { name: '健康', em: '🩺' },
  entame: { name: 'エンタメ', em: '🎬' }, sports: { name: 'スポーツ', em: '⚽' },
};
/** 画面に出すカテゴリ名。見出しカードはジャンル名で出す */
export const catOf = (c) => (c.category === 'flash' && GENRE[c.genre]) || CAT[c.category];
export const classOf = (c) => `page ${c.category}${c.category === 'flash' && GENRE[c.genre] ? ' g-' + c.genre : ''}`;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/** 本文を { h:見出し } と { p:段落 } の並びにする */
function toUnits(detail) {
  const units = [];
  let gap = true;
  for (const line of detail.split('\n')) {
    if (!line.trim()) { gap = true; continue; }
    if (line.startsWith('## ')) { units.push({ h: line.slice(3) }); gap = true; continue; }
    units.push({ p: line, li: line.startsWith('・'), tight: !gap });
    gap = false;
  }
  return units;
}

// 文が1画面に入らないときの割り方。上から順に試す
const SPLITS = [
  (s) => s.split(/(?<=[。！？])(?![」』）。！？])|(?<=[」』])(?=[「『])/u), // 引用の中の文末
  (s) => s.split(/(?<=、)/u),                                              // 読点（1文が長すぎるときだけ）
  (s) => s.split(/(?<=[\s…])|(?=[（「【“])/u),                                 // 空白やかっこ（読点のない長い見出し）
  (s) => s.match(/.{1,12}/gsu) || [s],                                     // 最後の手段
];

/** 1ページ分の中身を組み立てる。計測と表示の両方がこれを使う */
export function buildFlow(card, page, n, N) {
  const flow = el('div', 'flow');
  const chips = el('div', 'chips');
  chips.append(el('span', 'chip', `${catOf(card).em} ${catOf(card).name}`));
  if (n === 0) {
    const [, m, d] = card.date.split('-');
    chips.append(el('span', 'date', `${+m}月${+d}日${card.time ? ' ' + card.time : ''}`));
    if (card.fix) chips.append(el('span', 'chip cont', '✏️ 訂正'));
    if (card.review) chips.append(el('span', 'chip cont', '🔁 復習'));
  }
  if (N > 1) {
    const c = el('span', 'chip cont', n === 0 ? `つづきあり 1/${N}` : `つづき ${n + 1}/${N}`);
    // 点は、チップが画面幅に収まる数のときだけ並べる
    if (N <= (innerWidth < 390 ? 3 : innerWidth < 430 ? 4 : 5)) for (let i = 0; i < N; i++) c.append(el('i', i === n ? 'on' : ''));
    chips.append(c);
  }
  flow.append(chips);
  if (n === 0) {
    flow.append(el('h1', card.title.length > 64 ? 'xlong' : card.title.length > (card.category === 'english' ? 26 : 42) ? 'long' : '', card.title));
    if (!page.noBox && card.summary) flow.append(el('div', 'sum', card.summary));
    if (page.narrow) flow.classList.add('narrow');
  } else flow.append(el('div', 'again', card.title));
  const body = el('div', 'body');
  for (const it of page.items) body.append(it.h ? el('h2', '', it.h) : el('p', `${it.li ? 'li ' : ''}${it.tight ? 'tight' : ''}`.trim(), it.p));
  if (page.items.length) flow.append(body);
  return flow;
}

export class Paginator {
  constructor(host) { this.host = host; }

  paginate(card) {
    this.host.textContent = '';
    const sec = el('section', classOf(card)), box = el('div', 'content');
    sec.append(box); this.host.append(sec);
    const H = box.clientHeight - 4;
    const pages = [];
    let page, flow, body;
    const fits = () => flow.offsetHeight <= H;

    const start = () => {
      page = { items: [] };
      pages.push(page);
      flow = buildFlow(card, page, pages.length - 1, 2);
      body = el('div', 'body');
      flow.append(body);
      box.replaceChildren(flow);
    };
    start();
    let units = toUnits(card.detail);
    if (!fits()) {
      // 概要の箱が1画面に入らない小さい画面では、途中で切らずに本文として流す
      page.noBox = true;
      flow.querySelector('.sum')?.remove();
      if (card.summary) units = [{ p: card.summary }, ...units];
    }
    const rail = 176; // 右端ボタンが本文領域に重なる高さ
    const head = flow.offsetHeight;
    if (head > H - rail) {
      page.narrow = true; flow.classList.add('narrow');
      if (!fits() && !page.noBox) { page.noBox = true; flow.querySelector('.sum')?.remove(); if (card.summary) units = [{ p: card.summary }, ...units]; }
    }

    const room = () => (H - flow.offsetHeight) / H;
    let pendingH = null;

    // 文字のかたまりを今のページに足せたら true。だめなら元に戻す
    const tryPut = (text, u, fresh) => {
      const nodes = [];
      if (pendingH) { const h = el('h2', '', pendingH); body.append(h); nodes.push(h); }
      const last = page.items.at(-1);
      if (!fresh && !pendingH && last?.u === u) {
        const p = body.lastChild, before = p.textContent;
        p.textContent = before + text;
        if (fits()) { last.p += text; return true; }
        p.textContent = before;
        return false;
      }
      const li = u.li && !u.placed, tight = u.tight && !pendingH && page.items.length > 0;
      const p = el('p', `${li ? 'li ' : ''}${tight ? 'tight' : ''}`.trim(), text);
      body.append(p); nodes.push(p);
      if (fits()) {
        if (pendingH) page.items.push({ h: pendingH });
        pendingH = null;
        page.items.push({ p: text, li, tight, u });
        u.placed = true;
        return true;
      }
      nodes.forEach((x) => x.remove());
      return false;
    };

    const place = (text, u, level = 0, mark = false) => {
      if (tryPut(text, u)) return;
      const parts = level < SPLITS.length ? SPLITS[level](text).filter(Boolean) : [text];
      // まだ余白が大きいなら、引用の中の文末で区切って続ける
      if (level === 0 && parts.length > 1 && room() > 0.3) { parts.forEach((x) => place(x, u, 1)); return; }
      const empty = !page.items.length && pages.length > 1;
      if (!empty) {
        const keep = pendingH;
        start();
        pendingH = keep;
        if (tryPut((mark ? '↪ ' : '') + text, u, true)) return;
      }
      if (level >= SPLITS.length) { page.items.push({ p: text, u }); return; }
      if (level === 3) console.warn('[ページ分割] 文字数で強制分割', card.id);
      if (parts.length > 1) parts.forEach((x, i) => place(x, u, level + 1, level >= 1 && i > 0));
      else place(text, u, level + 1, mark);
    };

    for (const u of units) {
      if (u.h) { pendingH = pendingH ? `${pendingH}：${u.h}` : u.h; continue; }
      for (const s of sentences(u.p)) place(s, u);
    }
    this.host.textContent = '';
    const done = pages.filter((p, i) => i === 0 || p.items.length);
    done.forEach((p) => p.items.forEach((it) => delete it.u));
    return done;
  }
}
