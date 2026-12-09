// 一次性实测：已提交（已打勾）的学习项，重新打开停留是否会给「用时」加时长
// 用法：node tools/probe-study.js [unit] [停留秒数]
// 只停留，不点 Submit；不改变任何作答结果
const cdp = require('../src/cdp');
const catalog = require('../src/catalog');
const edge = require('../src/edge');
const driver = require('../src/driver');
const { openCatalog } = require('../src/harvest');

const sleep = cdp.sleep;
const unit = Number(process.argv[2]) || 6;
const dwell = Number(process.argv[3]) || 120;

const timeOf = txt => {
  const m = String(txt || '').match(/用时\s*(\d+):(\d+)/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};
const fmt = s => Math.floor(s / 60) + '分' + String(s % 60).padStart(2, '0') + '秒';

(async () => {
  await edge.ensure();
  const ok = await driver.ensureLogin({ wait: false });
  if (!ok) { console.log('登录状态无效，请先登录'); process.exit(1); }

  let rows = await catalog.dumpRows();
  const cands = rows.filter(r => r.sco && r.unit === unit && /fa-check-circle-o/.test(r.icon || '') && timeOf(r.text) > 0);
  if (!cands.length) { console.log('U' + unit + ' 没找到已打勾且有计时的项'); process.exit(1); }
  // 取用时最短的一项，避免干扰大的项
  cands.sort((a, b) => timeOf(a.text) - timeOf(b.text));
  const row = cands[0];
  const before = timeOf(row.text);
  console.log('测试项：U' + row.unit + ' ' + row.text.replace(/\s+/g, ' ').slice(0, 40) + '  sco=' + row.sco);
  console.log('打开前用时：' + fmt(before));

  const catTab = await catalog.ensureCatalogTab();
  const c = await cdp.connect(catTab.webSocketDebuggerUrl);
  await openCatalog({ c });
  const clicked = await c.js(`(()=>{const li=[...document.querySelectorAll('li[onclick]')].find(x=>(x.getAttribute('onclick')||'').includes(${JSON.stringify(row.sco)}));if(!li)return 'not-found';li.click();return 'clicked'})()`, 8000);
  console.log('点击：' + clicked);
  for (let i = 0; i < 20; i++) {
    await sleep(1000);
    const href = await c.js('location.href', 6000);
    if (href && href.includes(row.sco)) break;
  }
  const locked = await c.js(`(()=>{const f=document.querySelector('iframe[name=contentFrame]');const d=f?f.contentDocument:document;const b=[...d.querySelectorAll('button')];return JSON.stringify({sub:b.some(x=>x.textContent.trim()==='Submit'&&x.offsetParent!==null),res:b.some(x=>x.textContent.trim()==='Reset'&&x.offsetParent!==null)})})()`, 8000);
  console.log('页面状态：' + locked + '（不提交，只停留）');

  console.log('停留 ' + dwell + ' 秒…');
  await sleep(dwell * 1000);

  await openCatalog({ c });
  rows = await catalog.dumpRows();
  const after = rows.find(r => r.sco === row.sco);
  const now = timeOf(after && after.text);
  console.log('回到目录后用时：' + fmt(now));
  console.log('差值：' + (now - before >= 0 ? '+' : '') + (now - before) + ' 秒');
  console.log(now > before ? '结论：重新打开停留【会】增加用时 ✅' : '结论：重新打开停留【不会】增加用时 ❌');
  process.exit(0);
})().catch(e => { console.error('失败：' + (e && e.message)); process.exit(1); });
