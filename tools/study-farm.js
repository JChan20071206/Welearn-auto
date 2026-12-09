// 补学时（挂时长）：把指定单元「用时合计」补到目标分钟数
//
// 原理：平台的学习时长 = 该单元所有学习项的「用时」之和；已提交的项重新打开停留，
//       用时按真实墙钟时间 1:1 累加（实测 12s 停留 120s → 132s）。本脚本只停留、不提交，
//       不改动任何作答结果，因此不影响成绩。
//
// 用法：
//   node tools/study-farm.js                     补所有不足 60 分钟的单元
//   node tools/study-farm.js --units 6,7,8       只补指定单元
//   node tools/study-farm.js --target 60         目标分钟（默认 60）
//   node tools/study-farm.js --slice 180         每项停留秒数（默认 180）
//   node tools/study-farm.js --budget 150        本次最多挂多少分钟（默认 150，到时退出可再跑）
//
// 可随时 Ctrl+C 或建一个 data/study-stop 文件让它自己收工；重跑会自动接着补。
const fs = require('fs');
const path = require('path');
const cdp = require('../src/cdp');
const catalog = require('../src/catalog');
const edge = require('../src/edge');
const driver = require('../src/driver');
const { openCatalog } = require('../src/harvest');
const { DATA } = require('../src/config');

const sleep = cdp.sleep;
const argv = process.argv.slice(2);
const argOf = (name, def) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
};
const unitsArg = String(argOf('units', '')).trim();
const targetMin = Number(argOf('target', 60)) || 60;
const slice = Math.max(30, Number(argOf('slice', 180)) || 180);
const budgetMin = Number(argOf('budget', 150)) || 150;
const targetSec = targetMin * 60;
const budgetMs = budgetMin * 60 * 1000;
const stopFile = path.join(DATA, 'study-stop');
const logFile = path.join(DATA, 'study-farm.log');

const log = s => {
  const line = '[' + new Date().toTimeString().slice(0, 8) + '] ' + s;
  console.log(line);
  try { fs.appendFileSync(logFile, line + '\n'); } catch (e) { }
};
const timeOf = txt => {
  const m = String(txt || '').match(/用时\s*(\d+):(\d+)/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};
const fmt = s => Math.floor(s / 60) + '分' + String(Math.round(s % 60)).padStart(2, '0') + '秒';

function unitSums(rows) {
  const per = {};
  for (const r of rows) {
    if (!r) continue;
    per[r.unit] = per[r.unit] || { sec: 0, items: [] };
    const t = timeOf(r.text);
    per[r.unit].sec += t;
    if (r.sco && /fa-check-circle-o/.test(r.icon || '')) per[r.unit].items.push({ sco: r.sco, sec: t, text: r.text });
  }
  return per;
}

async function openItem(c, sco, ms) {
  const clicked = await c.js(`(()=>{const li=[...document.querySelectorAll('li[onclick]')].find(x=>(x.getAttribute('onclick')||'').includes(${JSON.stringify(sco)}));if(!li)return 'not-found';li.click();return 'clicked'})()`, 8000);
  if (clicked !== 'clicked') return false;
  const t0 = Date.now();
  while (Date.now() - t0 < 25000) {
    await sleep(1000);
    const href = await c.js('location.href', 6000);
    if (href && href.includes(sco)) { await sleep(ms); return true; }
  }
  return false;
}

(async () => {
  await edge.ensure();
  if (!(await driver.ensureLogin({ wait: false }))) { log('登录状态无效，请先登录学习平台'); process.exit(1); }

  const tab = await catalog.ensureCatalogTab();
  let c = await cdp.connect(tab.webSocketDebuggerUrl);
  await openCatalog({ c });
  let rows = await catalog.dumpRows();
  let per = unitSums(rows);
  const allUnits = Object.keys(per).map(Number).sort((a, b) => a - b);
  const want = unitsArg
    ? unitsArg.split(',').map(s => Number(s.trim())).filter(n => n > 0)
    : allUnits.filter(u => per[u].sec < targetSec);

  log('目标 ' + targetMin + ' 分钟/单元，本次预算 ' + budgetMin + ' 分钟');
  for (const u of allUnits) {
    const gap = targetSec - per[u].sec;
    log('U' + u + ' 当前 ' + fmt(per[u].sec) + (gap > 0 ? '，还差 ' + fmt(gap) : '，已达标'));
  }
  if (!want.length) { log('没有需要补的单元'); process.exit(0); }

  // 每项的“额外停留”轮转计数，避免把某一项堆成超长用时
  const extraRounds = {};
  const usedLast = new Set();
  const t0 = Date.now();
  let round = 0;
  let lastSco = '';

  while (true) {
    if (fs.existsSync(stopFile)) { log('检测到 data/study-stop，收工'); break; }
    if (Date.now() - t0 > budgetMs) { log('达到本次预算，先停（重跑接着补）'); break; }

    // 挑缺口最大的单元
    const open = want.filter(u => targetSec - per[u].sec > 30);
    if (!open.length) { log('全部达标，收工'); break; }
    open.sort((a, b) => (targetSec - per[b].sec) - (targetSec - per[a].sec));
    const u = open[0];
    const gap = targetSec - per[u].sec;
    // 轮换：优先没用过的项，其次用得最少的；跳过上一轮刚用过的
    const items = per[u].items.slice()
      .filter(x => x.sco !== lastSco && !usedLast.has(x.sco))
      .sort((a, b) => (extraRounds[a.sco] || 0) - (extraRounds[b.sco] || 0) || a.sec - b.sec);
    if (!items.length) { usedLast.clear(); continue; }
    const it = items[0];
    const dwell = Math.min(slice, Math.max(45, gap)) * 1000;

    round++;
    log('#' + round + ' U' + u + ' 缺口 ' + fmt(gap) + ' → 打开「' + String(it.text).replace(/\s+/g, ' ').slice(0, 24) + '」停留 ' + Math.round(dwell / 1000) + 's');

    try {
      await openItem(c, it.sco, dwell);
      // 先离开页面让平台把用时写回，再回目录核对
      try { await c.js('location.href="about:blank"', 5000); } catch (e) { }
      await sleep(1500);
      await openCatalog({ c });
      rows = await catalog.dumpRows();
    } catch (e) {
      log('  本轮异常：' + ((e && e.message) || e) + '（重连后继续）');
      try {
        const tab2 = await catalog.ensureCatalogTab();
        c = await cdp.connect(tab2.webSocketDebuggerUrl);
        await openCatalog({ c });
        rows = await catalog.dumpRows();
      } catch (e2) { log('  重连失败：' + ((e2 && e2.message) || e2)); await sleep(5000); continue; }
    }
    const per2 = unitSums(rows);
    const gained = per2[u].sec - per[u].sec;
    per = per2;
    extraRounds[it.sco] = (extraRounds[it.sco] || 0) + 1;
    lastSco = it.sco;
    if (Object.keys(extraRounds).length >= 3) usedLast.clear();
    usedLast.add(it.sco);
    log('   U' + u + ' ' + fmt(per[u].sec) + '/' + targetMin + '分  本轮 +' + Math.round(gained) + 's  已挂 ' + Math.round((Date.now() - t0) / 60000) + ' 分钟');
  }

  log('=== 结束 ===');
  for (const u of allUnits) log('U' + u + '：' + fmt(per[u].sec) + (per[u].sec >= targetSec ? ' ✅' : '（不足）'));
  process.exit(0);
})().catch(e => { console.error('失败：' + ((e && e.message) || e)); process.exit(1); });
