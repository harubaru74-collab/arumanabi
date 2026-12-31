// 画面の自動テスト。原稿は test/fixtures（MD_DIR で差し替え可）を使い、GitHubには触らない。
// 使い方: node test/e2e.cjs [機種名の一部 | 操作]   引数なしなら全部
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..'), MD = process.env.MD_DIR || path.join(__dirname, 'fixtures'), SHOT = process.env.SHOT_DIR;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'text/plain' }); r.end(b); });
});
let failed = 0;
const report = (c, m, extra = '') => { if (!c) failed++; console.log(`${c ? '✅' : '❌'} ${m} ${c ? '' : extra}`); };
// 1文が1画面より長い原稿だけは「、」で終わってよい（800px以上の画面では1%まで）
const PHONES = [['iPhone SE', 375, 667, 20, 0], ['iPhone 13 mini', 375, 812, 50, 34], ['iPhone 16', 393, 852, 59, 34], ['iPhone 16 Pro Max', 440, 956, 62, 34], ['小さい表示(SE+Safari)', 320, 568, 0, 0]];

const LINK = { url: 'https://script.google.com/macros/s/TEST/exec', key: '0f'.repeat(16) };
// 見出しの見本を、GASが渡すRSSの形にする。本物の見出し（HEADLINES）で試すときは、固定した時刻に合わせて日時をずらす
const feeds = () => {
  const items = JSON.parse(fs.readFileSync(process.env.HEADLINES || path.join(__dirname, 'fixtures/headlines.json'))).items, out = {};
  const gap = process.env.HEADLINES ? Math.max(...items.map((h) => Date.parse(h.at))) - Date.parse('2026-12-30T01:00:00Z') : 0;
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  for (const h of items) out[h.genre] = (out[h.genre] || '') + `<item><title>${esc(`${h.title} - ${h.source}`)}</title><link>${esc(h.url)}</link><pubDate>${new Date(Date.parse(h.at) - gap).toUTCString()}</pubDate><description>${esc('<ol>' + h.more.map((m) => `<li><a>${esc(m.title)}</a>&nbsp;<font color="#6f6f6f">${esc(m.source)}</font></li>`).join('') + '</ol>')}</description><source url="x">${esc(h.source)}</source></item>`;
  return out;
};

(async () => {
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const open = async (w, h, sat, sab, opt = {}) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: SHOT ? 2 : 1, timezoneId: 'Asia/Tokyo', serviceWorkers: opt.sw ? 'allow' : 'block' });
    await ctx.clock.setFixedTime(new Date('2026-12-30T10:00:00+09:00')).catch(() => {});
    const net = { mode: 'ok' };
    await ctx.route('https://raw.githubusercontent.com/**', (r) => {
      if (net.mode === 'down') return r.abort();
      const [, , repo, , , f] = new URL(r.request().url()).pathname.split('/');
      const p = path.join(MD, `${repo}-${f}`);
      const headers = { 'access-control-allow-origin': '*' };
      return fs.existsSync(p) ? r.fulfill({ body: fs.readFileSync(p), headers }) : r.fulfill({ status: 404, body: '', headers });
    });
    await ctx.route('https://script.google.com/**', (r) => (net.mode === 'down' ? r.abort() : r.fulfill({ body: JSON.stringify(new URL(r.request().url()).searchParams.get('key') === LINK.key ? { feeds: feeds() } : { error: 'key' }), contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } })));
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('console', (m) => m.text().includes('強制分割') && page.errors.push(m.text()));
    await page.addInitScript(([a, b]) => { const s = new CSSStyleSheet(); s.replaceSync(`:root{--sat:${a}px!important;--sab:${b}px!important}`); document.adoptedStyleSheets = [s]; }, [sat, sab]);
    await page.goto(url);
    await page.waitForFunction(() => window.__app?.views.feed.pages.length > 0);
    if (!opt.unset) await page.evaluate(async (l) => (await import('./js/store.js')).set('newsLink', l), LINK);
    return { ctx, page, net };
  };
  const drain = async (page) => { // 在庫をためて、いろいろな長さのカードを検査に乗せる
    for (let i = 0; i < 7; i++) {
      const n = await page.evaluate(() => { const n = document.querySelectorAll('#feed .page:not(.state)').length; __app.go(n - 1); return n; });
      await page.waitForFunction((n) => document.querySelectorAll('#feed .page:not(.state)').length > n || __app.tail !== 'loading', n, { timeout: 30000 });
    }
  };

  const only = process.argv[2];
  await Promise.all(PHONES.filter((p) => !only || p[0].includes(only)).map(async ([name, w, h, sat, sab]) => {
    const out = []; const ok = (...a) => out.push(a);
    const { ctx, page } = await open(w, h, sat, sab);
    for (const tab of ['feed', 'news']) {
    if (tab === 'news') { await page.click('#tab-news'); await page.waitForFunction(() => __app.views.news.pages.length > 0); }
    await drain(page);
    const r = await page.evaluate((tab) => {
      const bad = [], N = __app.views[tab].pages.length, box = (e) => e.getBoundingClientRect();
      const comma = [], small = [], orphan = [], lost = [];
      const texts = new Map();
      for (let i = 0; i < N; i++) {
        __app.go(i);
        const pg = __app.views[tab].pages[i], flow = pg.el.querySelector('.flow');
        const f = box(flow), top = document.querySelector('.info').getBoundingClientRect().bottom;
        const lim = Math.min(box(document.getElementById('next')).top, box(document.getElementById('source')).top);
        const rail = box(document.getElementById('rail'));
        const id = `${pg.card.title.slice(0, 18)} ${pg.n + 1}/${pg.N}`;
        const last = flow.lastElementChild.lastElementChild || flow.lastElementChild;
        if (box(last).bottom > lim) bad.push(`ピルに重なる ${id}`);
        if (f.top < top - 1) bad.push(`上に重なる ${id}`);
        for (const e of flow.querySelectorAll('h1,.sum,.again,.body p,.body h2,.chips>*')) {
          const b = box(e);
          if (b.right > rail.left && b.bottom > rail.top && b.top < rail.bottom) bad.push(`ボタンに重なる ${id}`);
          if (b.right > innerWidth + 1) bad.push(`右にはみ出す ${id}`);
          if (parseFloat(getComputedStyle(e).fontSize) < 18.5 && e.matches('.body p')) small.push(id);
        }
        const ag = flow.querySelector('.again'); if (ag && (ag.scrollHeight > ag.clientHeight + 1 || ag.textContent !== pg.card.title)) bad.push(`見出しが切れる ${id}`);
        const ps = pg.page.items, end = ps.at(-1);
        if (end?.h) orphan.push(id);
        if (end?.p?.endsWith('、')) comma.push(id);
        const t = texts.get(pg.card) ?? (pg.page.noBox ? '' : pg.card.summary);
        texts.set(pg.card, t + ps.map((x) => x.h || x.p).join(''));
      }
      const flat = (s) => s.replace(/^## /gm, '').replace(/[\s↪：]/g, '');
      for (const [c, t] of texts) if (flat(t) !== flat(c.summary + '\n' + c.detail)) { const a = flat(t), b = flat(c.summary + '\n' + c.detail); let k = 0; while (a[k] === b[k]) k++; lost.push(`${c.id} 画面「${a.slice(k - 5, k + 15)}」元「${b.slice(k - 5, k + 15)}」`); }
      const row = document.querySelector('.top .row');
      if (box(row.querySelector('.tabs')).right > box(row.querySelector('.acts')).left || box(row.querySelector('.acts')).right > innerWidth) bad.push('上のボタンがはみ出す');
      return { N, cards: texts.size, bad, small, orphan, comma, lost };
    }, tab);
    ok(r.N > 0, `【${tab}】${r.cards}枚のカード、${r.N}画面`);
    ok(!r.bad.length, '重なりとはみ出しなし', r.bad.length + '件 ' + r.bad.slice(0, 6).join(' / '));
    ok(!r.small.length, '本文は18.5px以上'); ok(!r.orphan.length, '小見出しがページ末に取り残されない', r.orphan.slice(0, 3));
    ok(!r.lost.length, '全文が欠けずに読める', r.lost.length + '件 ' + r.lost.slice(0, 3));
    ok(h < 800 || r.comma.length <= r.N * 0.01, `「、」で終わるページ ${r.comma.length}件${h < 800 ? '（1文が画面より長いときだけ許す）' : ''}`, r.comma.slice(0, 3));
    ok(!page.errors.length, 'エラーなし', page.errors.slice(0, 3));
    if (SHOT && w === 393) {
      await page.evaluate(() => 0);
      const seen = {};
      const idx = await page.evaluate((tab) => __app.views[tab].pages.map((p) => [p.card.genre || p.card.category, p.n]), tab);
      for (const [i, [c, n]] of idx.entries()) { const k = `${c}-${n}`; if (n < 2 && !seen[k]) { seen[k] = 1; await page.evaluate((i) => __app.go(i), i); await page.waitForTimeout(120); await page.screenshot({ path: `${SHOT}/${k}.png` }); } }
    }
    }
    await ctx.close();
    console.log(`\n■ ${name} ${w}x${h}`); out.forEach((a) => report(...a));
  }));

  if (only && only !== '操作') return finish();
  console.log('\n■ 操作');
  const ok = report;
  const { ctx, page, net } = await open(393, 852, 59, 34, { sw: true });
  const text = (s) => page.textContent(s);
  const cards = () => page.evaluate(() => __app.views.feed.cards.map((c) => c.id));
  const dbl = async () => { await page.touchscreen.tap(150, 400); await page.touchscreen.tap(152, 402); };
  await dbl(); await page.waitForTimeout(200);
  ok((await text('#btn-save .lb')) === '保存済み', 'ダブルタップで保存');
  ok(/保存済み 1/.test(await text('#tab-saved')), '保存件数がタブに出る');
  await dbl(); await page.waitForTimeout(200);
  ok((await text('#btn-save .lb')) === '保存済み', 'もう一度ダブルタップしても外れない');
  ok((await page.locator('#hearts span').count()) === 4, 'ハートが出る');
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(1300);
  ok((await page.evaluate(() => __app.at)) === 1 && /^2\//.test(await text('#count')), '1ページずつ進み、枚数が変わる', await text('#count'));
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(1300);
  ok(/🔥3/.test(await text('#count')), '3枚目からコンボが出る', await text('#count'));

  const jump = (cat) => page.evaluate((cat) => { const i = __app.views.feed.pages.findIndex((p) => p.card.category === cat && p.n === 0); __app.go(i); return i; }, cat);
  for (const cat of ['english', 'labor']) {
    const i = await jump(cat); await page.click('#btn-more');
    await page.waitForFunction(() => !document.getElementById('btn-more').disabled, null, { timeout: 30000 });
    const r = await page.evaluate((i) => { const v = __app.views.feed, c = v.pages[i].card, k = v.cards.indexOf(c); return { at: __app.at, next: v.cards.slice(k + 1, k + 5).map((c) => c.category) }; }, i);
    ok(r.at === i && (process.env.MD_DIR || cat === 'english' ? r.next[0] === cat : true), `もっと（${cat}）：今の画面はそのまま、直後に同じカテゴリ`, JSON.stringify(r));
  }
  const keep = await page.evaluate(() => __app.at), nb = (await cards()).length;
  await page.click('#tab-news'); await page.waitForFunction(() => __app.views.news.pages.length > 0);
  const nw = await page.evaluate(() => ({ cats: [...new Set(__app.views.news.cards.map((c) => c.category))].sort().join(), n: __app.views.news.cards.length, feed: __app.views.feed.cards.some((c) => c.category === 'flash') }));
  ok(nw.cats === 'flash,news' && !nw.feed, 'ニュースタブは一般ニュースだけ。見出しはフィードに混ざらない', JSON.stringify(nw));
  ok(!(await page.isVisible('#btn-more')), 'ニュースタブでは「もっと」を隠す');
  await page.evaluate(() => __app.go(0)); await page.waitForTimeout(1100);
  const top = await page.evaluate(() => __app.views.news.cards[0].id);
  await page.evaluate(() => __app.go(__app.views.news.pages.length - 1)); await page.waitForTimeout(800);
  ok((await page.evaluate(() => __app.tail)) !== 'fail', '末尾に着いても止まらない');
  await page.click('#tab-feed');
  ok((await page.evaluate(() => __app.at)) === keep && (await cards()).length >= nb, 'フィードに戻ると、もとの場所のまま');
  const before = await cards();
  await page.evaluate(() => __app.go(4)); await page.waitForTimeout(1200);
  const posBefore = await page.evaluate(() => __app.views.feed.pages[4].card.id);
  await page.reload(); await page.waitForFunction(() => window.__app?.at > 0, null, { timeout: 8000 }).catch(() => {});
  ok((await page.evaluate(() => __app.views.feed.pages[__app.at]?.card.id)) === posBefore, '開き直すと前回の続きから');
  ok(new Set(before).size === before.length, 'IDの重複なし');
  await page.click('#tab-news'); await page.waitForFunction(() => __app.views.news.pages.length > 0);
  ok(!(await page.evaluate((id) => __app.views.news.cards.some((c) => c.id === id), top)), '見たニュースは、開き直すと出てこない');

  // 横スワイプ
  await page.click('#tab-feed');
  const cdp = await ctx.newCDPSession(page), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const swipe = async (x1, y1, x2, y2, hold, shot) => {
    await touch('touchStart', x1, y1);
    for (let i = 1; i <= 8; i++) { await touch('touchMove', x1 + (x2 - x1) * i / 8, y1 + (y2 - y1) * i / 8); await page.waitForTimeout(12); }
    if (hold) await page.waitForTimeout(hold);
    if (shot && SHOT) await page.screenshot({ path: `${SHOT}/${shot}.png` });
    if (hold) await touch('touchMove', x2 + 1, y2);
    await touch('touchEnd'); await page.waitForTimeout(700);
  };
  const tab = () => page.evaluate(() => ({ tab: document.querySelector('[role=tab][aria-selected=true]').id.slice(4), at: __app.at, peek: document.querySelectorAll('.peek').length, slide: getComputedStyle(document.getElementById('feed')).translate, scenes: document.querySelectorAll('.scene').length }));
  const clean = (t) => t.peek === 0 && /^(none|0px)/.test(t.slide) && t.scenes <= 1;
  const s0 = await tab();
  await swipe(320, 400, 60, 410, 0); const s1 = await tab();
  ok(s1.tab === 'news' && clean(s1), '左へスワイプすると、ニュースへ', JSON.stringify(s1));
  await swipe(60, 400, 320, 410, 0); const s2 = await tab();
  ok(s2.tab === 'feed' && s2.at === s0.at && clean(s2), '右へスワイプすると、フィードのもとの場所へ', JSON.stringify([s0, s2]));
  await swipe(300, 400, 240, 402, 200, 'slide'); const s3 = await tab();
  ok(s3.tab === 'feed' && clean(s3), '少しだけ動かして止めると、もとに戻る', JSON.stringify(s3));
  await swipe(60, 400, 300, 400, 0); ok((await tab()).tab === 'feed' && clean(await tab()), '左はしでは、行き止まり');
  await swipe(200, 720, 170, 120, 0); await page.waitForTimeout(500); const s4 = await tab();
  ok(s4.tab === 'feed' && s4.at === s0.at + 1, '縦スワイプは、今までどおり', JSON.stringify([s0, s4]));

  await page.click('#tab-saved'); await page.waitForTimeout(200);
  ok((await page.evaluate(() => __app.views.saved.cards.length)) === 1 && !(await page.isVisible('#btn-more')), '保存済みビューに集まり、「もっと」は隠れる');
  await page.click('#btn-import'); await page.fill('#paste', '短い'); await page.click('#btn-paste');
  ok(/50文字以上/.test(await text('#paste-error')), '50文字未満はエラー');
  await page.fill('#paste', 'テスト用のお知らせ\n来月から、事務所の受付時間が変わります。平日は9時から17時までです。土曜日はお休みになります。詳しくは窓口で確認してください。');
  await page.click('#btn-paste'); await page.waitForTimeout(300);
  ok((await page.evaluate(() => __app.views.feed.cards[0].title)) === 'テスト用のお知らせ' && (await page.evaluate(() => __app.at)) === 0, '貼り付けがカードになって先頭に入る');

  const dl = page.waitForEvent('download'); await page.click('#btn-import'); await page.click('#btn-export');
  const file = await (await dl).path(); const data = JSON.parse(fs.readFileSync(file));
  ok(data.saved.length === 1, 'バックアップを書き出せる');
  const bk = path.join(require('os').tmpdir(), `bk-${process.pid}.json`); data.saved.push({ id: 'x1', at: '2026-01-01', card: { id: 'x1', category: 'news', title: '<b>復元</b>', summary: 's', detail: 'd', date: '2026-01-01', sourceUrl: 'javascript:alert(1)', sourceName: 'x' } }); fs.writeFileSync(bk, JSON.stringify(data));
  await page.setInputFiles('#file', bk); await page.waitForTimeout(300);
  ok((await page.evaluate(() => __app.saved.size)) === 2, 'バックアップを読み込める');
  await page.click('#tab-saved'); await page.waitForTimeout(100); await page.evaluate(() => __app.go(__app.views.saved.pages.length - 1));
  ok((await page.getAttribute('#source', 'href')) === null, '危ないURLはリンクにしない');
  await page.click('#tab-feed');

  net.mode = 'down'; const cnt = (await cards()).length;
  await page.click('#btn-refresh'); await page.waitForFunction(() => !document.getElementById('btn-refresh').disabled);
  ok((await cards()).length >= cnt && /取れなかった/.test(await text('#notice')), '更新に失敗しても、カードは残って通知が出る', await text('#notice'));
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.reload(); await ctx.setOffline(true); await page.waitForTimeout(500); await page.reload().catch(() => {});
  await page.waitForFunction(() => window.__app?.views.feed.pages.length > 0, null, { timeout: 15000 }).catch(() => {});
  ok(await page.evaluate(() => window.__app?.views.feed.pages.length > 0 && __app.saved.size === 2), '圏外で開いても、フィードと保存済みが読める');
  ok(!page.errors.length, 'エラーなし', page.errors);
  await ctx.close();

  const nl = await open(375, 667, 20, 0, { unset: true });
  await nl.page.click('#tab-news'); await nl.page.waitForFunction(() => __app.views.news.pages.length > 0);
  ok(await nl.page.evaluate(() => __app.views.news.cards.every((c) => c.category === 'news')), 'つなぐ前のニュースタブは、解説カードだけ');
  const link = async (t) => { await nl.page.fill('#link', t); await nl.page.click('#btn-link'); await nl.page.waitForTimeout(700); return nl.page.textContent('#link-error'); };
  await nl.page.click('#btn-import');
  ok(/URLが見つから/.test(await link('こんにちは')) && /合言葉がちがう/.test(await link(`${LINK.url} ${'ab'.repeat(16)}`)), 'まちがった貼り付けには、理由を出す');
  if (SHOT) { await nl.page.locator('#btn-link').scrollIntoViewIfNeeded(); await nl.page.screenshot({ path: `${SHOT}/link.png` }); }
  await link(`合言葉：${LINK.key}\n${LINK.url}`);
  ok(!(await nl.page.isVisible('#sheet')) && await nl.page.evaluate(() => __app.views.news.cards.some((c) => c.category === 'flash')), 'つなぐと、見出しが届く');
  nl.net.mode = 'down'; await nl.page.reload(); await nl.page.waitForFunction(() => window.__app?.views.feed.pages.length > 0);
  await nl.page.click('#tab-news'); await nl.page.waitForFunction(() => __app.views.news.pages.length > 0);
  ok(await nl.page.evaluate(() => __app.views.news.cards.some((c) => c.category === 'flash')), '圏外でも、前に届いた見出しが読める');
  await nl.ctx.close();

  const fun = await open(393, 852, 59, 34);
  const sc = () => fun.page.evaluate(() => { const c = document.querySelectorAll('.scene'); return { n: c.length, now: !!c[0]?.closest('.now'), name: c[0]?.dataset.scene, card: __app.views.feed.pages[__app.at].card.id, id: c[0]?.width }; });
  const names = [], cardsSeen = [];
  for (let i = 0, last; cardsSeen.length < 10 && i < 60; i++) { await fun.page.evaluate((i) => __app.go(i), i); const s = await sc(); if (s.card !== last) { names.push(s.name); cardsSeen.push(s.card); last = s.card; } if (s.n !== 1 || !s.now) names.push('ずれ'); }
  ok(new Set(names).size === 10 && names.length === 10, '背景は今の画面に1つだけ。カードごとに変わり、10枚は重ならない', names);
  const pix = () => fun.page.evaluate(() => { const c = document.querySelector('.scene'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 41) h = (h * 31 + d[i]) | 0; return h; });
  const p1 = await pix(); await fun.page.waitForTimeout(400); ok(p1 !== await pix(), '背景が動いている');
  await fun.page.evaluate(async () => { const l = await import('./js/lucky.js'); for (let i = 0; i < 3; i++) l.turn(() => 0); });
  const wk = () => fun.page.evaluate(() => { const w = document.querySelector('.walker'); return w && { now: !!w.closest('.now'), behind: !!(w.compareDocumentPosition(w.parentNode.querySelector('.content')) & 4), n: document.querySelectorAll('.walker').length, x: w.getBoundingClientRect().left }; });
  const w1 = await wk(); await fun.page.waitForTimeout(2500); const w2 = await wk();
  ok(w1?.now && w1.behind && w2.x < w1.x && /🐾 1\/24/.test(await fun.page.textContent('#btn-zoo')), 'おさんぽ仲間は文字の後ろを歩き、数が増える', JSON.stringify([w1, w2]));
  if (SHOT) await fun.page.screenshot({ path: `${SHOT}/meet.png` });
  await fun.page.evaluate(() => __app.go(__app.at + 1)); const w3 = await wk();
  ok(w3?.now && w3.n === 1 && w3.x < w2.x + 5, 'めくっても、続きから歩く', JSON.stringify(w3));
  await fun.page.waitForTimeout(6800); ok(!(await wk()), '歩き終わると、いなくなる');
  await fun.page.click('#btn-zoo'); ok((await fun.page.locator('#zoo-list > div').count()) === 24 && (await fun.page.locator('#zoo-list .yet').count()) === 23, '図鑑が開く');
  if (SHOT) await fun.page.screenshot({ path: `${SHOT}/zoo.png` });
  await fun.page.click('#zoo .close'); await fun.page.click('#btn-import'); await fun.page.click('#btn-scene');
  ok((await sc()).n === 0, '動く背景をオフにできる');
  await fun.page.waitForFunction(async () => (await (await import('./js/store.js')).get('scenes')) === false);
  await fun.page.reload(); await fun.page.waitForFunction(() => window.__app?.views.feed.pages.length > 0);
  ok((await sc()).n === 0 && /🐾 1\//.test(await fun.page.textContent('#btn-zoo')), '開き直しても、設定と図鑑が残る', JSON.stringify([await sc(), await fun.page.textContent('#btn-zoo')]));
  // アプリの更新：裏から戻ったとき、中身が新しければ自動で読み込み直す
  const back = async (min) => { await fun.ctx.clock.setFixedTime(new Date(Date.parse('2026-12-30T10:00:00+09:00') + min * 60e3)); await fun.page.evaluate(() => { window.__same = true; document.dispatchEvent(new Event('visibilitychange')); }); await fun.page.waitForTimeout(1500); };
  await fun.page.waitForTimeout(4500); await back(6);
  ok(await fun.page.evaluate(() => window.__same === true), '変わっていなければ、読み込み直さない');
  await fun.ctx.route('**/js/lucky.js', (r) => r.fulfill({ body: fs.readFileSync(path.join(ROOT, 'js/lucky.js')) + '\n// new', contentType: 'text/javascript' }));
  await back(12); await fun.page.waitForFunction(() => window.__app?.views.feed.pages.length > 0);
  ok(await fun.page.evaluate(() => !window.__same), '新しくなっていたら、自動で読み込み直す');
  ok(!fun.page.errors.length, 'エラーなし', fun.page.errors);
  await fun.ctx.close();

  const fx = await open(393, 852, 59, 34);
  await fx.page.evaluate(async () => {
    const db = await import('./js/store.js');
    const old = { id: 'sr-036', baseId: 'sr-036', category: 'sharoshi', title: '直す前', summary: '直す前だよ', detail: '産前8週間', date: '2026-12-29' };
    await db.put('cards', old); await db.put('saved', { id: 'sr-036', at: '2026-12-29', card: old }); await db.set('dealtDay', '2026-12-29');
  });
  const again = async () => { await fx.page.reload(); await fx.page.waitForFunction(() => window.__app?.views.feed.pages.length > 0); return fx.page.evaluate(() => ({ first: __app.views.feed.cards[0], chip: !!document.querySelector('.chips')?.textContent && [...document.querySelectorAll('.chip')].some((e) => e.textContent.includes('訂正')), n: __app.views.feed.cards.filter((c) => c.fix).length, old: __app.views.feed.cards.filter((c) => c.title === '直す前').length, saved: __app.saved.get('sr-036').card.detail })); };
  let r = await again();
  ok(r.first.fix && r.chip && /ここを直したよ/.test(r.first.detail) && !r.old, '配ったあとに直したカードが「訂正」として先頭に届き、前の写しも直る', r);
  ok(/ここを直したよ/.test(r.saved), '保存済みのカードも直る');
  await fx.page.evaluate(async () => (await import('./js/store.js')).set('dealtDay', '2026-12-29'));
  r = await again();
  ok(r.n === 1, '同じ訂正は1回だけ届く', r.n);
  ok(!fx.page.errors.length, 'エラーなし', fx.page.errors);
  await fx.ctx.close(); return finish();

  async function finish() {
  await browser.close(); server.close();
  console.log(failed ? `\n${failed}件失敗` : '\nぜんぶ合格🎉'); process.exit(failed ? 1 : 0);
  }
})().catch((e) => { console.error(e); process.exit(1); });
