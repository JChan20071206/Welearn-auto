// 采答：把平台上问答题的题干与模型答案采集进答案库（只读，不提交、不改成绩）
// 注意：平台用会话记录「当前题目」，直接改 URL 不会切换课件内容，
//      必须从目录里点击进入，所以这里复用与作答相同的入口。
const fs = require('fs');
const cdp = require('./cdp');
const catalog = require('./catalog');
const bank = require('./bank');
const { cfg, dataFile, catalogUrl } = require('./config');
const { log } = require('./logger');

const sleep = cdp.sleep;

const READ_EXPR = [
  "(function(){",
  "  var f=document.querySelector('iframe[name=contentFrame]');",
  "  var d=f?f.contentDocument:document;",
  "  if(!d||!d.body) return JSON.stringify({err:'no-body'});",
  "  var clean=function(s){return String(s||'').replace(/[\\s\\u00a0]+/g,' ').trim();};",
  "  var body=clean(d.body.innerText);",
  "  var qs=(body.match(/[^.?!]{6,240}\\?/g)||[]).map(clean);",
  "  var tas=[].slice.call(d.querySelectorAll('textarea.blank'));",
  "  var rows=tas.map(function(t,i){",
  "    var el=t, key='';",
  "    for(var k=0;k<6&&el;k++){",
  "      var kk=el.querySelector && el.querySelector('.key');",
  "      if(kk){ key=clean(kk.textContent); break; }",
  "      el=el.parentElement;",
  "    }",
  "    var blk=t.closest('li,tr,p,div');",
  "    var before='';",
  "    if(blk){",
  "      var cp=blk.cloneNode(true);",
  "      [].slice.call(cp.querySelectorAll('.key,textarea')).forEach(function(x){x.remove();});",
  "      before=clean(cp.textContent).slice(0,300);",
  "    }",
  "    return {i:i+1, key:key, before:before};",
  "  });",
  "  return JSON.stringify({n:tas.length, rows:rows, questions:qs.slice(0,24), title:clean((d.querySelector('h1,h2')||{}).textContent||'')});",
  "})()"
].join('\n');

const EXPAND = "(()=>{[...document.querySelectorAll('h4.panel-title')].forEach(h=>{const a=h.querySelector('a[href^=\"#collapse\"]');if(!a)return;const p=document.querySelector(a.getAttribute('href'));if(p&&!p.classList.contains('in'))a.click()});return 'ok'})()";

function clickExpr(sco) {
  return "(()=>{const li=[...document.querySelectorAll('li[onclick]')].find(x=>(x.getAttribute('onclick')||'').includes(" + JSON.stringify(sco) + "));if(!li)return 'not-found';li.click();return 'clicked'})()";
}

async function openCatalog(sess) {
  await sess.c.cmd('Page.navigate', { url: catalogUrl() }, 8000);
  await sleep(4200);
  await sess.c.js(EXPAND, 8000);
  await sleep(600);
}

// 从目录点进题目页并读取（读完停在题目页，下一轮 openCatalog 会回来）
async function readOne(sess, sco) {
  const clicked = await sess.c.js(clickExpr(sco), 8000);
  if (clicked !== 'clicked') return { err: 'launch-fail' };

  let ok = false;
  for (let i = 0; i < 20; i++) {
    await sleep(1000);
    const href = await sess.c.js('location.href', 6000);
    if (href && href.includes(sco)) { ok = true; break; }
  }
  if (!ok) return { err: 'nav-timeout' };

  await sleep(3000);
  let last = null;
  for (let i = 0; i < 6; i++) {
    let raw = null;
    try { raw = await sess.c.js(READ_EXPR, 12000); } catch (e) { continue; }
    if (!raw) continue;
    let d;
    try { d = JSON.parse(raw); } catch (e) { continue; }
    last = d;
    if (d.err) return d;
    if (d.n > 0) return d;
    await sleep(1200);
  }
  return last || { err: 'no-data' };
}

function sectionOf(name) {
  const m = String(name || '').match(/^U\d+\s+(.+)$/);
  return m ? m[1].trim() : String(name || '').trim();
}

async function harvest(opts) {
  opts = opts || {};
  const units = opts.units && opts.units.length ? opts.units : cfg.units;
  const budget = (opts.minutes || 20) * 60 * 1000;
  const only = opts.filter ? new RegExp(opts.filter, 'i') : null;
  const t0 = Date.now();

  // 先确保浏览器与登录态（独立跑 --harvest 时不会经过 driver 的 ensure 流程）
  const edge = require('./edge');
  if (!(await edge.ensure())) throw new Error('浏览器启动失败');
  const driver = require('./driver');
  await driver.ensureLogin();

  const rows = await catalog.dumpRows();
  const prog = catalog.progress(rows, units);
  log('目录：' + prog.map(p => 'U' + p.unit + ' ' + p.done + '/' + p.total).join('  '));

  let list = rows.filter(r => r.sco && units.includes(r.unit) && !catalog.isLocked(r));
  if (!opts.all) list = list.filter(r => !catalog.isDone(r));
  if (only) list = list.filter(r => only.test(r.text));
  log('待检查 ' + list.length + ' 项' + (opts.filter ? '（过滤：' + opts.filter + '）' : ''));

  const catTab = await catalog.ensureCatalogTab();
  const sess = { c: await cdp.connect(catTab.webSocketDebuggerUrl), tab: catTab };
  const found = [];
  try {
    for (let i = 0; i < list.length; i++) {
      if (Date.now() - t0 > budget) { log('达到采集时长上限，先停在这里'); break; }
      const r = list[i];
      const name = 'U' + r.unit + ' ' + String(r.text).replace(/开始学习.*/, '').replace(/\s+/g, ' ').trim();
      let data;
      try {
        await openCatalog(sess);
        data = await readOne(sess, r.sco);
      } catch (e) {
        log('[' + (i + 1) + '/' + list.length + '] ' + name + ' 读取失败：' + ((e && e.message) || e));
        continue;
      }
      if (data.err || !data.n) {
        log('[' + (i + 1) + '/' + list.length + '] ' + name + ' 无问答题');
        continue;
      }
      const sec = sectionOf(name);
      const entries = [];
      for (const row of data.rows) {
        const prompt = (row.before && row.before.length > 12) ? row.before : (data.questions[row.i - 1] || '');
        const ans = bank.deriveAnswer(row.key);
        entries.push({ prompt: prompt, answer: ans, modelKey: row.key, unit: r.unit, section: sec, idx: row.i });
        if (ans) bank.upsert({ prompt: prompt, answer: ans, modelKey: row.key, unit: r.unit, section: sec, idx: row.i, origin: 'harvest', source: 'welearn-key' });
      }
      const withAns = entries.filter(e => e.answer).length;
      found.push({ sco: r.sco, name: name, unit: r.unit, section: sec, entries: entries });
      log('[' + (i + 1) + '/' + list.length + '] ' + name + '  问答题 ' + entries.length + ' 个，可直答 ' + withAns + ' 个');
    }
  } finally {
    try { await sess.c.cmd('Page.navigate', { url: catalogUrl() }, 6000); } catch (e) { }
    try { sess.c.close(); } catch (e) { }
  }

  let hist = [];
  try { hist = JSON.parse(fs.readFileSync(dataFile('harvest.json'), 'utf8')); } catch (e) { hist = []; }
  for (const f of found) {
    const i = hist.findIndex(x => x.sco === f.sco);
    if (i >= 0) hist[i] = f; else hist.push(f);
  }
  fs.writeFileSync(dataFile('harvest.json'), JSON.stringify(hist, null, 1));

  const st = bank.stats();
  const short = hist.reduce((a, f) => a + f.entries.filter(e => !e.answer).length, 0);
  log('=== 采集完成 ===');
  log('问答题页累计 ' + hist.length + ' 个；答案库共 ' + st.total + ' 条（人工 ' + st.manual + ' / 采集 ' + st.auto + '）');
  if (short) log('其中 ' + short + ' 个空只有「Answers will vary.」没有示例，需人工补充（见 harvest.json）');
  log('答案库文件：' + bank.FILE());
  return { pages: hist.length, entries: st.total };
}

module.exports = { harvest, readOne, openCatalog, sectionOf };
