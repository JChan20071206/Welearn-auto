// 补学时：把所选单元的平台「学习时长」补到目标分钟数
//
// 事实依据（2026-12 实测）：
//   1) 平台的学习时长 = 该单元所有学习项「用时」之和（目录里每项都显示「用时 mm:ss」）；
//   2) 已经提交/打勾的项重新打开停留，用时按真实墙钟 1:1 累加（12s → 停留 120s → 132s）；
//   3) 同一时刻只有前台标签页在计时，后台标签页会被浏览器限流（并行挂时长无效）。
// 本模块只「打开页面等时间」，不点 Submit、不改动任何作答，因此不影响成绩。
const cdp = require('./cdp');
const catalog = require('./catalog');
const { openCatalog } = require('./harvest');

const sleep = cdp.sleep;

function timeOf(txt) {
  const m = String(txt || '').match(/用时\s*(\d+):(\d+)/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

function fmt(sec) {
  const s = Math.max(0, Math.round(sec));
  return Math.floor(s / 60) + '分' + String(s % 60).padStart(2, '0') + '秒';
}

// 按单元汇总「用时」，并挑出已打勾（icon 为 fa-check-circle-o）的项作为可停留目标
function unitSums(rows) {
  const per = {};
  for (const r of rows) {
    if (!r || !r.unit) continue;
    per[r.unit] = per[r.unit] || { sec: 0, items: [] };
    const t = timeOf(r.text);
    per[r.unit].sec += t;
    if (r.sco && /fa-check-circle-o/.test(r.icon || '')) {
      per[r.unit].items.push({ sco: r.sco, sec: t, text: r.text });
    }
  }
  return per;
}

function readableUnitSecs(per) {
  return Object.keys(per).map(Number).sort((a, b) => a - b)
    .map(u => 'U' + u + ' ' + fmt(per[u].sec)).join('，');
}

// 打开某个学习项并停留 ms 毫秒（中途按 2 秒粒度检查 abort）
async function openAndDwell(c, sco, ms, abort) {
  const clicked = await c.js(
    `(()=>{const li=[...document.querySelectorAll('li[onclick]')].find(x=>(x.getAttribute('onclick')||'').includes(${JSON.stringify(sco)}));if(!li)return 'not-found';li.click();return 'clicked'})()`,
    8000
  );
  if (clicked !== 'clicked') return false;
  const t0 = Date.now();
  let arrived = false;
  while (Date.now() - t0 < 25000) {
    await sleep(1000);
    const href = await c.js('location.href', 6000).catch(() => '');
    if (href && href.includes(sco)) { arrived = true; break; }
  }
  if (!arrived) return false;
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (abort && abort.isStopped()) break;
    await sleep(Math.min(2000, Math.max(200, end - Date.now())));
  }
  return true;
}

// 主入口：返回 { per, reached, gained }
// opts: { units, targetMin, sliceSec, abort, log, onTick }
async function farmTime(opts) {
  const o = opts || {};
  const targetMin = Math.max(1, Number(o.targetMin) || 60);
  const targetSec = targetMin * 60;
  const sliceSec = Math.max(30, Number(o.sliceSec) || 150);
  const abort = o.abort;
  const log = o.log || (() => { });
  const onTick = o.onTick || (() => { });

  const tab = await catalog.ensureCatalogTab();
  let c = await cdp.connect(tab.webSocketDebuggerUrl);
  await openCatalog({ c });
  let rows = await catalog.dumpRows();
  if (!rows || !rows.length) { log('补学时：读不到平台目录，跳过', 'warn'); return null; }

  let per = unitSums(rows);
  const allUnits = Object.keys(per).map(Number).sort((a, b) => a - b);
  const want = allUnits.filter(u => per[u].sec < targetSec);
  log('学习时长（平台口径）：' + readableUnitSecs(per));
  if (!want.length) { log('各单元学习时长均已达标（目标 ' + targetMin + ' 分钟），无需补'); return { per, reached: true, gained: 0 }; }
  log('需补学时的单元：' + want.map(u => 'U' + u + '（还差 ' + fmt(targetSec - per[u].sec) + '）').join('，'));
  log('补学时只打开学习页停留，不提交、不改动任何作答；期间请不要关闭浏览器窗口');

  const extraRounds = {};
  const used = new Set();
  let lastSco = '';
  let round = 0;
  let gained = 0;

  while (!(abort && abort.isStopped())) {
    const open = want.filter(u => targetSec - per[u].sec > 30);
    if (!open.length) break;
    // 缺口最大的单元优先
    open.sort((a, b) => (targetSec - per[b].sec) - (targetSec - per[a].sec));
    const u = open[0];
    const gap = targetSec - per[u].sec;

    // 轮换学习项：优先没停过的，其次停得最少的；跳过上一轮刚用过的
    let items = per[u].items.filter(x => x.sco !== lastSco && !used.has(x.sco));
    if (!items.length) { used.clear(); items = per[u].items.filter(x => x.sco !== lastSco); }
    if (!items.length) { log('U' + u + ' 没有可用于停留的已打勾项，跳过该单元', 'warn'); want.splice(want.indexOf(u), 1); continue; }
    items.sort((a, b) => (extraRounds[a.sco] || 0) - (extraRounds[b.sco] || 0) || a.sec - b.sec);
    const it = items[0];
    const dwell = Math.min(sliceSec, Math.max(45, Math.ceil(gap))) * 1000;

    round++;
    const label = String(it.text).replace(/开始学习.*/, '').replace(/\s+/g, ' ').trim().slice(0, 24) || it.sco;
    log('[补学时 ' + round + '] U' + u + ' 还差 ' + fmt(gap) + ' → 打开「' + label + '」停留 ' + Math.round(dwell / 1000) + 's');
    onTick({ unit: u, gap, label, round });

    try {
      await openAndDwell(c, it.sco, dwell, abort);
      try { await c.js('location.href="about:blank"', 5000); } catch (e) { }
      await sleep(1200);
      await openCatalog({ c });
      rows = await catalog.dumpRows();
    } catch (e) {
      log('补学时本轮异常：' + ((e && e.message) || e) + '（重连后继续）', 'warn');
      try {
        const t2 = await catalog.ensureCatalogTab();
        c = await cdp.connect(t2.webSocketDebuggerUrl);
        await openCatalog({ c });
        rows = await catalog.dumpRows();
      } catch (e2) { await sleep(5000); continue; }
    }

    const per2 = unitSums(rows);
    const d = per2[u].sec - per[u].sec;
    if (d > 0) gained += d;
    per = per2;
    extraRounds[it.sco] = (extraRounds[it.sco] || 0) + 1;
    used.add(it.sco);
    lastSco = it.sco;
    log('   U' + u + ' ' + fmt(per[u].sec) + ' / ' + targetMin + ' 分   本轮 +' + Math.round(d) + 's');
  }

  if (abort && abort.isStopped()) log('补学时被终止（已加的时长平台已记录，下次会接着补）', 'warn');
  const reached = allUnits.every(u => per[u].sec >= targetSec);
  log('补学时结束：' + readableUnitSecs(per) + (reached ? ' ✅ 全部达标' : '（仍有单元未达标）'));
  return { per, reached, gained };
}

module.exports = { farmTime, unitSums, timeOf, fmt };
