import * as db from './store.js';
import * as src from './source.js';
import { parsePaste } from './parse.js';
import { Paginator, buildFlow, CAT, catOf, classOf } from './paginate.js';
import * as headlines from './headlines.js';
import * as scenes from './scenes.js';
import * as lucky from './lucky.js';

const $ = (id) => document.getElementById(id);
const feedEl = $('feed');
const pager = new Paginator($('measure'));
const MAX_FIRST = 150, NEAR_END = 8, MAX_AUTO = 8;
const MILESTONES = [10, 25, 50, 100, 150, 200, 300];
const DAILY = { english: 12, sharoshi: 7, ai: 5, fitness: 1 }, EXTRA = { english: 3, sharoshi: 2, ai: 1 }, AUTO = { english: 1, sharoshi: 1, ai: 1 };

const saved = new Map();      // id → { id, at, card }
let read = {};                // id → 最初に読んだ日
let stats = { days: {}, best: 0 }; // 日ごとの読んだ枚数
let updatedAt = null;
let view = 'feed';
// tail は末尾の状態: idle / loading / fail / limit / end
const newView = () => ({ cards: [], pages: [], at: 0, tail: 'idle', autoCount: 0, startAt: 0, combo: 0, celebrated: new Set() });
const views = { feed: newView(), news: newView(), saved: newView() };
let cur = views.feed;
const baseId = (c) => c.baseId || c.id;

// ---- 通知 -------------------------------------------------------------
let noticeTimer;
function notify(text) {
  clearTimeout(noticeTimer);
  $('notice').textContent = text;
  noticeTimer = setTimeout(showUpdated, 6000);
}
function showUpdated() {
  $('notice').textContent = updatedAt ? new Intl.DateTimeFormat('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(updatedAt) + 'に更新' : '';
}

// ---- 描画 -------------------------------------------------------------
const cache = new Map(); // カードごとのページ分割結果（画面サイズが変わったら捨てる）
function pagesOf(card) {
  if (!cache.has(card.id)) cache.set(card.id, pager.paginate(card));
  const ps = cache.get(card.id);
  return ps.map((p, n) => ({ card, page: p, n, N: ps.length }));
}
function section(pg) {
  const s = document.createElement('section');
  s.className = classOf(pg.card);
  pg.el = s;
  return s;
}
function fill(pg) {
  if (!pg?.el || pg.el.firstChild) return;
  const mark = Object.assign(document.createElement('div'), { className: 'mark', textContent: catOf(pg.card).em });
  mark.setAttribute('aria-hidden', 'true');
  const box = Object.assign(document.createElement('div'), { className: 'content' });
  box.append(buildFlow(pg.card, pg.page, pg.n, pg.N));
  pg.el.append(mark, box);
}
function stateSection(em, title, desc, buttons = []) {
  const s = Object.assign(document.createElement('section'), { className: 'page state' });
  const m = Object.assign(document.createElement('div'), { className: 'msg' });
  for (const [c, t] of [['em', em], ['t', title], ['d', desc]]) if (t) m.append(Object.assign(document.createElement('div'), { className: c, textContent: t }));
  for (const [label, fn, sub] of buttons) {
    const b = Object.assign(document.createElement('button'), { textContent: label, className: sub ? 'sub' : '' });
    b.onclick = fn; m.append(b);
  }
  s.append(m);
  return s;
}
const toTop = () => { go(0); };
function tailSection() {
  if (view === 'saved') {
    return cur.pages.length ? stateSection('🔖', '保存済みはここまで！', 'お気に入りがたまってきたね', [['最初に戻る', toTop]])
      : stateSection('🤍', '保存したカードはまだないよ', '気になったカードは、ダブルタップか🤍で保存してね', [['フィードに戻る', () => switchView('feed')]]);
  }
  const { tail } = cur;
  if (tail === 'loading') return stateSection('⏳', '続きを準備中だよ', 'ちょっとだけ待っててね');
  if (tail === 'fail') return stateSection('📡', '続きを取れなかったよ', '電波のいいところで、もう一度試してみてね。ここまでのカードはそのまま読めるよ', [['もう一度', () => autoLoad(true)], ['最初に戻る', toTop, true]]);
  if (tail === 'limit') return stateSection('🎉', 'たくさん読んだね！', '続きを作ってもいい？', [['続きを作る', () => { cur.autoCount = 0; autoLoad(true); }], ['最初に戻る', toTop, true]]);
  if (view === 'news') return tail === 'end' ? stateSection('🏁', '全部のニュースを見たよ！', 'ニュース博士だね✨ 新しいニュースは1日に何度か届くよ', [['最初に戻る', toTop], ['フィードに戻る', () => switchView('feed'), true]])
    : stateSection('📰', '前のニュースも見る？', 'ここからは解説カードが続くよ', [['続きを見る', () => autoLoad(true)], ['最初に戻る', toTop, true]]);
  if (!cur.pages.length) return stateSection('👟', 'さあ、はじめよう！', '最初のカードを用意するね', [['カードを作る', () => refresh()]]);
  return stateSection('🏁', 'ここまで読んだよ！', 'おつかれさま✨', [['続きを作る', () => autoLoad(true)], ['最初に戻る', toTop, true]]);
}
let tailEl;
function drawTail() {
  const t = tailSection();
  if (tailEl?.parentNode === feedEl) tailEl.replaceWith(t); else feedEl.append(t);
  tailEl = t;
}
function rebuild(at = 0) {
  cur.pages = cur.cards.flatMap(pagesOf);
  tailEl = null;
  feedEl.replaceChildren(...cur.pages.map(section));
  drawTail();
  go(Math.min(at, cur.pages.length));
}
function go(i) {
  feedEl.scrollTop = i * feedEl.clientHeight;
  cur.at = -1;
  setCurrent(i);
}
/** 並びを変えずに差し込む。at より前は動かさないので、読んでいる画面はずれない */
function insertAt(list, pageIndex, v = views.feed) {
  const have = new Set(v.cards.map((c) => c.id));
  list = list.filter((c) => !have.has(c.id));
  if (!list.length) return 0;
  const before = v.pages[pageIndex - 1]?.card;
  v.cards.splice(before ? v.cards.indexOf(before) + 1 : 0, 0, ...list);
  const pgs = list.flatMap(pagesOf);
  if (v === cur) {
    const ref = v.pages[pageIndex]?.el || tailEl;
    const frag = document.createDocumentFragment();
    frag.append(...pgs.map(section));
    feedEl.insertBefore(frag, ref);
  }
  v.pages.splice(pageIndex, 0, ...pgs);
  if (v === cur) { const i = cur.at; cur.at = -1; setCurrent(i); }
  return list.length;
}
/** 今のカードの最後のページの次 */
function afterCurrent(v = views.feed) {
  const c = v.pages[Math.min(Math.max(v.at, 0), v.pages.length - 1)]?.card;
  if (!c) return v.pages.length;
  let i = v.pages.findIndex((p) => p.card === c);
  while (v.pages[i]?.card === c) i++;
  return i;
}

// ---- 現在位置 ---------------------------------------------------------
let readTimer;
function safeUrl(u) { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } }

function setCurrent(i) {
  i = Math.max(0, Math.min(i, cur.pages.length));
  if (i === cur.at) return;
  for (const e of feedEl.querySelectorAll('.now')) e.classList.remove('now');
  cur.at = i;
  for (let k = i - 2; k <= i + 3; k++) fill(cur.pages[k]);
  // 遠いページの中身は捨てて軽くする
  for (const k of [i - 8, i - 7, i - 6, i + 7, i + 8, i + 9]) { const e = cur.pages[k]?.el; if (e) e.textContent = ''; }
  const pg = cur.pages[i], total = cur.pages.length;
  pg?.el.classList.add('now');
  scenes.show(pg?.el, pg && baseId(pg.card), slid);
  lucky.follow(pg?.el);

  $('bar').style.width = total ? Math.min(100, ((i + 1) / total) * 100) + '%' : '0';
  $('rail').hidden = !pg;
  $('btn-more').hidden = view !== 'feed';
  $('next').hidden = $('source').hidden = !pg;

  const live = view !== 'saved';
  if (live) {
    cur.combo = Math.max(cur.combo, i - cur.startAt + 1);
    for (const m of MILESTONES) if (pg && cur.combo >= m && !cur.celebrated.has(m)) { cur.celebrated.add(m); if (cur.combo === m) { notify(`🎉 ${m}枚読んだよ！`); lucky.confetti(2); } }
  }
  const { combo } = cur;
  $('count').textContent = total && pg ? `${live && combo >= 3 ? `🔥${combo}　` : ''}${i + 1}/${total}枚` : '';
  if (pg) { drawPills(pg, cur.pages[i + 1]); drawSave(); }

  clearTimeout(readTimer);
  if (pg && live) {
    readTimer = setTimeout(() => markRead(pg), 900);
    if (i >= total - NEAR_END) autoLoad();
  }
}
function drawPills(pg, nx) {
  const c = pg.card;
  $('next').textContent = pg.n + 1 < pg.N ? `⬇️ つづき ${pg.n + 2}/${pg.N}枚目へ`
    : nx ? `次は ${catOf(nx.card).em} ${catOf(nx.card).name} ⬇️` : '次へ ⬇️';
  const a = $('source'), url = safeUrl(c.sourceUrl);
  if (url) {
    a.href = url;
    a.textContent = `${c.sourceGuessed ? '参考' : '出典'}：${c.sourceName} ${c.sourceKind === 'search' ? '🔍' : '↗'}`;
    a.title = c.sourceKind === 'search' ? '記事名で検索するよ' : c.sourceName;
  } else {
    a.removeAttribute('href'); a.removeAttribute('title');
    a.textContent = `${catOf(c).em} ${catOf(c).name}カード`;
  }
}
async function markRead(pg) {
  const t = src.today();
  if (!read[pg.card.id]) read[pg.card.id] = t;
  const key = pg.card.id + ':' + pg.n;
  if (!seen.has(key)) {
    seen.add(key);
    stats.days[t] = (stats.days[t] || 0) + 1;
    stats.best = Math.max(stats.best, cur.combo);
    const met = lucky.turn();
    if (met) notify(met);
  }
  const jobs = [db.set('read', read), db.set('stats', stats)];
  if (view === 'feed') jobs.push(db.set('pos', { date: t, id: pg.card.id, n: pg.n }));
  await Promise.all(jobs);
}
const seen = new Set();
function streak() {
  let n = 0;
  for (let d = src.today(); stats.days[d]; d = src.addDays(d, -1)) n++;
  return n;
}

// ---- 保存 -------------------------------------------------------------
function drawSave() {
  const pg = cur.pages[cur.at];
  if (!pg) return;
  const on = saved.has(baseId(pg.card)), b = $('btn-save');
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', on);
  b.querySelector('.ic').textContent = on ? '❤️' : '🤍';
  b.querySelector('.lb').textContent = on ? '保存済み' : '保存';
  $('saved-n').textContent = saved.size ? ` ${saved.size}` : '';
}
function hearts() {
  const h = $('hearts');
  h.replaceChildren(...['❤️', '💖', '✨', '💕'].map((t, i) => {
    const s = Object.assign(document.createElement('span'), { textContent: t });
    s.style.cssText = `--d:${i * 90}ms;--x:${[-8, -44, 6, -26][i]}px;--r:${[-12, 14, 20, -18][i]}deg`;
    return s;
  }));
  clearTimeout(h.t); h.t = setTimeout(() => h.replaceChildren(), 1500);
}
async function toggleSave(onlySave) {
  const pg = cur.pages[cur.at];
  if (!pg) return;
  const id = baseId(pg.card), had = saved.get(id);
  if (had && onlySave) { hearts(); return; }
  try {
    if (had) { saved.delete(id); drawSave(); await db.del('saved', id); notify('保存を外したよ'); }
    else {
      const item = { id, at: new Date().toISOString(), card: { ...pg.card, id, review: false } };
      saved.set(id, item); drawSave(); hearts();
      await db.put('saved', item); notify('🔖 保存したよ！');
    }
  } catch {
    if (had) saved.set(id, had); else saved.delete(id);
    drawSave(); notify('⚠️ 保存できなかったよ。空き容量を確認してね');
  }
}

// ---- 仕入れ -----------------------------------------------------------
let chain = Promise.resolve();
/** 仕入れの処理は1つずつ順番に動かす */
const queue = (fn) => (chain = chain.then(fn, fn));
function busy(on) {
  $('btn-refresh').classList.toggle('busy', on);
  $('btn-refresh').disabled = on;
  $('btn-refresh').querySelector('.lbl').textContent = on ? '作成中' : '更新';
}

let gotToday = false;
async function stock(counts) {
  const latest = await src.fetchLatest();
  gotToday = latest.gotToday;
  const packs = await src.dealAll(counts);
  // 保存済みの写しも、直した内容にそろえる
  for (const c of packs) if (c.fix && saved.has(c.baseId)) {
    const s = saved.get(c.baseId);
    s.card = { ...c, id: c.baseId };
    await db.put('saved', s);
  }
  if (latest.failed < latest.total) { updatedAt = Date.now(); await db.set('updatedAt', updatedAt); }
  return { fresh: [...latest.fresh, ...packs], failed: latest.failed, offline: latest.failed === latest.total };
}
function refresh() {
  if (view === 'news') return loadNews(true);
  return queue(async () => {
    busy(true);
    try {
      const r = await stock(EXTRA);
      if (view !== 'feed') switchView('feed');
      insertAt(src.order(r.fresh), 0);
      drawTail();
      cur.startAt = 0; go(0);
      notify(r.offline ? '📡 ニュースを取れなかったよ。手元のカードを足しておいたね' : r.failed ? `新しいカードが${r.fresh.length}枚届いたよ！（一部は取れなかったよ）` : `新しいカードが${r.fresh.length}枚届いたよ！`);
    } catch { notify('⚠️ 更新できなかったよ。今あるカードはそのまま読めるよ'); }
    busy(false);
  });
}
/** ニュースタブの中身を作る。もう見たものは出さない。force は🔄を押したとき */
let newsAt = 0;
function loadNews(force) {
  const v = views.news;
  if (!force && Date.now() - newsAt < 30 * 60e3) return;
  if (!v.cards.length) { v.tail = 'loading'; drawTail(); }
  return queue(async () => {
    busy(true);
    try {
      const have = new Set(v.cards.map((c) => c.id)), fine = (c) => !read[c.id] && !have.has(c.id);
      const [heads, latest] = await Promise.allSettled([src.fetchHeadlines(), src.fetchLatest()]);
      const { state = 'old', cards = [] } = heads.value || {}, failed = state === 'old';
      const list = src.mixNews(cards.filter(fine), src.allCards().filter((c) => c.category === 'news' && fine(c)));
      // fetchLatest で届いた労務やAIのカードも、フィードから漏れないように足しておく
      insertAt(src.order(latest.value?.fresh || []), afterCurrent());
      if (!failed) newsAt = Date.now();
      const first = !v.cards.length;
      insertAt(list, first ? 0 : afterCurrent(v), v);
      if (first || list.length) v.tail = 'idle';
      if (view === 'news') {
        drawTail();
        if (first) { v.startAt = 0; go(0); }
        const n = list.filter((c) => c.category === 'flash').length;
        notify(state === 'unset' ? '📰 見出しは、📥の中でつなぐと届くよ。今は解説カードを出すね' : failed ? '📡 最新の見出しを取れなかったよ。手元のニュースを出すね' : n ? `📰 新しいニュースが${n}本あるよ！${first ? '' : '次から続くよ⬇️'}` : '📰 新しいニュースは、まだ届いていないよ');
        if (!v.pages.length) autoLoad(true);
      }
    } catch { v.tail = 'fail'; if (view === 'news') { drawTail(); notify('⚠️ ニュースを読み込めなかったよ'); } }
    busy(false);
  });
}
/** 見出しを見終わったら、前の日の解説カードを足し続ける */
function autoLoadNews() {
  const v = views.news;
  v.tail = 'loading'; drawTail();
  queue(async () => {
    try {
      const got = (await src.fetchArchive('news', 3, (c) => c.category === 'news')).filter((c) => c.category === 'news');
      v.autoCount++;
      v.tail = got.length ? 'idle' : 'end';
      insertAt(got, v.pages.length, v);
      if (got.length && view === 'news') notify(`解説カードを${got.length}枚足したよ！`);
    } catch { v.tail = 'fail'; }
    if (view === 'news') drawTail();
  });
}
function autoLoad(manual) {
  const v = cur;
  if (v.tail === 'loading' || (!manual && v.tail !== 'idle')) return;
  if (!manual && v.autoCount >= MAX_AUTO) { v.tail = 'limit'; drawTail(); return; }
  if (view === 'news') { autoLoadNews(); return; }
  v.tail = 'loading'; drawTail();
  queue(async () => {
    const got = [];
    const res = await Promise.allSettled([src.fetchArchive('labor', 2), src.fetchArchive('news', 2)]);
    res.forEach((r) => r.value && got.push(...r.value));
    try { got.push(...await src.dealAll(AUTO)); } catch { /* 原稿だけで続ける */ }
    v.autoCount++;
    const failed = res.every((r) => r.status === 'rejected');
    v.tail = failed ? 'fail' : 'idle';
    insertAt(src.order(got), views.feed.pages.length);
    if (view === 'feed') drawTail();
    if (got.length && view === 'feed') notify(`続きを${got.length}枚足したよ！`);
  }).catch(() => { v.tail = 'fail'; if (view === 'feed') drawTail(); });
}
function more() {
  const pg = cur.pages[cur.at];
  if (!pg || $('btn-more').disabled) return;
  const cat = pg.card.category, b = $('btn-more');
  const label = (on) => { b.disabled = on; b.querySelector('.ic').textContent = on ? '⏳' : '👀'; b.querySelector('.lb').textContent = on ? '作成中' : 'もっと'; };
  label(true);
  queue(async () => {
    try {
      const got = src.PACKS.includes(cat) ? await src.deal(cat, cat === 'ai' ? 3 : 4) : await src.fetchArchive(cat === 'labor' ? 'labor' : 'news', 1);
      // AIは、基本のカードにニュースも1日分添える
      if (cat === 'ai') got.push(...await src.fetchArchive('news', 1, (c) => c.category === 'ai').catch(() => []));
      const same = got.filter((c) => c.category === cat), rest = got.filter((c) => c.category !== cat);
      // 待っている間に次へ進んでいても、そのとき見ているカードの直後に入れる
      insertAt(same, afterCurrent());
      insertAt(rest, views.feed.pages.length);
      notify(same.length ? `次から${CAT[cat].name}が${same.length}枚続くよ👀 そのままスワイプしてね⬇️` : `${CAT[cat].name}は、もう全部届いているよ！`);
    } catch { notify('📡 取れなかったよ。電波のいいところで試してね'); }
    label(false);
  });
}

// ---- 画面の切り替え ---------------------------------------------------
const savedCards = () => [...saved.values()].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 200).map((s) => s.card);
function switchView(v) {
  if (v === view) { toTop(); return; }
  view = v; cur = views[v];
  $('tab-feed').setAttribute('aria-selected', v === 'feed');
  $('tab-news').setAttribute('aria-selected', v === 'news');
  $('tab-saved').setAttribute('aria-selected', v === 'saved');
  if (v === 'saved') {
    cur.cards = savedCards();
    rebuild(0);
  } else rebuild(Math.max(0, cur.at));
  if (v === 'news') loadNews();
}

// ---- 横スワイプでタブを切り替える -------------------------------------
const TABS = ['feed', 'news', 'saved'];
let slid = false; // 横スワイプで切り替えた直後は、出てくる演出を重ねない
/** となりのタブで今見るはずのページを、1枚だけ先に作る */
function neighbor(v) {
  const t = views[v];
  if (v === 'saved') { t.cards = savedCards(); t.pages = t.cards.length ? pagesOf(t.cards[0]) : []; t.at = 0; }
  const pg = t.pages[Math.max(0, t.at)];
  let s;
  if (pg) { s = section(pg); fill(pg); scenes.peek(s, baseId(pg.card), feedEl.clientWidth, feedEl.clientHeight); }
  else if (v === 'news' && !t.cards.length) s = stateSection('⏳', 'ニュースを準備中だよ', 'ちょっとだけ待っててね');
  else { const keep = [view, cur]; view = v; cur = t; s = tailSection(); [view, cur] = keep; }
  s.classList.add('quiet');
  const box = Object.assign(document.createElement('div'), { className: 'feed peek' });
  box.setAttribute('aria-hidden', 'true');
  box.append(s);
  return box;
}
function setupSlide() {
  const root = document.documentElement;
  let d = null, busy = false;
  const move = (x) => root.style.setProperty('--slide', `${x}px`);
  const place = (dir) => {
    if (d.dir === dir) return;
    d.dir = dir; d.box?.remove(); d.box = null;
    d.to = TABS[TABS.indexOf(view) + dir];
    if (d.to) { d.box = neighbor(d.to); d.box.style.left = `${dir * 100}%`; d.box.style.right = `${-dir * 100}%`; feedEl.after(d.box); }
  };
  function settle(done) {
    const { box, to, dir } = d;
    d = null; busy = true;
    root.classList.add('settle');
    move(done ? -dir * feedEl.clientWidth : 0);
    setTimeout(() => {
      root.classList.remove('settle');
      if (done) { slid = true; try { switchView(to); } finally { slid = false; } }
      move(0); box?.remove(); root.classList.remove('sliding');
      busy = false;
    }, 240);
  }
  feedEl.addEventListener('pointerdown', (e) => { if (!busy && !d && e.isPrimary && e.button === 0) d = { id: e.pointerId, x: e.clientX, y: e.clientY, at: feedEl.scrollTop, trail: [] }; });
  feedEl.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.on) {
      if (Math.hypot(dx, dy) < 12) return;
      // ななめや縦の動き、カードが縦に動いている間は、縦スワイプにまかせる
      if (Math.abs(dx) < Math.abs(dy) * 1.3 || Math.abs(feedEl.scrollTop - d.at) > 4) { d = null; return; }
      d.on = true; root.classList.add('sliding');
      try { feedEl.setPointerCapture(d.id); } catch { /* 指がもう離れている */ }
    }
    d.trail = [...d.trail.filter((p) => e.timeStamp - p.t < 100), { t: e.timeStamp, x: dx }];
    place(dx < 0 ? 1 : -1);
    d.dx = dx;
    move(d.to ? dx : dx * 0.2); // 行き止まりは、少しだけ動いて戻る
  });
  feedEl.addEventListener('pointerup', (e) => {
    if (!d || e.pointerId !== d.id) return;
    if (!d.on) { d = null; return; }
    const a = d.trail[0], speed = a && e.timeStamp > a.t ? (d.dx - a.x) / (e.timeStamp - a.t) : 0;
    const flick = Math.abs(speed) > 0.35 && Math.sign(speed) === Math.sign(d.dx) && Math.abs(d.dx) > 24;
    const back = Math.abs(speed) > 0.35 && Math.sign(speed) !== Math.sign(d.dx);
    settle(!!d.to && !back && (flick || Math.abs(d.dx) > feedEl.clientWidth * 0.35));
  });
  feedEl.addEventListener('pointercancel', () => { if (d?.on) settle(false); d = null; });
}

// ---- 取り込みとバックアップ -------------------------------------------
let pasteCat = 'labor';
function setupSheet() {
  const sheet = $('sheet');
  $('btn-import').onclick = () => { $('paste-error').textContent = ''; sheet.showModal(); };
  for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  const cats = [...document.querySelectorAll('.cats button')];
  cats.forEach((b) => (b.onclick = () => { pasteCat = b.dataset.cat; cats.forEach((x) => x.setAttribute('aria-checked', x === b)); }));
  $('btn-paste').onclick = async () => {
    try {
      const list = await src.addPasted(parsePaste($('paste').value, pasteCat, src.today(), Date.now()));
      if (!list.length) throw new Error('カードにできる文章が見つからなかったよ🙏');
      $('paste').value = ''; sheet.close();
      if (view !== 'feed') switchView('feed');
      insertAt(list, 0); drawTail(); cur.startAt = 0; go(0);
      notify(`📥 ${list.length}枚のカードにしたよ！`);
    } catch (e) { $('paste-error').textContent = e.message; }
  };
  const drawLink = async () => {
    const on = !!(await headlines.linked());
    $('link-note').textContent = on ? '✅ つながっているよ。ニュースタブを開くと、最新の見出しが届くよ。' : '自分専用のGASのURLと合言葉を、まとめて貼り付けてね。このスマホの中だけにしまうよ。';
    $('link').hidden = $('btn-link').hidden = on; $('btn-unlink').hidden = !on;
  };
  $('btn-link').onclick = async () => {
    const b = $('btn-link');
    b.disabled = true; b.textContent = 'つないでいるよ…'; $('link-error').textContent = '';
    try {
      const n = await headlines.connect($('link').value);
      $('link').value = ''; await drawLink(); sheet.close();
      newsAt = 0;
      if (view !== 'news') switchView('news'); else loadNews(true);
      notify(`🎉 つながったよ！見出しが${n}本届いたよ`);
    } catch (e) { $('link-error').textContent = e.message; }
    b.disabled = false; b.textContent = 'つなぐ';
  };
  $('btn-unlink').onclick = async () => { await headlines.disconnect(); await drawLink(); };
  drawLink();
  $('btn-export').onclick = async () => {
    const data = { app: 'arumanabi', version: 1, exportedAt: new Date().toISOString(), saved: [...saved.values()], read, stats, friends: lucky.met() };
    const name = `arumanabi-${src.today()}.json`;
    const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  $('btn-restore').onclick = () => $('file').click();
  $('file').onchange = async (e) => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      if (d.app !== 'arumanabi' || !Array.isArray(d.saved)) throw 0;
      const str = (x) => (typeof x === 'string' ? x : '');
      const items = d.saved.filter((s) => s?.id && CAT[s.card?.category] && s.card.title && /^\d{4}-\d\d-\d\d$/.test(s.card.date))
        .map((s) => ({ ...s, card: { ...s.card, title: str(s.card.title), summary: str(s.card.summary), detail: str(s.card.detail) } }));
      // いまの保存は消さずに合わせる
      const add = items.filter((s) => !saved.has(s.id));
      await db.put('saved', add);
      add.forEach((s) => saved.set(s.id, s));
      read = { ...(d.read || {}), ...read };
      for (const [k, n] of Object.entries(d.stats?.days || {})) if (Number.isFinite(n)) stats.days[k] = Math.max(stats.days[k] || 0, n);
      await db.set('read', read); await db.set('stats', stats); await lucky.merge(d.friends);
      sheet.close(); drawSave();
      if (view === 'saved') { view = ''; switchView('saved'); }
      notify(`💾 ${add.length}枚の保存を読み込んだよ！`);
    } catch { sheet.close(); notify('⚠️ このファイルは読み込めなかったよ'); }
    e.target.value = '';
  };
}

// ---- 操作 -------------------------------------------------------------
/** iPhoneのホーム画面から開くと、画面の下に使われないすき間が残ることがある。背景をそこまで伸ばす */
function fillGap() {
  const gap = navigator.standalone && innerHeight > innerWidth ? screen.height - document.documentElement.clientHeight : 0;
  document.documentElement.style.setProperty('--gap', `${gap > 0 && gap < 80 ? gap : 0}px`);
}
function setupInput() {
  fillGap(); addEventListener('resize', fillGap);
  setupSlide();
  let ticking = false;
  feedEl.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { ticking = false; setCurrent(Math.round(feedEl.scrollTop / feedEl.clientHeight)); });
  }, { passive: true });

  let down = null, last = null;
  feedEl.addEventListener('pointerdown', (e) => { down = e.isPrimary ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null; });
  feedEl.addEventListener('pointercancel', () => { down = last = null; });
  feedEl.addEventListener('pointerup', (e) => {
    const d = down; down = null;
    // 14pxより動いた、または350msより長い指はスワイプや長押しとみなす
    if (!d || e.target.closest('button') || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 14 || e.timeStamp - d.t > 350) { last = null; return; }
    if (last && e.timeStamp - last.t < 320 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 40) { last = null; toggleSave(true); }
    else last = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  });

  $('btn-save').onclick = () => toggleSave(false);
  $('btn-more').onclick = more;
  $('btn-refresh').onclick = refresh;
  $('tab-feed').onclick = () => switchView('feed');
  $('tab-news').onclick = () => switchView('news');
  $('tab-saved').onclick = () => switchView('saved');
  $('next').onclick = () => feedEl.scrollTo({ top: (cur.at + 1) * feedEl.clientHeight, behavior: 'smooth' });
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]') || !/^Arrow/.test(e.key)) return;
    e.preventDefault();
    const side = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (side) { const v = TABS[TABS.indexOf(view) + side]; if (v) switchView(v); return; }
    feedEl.scrollTo({ top: (cur.at + (e.key === 'ArrowDown' ? 1 : -1)) * feedEl.clientHeight, behavior: 'smooth' });
  });

  let size = `${feedEl.clientWidth}x${feedEl.clientHeight}`, rt;
  new ResizeObserver(() => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      const now = `${feedEl.clientWidth}x${feedEl.clientHeight}`;
      if (now === size || !feedEl.clientHeight) return;
      size = now;
      const pg = cur.pages[cur.at];
      cache.clear();
      for (const v of Object.values(views)) if (v !== cur) v.pages = v.cards.flatMap(pagesOf);
      cur.pages = cur.cards.flatMap(pagesOf);
      rebuild(pg ? Math.max(0, cur.pages.findIndex((p) => p.card === pg.card && p.n === Math.min(pg.n, p.N - 1))) : cur.pages.length);
    }, 150);
  }).observe(feedEl);

  document.addEventListener('visibilitychange', () => { if (!document.hidden) { wake(); checkUpdate(); } });
}

// ---- アプリの更新 -----------------------------------------------------
// ホーム画面のアプリは、閉じたつもりでも裏で生きていて、古い画面のまま戻ってくる。
// 戻ってきたときに中身が新しくなっていたら、自動で読み込み直す（読んでいた場所は残る）。
const CODE = ['./', 'css/app.css', 'js/app.js', 'js/scenes.js', 'js/lucky.js', 'js/paginate.js', 'js/source.js', 'js/headlines.js'];
const code = async () => (await Promise.all(CODE.map(async (f) => { const r = await fetch(f, { cache: 'no-cache' }); if (!r.ok) throw 0; return r.text(); }))).join('\n');
let running = null, checkedAt = 0;
async function checkUpdate() {
  if (Date.now() - checkedAt < 5 * 60e3) return;
  const before = checkedAt; checkedAt = Date.now();
  try {
    const now = await code();
    if (running === null) running = now;
    else if (now !== running && view === 'feed' && !document.querySelector('dialog[open]')) location.reload();
    else if (now !== running) checkedAt = before;
  } catch { checkedAt = before; }
}

/** 開き直したとき、今日の原稿がまだなら静かに取りに行く */
async function wake() {
  if (view === 'news') loadNews();
  if (gotToday && dealtDay === src.today()) return;
  if (updatedAt && Date.now() - updatedAt < 30 * 60e3 && dealtDay === src.today()) return;
  queue(async () => {
    const newDay = dealtDay !== src.today();
    const r = await stock(newDay ? DAILY : {});
    dealtDay = src.today(); await db.set('dealtDay', dealtDay);
    const n = insertAt(src.order(r.fresh), afterCurrent());
    if (n && view === 'feed') notify(`新しいカードが${n}枚届いたよ！次から続くよ⬇️`);
  }).catch(() => {});
}

// ---- 起動 -------------------------------------------------------------
let dealtDay = null;
async function boot() {
  feedEl.append(stateSection('👟', 'カードを準備中だよ', 'あと少しで始まるよ✨'));
  for (const id of ['rail', 'next', 'source']) $(id).hidden = true;
  setupInput(); setupSheet();
  await Promise.all([lucky.setup(), scenes.setup()]);
  // 英字の幅が変わるとページ分割がずれるので、フォントを待ってから測る（遅いときは待ち切る）
  const fonts = Promise.all(['500 19px', '700 20px', '800 30px'].map((f) => document.fonts.load(`${f} "M PLUS Rounded 1c"`, 'Aaあア亜。')));
  await Promise.race([fonts.catch(() => {}), new Promise((ok) => setTimeout(ok, 2500))]);

  for (const s of await db.all('saved')) saved.set(s.id, s);
  read = (await db.get('read')) || {};
  // 見出しは3日で入れ替わるので、古い見出しの読んだ記録は残さない
  const old = src.addDays(src.today(), -14);
  for (const id in read) if (id.startsWith('fl:') && read[id] < old) delete read[id];
  stats = (await db.get('stats')) || stats;
  updatedAt = await db.get('updatedAt');
  dealtDay = await db.get('dealtDay');
  await src.init([...saved.values()].map((s) => s.card));

  const t = src.today();
  let offline = false;
  if (dealtDay !== t) {
    busy(true);
    const r = await stock(DAILY).catch(() => ({ offline: true, fresh: [] }));
    offline = r.offline;
    if (r.fresh.length) { dealtDay = t; await db.set('dealtDay', t); }
    busy(false);
  }
  // 昨日までに読んだカードは出さない。今日読んだ分は、続きから戻れるように残す
  const list = src.order(src.allCards().filter((c) => !read[c.id] || read[c.id] === t)).slice(0, MAX_FIRST);
  views.feed.cards = list;
  const pos = await db.get('pos');
  views.feed.pages = list.flatMap(pagesOf);
  let at = pos?.date === t ? views.feed.pages.findIndex((p) => p.card.id === pos.id && p.n === pos.n) : 0;
  cur.startAt = Math.max(0, at);
  rebuild(cur.startAt);
  if (!list.length && offline) {
    tailEl.replaceWith(tailEl = stateSection('📡', 'カードを読み込めなかったよ', '電波のいいところで、もう一度開いてね', [['再読み込み', () => location.reload()]]));
  }
  drawSave(); showUpdated();
  const s = streak() || (stats.days[src.addDays(t, -1)] ? 1 : 0);
  if (offline && list.length) notify('📡 オフラインだよ。手元のカードで続けられるよ');
  else if (cur.startAt > 0) notify('👟 前回の続きから始めるね');
  else if (s >= 2) notify(`🔥 ${s}日続いてるよ！その調子`);

  setTimeout(checkUpdate, 4000);
  src.trim(new Set(saved.keys())).catch(() => {});
  navigator.storage?.persist?.();
  if (dealtDay === t && !offline) wakeSoon();
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (ios && !navigator.standalone && !(await db.get('installSeen'))) { await db.set('installSeen', true); $('install').showModal(); }
}
const wakeSoon = () => setTimeout(wake, 1500);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
boot().catch((e) => {
  console.error(e);
  feedEl.replaceChildren(stateSection('😢', '読み込みに失敗しちゃった', 'もう一度試してみてね', [['再読み込み', () => location.reload()]]));
});
// 自動テスト用の覗き窓（画面の表示には使わない）
window.__app = { views, saved, get at() { return cur.at; }, go, get tail() { return cur.tail; } };
