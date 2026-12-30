// GitHub原稿（Markdown）と貼り付け文を、カードに変換する。通信もDOMも使わない純粋な処理。
import { toCasual, TONE_VERSION } from './tone.js';

export const REPOS = {
  labor: { owner: 'harubaru74-collab', repo: 'roumu-news', dir: 'news' },
  news: { owner: 'harubaru74-collab', repo: 'daily-news-topics', dir: 'daily-topics' },
};
export const rawUrl = (k, date) => `https://raw.githubusercontent.com/${REPOS[k].owner}/${REPOS[k].repo}/HEAD/${REPOS[k].dir}/${date}.md`;
export const pageUrl = (k, date) => `https://github.com/${REPOS[k].owner}/${REPOS[k].repo}/blob/HEAD/${REPOS[k].dir}/${date}.md`;

const strip = (s) => s
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/\*\*|__|`/g, '')
  .replace(/^\s*[*_](.+)[*_]\s*$/g, '$1')
  .trim();
const fixTerms = (s) => s.replace(/耐量子(暗号|計算機暗号)([（(])POC([）)])/g, '耐量子$1$2PQC$3')
  .replace(/POC(?=[^A-Za-z]{0,12}耐量子)/g, 'PQC');
const norm = (s) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export function bigrams(s) {
  const t = norm(s), set = new Set();
  for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2));
  return set;
}
export function dice(a, b) {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return (2 * n) / (a.size + b.size);
}

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** 文の終わりで切る。引用の中の「。」では切らない */
export function sentences(text) {
  const out = [];
  let depth = 0, cur = '';
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    cur += c;
    if ('「『（(【“'.includes(c)) depth++;
    else if ('」』）)】”'.includes(c)) depth = Math.max(0, depth - 1);
    if (depth === 0 && '。！？!?'.includes(c)) {
      while (i + 1 < chars.length && '。！？!?'.includes(chars[i + 1])) cur += chars[++i];
      if (/[!?]$/.test(cur) && /^ +[A-Za-z]/.test(chars.slice(i + 1, i + 4).join(''))) while (chars[i + 1] === ' ') cur += chars[++i]; // 英文どうしのすき間は残す
      // 「2026!」のような途中の記号ではなく、後ろに文が続くときだけ区切る
      out.push(cur); cur = '';
    }
  }
  if (cur.trim()) out.push(cur);
  return out.map((s) => s.trimStart().replace(/([^!?])\s+$/, '$1')).filter((s) => s.trim());
}

export function cleanTitle(raw) {
  let t = strip(raw).replace(/^#+\s*/, '');
  // 「①」「3.」だけを番号とみなす（「100日後に…」「9月から…」の数字は見出しの一部）
  t = t.replace(/^\s*(?:[①-⑳㉑-㉟]\s*|\d{1,2}[.．、)）](?!\d)\s*)/u, '');
  t = t.replace(/【GitHub[^】]*】/gi, '').replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '');
  if (/^【.*】$/.test(t) && t.indexOf('】') === t.length - 1) t = t.slice(1, -1);
  else if (/^【[^】]*$/.test(t)) t = t.slice(1);
  else if (/^\[[^\]]*\]$/.test(t)) t = t.slice(1, -1).replace(/[（(](全国|全業種)[）)]$/, '');
  t = t.replace(/[（(][^（）()]*(全国|全業種|全世代|全企業)[^（）()]*[）)]\s*$/u, '');
  t = t.replace(/^ニュース[：:]\s*/, '').replace(/[\p{Extended_Pictographic}\uFE0F]+/gu, '');
  return fixTerms(t.trim());
}

// ---- 出典 -------------------------------------------------------------
const IMAGE = /\.(png|jpe?g|gif|webp|svg)(\?|$)/i;

/**
 * リンクを「そのまま開ける記事」か「記事名で探す」かに分ける。
 * リダイレクト用URLは数日で切れ、トップページだけのURLは記事に着かないので、記事名の検索に回す。
 */
export function resolveSource(name, url) {
  name = strip(name || '').replace(/\s+/g, ' ');
  let u = (url || '').trim().replace(/URL$/, ''); // 末尾に「URL」が混ざった壊れリンクを直す
  let ok = false;
  try {
    const p = new URL(u);
    ok = /^https?:$/.test(p.protocol) && !/(^|\.)example\.(com|org)$/.test(p.hostname)
      && p.hostname !== 'vertexaisearch.cloud.google.com' && !IMAGE.test(p.pathname)
      && (p.pathname.replace(/\/+$/, '') !== '' || p.search.length > 1);
  } catch { /* 壊れたURL */ }
  if (ok) return { name: name || new URL(u).hostname, url: u, kind: 'article' };
  if (!name || /^https?:/.test(name) || /Grounding API/i.test(name)) return null;
  return { name, url: 'https://www.google.com/search?q=' + encodeURIComponent(name.replace(/[「」『』]/g, ' ').trim()), kind: 'search' };
}

const LINK = /\[((?:[^\[\]]|\[[^\]]*\])+)\]\s*\(\s*(https?:\/\/[^\s)]*)\s*\)/g;
const links = (s) => [...s.matchAll(LINK)].map((m) => ({ name: m[1], url: m[2] }));

/** 末尾の情報源一覧から、話題に合う記事を1つ選ぶ。自信がなければ選ばない */
export function matchSource(topics, list) {
  const topicSets = topics.map((t) => ({ title: bigrams(t.title), all: bigrams(t.title + t.text) }));
  const names = list.map((l) => {
    const quoted = l.name.match(/[「『](.+)[」』]/);
    return bigrams(quoted ? quoted[1] : l.name);
  });
  const df = new Map();
  for (const t of topicSets) for (const g of t.all) df.set(g, (df.get(g) || 0) + 1);
  const score = (n, t) => {
    let hit = 0, tot = 0;
    for (const g of n) {
      const w = 1 / (1 + (df.get(g) || 0)); // 多くの話題に出る語は手がかりとして弱い
      tot += w;
      if (t.title.has(g)) hit += w * 1.0; else if (t.all.has(g)) hit += w * 0.8;
    }
    return tot ? hit / tot : 0;
  };
  const m = names.map((n) => topicSets.map((t) => score(n, t)));
  const titleHit = names.map((n) => topicSets.map((t) => [...n].filter((g) => t.title.has(g)).length));
  return topicSets.map((_, ti) => {
    let best = -1;
    m.forEach((row, li) => {
      const others = Math.max(0, ...row.filter((_, k) => k !== ti));
      if (row[ti] >= 0.33 && titleHit[li][ti] >= 2 && row[ti] >= others * 1.6 && (best < 0 || row[ti] > m[best][ti])) best = li;
    });
    return best < 0 ? null : list[best];
  });
}

// ---- 本文 -------------------------------------------------------------
const LEAD = /^(何が起きた|どういう話|どんな話|What happened)/i;
const SKIP_HEAD = /(情報源|参照元|参考リンク)/;

function blocksOf(lines) {
  const blocks = [{ head: '', lines: [], quote: false }];
  const src = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    if (/🔗|^\*\*(情報源|参考|出典)/u.test(line)) {
      let chunk = line;
      // リンクが次の行に分かれている原稿もあるので、空行か見出しまでまとめて読む
      while (i + 1 < lines.length && lines[i + 1].trim() && !/^(\*\*|#|>|---)/.test(lines[i + 1])) chunk += lines[++i];
      src.push(chunk);
      continue;
    }
    if (/^\s*\|/.test(line) || /^\s*(---+|\*\*\*+)\s*$/.test(line)) continue;
    if (/^\s*[*_]本まとめは/.test(line)) continue;
    if (/^\s*>/.test(line)) {
      const q = line.replace(/^\s*>\s?/, '');
      const h = q.match(/^\s*(?:📖\s*)?\*\*(.+?)\*\*\s*(.*)$/u);
      if (h) blocks.push({ head: strip(h[1]), lines: h[2] ? [h[2]] : [], quote: true });
      else if (blocks.at(-1).quote) blocks.at(-1).lines.push(q);
      else blocks.push({ head: '', lines: [q], quote: true });
      continue;
    }
    const h = line.match(/^\s*\*\*([^*]+)\*\*\s*[：:]?\s*(.*)$/) || line.match(/^###+\s*(.+?)()$/);
    if (h && (!h[2] || LEAD.test(h[1]))) { blocks.push({ head: strip(h[1]).replace(/[：:]$/, ''), lines: h[2] ? [h[2]] : [], quote: false }); continue; }
    if (blocks.at(-1).quote && line.trim()) blocks.push({ head: '', lines: [], quote: false });
    blocks.at(-1).lines.push(line);
  }
  for (const b of blocks) {
    b.text = b.lines.map((l) => strip(l.replace(/^\s*[-*]\s*\[[ xX]\]\s*/, '・').replace(/^\s*[-*]\s+/, '・')))
      .filter((l) => l && !/^\|/.test(l)).join('\n');
  }
  return { blocks: blocks.filter((b) => b.text), src };
}

/** 冒頭を文単位で概要に切り出す。長すぎて概要箱に合わないときも、文の途中では切らない */
export function splitSummary(text, limit = 90) {
  const [first, ...restLines] = text.split('\n');
  const ss = sentences(first);
  let sum = ss.shift() || '';
  while (ss.length && sum.length + ss[0].length <= limit) sum += ss.shift();
  return [sum, [ss.join(''), ...restLines].filter(Boolean).join('\n')];
}

export function parseMarkdown(md, kind, date) {
  const parts = md.replace(/\r/g, '').split(/^## +/m).slice(1);
  const topics = [];
  let list = [];
  parts.forEach((part, i) => {
    const [headLine, ...rest] = part.split('\n');
    if (SKIP_HEAD.test(headLine)) { list = list.concat(links(rest.join('\n'))); return; }
    let head = headLine, section = '';
    const bar = headLine.search(/[｜|]/);
    if (bar > 0 && kind === 'news') { section = headLine.slice(0, bar); head = headLine.slice(bar + 1); }
    let title = cleanTitle(head);
    if (/^(ニュースの要約|現職（|賛否両論の視点)/.test(title)) title = `${Number(date.slice(5, 7))}/${Number(date.slice(8))}の労務まとめ：${title}`;
    const { blocks, src } = blocksOf(rest);
    if (!title || !blocks.length) return;
    topics.push({ index: i, title, section, blocks, src, text: blocks.map((b) => b.text).join('\n') });
  });
  const matched = list.length ? matchSource(topics, list) : [];

  return topics.map((t, k) => {
    const leadIdx = Math.max(0, t.blocks.findIndex((b) => LEAD.test(b.head)));
    const lead = t.blocks[leadIdx].quote ? t.blocks.find((b) => !b.quote) || t.blocks[leadIdx] : t.blocks[leadIdx];
    const [summary, more] = splitSummary(lead.text);
    const others = t.blocks.filter((b) => b !== lead);
    const detail = [more, ...[...others.filter((b) => !b.quote), ...others.filter((b) => b.quote)]
      .map((b) => (b.head ? `## ${b.head}\n` : '') + b.text)].filter(Boolean).join('\n\n');

    let source = null;
    for (const s of t.src) {
      const l = links(s)[0];
      const bare = s.match(/[：:]\s*\[?([^\]\[（(]{6,}[^\]\[]*)/);
      source = l ? resolveSource(l.name, l.url) : bare ? resolveSource(bare[1], '') : null;
      if (source) break;
    }
    let guessed = false;
    if (!source && matched[k]) { source = resolveSource(matched[k].name, matched[k].url); guessed = !!source; }
    if (!source) source = { name: `${REPOS[kind].repo} ${list.length ? '情報源一覧' : 'の原稿'}`, url: pageUrl(kind, date), kind: 'list' };

    return makeCard({
      id: `gh:${REPOS[kind].repo}:${date}:${t.index}`,
      // 日々のニュースの「テック・AI」欄は、出典付きのAI情報としてAIカテゴリに入れる
      category: kind === 'news' && /(テック|AI|ＡＩ)/.test(t.section) ? 'ai' : kind,
      title: t.title, summary, detail, source, date,
      sourceRepo: REPOS[kind].repo, sourcePath: `${REPOS[kind].dir}/${date}.md`, topicIndex: t.index,
      sourceGuessed: guessed, // 末尾の一覧から見出しの近さで選んだもの。画面では「出典」と断定せず「参考」と出す
    });
  });
}

export function makeCard({ id, category, title, summary, detail, source, date, ...rest }) {
  return {
    id, category,
    title: title.trim(),
    summary: fixTerms(toCasual(summary)),
    detail: fixTerms(toCasual(detail)),
    sourceName: source?.name || null, sourceUrl: source?.url || null, sourceKind: source?.kind || null,
    createdAt: `${date}T00:00:00+09:00`, date,
    contentHash: hash(norm(title) + '|' + (source?.url || '') + '|' + date).toString(36),
    toneVersion: TONE_VERSION,
    ...rest,
  };
}

/** 貼り付け文を最大12枚に。見出し（##）があれば見出しごと、無ければ段落をまとめる */
export function parsePaste(text, category, date, stamp) {
  const t = text.replace(/\r/g, '').trim();
  if ([...t].length < 50) throw new Error('50文字以上の文章を貼り付けてね🙏');
  if (/^## +/m.test(t)) {
    return parseMarkdown(t, category, date).slice(0, 12).map((c) => ({
      ...c, id: `paste:${stamp}:${c.topicIndex}`, category,
      ...(c.sourceKind === 'list' ? { sourceName: null, sourceUrl: null, sourceKind: null } : {}),
      sourceRepo: undefined, sourcePath: undefined,
    }));
  }
  const paras = t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const groups = [];
  for (const p of paras) {
    const g = groups.at(-1);
    // 短い段落（見出しだけなど）は次の段落とくっつける
    if (g && g.join('').length < 160) g.push(p); else groups.push([p]);
  }
  while (groups.length > 12) { const last = groups.pop(); groups.at(-1).push(...last); }
  return groups.map((g, i) => {
    const lines = g.join('\n').split('\n').map((l) => strip(l)).filter(Boolean);
    const link = links(g.join('\n'))[0];
    const url = g.join('\n').match(/https?:\/\/[^\s)）」]+/);
    let title, body;
    if (lines.length > 1 && lines[0].length <= 60 && !/。$/.test(lines[0])) { title = cleanTitle(lines[0]); body = lines.slice(1).join('\n'); }
    else { const s = sentences(lines[0]); title = s[0].replace(/。$/, ''); body = [s.slice(1).join(''), ...lines.slice(1)].filter(Boolean).join('\n') || s[0]; }
    const [summary, detail] = splitSummary(body);
    const source = link ? resolveSource(link.name, link.url) : url ? resolveSource('', url[0]) : null;
    return makeCard({ id: `paste:${stamp}:${i}`, category, title, summary, detail, source, date });
  });
}

// ---- 重複判定 ---------------------------------------------------------
/** 判定用の指紋。カードに保存せず、その都度作る */
export const fingerprint = (c) => ({ t: bigrams(c.title), b: bigrams((c.summary + c.detail).slice(0, 600)), u: c.sourceKind === 'article' ? c.sourceUrl : null });

/**
 * 同じ話題か。見出しだけで決めると続報を落とすので、
 * 「同じ記事URL＋見出しが似ている」か「見出しも本文も似ている」ときだけ重複とみなす。
 */
export function isDuplicate(a, b) {
  const t = dice(a.t, b.t);
  if (t < 0.5) return false;
  if (a.u && a.u === b.u) return true;
  return t >= 0.6 && dice(a.b, b.b) >= 0.45;
}
