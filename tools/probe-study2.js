// 一次性实测：两个学习项同时在两个标签页里停留，是否都会加「用时」（并行挂时长可行性）
// 用法：node tools/probe-study2.js [unit] [停留秒数]
const cdp = require('../src/cdp');
const catalog = require('../src/catalog');
const edge = require('../src/edge');
const driver = require('../src/driver');
const { openCatalog } = require('../src/harvest');

const sleep = cdp.sleep;
const unit = Number(process.argv[2]) || 6;
const dwell = Number(process.argv[3]) || 90;

const timeOf = txt => {
  const m = String(txt || '').match(/用时\s*(\d+):(\d+)/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};

async function openItemIn(c, sco) {
  const clicked = await c.js(`(()=>{const li=[...document.querySelectorAll('li[onclick]')].find(x=>(x.getAttribute('onclick')||'').includes(${JSON.stringify(sco)}));if(!li)return 'not-found';li.click();return 'clicked'})()`, 8000);
  if (clicked !== 'clicked') return { err: clicked };
  for (let i = 0; i < 25; i++) {
    await sleep(1000);
    const href = await c.js('location.href', 6000);
    if (href && href.includes(sco)) return { href };
  }
  return { err: 'nav-timeout', href: await c.js('location.href', 6000) };
}

(async () => {
  await edge.ensure();
  if (!(await driver.ensureLogin({ wait: false }))) { console.log('未登录'); process.exit(1); }

  let rows = await catalog.dumpRows();
  const cands = rows.filter(r => r.sco && r.unit === unit && timeOf(r.text) > 0);
  if (cands.length < 2) { console.log('候选不足'); process.exit(1); }
  cands.sort((a, b) => timeOf(a.text) - timeOf(b.text));
  const A = cands[0], B = cands[1];
  const beforeA = timeOf(A.text), beforeB = timeOf(B.text);
  console.log('A: ' + A.text.replace(/\s+/g, ' ').slice(0, 30) + ' 用时 ' + beforeA + 's');
  console.log('B: ' + B.text.replace(/\s+/g, ' ').slice(0, 30) + ' 用时 ' + beforeB + 's');

  const tab1 = await catalog.ensureCatalogTab();
  const c1 = await cdp.connect(tab1.webSocketDebuggerUrl);
  await openCatalog({ c: c1 });
  const r1 = await openItemIn(c1, A.sco);
  console.log('A 打开：' + JSON.stringify(r1).slice(0, 120));

  const tab2 = await cdp.newTab(r1.href ? r1.href.replace(A.sco, B.sco) : 'about:blank');
  const c2 = await cdp.connect(tab2.webSocketDebuggerUrl);
  await sleep(3000);
  const href2 = await c2.js('location.href', 6000);
  console.log('B 标签页：' + href2);

  console.log('两个标签页同时停留 ' + dwell + ' 秒…');
  await sleep(dwell * 1000);

  try { await c2.cmd('Page.close', {}, 4000); } catch (e) { }
  await cdp.newTab('about:blank');
  await openCatalog({ c: c1 });
  rows = await catalog.dumpRows();
  const a2 = timeOf((rows.find(r => r.sco === A.sco) || {}).text);
  const b2 = timeOf((rows.find(r => r.sco === B.sco) || {}).text);
  console.log('A 差值：' + (a2 - beforeA) + 's    B 差值：' + (b2 - beforeB) + 's');
  console.log((a2 - beforeA > 30 && b2 - beforeB > 30) ? '结论：并行【有效】，可以多标签页挂时长 ✅' : '结论：并行【无效】或只有一个生效 ❌');
  process.exit(0);
})().catch(e => { console.error('失败：' + (e && e.message)); process.exit(1); });
