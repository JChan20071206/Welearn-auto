// v2.1 只读扫描：逐项打开目录里的学习项，记录题型结构、平台 key 是否可得、问答题题干，
// 汇总写 data/scan.json。不填、不点提交、不改成绩，纯诊断用。
// 用法：AutoLearn-cli.exe --scan --units 6,7,8 [--minutes 40] [--filter Communicate] [--all]
const fs = require('fs');
const cdp = require('./cdp');
const catalog = require('./catalog');
const edge = require('./edge');
const { dataFile, nowStr } = require('./config');
const { log } = require('./logger');
const { openCatalog, sectionOf } = require('./harvest');

const sleep = cdp.sleep;

const FRAME = `const f=document.querySelector('iframe[name=contentFrame]');const d=f?f.contentDocument:document;`;
const READ_EXPR = `(()=>{${FRAME}
  const clean=s=>String(s||'').replace(/\\s+/g,' ').trim();
  const cnt=sel=>d.querySelectorAll(sel).length;
  const btn=t=>[...d.querySelectorAll('button')].filter(x=>x.textContent.trim()===t&&x.offsetParent!==null).length;
  const blankKind=b=>{const ta=b.querySelector('textarea');const i=ta?null:b.querySelector('input:not([type=hidden])');const ce=(ta||i)?null:b.querySelector('[contenteditable]');const sp=b.querySelector('span.blank');return ta?'textarea':i?'input':ce?'ce':sp?'span':'none'};
  const stemOf=el=>{
    const own=el.querySelector('et-stem');if(own)return clean(own.textContent);
    const item=el.closest('et-item');
    if(item){
      const sts=[...item.querySelectorAll('et-stem')];
      for(const s of sts){ if(s.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING) return clean(s.textContent); }
      if(sts.length)return clean(sts[0].textContent);
    }
    let p=el.previousElementSibling;
    if(p&&/^et-stem$/i.test(p.tagName))return clean(p.textContent);
    const cp=el.cloneNode(true);[...cp.querySelectorAll('li,.wrapper,.controls,.key,button')].forEach(x=>x.remove());
    return clean(cp.textContent).slice(0,200).replace(/^Video Player is loading[\s\S]*?dialog window\./i,'');
  };
  const blanks=[...d.querySelectorAll('et-blank')].map((b,i)=>{
    const k=b.querySelector('.key');
    let before='';
    const blk=b.closest('li,tr,p,div');
    if(blk){const cp=blk.cloneNode(true);[...cp.querySelectorAll('.key,textarea,input')].forEach(x=>x.remove());before=clean(cp.textContent).slice(0,200)}
    return {i:i+1,key:k?clean(k.textContent):'',kind:blankKind(b),before:before};
  });
  const acc=(d.body.innerText.match(/正确率[：:]\\s*([0-9.]+)%/)||[])[1]||null;
  return JSON.stringify({
    title:clean((d.querySelector('h1,h2')||{}).textContent||''),
    acc:acc,submit:btn('Submit'),reset:btn('Reset'),
    n:{areas:cnt('textarea.blank'),ch:cnt('et-choice'),tof:cnt('et-tof'),spanBlank:cnt('span.blank'),eb:cnt('et-blank'),mt:cnt('et-matching'),sel:cnt('et-select select'),opts:cnt('et-options li')},
    etTags:[...new Set([...d.querySelectorAll('*')].map(e=>e.tagName).filter(t=>/^et-/i.test(t)))].join(','),
    blanks:blanks,
    textareas:[...d.querySelectorAll('textarea.blank')].map((t,i)=>({i:i+1,val:clean(t.value).slice(0,40)})),
    choices:[...d.querySelectorAll('et-choice')].map((el,ci)=>{
      const lis=[...el.querySelectorAll('li')];const sp=[...el.querySelectorAll('.wrapper span[ng-click]')];const use=lis.length?lis:sp;
      return {ci:ci,max:el.getAttribute('max')||'',n:use.length,vis:!!el.offsetParent,stem:stemOf(el),
        options:use.map((l,i)=>({i:i,text:clean(l.textContent).slice(0,180),chosen:l.classList.contains('chosen'),key:l.classList.contains('key')}))};
    }),
    tof:[...d.querySelectorAll('et-tof')].map((el,ti)=>({ti:ti,stem:stemOf(el),
      options:[...el.querySelectorAll('.controls span')].map((s,i)=>({i:i,text:clean(s.textContent),key:s.classList.contains('key')}))})),
    matching:[...d.querySelectorAll('et-matching')].map((m,mi)=>({mi:mi,key:m.getAttribute('key')||''})),
    selects:[...d.querySelectorAll('et-select select')].map((s,si)=>({si:si,n:s.options.length,key:[...s.options].filter(o=>o.classList.contains('key')).length}))
  })})()`;

const VARY = /^answers?\s+will\s+vary/i;

// 分类：给每个页面一个可读结论
function classify(d) {
  if (!d) return { kind: 'no-data', why: '读取失败' };
  if (d.submit === 0 && d.reset === 0) return { kind: 'passive', why: '无提交按钮，纯学习页' };
  const n = d.n || {};
  const subj = (d.blanks || []).filter(b => b.kind === 'textarea' || b.kind === 'input');
  const subjNeed = subj.filter(b => VARY.test(b.key || '') || !b.key);
  const objKeys = (d.blanks || []).filter(b => !(b.kind === 'textarea' || b.kind === 'input'));
  const objMissing = objKeys.filter(b => !b.key).length;
  const noKeyChoice = (d.choices || []).filter(c => !(c.options || []).some(o => o.key));
  const noKeyTof = (d.tof || []).filter(t => !(t.options || []).some(o => o.key));
  const questions = []
    .concat(noKeyChoice.map(c => ({ type: 'choice', max: c.max || '1', stem: c.stem || '', options: (c.options || []).map(o => o.text) })))
    .concat(noKeyTof.map(t => ({ type: 'tof', stem: t.stem || '', options: (t.options || []).map(o => o.text) })));
  if (subj.length) {
    return {
      kind: subjNeed.length ? 'need-answer' : 'ok',
      why: '问答空 ' + subj.length + ' 个，其中需人工答案 ' + subjNeed.length + ' 个' + (objMissing ? '；另有客观空缺 key ' + objMissing : ''),
      prompts: subjNeed.map(b => b.before || ('#' + b.i))
    };
  }
  if (n.ch || n.tof) {
    const miss = questions.length;
    return {
      kind: miss ? 'need-answer' : 'ok',
      why: miss ? '选择/判断题 ' + miss + ' 处页面没有 key 标记（共 ' + ((d.choices || []).length + (d.tof || []).length) + ' 处）' : '选择/判断题 key 齐全',
      questions: questions
    };
  }
  if (n.mt) return { kind: (d.matching || []).every(m => m.key) ? 'ok' : 'need-answer', why: '配对题 key ' + ((d.matching || []).every(m => m.key) ? '齐全' : '缺失') };
  if (n.sel) return { kind: (d.selects || []).every(s => s.key) ? 'ok' : 'need-answer', why: '下拉题 key ' + ((d.selects || []).every(s => s.key) ? '齐全' : '缺失') };
  if (n.opts || n.eb) return { kind: objMissing ? 'need-answer' : 'ok', why: '填空 key ' + (objMissing ? '缺 ' + objMissing : '齐全') };
  return { kind: 'unknown', why: '有提交按钮但未识别到题型，etTags=' + String(d.etTags || '') };
}

async function readOne(sess, sco) {
  const clicked = await sess.c.js(`(()=>{const li=[...document.querySelectorAll('li[onclick]')].find(x=>(x.getAttribute('onclick')||'').includes(${JSON.stringify(sco)}));if(!li)return 'not-found';li.click();return 'clicked'})()`, 8000);
  if (clicked !== 'clicked') return { err: 'launch_fail' };
  let ok = false;
  for (let i = 0; i < 20; i++) {
    await sleep(1000);
    const href = await sess.c.js('location.href', 6000);
    if (href && href.includes(sco)) { ok = true; break; }
  }
  if (!ok) return { err: 'load_fail' };
  await sleep(3000);
  // 点 Key 让平台把正确答案显示出来（只读，不影响作答）
  try {
    await sess.c.js(`(()=>{${FRAME}const kb=[...d.querySelectorAll('button')].find(b=>/^Key$/i.test(b.textContent.trim()));if(kb)kb.click();})()`, 8000);
    await sleep(700);
  } catch (e) { }
  let last = null;
  for (let i = 0; i < 4; i++) {
    try {
      const raw = await sess.c.js(READ_EXPR, 12000);
      if (raw) { last = JSON.parse(raw); if (last && (last.submit || last.reset || last.n.areas || last.n.eb || last.n.ch || last.n.tof || last.n.mt || last.n.sel)) break; }
    } catch (e) { }
    await sleep(1500);
  }
  return last || { err: 'no-data' };
}

async function scan(opts) {
  opts = opts || {};
  const units = opts.units && opts.units.length ? opts.units : null;
  const budget = (opts.minutes || 30) * 60 * 1000;
  const only = opts.filter ? new RegExp(opts.filter, 'i') : null;
  if (!(await edge.ensure())) throw new Error('浏览器启动失败');
  const driver = require('./driver');
  await driver.ensureLogin();

  const rows = await catalog.dumpRows();
  let list = rows.filter(r => r.sco && !catalog.isLocked(r) && (!units || units.includes(r.unit)));
  if (!opts.all) list = list.filter(r => !catalog.isDone(r));
  if (only) list = list.filter(r => only.test(r.text));
  log('扫描 ' + list.length + ' 项（' + (units ? 'U' + units.join(',') : '全部单元') + '，只读不提交）');

  const catTab = await catalog.ensureCatalogTab();
  const sess = { c: await cdp.connect(catTab.webSocketDebuggerUrl) };
  const out = [];
  const t0 = Date.now();
  try {
    for (let i = 0; i < list.length; i++) {
      if (Date.now() - t0 > budget) { log('达到扫描时长上限，先停在这里（已扫 ' + out.length + ' 项）'); break; }
      const r = list[i];
      const name = 'U' + r.unit + ' ' + String(r.text).replace(/开始学习.*/, '').replace(/\s+/g, ' ').trim();
      let d = null;
      try { await openCatalog(sess); d = await readOne(sess, r.sco); }
      catch (e) { log('[' + (i + 1) + '/' + list.length + '] ' + name + ' 读取异常：' + ((e && e.message) || e)); continue; }
      const cls = d && d.err ? { kind: d.err, why: '打开/读取失败' } : classify(d);
      out.push({ sco: r.sco, name: name, unit: r.unit, section: sectionOf(name), result: cls, data: d });
      log('[' + (i + 1) + '/' + list.length + '] ' + name + '  →  ' + cls.kind + '（' + cls.why + '）');
      if (cls.prompts) cls.prompts.slice(0, 8).forEach(p => log('      题面：' + String(p).slice(0, 120)));
    }
  } finally {
    try { await sess.c.cmd('Page.navigate', { url: require('./config').catalogUrl() }, 6000); } catch (e) { }
    try { sess.c.close(); } catch (e) { }
  }

  const file = dataFile('scan.json');
  // 与已有结果按 sco 合并：局部重扫（--filter）不会把整份明细冲掉
  let prev = { items: [] };
  try { prev = JSON.parse(fs.readFileSync(file, 'utf8')) || prev; } catch (e) { }
  const merged = new Map(((prev && prev.items) || []).map(x => [x.sco, x]));
  for (const x of out) merged.set(x.sco, x);
  const mergedItems = [...merged.values()];
  fs.writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), units: units, items: mergedItems }, null, 1));

  const bt = buildTodo(out);

  const byKind = {};
  for (const x of out) byKind[x.result.kind] = (byKind[x.result.kind] || 0) + 1;
  log('=== 扫描完成 ===');
  log('结果分布：' + Object.keys(byKind).map(k => k + ' ' + byKind[k]).join('，'));
  const need = out.filter(x => x.result.kind === 'need-answer');
  if (need.length) {
    log('需要补答案的页 ' + need.length + ' 个：');
    need.forEach(x => log('  · ' + x.name + ' — ' + x.result.why + (x.result.prompts ? '：' + x.result.prompts.map(p => String(p).slice(0, 60)).join(' / ') : '')));
  }
  if (bt.todo) log('待补客观题答案 ' + bt.todo + ' 题，清单：' + bt.mdFile + '（模板：' + require('./bank').OBJ_FILE() + '）');
  log('明细：' + file);
  return { total: out.length, file: file, byKind: byKind, todo: bt.todo, todoFile: bt.mdFile };
}

// 由扫描结果生成客观题答案模板 + 可读清单（也用于对已有 scan.json 重新生成）
function buildTodo(out) {
  const bank = require('./bank');
  const old = bank.loadObjective();
  const idx = new Map(old.map(e => [bank.norm(e.stem) + '|' + e.unit, e]));
  const objList = old.slice();
  const todo = [];
  for (const it of out) {
    const qs = (it.result && it.result.questions) || [];
    for (const q of qs) {
      const stem = String(q.stem || '').trim();
      if (!stem) continue;
      const k = bank.norm(stem) + '|' + it.unit;
      let e = idx.get(k);
      if (!e) {
        e = { unit: it.unit, section: it.section, type: q.type, stem: stem, options: q.options || [], answer: '' };
        objList.push(e); idx.set(k, e);
      }
      if (!String(e.answer || '').trim()) todo.push({ e: e, name: it.name });
    }
  }
  bank.saveObjective(objList);

  const md = [];
  md.push('# 需要人工补答案的客观题清单');
  md.push('');
  md.push('生成时间：' + nowStr());
  md.push('说明：这些题页面不显示正确答案（Self-test / Expand Your Vocabulary / 部分 Watch for Details）。');
  md.push('把答案填到每题下面的「答案：」后面（可写选项字母，也可写选项原文），我再导入 `data/answers-objective.json`。');
  md.push('');
  let cur = '';
  let n = 0;
  for (const t of todo) {
    const head = 'U' + t.e.unit + ' · ' + t.e.section;
    if (head !== cur) { cur = head; md.push('## ' + head); md.push(''); n = 0; }
    n++;
    md.push('**' + n + '.** ' + t.e.stem);
    (t.e.options || []).forEach((o, i) => md.push('- ' + String.fromCharCode(65 + i) + ') ' + o));
    md.push('');
    md.push('答案：');
    md.push('');
  }
  const mdFile = dataFile('answers-objective.todo.md');
  fs.writeFileSync(mdFile, md.join('\n'));

  return { todo: todo.length, mdFile: mdFile };
}

module.exports = { scan, classify, buildTodo };
