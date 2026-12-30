// 毎日のカード作り。GitHub Actionsから動かし、Geminiに書いてもらって、決まりに合うものだけを足す。
// 使い方: GEMINI_API_KEY=... node tools/make-cards.mjs [--dry]
import fs from 'node:fs';
import { problems, twin, PREFIX } from './card-rules.mjs';
import { law, lawUrl, mainText, pageText, contains, strayNumbers, arabic } from './page-text.mjs';

// 文章が上手なモデルから順に使う。1日の上限に届いたり、使えなかったりしたら次へ
const KEY = process.env.GEMINI_API_KEY, MODELS = [process.env.GEMINI_MODEL || 'gemini-3.5-flash', 'gemini-3.5-flash-lite'];
const DRY = process.argv.includes('--dry');
export const DAILY = { sharoshi: 10, english: 20, ai: 8, fitness: 1 };
const at = (f) => new URL(`../${f}`, import.meta.url);
const read = (f, or) => (fs.existsSync(at(f)) ? JSON.parse(fs.readFileSync(at(f))) : or);
const write = (f, v) => fs.writeFileSync(at(f), JSON.stringify(v, null, 1) + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
const dayNo = Math.floor(Date.parse(today) / 864e5);
const pickFrom = (list, i) => list[((i % list.length) + list.length) % list.length];

// ---- Gemini -----------------------------------------------------------
const str = { type: 'STRING' };
const listOf = (props) => ({ type: 'ARRAY', items: { type: 'OBJECT', properties: props, required: Object.keys(props) } });
const CARD = { title: str, summary: str, detail: str };
let calls = 0;
export async function ask(prompt, schema, temperature = 0.9) {
  for (let i = 0; ; i++) {
    calls++;
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODELS[0]}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY }, signal: AbortSignal.timeout(120000),
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature, responseMimeType: 'application/json', responseSchema: schema } }),
    }).catch((e) => ({ ok: false, status: 503, text: async () => e.message }));
    if (r.ok) {
      const t = (await r.json()).candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      try { return JSON.parse(t); } catch { if (i >= 1) throw new Error('Geminiの返事を読めなかった'); continue; }
    }
    const why = (await r.text()).slice(0, 2000);
    if (MODELS.length > 1 && ([400, 403, 404].includes(r.status) || (r.status === 429 && /PerDay/i.test(why)) || i >= 1)) {
      console.log(`  🔁 ${MODELS[0]} は使えない（${r.status}）ので、${MODELS[1]} にする`);
      MODELS.shift(); i = -1; continue;
    }
    if (i >= 3 || ![429, 500, 503].includes(r.status)) throw new Error(`Gemini ${r.status}: ${why.slice(0, 300)}`);
    await sleep([15, 40, 70][i] * 1000);
  }
}

// ---- お願い文 ---------------------------------------------------------
const TONE = `文体は、親しみやすく明るい標準語のタメ口（〜だよ、〜だね、〜しよう）。「です・ます」、方言、男っぽい口調（〜だぜ、〜だな）は使わない。絵文字は1枚に0〜1個。
読むのはウォーキング中。1文を短く、具体的に書く。**などの記号、URL、HTMLは使わない。改行は\\nで表す。`;
/** 人が確かめた最初のカードを、お手本として見せる */
const model = (pack, ids) => `【お手本。形、具体さ、口調をまねする（内容はまねしない）】\n${JSON.stringify(read(`data/${pack}.json`, []).filter((c) => ids.includes(c.id)).map(({ title, summary, detail, evidence }) => ({ title, summary, detail, evidence })))}`;
const known = (cards) => cards.slice(-400).map((c) => `・${c.title}`).join('\n');

const SCENES = ['カフェで注文', '職場での雑談', 'ホテルのトラブル', '友だちを誘う', '電話とメッセージ', '道案内', 'レストランの会計', '洋服の買い物', '体調を伝える', '空港の手続き', '会議で意見を言う', '感謝を伝える', '謝る・許す', '天気の話', '趣味の話', '予定の変更', '励ます・なぐさめる', '驚きと相づち', 'やんわり断る', 'お願いする', 'スーパーと市場', '料理と食べ物', '家での会話', '電車とバス', '運動とウォーキング', '勉強とやる気', 'お祝い', '恋愛と友情', '仕事の締め切り', 'オンライン会議', '自己紹介', '映画と音楽', 'ペットと動物', '旅行の計画', '観光地で', '薬局と病院', '美容院', '近所づきあい', '落とし物', 'お金と節約', '気持ちを表す', '賛成と反対', '説明を求める', '時間の言い方', 'ネイティブがよく使う短い一言', '句動詞（get, take, put など）', 'ことわざと言い回し', 'お店へのクレーム', '面接', '週末の話', 'SNSでよく見る表現', '褒める', '相談する', '計画がうまくいかないとき', '季節の行事'];
const AI_TOPICS = ['生成AIの基本の言葉', 'お願い文（プロンプト）の書き方', 'AIの間違いを見つけるコツ', '仕事のメールや文書での使い方', '勉強での使い方', '個人情報と秘密を守る使い方', '画像や音声のAI', 'AIが学ぶしくみ', '検索とAIの使い分け', '著作権とマナー', '表計算やデータ整理での使い方', '毎日の自動化の考え方', 'AIに役割や条件を伝えるコツ', '要約と比較のさせ方', 'AIエージェントの考え方', 'プログラミングを知らない人のAI活用', '暮らしと家事での使い方', '会話を重ねて良くするコツ', 'AIの得意と苦手', '会社でAIを使うときのルール作り', 'アイデア出しでの使い方', '文章の直し方', 'トークンや文脈などの用語', '偽の画像や情報の見分け方', '人が確認するべきこと', '語学での使い方', '音声入力の活用', '社労士や労務の仕事での使い方の注意'];
const FIT_TOPICS = ['歩く姿勢', '腕の振り方', '歩き始めの準備', '歩いた後の伸ばし方', '続けるための工夫', '水分と服装', '速さの変え方', '呼吸', '気分転換', '靴と足元', '座りっぱなしの休憩', '学びながら歩くコツ'];

const PROMPT = {
  english: (n, scene, cards) => `日本人の大人が学ぶ、英会話フレーズのカードを${n}枚作ってね。場面は「${scene}」。
- title: 日常で本当に使う自然な英語のフレーズ（半角英字と記号だけ、2〜10語）。話し言葉なので Let's、I'm、don't のように短縮形にする。教科書の直訳ではなく、知ると「へえ」となる言い回しを選び、同じ形ばかりにしない。
- summary: 「」に入れた日本語の意味と、いつ使うかを1文で。60字以内。
- detail: 必ずこの形。
## ミニ会話\\nA: 英文\\n（日本語訳）\\nB: 英文\\n（日本語訳）\\n\\n## コツ\\n使い方や似た表現との違いを1〜2文で
- ミニ会話には title のフレーズをそのまま入れない。同じ場面で使える、別の表現の会話にする。会話も半角英字だけ。
- コツには、直訳との違い、似た表現との使い分け、ていねいさ、入れ替えて使える単語のどれかを具体的に書く。「便利だよ」「定番だよ」「〜の時に使えるよ」だけのコツはだめ。
- 文法と意味を必ず見直して、不自然な英語は出さない。
${model('english', ['en-008', 'en-020'])}
${TONE}
【もうあるカード。同じフレーズや、ほとんど同じ意味のものは作らない】
${known(cards)}`,
  ai: (n, topic, cards) => `AIをこれから仕事や勉強に使いたい初心者のためのカードを${n}枚作ってね。テーマは「${topic}」。
- title: 30字以内。知りたくなる見出し。
- summary: 答えを1文で。60字以内。
- detail: 必ずこの形。200〜320字。
## かんたんに言うと\\n身近なたとえを入れた説明\\n\\n## 使ってみよう\\n今日すぐ試せる具体例
- 何年たっても変わらない基本だけを書く。会社名、製品名、モデル名、料金、日付、順位、統計、数字は書かない（算用数字も使わない）。
- 見出しだけで中身がわかるようにする（「地図を渡そう」のような、たとえだけの見出しはだめ）。使ってみようには、そのままAIに送れる「」入りのお願い文を必ず入れる。
- 確かでないことは書かない。個人情報や会社の秘密をAIに入れるような例は書かない。
${model('ai', ['ai-002', 'ai-008'])}
${TONE}
【もうあるカード。同じ内容は作らない】
${known(cards)}`,
  fitness: (n, topic, cards) => `ウォーキングパッドで歩く人のための、すぐ試せるコツのカードを${n}枚作ってね。テーマは「${topic}」。
- title: 25字以内。 summary: 1文、50字以内。 detail: 80〜180字。小見出しなし。
- 「治る」「やせる」などの医療的な断定、無理をすすめる内容、ベルトの上で転びやすい動き（後ろ歩き、目を閉じる、片足立ち、ジャンプ）は書かない。
${TONE}
【もうあるカード。同じ内容は作らない】
${known(cards)}`,
  sharoshi: (n, src) => `社会保険労務士の試験勉強用カードを、下の【本文】だけを根拠にして、最大${n}枚作ってね。
- 試験に出やすい要件、数字、期限、例外を選ぶ。手続きの郵送先やリンクの案内など、試験に関係ないことは選ばない。良い材料がなければ、少ない枚数や空の配列でよい。
- 【本文】に書かれていないことは、知っていても書かない。数字は【本文】にあるものだけを使い、計算や言い換えをしない。主語（誰が）、条件（どんなとき）、語尾（義務か、できるか）を変えない。
- 【本文】だけでは意味が決まらない部分（「前条の」「政令で定める」など）を、想像で補わない。
- title: 35字以内。覚えたい答えそのものが入った見出し（よい例「休憩は6時間超で45分、8時間超で1時間」／だめな例「休憩時間のルール」）。
- summary: 1文、60字以内。答えの要点を言い切る（「覚えよう」「確認しよう」はだめ）。
- 条文を写さず、かみ砕いて話す。ただし主語、条件、例外、期間は省かない。数字は算用数字にする。title か summary に制度の名前を必ず入れ（「労災保険の年金」「専門業務型裁量労働制」など。出典名も手がかりにする）、カードだけ読んで何の話かわかるようにする。
- detail: 必ずこの形。150〜350字。
## 覚えるポイント\\n・…\\n・…\\n\\n## ひっかけ注意\\n間違えやすいところを1〜2文で（これも【本文】で言えることだけ）
- evidence: カードの根拠になる【本文】の言葉を、一字も変えずに2〜4個書き写す（それぞれ8〜60字、途中で改行をまたがない）。
${model('sharoshi', ['sr-001', 'sr-010'])}
${TONE}
【出典】${src.name}
【本文】
${src.text}`,
};
const REVIEW = {
  sharoshi: (cards, src) => `あなたは厳しい社労士試験の校閲者。下の【本文】だけを正しいものとして、カードを1枚ずつ確かめて。主語、条件、数字、期限、例外、義務か任意か、のどれかが本文と少しでも違う、本文に書かれていない、誤解を招く、大事な条件が抜けている、カードだけ読むと何の話かわからない、試験勉強に役立たない（理念や広報だけの話など）、本文とカードの両方が、あなたの知っている法律の数字や用語と食い違う（公式ページにも「産後8週間」を「産前8週間」と書くような誤植がある）、のどれかなら ok を false にして。
【本文】
${src.text}
【カード】
${JSON.stringify(cards.map((c, i) => ({ i, title: c.title, summary: c.summary, detail: c.detail })))}`,
  english: (cards) => `あなたは英語のネイティブで、日本語も得意な校閲者。カードを1枚ずつ確かめて。英文が不自然、文法が間違い、訳や説明が間違い、AとBの会話がかみ合わない、コツが当たり前で中身がない、のどれかなら ok を false にして。ミニ会話に title のフレーズが入っていないのは、わざとそうしている決まりなので、それを理由に落とさない。
${JSON.stringify(cards.map((c, i) => ({ i, title: c.title, summary: c.summary, detail: c.detail })))}`,
  ai: (cards) => `あなたはAIにくわしい校閲者。カードを1枚ずつ確かめて。説明が間違い、言い切りすぎ、初心者に誤解を招く、危ない使い方をすすめている、たとえや日本語が不自然、誤字がある、一覧の前のほうのカードと言いたいことがほとんど同じ、のどれかなら ok を false にして。
${JSON.stringify(cards.map((c, i) => ({ i, title: c.title, summary: c.summary, detail: c.detail })))}`,
};

// 見出しの記号が抜けていたら補う。社労士は、漢数字を算用数字にそろえる
const HEAD = /^(?:#+ *)?(ミニ会話|コツ|かんたんに言うと|使ってみよう|覚えるポイント|ひっかけ注意) *$/gm;
const digits = (t) => t.replace(/(?!十分)[一二三四五六七八九十百千]+(?=(月|年|日|時間|分|人|割|回|週|歳|円|万|か月|箇月|カ月|級|種))/g, arabic);
const clean = (c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, typeof v === 'string' ? v.replace(/\\n/g, '\n').replace(/\r/g, '').trim() : v]));
/** 決まり → 重複 → 校閲 の順にふるいにかける */
export async function sift(pack, raw, have, src, askFn = ask) {
  const ok = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    let c = clean(r);
    c = { title: c.title, summary: c.summary, detail: typeof c.detail === 'string' ? c.detail.replace(HEAD, '## $1').replace(/\n+(?=## )/g, '\n\n') : '' };
    if (src) for (const k in c) c[k] = digits(c[k] || '');
    const why = [];
    if (src) {
      Object.assign(c, { sourceName: src.name, sourceUrl: src.url, evidence: (r.evidence || []).map((e) => String(e).trim()).filter((e) => e.length >= 6).slice(0, 4) });
      if (c.evidence.length < 2 || !c.evidence.every((e) => contains(src.full, e))) why.push('根拠が本文に無い');
      const n = strayNumbers(src.full, `${c.title}\n${c.summary}\n${c.detail}`);
      if (n.length) why.push(`本文に無い数字: ${n.join(' ')}`);
    }
    why.push(...problems(pack, c));
    const t = !why.length && twin(c, [...have, ...ok]);
    if (t) why.push(`「${t.title}」と似ている`);
    if (why.length) console.log(`  ✂️ ${pack} ${c.title}: ${why.join(' / ')}`); else ok.push(c);
  }
  if (!ok.length || !REVIEW[pack]) return ok;
  const v = await askFn(REVIEW[pack](ok, src), listOf({ i: { type: 'INTEGER' }, ok: { type: 'BOOLEAN' }, reason: str }), 0);
  return ok.filter((c, i) => {
    const r = v.find((x) => x.i === i);
    if (!r?.ok) console.log(`  🧐 ${pack} ${c.title}: ${r?.reason || '返事なし'}`);
    return r?.ok;
  });
}

// ---- 社労士のネタ元 ---------------------------------------------------
/** まだ使っていない公式ページと条文を、交互に。科目は日ごとに順番に回す */
export function* sources(used, list, day = dayNo) {
  const pages = list.pages.filter((p) => !used.has(p.url));
  for (let i = 0; i < 12; i++) {
    if (i % 2 === 0 && pages.length) {
      const p = pages.splice((day * 7 + i * 13) % pages.length, 1)[0];
      yield { ...p, key: p.url, load: () => ({ full: pageText(p.url), text: mainText(p.url) }) };
    } else {
      const l = pickFrom(list.laws, day + i * 4);
      yield { law: l, load() {
        const arts = [...law(l.id).values()].filter((a) => !used.has(lawUrl(l.id, a.num)) && a.text.length > 90 && a.text.length < 1800 && !/罰則|雑則|総則.*目的/.test(a.chapter) && !/責務|目的|趣旨|権限|委任|国庫|審議会|公表|指針|計画/.test(a.text.split('\n')[0]) && /[一二三四五六七八九十百]+(日|月|年|時間|分の|割|人|歳|箇月|週間)/.test(a.text) && !/^.*削除$/.test(a.text));
        if (!arts.length) return null;
        const a = arts[(day * 31 + i * 17) % arts.length];
        this.url = this.key = lawUrl(l.id, a.num);
        this.name = `${l.name} ${a.title}`;
        return { full: a.text, text: a.text };
      } };
    }
  }
}

async function make(pack, need, have, state) {
  const got = [];
  if (pack === 'sharoshi') {
    const used = new Set(state.used);
    let tries = 0;
    for (const s of sources(used, read('tools/sources.json'))) {
      if (got.length >= need || tries >= 5) break;
      let body;
      try { body = s.load(); } catch (e) { console.log(`  📡 開けない: ${s.name || s.law.name} ${e.message.slice(0, 80)}`); continue; }
      if (!body || body.text.length < 90) continue;
      tries++;
      const src = { name: s.name, url: s.url, ...body };
      try {
        const raw = await ask(PROMPT.sharoshi(3, src), listOf({ ...CARD, evidence: { type: 'ARRAY', items: str } }), 0.3);
        got.push(...await sift(pack, raw, [...have, ...got], src));
        state.used.push(s.key);
      } catch (e) {
        if (!got.length) throw e; // 途中まで作れていれば、その分は使う
        console.log(`  ⏸ ここまでにする: ${e.message}`); break;
      }
    }
  } else {
    const topics = { english: SCENES, ai: AI_TOPICS, fitness: FIT_TOPICS }[pack];
    // 1回の枚数をおさえて、毎日2つ以上のテーマから作る（同じ話ばかりにしない）
    const max = pack === 'ai' ? 4 : 10;
    for (let i = 0; i < (need > max ? 3 : 2) && got.length < need; i++) {
      const n = Math.min(max, need - got.length);
      const raw = await ask(PROMPT[pack](n + (n > 2 ? 2 : 1), pickFrom(topics, dayNo + i * 5), [...have, ...got]), listOf(CARD));
      got.push(...await sift(pack, raw, [...have, ...got]));
    }
  }
  return got.slice(0, need);
}

async function main() {
  if (!KEY) { console.log('GEMINI_API_KEY がまだ無いので、今日は作らないよ'); return; }
  const state = read('tools/progress.json', { days: {}, used: [] });
  const done = (state.days[today] ||= {});
  let failed = 0;
  for (const pack of Object.keys(DAILY)) {
    const need = DAILY[pack] - (done[pack] || 0);
    if (need <= 0) continue;
    const file = `data/${pack}.json`, have = read(file, []);
    try {
      const got = await make(pack, need, have, state);
      let no = Math.max(0, ...have.map((c) => +c.id.split('-')[1]));
      const added = got.map((c) => ({ id: `${PREFIX[pack]}-${String(++no).padStart(3, '0')}`, ...c }));
      if (!DRY && added.length) write(file, [...have, ...added]);
      done[pack] = (done[pack] || 0) + added.length;
      console.log(`✅ ${pack} ${added.length}枚: ${added.map((c) => c.title).join(' / ')}`);
      if (DRY) console.log(JSON.stringify(added, null, 1));
    } catch (e) { failed++; console.log(`❌ ${pack}: ${e.message}`); }
  }
  state.days = Object.fromEntries(Object.entries(state.days).sort().slice(-30));
  if (!DRY) write('tools/progress.json', state);
  console.log(`Geminiへのお願い ${calls}回`);
  // 1つも作れなかったときだけ失敗にして、気づけるようにする
  if (failed && !Object.values(done).some(Boolean)) process.exit(1);
}
if (process.argv[1]?.endsWith('make-cards.mjs')) await main();
