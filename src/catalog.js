// 课程目录：打开目录页、抓取条目状态、计算进度、生成待办队列
const fs = require('fs');
const cdp = require('./cdp');
const { cfg, catalogUrl, dataFile, nowStr } = require('./config');
const { log } = require('./logger');

const sleep = cdp.sleep;

async function ensureCatalogTab() {
  // 复用已有目录页；没有就把遗留空白页导航过去，都没有才新开
  const tab = await cdp.ensureTab(/course_info\.aspx/i, catalogUrl());
  let c = await cdp.connect(tab.webSocketDebuggerUrl);
  const href = await c.js('location.href', 5000);
  if (!/course_info\.aspx/.test(href || '')) {
    await c.cmd('Page.navigate', { url: catalogUrl() }, 8000);
    await sleep(6000);
  }
  c.close();
  return (await cdp.list()).find(t => t.id === tab.id) || tab;
}

async function loggedIn() {
  // v2.2 学生首页(index)也算登录态：扫描课程会把标签页停在 index.aspx，
  // 旧版只认 course_info.aspx，一扫描就误判成「未登录」。
  const tab = (await cdp.list()).find(t => /student\/(index|course_info)\.aspx/i.test(t.url));
  if (!tab) return false;
  const c = await cdp.connect(tab.webSocketDebuggerUrl);
  const r = await c.js(`(()=>{
    const t = document.body ? document.body.innerText : '';
    if (/\\u9000\\u51fa/.test(t)) return 'yes';                 // 有「退出」= 已登录
    if (/\\u6211\\u7684\\u8bfe\\u7a0b/.test(t)) return 'yes';     // 学生首页的「我的课程」
    if (/\\u5bc6\\u7801|Sign in|Log in/i.test(t)) return 'no';   // 有密码框/登录字样 = 未登录
    if (/\\u767b\\u5f55/i.test(location.href)) return 'no';
    if (document.querySelector('li[onclick]')) return 'yes';
    return 'no';
  })()`, 8000);
  c.close();
  return r === 'yes';
}

// 展开所有单元并抓取每条学习项的状态
// v2.2：首屏/网络慢时目录可能还没渲染完，读一次就下结论会得到空目录或残缺目录
//（表现为「本次待处理 0 项」或漏刷）。这里读不到就重试，最多 3 次。
async function dumpRows() {
  const tab = await ensureCatalogTab();
  const c = await cdp.connect(tab.webSocketDebuggerUrl);
  const expand = `(()=>{[...document.querySelectorAll('h4.panel-title')].forEach(h=>{const a=h.querySelector('a[href^="#collapse"]');if(!a)return;const p=document.querySelector(a.getAttribute('href'));if(p&&!p.classList.contains('in'))a.click()});return 'ok'})()`;
  const expr = `(()=>{const out=[];const hs=[...document.querySelectorAll('h4.panel-title')];
    hs.forEach(h=>{const m=h.textContent.match(/Unit\\s*(\\d+)/i);if(!m)return;const unit=parseInt(m[1]);
      const a=h.querySelector('a[href^="#collapse"]');if(!a)return;const p=document.querySelector(a.getAttribute('href'));if(!p)return;
      [...p.querySelectorAll('li[onclick]')].forEach((li,idx)=>{const oc=li.getAttribute('onclick')||'';const sm=oc.match(/ITEM-[0-9a-fA-F-]+/);
        const icon=li.querySelector('i,span[class*=icon],img');const txt=li.textContent.replace(/\\s+/g,' ').trim();
        out.push({unit:unit,idx:idx,sco:sm?sm[0]:'',icon:icon?((icon.className||'')+'|'+(icon.getAttribute('src')||'')):'',text:txt.slice(0,120)})})});
    return JSON.stringify(out)})()`;
  let rows = [];
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) {
        await sleep(1500);
        try { await c.js(expand, 8000); } catch (e) { }
      } else {
        await c.js(expand, 8000);
        await sleep(1200);
      }
      let cur = [];
      const raw = await c.js(expr, 20000);
      try { cur = JSON.parse(raw || '[]'); } catch (e) { cur = []; }
      if (cur.length > rows.length) rows = cur;
      if (rows.length) break;
      log('目录暂未读到条目，等待页面渲染后重试（第 ' + (attempt + 1) + '/3 次）', 'warn');
    }
  } finally {
    try { c.close(); } catch (e) { }
  }
  fs.writeFileSync(dataFile('status-rows.json'), JSON.stringify(rows, null, 1));
  return rows;
}

const isDone = r => /check-circle|fa-check|checked/i.test(r.icon);
const isLocked = r => /fa-ban|fa-lock/i.test(r.icon);

// v2.2 进度统计口径：
//   total = 该单元目录里的全部条目（含「未开放」的考核/小节），done = 已打勾的项；
//   所以 30 / 33 里的 3 就是未开放的那几项 —— 分母和平台目录一致，不会因为排除未开放项而虚报 100%。
//   locked 单独回报，界面在完成数底下标注「N 未开放」（为 0 时不显示）。
function progress(rows, units) {
  const out = [];
  for (const u of units) {
    const rs = rows.filter(r => r.unit === u);
    const items = rs.filter(r => r.sco && !isLocked(r));
    const locked = rs.filter(r => isLocked(r)).length;
    const total = rs.filter(r => r.sco || isLocked(r)).length;
    if (!total) continue;
    out.push({ unit: u, done: items.filter(isDone).length, total: total, locked: locked });
  }
  return out;
}

function buildQueue(rows, units, skip, mode) {
  const items = rows
    .filter(r => r.sco && !isDone(r) && !isLocked(r) && units.includes(r.unit) && !shouldSkip(skip[r.sco], mode))
    .map(r => ({
      sco: r.sco,
      unit: r.unit,
      name: ('U' + r.unit + ' ' + String(r.text).replace(/开始学习.*/, '').replace(/\s+/g, ' ').trim()).slice(0, 40)
    }));
  const q = { items, cursor: 0, built: new Date().toISOString() };
  writeJsonAtomic(dataFile('queue.json'), q);
  return q;
}

// v2.2 终结状态只剩「程序确实不该再做」的两类：
// writing（口语/写作，没有可判定内容）与 locked（平台锁定）。
// submitted / passive 不做终结：平台目录行才是事实来源 —— 平台没打勾说明这次作答没被记录
//（换班、成绩重置、考核未开放等），必须重做。重试上限由 tries 控制，防止永远不打勾的页死循环。
const FINAL = new Set(['writing', 'locked']);
// 每次题型适配改动后递增：旧版本记下的重试计数不再生效，失败过的页重新获得机会
const RETRY_REV = '2.2';

// v2.2 重试计数分两类，避免「浏览器抽风」把题永久烧掉：
//   业务性失败（题目本身做不了 / 答案缺失 / 有空没填）→ tries，最多 3 次
//   环境性失败（浏览器崩溃、页面没加载出来）→ ftries，最多 8 次，且不计入业务上限
const BUSINESS_FAIL = new Set(['incomplete', 'map_fail', 'no_submit', 'unknown_structure', 'manual']);
const INFRA_FAIL = new Set(['error', 'launch_fail', 'load_fail', 'no_body']);
const MAX_TRIES = 3;
const MAX_FTRIES = 8;

function failCounts(note) {
  if (!note || typeof note !== 'object' || note.v !== RETRY_REV) return { tries: 0, ftries: 0 };
  return { tries: Number(note.tries || 0), ftries: Number(note.ftries || 0) };
}

function shouldSkip(note, mode) {
  if (!note) return false;
  const st = typeof note === 'string' ? 'legacy' : note.status;
  if (st === 'legacy' || FINAL.has(st)) return true;
  // 问答页被「只做客观题」模式跳过：该模式下不必再打开它；
  // 换成「主客观都做」时要重新排队，否则这些页永远做不了
  if (st === 'subjective_skip') return mode !== 'both';
  const c = failCounts(note);
  return c.tries >= MAX_TRIES || c.ftries >= MAX_FTRIES;
}

function readQueue() { try { return JSON.parse(fs.readFileSync(dataFile('queue.json'), 'utf8')); } catch (e) { return null; } }
function writeQueue(q) { writeJsonAtomic(dataFile('queue.json'), q); }

// 原子写：先写 .tmp 再 rename，避免写到一半被杀进程/断电把 done.json 写坏
//（写坏了 readDone 会返回 {}，等于所有进度清零、下次全部重刷）
function writeJsonAtomic(file, obj) {
  const txt = JSON.stringify(obj, null, 1);
  const tmp = file + '.tmp';
  try {
    fs.writeFileSync(tmp, txt);
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.writeFileSync(file, txt); } catch (e2) { }
    try { fs.unlinkSync(tmp); } catch (e3) { }
  }
}

const doneFile = () => dataFile('done.json');
function readDone() { try { return JSON.parse(fs.readFileSync(doneFile(), 'utf8')); } catch (e) { return {}; } }
// note 可以是对象 {status, acc, name}，也兼容旧版的字符串写法。
// v2.2：业务失败与浏览器故障分开计数；成功（submitted/passive/locked）后计数清零，
// 这样一次浏览器抽风不会把这道题永久烧掉，也不再出现「跑了几轮题目自己消失」。
function markDone(sco, note) {
  const d = readDone();
  const at = nowStr();
  const prev = d[sco];
  const status = typeof note === 'string' ? 'legacy' : note.status;
  const c = failCounts(prev);
  let tries = c.tries, ftries = c.ftries;
  if (BUSINESS_FAIL.has(status)) tries++;
  else if (INFRA_FAIL.has(status)) ftries++;
  else if (['submitted', 'passive', 'locked'].includes(status)) { tries = 0; ftries = 0; }
  const base = typeof note === 'string' ? { status: 'legacy', note: note } : Object.assign({}, note);
  d[sco] = Object.assign(base, {
    at: at, tries: tries, ftries: ftries, v: RETRY_REV,
    gaveUp: BUSINESS_FAIL.has(status) && tries >= MAX_TRIES
  });
  writeJsonAtomic(doneFile(), d);
}

// ---------- v1.9 课程扫描：从学生首页抓取账号下全部课程（cid/classId/名称） ----------
async function scanCourses() {
  const idxUrl = 'https://welearn.sflep.com/student/index.aspx';
  let tab = (await cdp.list()).find(t => /student\/(index|course_info)\.aspx/i.test(t.url));
  if (!tab) { tab = await cdp.newTab(idxUrl); await sleep(3500); }
  const c = await cdp.connect(tab.webSocketDebuggerUrl);
  try {
    const cur = await c.js('location.href', 5000);
    if (!/student\/index\.aspx/i.test(cur || '')) {
      await c.cmd('Page.navigate', { url: idxUrl }, 10000);
      await sleep(4500);
    } else {
      await sleep(2500);   // 已在首页时课程卡片可能是异步加载的，等一下再读
    }
    // v2.2 只取「我的课程」里的入口（course_info.aspx?cid=）：
    // 学生首页还有一大堆 /course/courselist.aspx?cid= 的教材链接（78 个），
    // 全抓会列出 79 门“假课程”；同一门课卡片里有图片链接和标题链接两个 a，按 cid 合并取带名字的那个。
    const expr = `(()=>{const map={};const clean=s=>String(s||'').replace(/\\s+/g,' ').trim();
      [...document.querySelectorAll("a[href*='course_info.aspx']")].forEach(a=>{
        const href=a.getAttribute('href')||'';
        const cm=href.match(/cid=(\\d+)/i);if(!cm)return;
        const km=href.match(/classid=(\\d+)/i);
        const img=a.querySelector('img');
        const name=clean((a.textContent||'')+' '+(img?(img.getAttribute('alt')||''):''));
        const key=cm[1]+'-'+(km?km[1]:'');
        const placeholder=/^(继续学习|进入学习|开始学习|进入课程|)$/.test(name);
        if(!map[key]||(!placeholder&&map[key].placeholder))
          map[key]={cid:cm[1],classId:km?km[1]:'',name:name||('cid='+cm[1]),placeholder:placeholder};
      });
      return JSON.stringify(Object.values(map).map(x=>({cid:x.cid,classId:x.classId,name:x.name.slice(0,60)})))})()`;
    const raw = await c.js(expr, 15000);
    let list = [];
    try { list = JSON.parse(raw || '[]'); } catch (e) { }
    // 课程卡片异步渲染时第一次可能读空，等一下重试
    for (let attempt = 0; attempt < 2 && !list.length; attempt++) {
      await sleep(2000);
      const again = await c.js(expr, 15000);
      try { list = JSON.parse(again || '[]'); } catch (e) { }
    }
    return list;
  } finally {
    try { c.close(); } catch (e) { }
  }
}

module.exports = { ensureCatalogTab, loggedIn, dumpRows, progress, buildQueue, readQueue, writeQueue, readDone, markDone, isDone, isLocked, shouldSkip, FINAL, scanCourses };
