// カードの仕入れ。GitHub原稿の取り込みと、同梱パック（英語・社労士・フィットネス）の配布を受け持つ。
import * as db from './store.js';
import { parseMarkdown, rawUrl, fingerprint, isDuplicate, hash } from './parse.js';

export const ARCHIVE_FROM = '2026-06-01'; // これより前の原稿には遡らない
const KEEP = 3000;
export const PACKS = ['english', 'sharoshi', 'ai', 'fitness'];

export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
export const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

let cards = new Map();   // 端末にある全カード
let prints = new Map();  // 重複判定の指紋
let packs = {}, packsDay;

export async function init(savedCards) {
  for (const c of await db.all('cards')) cards.set(c.id, c);
  // 保存済みは古くなって一覧から消えても、重複判定には使う
  for (const c of [...savedCards, ...cards.values()]) if (c.sourceRepo) prints.set(c.id, fingerprint(c));
}
export const allCards = () => [...cards.values()];

async function add(list, dedupe = true) {
  const fresh = [];
  for (const c of list) {
    if (cards.has(c.id) || prints.has(c.id)) continue;
    if (dedupe) {
      const p = fingerprint(c);
      if ([...prints.values()].some((q) => isDuplicate(p, q))) continue;
      prints.set(c.id, p);
    }
    cards.set(c.id, c);
    fresh.push(c);
  }
  if (fresh.length) await db.put('cards', fresh);
  return fresh;
}
export const addPasted = (list) => add(list, false);

/** 原稿を1日分読む。無い日は null、通信エラーは例外 */
async function fetchDay(kind, date) {
  const r = await fetch(rawUrl(kind, date), { signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('GitHub ' + r.status);
  return parseMarkdown(await r.text(), kind, date);
}

/** 直近3日分。1つ失敗しても、取れた分は必ず使う */
export async function fetchLatest() {
  const t = today(), jobs = [];
  for (const kind of ['labor', 'news']) for (let i = 0; i < 3; i++) jobs.push([kind, addDays(t, -i)]);
  const res = await Promise.allSettled(jobs.map(([k, d]) => fetchDay(k, d)));
  const list = res.flatMap((r) => r.value || []).sort((a, b) => (a.date < b.date ? 1 : -1));
  const fresh = await add(list);
  return { fresh, failed: res.filter((r) => r.status === 'rejected').length, total: jobs.length, gotToday: list.some((c) => c.date === t) };
}

/** まだ読んでいない古い原稿を、新しいほうから days 日分 */
export async function fetchArchive(kind, days, want = () => true) {
  const key = 'archive:' + kind;
  let cur = (await db.get(key)) || addDays(today(), -3);
  const fresh = [];
  let found = 0, tries = 0;
  while (found < days && tries < 30 && cur >= ARCHIVE_FROM) {
    // 4日分ずつ先読みして、重複だらけの日や原稿の無い日が続いても待たせない
    const dates = [0, 1, 2, 3].map((i) => addDays(cur, -i)).filter((d) => d >= ARCHIVE_FROM);
    const got = await Promise.all(dates.map((d) => fetchDay(kind, d)));
    for (let i = 0; i < dates.length && found < days; i++, tries++) {
      const add1 = await add(got[i] || []);
      fresh.push(...add1);
      if (add1.some(want)) found++;
      cur = addDays(dates[i], -1);
      await db.set(key, cur);
    }
  }
  return fresh;
}

async function loadPack(name) {
  if (packsDay !== today()) { packs = {}; packsDay = today(); } // カードは毎日増えるので、日付が変わったら読み直す
  if (!packs[name]) {
    const r = await fetch(`data/${name}.json`);
    if (!r.ok) throw new Error('pack ' + r.status);
    // 並びは毎回同じ順。カードを後から足しても、前の並びが大きく変わらないよう12枚ずつ区切って混ぜる
    const list = await r.json();
    const out = [];
    for (let i = 0; i < list.length; i += 12) out.push(...list.slice(i, i + 12).sort((a, b) => hash(a.id + 'mix') - hash(b.id + 'mix')));
    packs[name] = out;
  }
  return packs[name];
}

/**
 * 次に配る n 枚を選ぶ。まだ見ていないカードが先、なくなったら「復習」でひと回り。
 * あとから足したカードも、復習の途中で新作として先に出る。
 */
export function pick(list, st, n) {
  const seen = new Set(st.seen);
  const out = list.filter((c) => !seen.has(c.id)).slice(0, n).map((card) => ({ card, round: 0 }));
  out.forEach((o) => seen.add(o.card.id));
  let { at, round } = st;
  for (let left = Math.min(n, list.length) - out.length; left > 0; left--) {
    if (!round || at >= list.length) { at = 0; round++; }
    out.push({ card: list[at++], round });
  }
  return { out, st: { at, round, seen: [...seen] } };
}

const dealt = (name, { evidence, fixed, ...c }, id, more) => ({
  sourceName: null, sourceUrl: null, ...c, ...more, id, baseId: c.id, fixedOn: fixed?.date,
  sourceKind: c.sourceUrl ? 'article' : null,
  category: name, date: today(), createdAt: new Date().toISOString(),
});

/** もう配ったカードがあとから直されていたら、端末の中も直し、「訂正」としてもう一度届ける */
async function dealFixes() {
  const out = [], since = addDays(today(), -30);
  for (const name of PACKS) for (const c of await loadPack(name)) {
    if (!c.fixed || c.fixed.date < since) continue;
    const old = allCards().filter((o) => o.baseId === c.id);
    if (!old.length || old.some((o) => o.fixedOn >= c.fixed.date)) continue;
    for (const o of old) Object.assign(o, { title: c.title, summary: c.summary, detail: c.detail, sourceName: c.sourceName || null, sourceUrl: c.sourceUrl || null, fixedOn: c.fixed.date });
    await db.put('cards', old);
    out.push(dealt(name, { ...c, detail: `## ここを直したよ\n${c.fixed.note}\n\n${c.detail}` }, `${c.id}!${c.fixed.date}`, { fix: true }));
  }
  return add(out, false);
}

export async function deal(name, n) {
  const list = await loadPack(name);
  const st = (await db.get('dealt:' + name)) || { at: 0, round: 0 };
  // 以前の記録には seen が無いので、端末にあるカードから復元する
  st.seen ||= allCards().filter((c) => c.category === name && c.baseId).map((c) => c.baseId);
  const next = pick(list, st, n);
  const out = next.out.map(({ card, round }) => dealt(name, card, round ? `${card.id}#${round}` : card.id, { review: round > 0 }));
  await db.set('dealt:' + name, next.st);
  return add(out, false);
}
export async function dealAll(counts) {
  const out = await dealFixes();
  for (const p of PACKS) out.push(...await deal(p, counts[p] || 0));
  return out;
}

/** 未保存の古いカードを整理する */
export async function trim(savedIds) {
  const list = allCards().filter((c) => !savedIds.has(c.baseId || c.id)).sort((a, b) => (a.date < b.date ? 1 : -1));
  const old = list.slice(KEEP).map((c) => c.id);
  if (!old.length) return;
  old.forEach((id) => cards.delete(id));
  await db.del('cards', old);
}

/** 新しい日付が先（訂正は、その日の先頭）。同じ日の中は「日付＋今日」を種に混ぜるので、その日のうちは並びが変わらない */
export function order(list, now = today()) {
  const key = (c) => (c.fix ? -1 : 0) || hash(`${c.date}|${now}|${c.id}`);
  const rest = [...list].sort((a, b) => (a.date === b.date ? key(a) - key(b) : a.date < b.date ? 1 : -1));
  // 同じカテゴリが続いたら、同じ日の中から次に近い別カテゴリを先に出す
  const out = [];
  while (rest.length) {
    const prev = out.at(-1)?.category;
    const i = rest.findIndex((c) => c.date === rest[0].date && c.category !== prev);
    out.push(rest.splice(Math.max(0, i), 1)[0]);
  }
  return out;
}

// ---- ニュースタブ -----------------------------------------------------
const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
/** 集めてある見出しを、見出しカードにする。見出しの言葉は変えない */
export function flashCard(h) {
  const [date, time] = clock.format(new Date(h.at)).split(' ');
  return {
    id: h.id, category: 'flash', genre: h.genre, title: h.title, summary: '',
    detail: h.more?.length ? '## ほかの見出し\n' + h.more.map((m) => `・${m.title}（${m.source}）`).join('\n') : '',
    sourceName: h.source, sourceUrl: h.url, sourceKind: 'article', date, time, createdAt: h.at,
  };
}
export async function fetchHeadlines() {
  const r = await fetch('data/headlines.json', { signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return [];
  if (!r.ok) throw new Error('headlines ' + r.status);
  return (await r.json()).items.map(flashCard);
}
/** 新しい見出しから順に、同じジャンルが続かないように並べ、4枚ごとに解説カードを1枚はさむ */
export function mixNews(flashes, topics) {
  const rest = [...flashes].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const deep = [...topics].sort((a, b) => (a.date < b.date ? 1 : -1));
  const out = [];
  let prev;
  while (rest.length) {
    // 新しさを大きく崩さないよう、近くの12枚からだけ選ぶ
    const i = rest.slice(0, 12).findIndex((c) => c.genre !== prev);
    const [c] = rest.splice(Math.max(0, i), 1);
    out.push(c); prev = c.genre;
    if (deep.length && out.length % 5 === 4) out.push(deep.shift());
  }
  return [...out, ...deep];
}
