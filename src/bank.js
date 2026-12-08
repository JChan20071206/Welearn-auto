// 答案库：问答题（长句作答）的题干-答案存储、检索与合并
// 数据文件 answers.json 与 exe 同级，可直接编辑或用 --import 批量导入
const fs = require('fs');
const path = require('path');
const { dataFile, nowStr } = require('./config');

const FILE = () => dataFile('answers.json');
// 人工答案单独存放：优先级最高，不会被采集覆盖；可直接编辑，格式 [{unit,section,idx,prompt,answer}]
const MANUAL_FILE = () => dataFile('answers-manual.json');

// ---------- 文本规范化 ----------
function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^a-z0-9'\u4e00-\u9fa5]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(s) {
  return norm(s).split(' ').filter(w => w.length > 1 || /[0-9\u4e00-\u9fa5]/.test(w));
}

// 题干里常带题号、指令句，去掉后更容易对上
function stripNoise(s) {
  return String(s || '')
    .replace(/^\s*(?:question|q)\s*\d+\s*[:.、)]?/i, '')
    .replace(/^\s*\d+\s*[.、)]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------- 从平台 model key 派生可提交的答案 ----------
// "Answers will vary. (e.g. It represents women seeking the right to vote.)" -> "It represents ..."
function deriveAnswer(modelKey) {
  let k = String(modelKey || '').replace(/\s+/g, ' ').trim();
  if (!k) return '';
  k = k.replace(/^key\s*[:：]\s*/i, '').trim();

  const m = k.match(/\((?:\s*(?:e\.g\.|eg\.|for example|i\.e\.)\s*)?([^()]{3,})\)\s*\.?$/i);
  if (/^answers?\s+will\s+vary/i.test(k)) {
    if (m) return polish(m[1]);
    return '';
  }
  if (m && /^\((?:e\.g\.|for example)/i.test(k.slice(m.index))) {
    return polish(m[1]);
  }
  return polish(k.replace(/^answers?\s*[:：]\s*/i, ''));
}

function polish(s) {
  let t = String(s || '').replace(/\s+/g, ' ').trim();
  t = t.replace(/^[-,;:.\s]+/, '').replace(/\s+([,.;!?])/g, '$1');
  if (!t) return '';
  t = t.charAt(0).toUpperCase() + t.slice(1);
  if (!/[.!?]$/.test(t)) t += '.';
  return t;
}

// ---------- 存取 ----------
function emptyBank() {
  return { version: 2, updatedAt: null, entries: [] };
}

function load() {
  try {
    const b = JSON.parse(fs.readFileSync(FILE(), 'utf8'));
    if (!b || !Array.isArray(b.entries)) return emptyBank();
    return b;
  } catch (e) {
    return emptyBank();
  }
}

// 人工答案库：加载 + 内存缓存（文件改动时自动失效）
let manualCache = { mtime: 0, entries: [] };
function loadManual() {
  try {
    const mt = fs.statSync(MANUAL_FILE()).mtimeMs;
    if (mt !== manualCache.mtime) {
      const raw = JSON.parse(fs.readFileSync(MANUAL_FILE(), 'utf8').replace(/^\uFEFF/, ''));
      manualCache = { mtime: mt, entries: Array.isArray(raw) ? raw : (raw && raw.entries) || [] };
    }
  } catch (e) {
    if (manualCache.mtime !== -1) manualCache = { mtime: -1, entries: [] };
  }
  return manualCache.entries;
}

function save(bank) {
  bank.updatedAt = nowStr();
  const f = FILE();
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(bank, null, 1));
  fs.renameSync(tmp, f);
  return bank;
}

function idOf(e) {
  return norm(e.prompt).slice(0, 80) + '|' + (e.unit || '') + '|' + (e.section || '') + '|' + (e.idx || '');
}

// 合并写入：同 id 覆盖答案，保留人工标注
function upsert(entry) {
  const b = load();
  const id = idOf(entry);
  const i = b.entries.findIndex(x => idOf(x) === id);
  const at = nowStr();
  if (i >= 0) {
    const old = b.entries[i];
    b.entries[i] = Object.assign({}, old, entry, {
      // 人工答案优先，不被采集结果覆盖
      answer: old.answer && old.origin === 'manual' && !entry.force ? old.answer : (entry.answer || old.answer || ''),
      origin: old.origin === 'manual' && !entry.force ? 'manual' : (entry.origin || old.origin || 'harvest'),
      at: old.origin === 'manual' && !entry.force ? old.at : at
    });
  } else {
    b.entries.push(Object.assign({ origin: 'harvest', at }, entry));
  }
  save(b);
  return b.entries.find(x => idOf(x) === id);
}

// ---------- 检索 ----------
function jaccard(a, b) {
  const A = new Set(tokens(a)), B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

// q: {prompt, unit, section, idx}
function lookup(q) {
  // 0) 人工答案库最优先（单独文件，永不采集覆盖）
  const manual = lookupIn(loadManual(), q, 'manual');
  if (manual) return manual;
  return lookupIn(load().entries, q, '');
}

function lookupIn(entries, q, tag) {
  if (!entries.length) return null;
  const p = norm(stripNoise(q.prompt));
  const pool = entries.filter(e => e.answer && (!q.unit || !e.unit || e.unit === q.unit));
  if (!pool.length) return null;

  if (p) {
    // 1) 题干完全一致
    const exact = pool.find(e => norm(stripNoise(e.prompt)) === p);
    if (exact) return Object.assign({ match: tag + (tag ? '-' : '') + 'exact' }, exact);
  }

  // 2) 同单元内相似题干。阈值按小节区分：同小节放宽到 0.62，跨小节 0.72
  if (p) {
    let best = null, bestS = 0;
    for (const e of entries) {
      const s = jaccard(p, e.prompt);
      if (s > bestS) { bestS = s; best = e; }
    }
    if (best) {
      const sameSec = q.section && best.section && norm(q.section) === norm(best.section);
      const sameUnit = q.unit && best.unit && Number(q.unit) === Number(best.unit);
      const need = sameSec ? 0.62 : (sameUnit ? 0.72 : 0.8);
      if (bestS >= need) return Object.assign({ match: tag + (tag ? '-' : '') + 'fuzzy', score: +bestS.toFixed(2) }, best);
    }
  }

  // 3) 位置兜底：同单元 + 同小节 + 同序号
  if (q.unit && q.section && q.idx) {
    const pos = pool.find(e => e.unit === q.unit && e.section === q.section && Number(e.idx) === Number(q.idx));
    if (pos) return Object.assign({ match: tag + (tag ? '-' : '') + 'position' }, pos);
  }
  return null;
}

function stats() {
  const b = load();
  const byUnit = {};
  let manual = 0, auto = 0;
  for (const e of b.entries) {
    byUnit[e.unit || '?'] = (byUnit[e.unit || '?'] || 0) + 1;
    if (e.origin === 'manual') manual++; else auto++;
  }
  const ext = loadManual().length;
  return { total: b.entries.length, manual, auto, manualExt: ext, byUnit, updatedAt: b.updatedAt };
}

// 批量导入：接受 [{prompt,answer,unit,section,idx,origin}] 或 {entries:[...]}
function importList(list, origin) {
  const arr = Array.isArray(list) ? list : (list && list.entries) || [];
  let n = 0;
  for (const e of arr) {
    if (!e || !e.answer) continue;
    upsert({
      prompt: e.prompt || e.question || '',
      answer: String(e.answer),
      unit: e.unit == null ? null : Number(e.unit),
      section: e.section || '',
      idx: e.idx == null ? null : Number(e.idx),
      origin: e.origin || origin || 'import',
      source: e.source || 'import',
      force: true
    });
    n++;
  }
  return n;
}

// ---------- 客观题答案库（页面不显示 key 的选择/判断/自测题） ----------
// 文件 data/answers-objective.json，格式：
//   [{unit, section, stem, answer}]  answer 可以是选项字母 "B"、选项文本，或数组（多选）
// 平台每次打开会打乱选项顺序，所以按「选项文本」匹配，字母只作最后兜底。
const OBJ_FILE = () => dataFile('answers-objective.json');

function loadObjective() {
  try {
    const raw = JSON.parse(fs.readFileSync(OBJ_FILE(), 'utf8').replace(/^\uFEFF/, ''));
    return Array.isArray(raw) ? raw : (raw && raw.entries) || [];
  } catch (e) { return []; }
}

function saveObjective(list) {
  const f = OBJ_FILE();
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 1));
  fs.renameSync(tmp, f);
  return list;
}

function lookupObjective(q) {
  const list = loadObjective().filter(e => e && e.answer && String(e.answer).trim());
  if (!list.length) return null;
  const p = norm(q.stem);
  if (!p) return null;
  const pool = list.filter(e => !q.unit || !e.unit || Number(e.unit) === Number(q.unit));
  const exact = pool.find(e => norm(e.stem) === p);
  if (exact) return Object.assign({ match: 'exact' }, exact);
  let best = null, bestS = 0;
  for (const e of pool) { const s = jaccard(p, e.stem); if (s > bestS) { bestS = s; best = e; } }
  if (best) {
    const sameSec = q.section && best.section && norm(q.section) === norm(best.section);
    if (bestS >= (sameSec ? 0.66 : 0.78)) return Object.assign({ match: 'fuzzy', score: +bestS.toFixed(2) }, best);
  }
  return null;
}

// 按题号顺序作答（页面题干是音频/图片、无法用文本定位时用这个）：
//   [{sco, answers:["C","C","A","C"]}]  —— answers 按页面 et-choice 出现顺序对应
function lookupObjectiveSco(sco) {
  if (!sco) return null;
  const list = loadObjective();
  return list.find(e => e && e.sco === sco && Array.isArray(e.answers)) || null;
}

// 把答案（字母 / 文本 / 数组）映射到当前页面的选项下标
function resolveOption(answer, options) {
  const arr = Array.isArray(answer) ? answer : [answer];
  const idxs = [];
  for (const a of arr) {
    const A = String(a == null ? '' : a).trim();
    if (!A) continue;
    let hit = -1;
    if (/^[A-Za-z]$/.test(A)) {
      hit = A.toUpperCase().charCodeAt(0) - 65;
      if (hit >= options.length) hit = -1;
    }
    if (hit < 0) hit = options.findIndex(o => norm(o) === norm(A));
    if (hit < 0) hit = options.findIndex(o => norm(o).includes(norm(A)) || norm(A).includes(norm(o)));
    if (hit >= 0 && !idxs.includes(hit)) idxs.push(hit);
  }
  return idxs;
}


module.exports = {
  load, save, upsert, lookup, stats, deriveAnswer, norm, importList, emptyBank,
  FILE, MANUAL_FILE, loadManual,
  OBJ_FILE, loadObjective, saveObjective, lookupObjective, lookupObjectiveSco, resolveOption
};
