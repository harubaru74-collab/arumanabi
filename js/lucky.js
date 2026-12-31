// ごほうび。カードをめくっていると、たまに「おさんぽ仲間」に出会える。いつ来るかは、めくるまでわからない。
import * as db from './store.js';

export const FRIENDS = [
  ...[['🐶', 'いぬ'], ['🐱', 'ねこ'], ['🐰', 'うさぎ'], ['🐹', 'ハムスター'], ['🐥', 'ひよこ'], ['🐸', 'かえる'], ['🐢', 'かめ'], ['🐧', 'ペンギン'], ['🐿️', 'りす'], ['🐑', 'ひつじ'], ['🐞', 'てんとうむし'], ['🦆', 'かも']].map(([em, name]) => ({ em, name, rank: 1 })),
  ...[['🦊', 'きつね'], ['🐼', 'パンダ'], ['🐨', 'コアラ'], ['🦉', 'ふくろう'], ['🦔', 'はりねずみ'], ['🦦', 'かわうそ'], ['🦥', 'なまけもの'], ['🐬', 'いるか']].map(([em, name]) => ({ em, name, rank: 2 })),
  ...[['🦄', 'ユニコーン'], ['🦚', 'くじゃく'], ['🐉', 'りゅう'], ['🐳', 'くじら']].map(([em, name]) => ({ em, name, rank: 3 })),
];
export const RANK = { 1: 'なかよし', 2: '✨レア', 3: '🌈超レア' };

/**
 * 1枚めくったときの抽選。平均8枚に1回くらい。
 * 外れが続くほど当たりやすくなり、15枚で必ず出る（運が悪くてもつまらなくならない）。
 */
export function roll(miss, rnd = Math.random) {
  if (miss < 2 || rnd() >= (miss >= 14 ? 1 : 0.06 + miss * 0.02)) return null;
  const r = rnd(), rank = r < 0.06 ? 3 : r < 0.32 ? 2 : 1;
  const list = FRIENDS.filter((f) => f.rank === rank);
  return list[Math.floor(rnd() * list.length)];
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** 紙ふぶき。power が大きいほどたくさん */
export function confetti(power = 1) {
  if (calm()) return;
  const box = document.createElement('div');
  box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 26 * power; i++) {
    const s = document.createElement('i');
    s.style.cssText = `--x:${Math.random() * 100}vw;--dx:${Math.random() * 160 - 80}px;--r:${Math.random() * 900 - 450}deg;--d:${Math.random() * 0.45}s;--t:${1.5 + Math.random()}s;background:hsl(${Math.random() * 360} 90% 65%)`;
    box.append(s);
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 3200);
}

// 出てきた仲間は、文字の後ろをのんびり横切る。途中でめくっても、次のカードで続きを歩く。
const WALK = 9000;
let walker = null, since = 0;
export function follow(page) {
  const box = page?.querySelector('.content');
  if (!walker || !box) return;
  const past = performance.now() - since;
  if (past > WALK) { walker.remove(); walker = null; return; }
  if (walker.parentNode === page) return;
  walker.style.animationDelay = `-${past}ms`;
  page.insertBefore(walker, box);
}
function meet(friend) {
  walker?.remove();
  walker = document.createElement('div');
  walker.className = `walker r${friend.rank}`; walker.setAttribute('aria-hidden', 'true');
  walker.append(Object.assign(document.createElement('span'), { textContent: friend.em }));
  since = performance.now();
  const me = walker;
  setTimeout(() => { me.remove(); if (walker === me) walker = null; }, WALK);
  follow(document.querySelector('#feed > .now'));
}

// ---- 出会った記録と図鑑 -----------------------------------------------
const $ = (id) => document.getElementById(id);
let friends = {}, miss = 0;
export const met = () => friends;
const count = () => FRIENDS.filter((f) => friends[f.em]).length;
function badge() { $('btn-zoo').textContent = `🐾 ${count()}/${FRIENDS.length}`; }
/** 新しいページを1枚読むごとに呼ぶ。会えたら、お知らせの文を返す */
export function turn(rnd) {
  const f = roll(miss, rnd);
  miss = f ? 0 : miss + 1;
  let news = null;
  if (f) {
    const isNew = !friends[f.em];
    friends[f.em] = (friends[f.em] || 0) + 1;
    badge(); meet(f);
    news = `${f.em} ${f.name}${isNew ? 'に会えた！' : 'とまた会えた💕'}${f.rank > 1 ? RANK[f.rank] : ''}`;
  }
  db.set('friends', { friends, miss }).catch(() => {});
  return news;
}
/** バックアップと合わせる */
export async function merge(more) {
  for (const f of FRIENDS) if (Number.isFinite(more?.[f.em])) friends[f.em] = Math.max(friends[f.em] || 0, more[f.em]);
  badge(); await db.set('friends', { friends, miss });
}
function openZoo() {
  $('zoo-list').replaceChildren(...FRIENDS.map((f) => {
    const n = friends[f.em], d = document.createElement('div');
    d.className = `r${f.rank}${n ? '' : ' yet'}`;
    for (const [tag, t] of [['span', n ? f.em : '？'], ['b', n ? f.name : '？？？'], ['small', n ? `${n}回` : RANK[f.rank]]]) d.append(Object.assign(document.createElement(tag), { textContent: t }));
    return d;
  }));
  $('zoo-note').textContent = count() === FRIENDS.length ? '全員に会えたよ！すごすぎる〜🎊' : `あと${FRIENDS.length - count()}匹！カードをめくっていると、ときどき会えるよ。`;
  $('zoo').showModal();
}
export async function setup() {
  ({ friends = {}, miss = 0 } = (await db.get('friends')) || {});
  $('btn-zoo').onclick = openZoo; badge();
}
