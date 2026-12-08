// 一次性排错工具：打开指定学习项，截图 + 导出题目结构
// 用法：node tools/probe-page.js <unit> <题名关键字> [输出名]
const fs = require('fs');
const path = require('path');
const cdp = require('../src/cdp');
const catalog = require('../src/catalog');
const edge = require('../src/edge');
const driver = require('../src/driver');
const { openCatalog } = require('../src/harvest');
const { SHOTS } = require('../src/config');

const sleep = cdp.sleep;
const unit = Number(process.argv[2]);
const kw = process.argv[3] || '';
const tag = process.argv[4] || 'probe';

(async () => {
  await edge.ensure();
  await driver.ensureLogin();
  const rows = await catalog.dumpRows();
  const row = rows.find(r => r.sco && r.unit === unit && new RegExp(kw, 'i').test(r.text));
  if (!row) { console.log('没找到匹配项'); process.exit(1); }
  console.log('目标：U' + row.unit + ' ' + row.text.slice(0, 40) + '  ' + row.sco);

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
  await sleep(3500);
  try {
    await c.js(`(()=>{const f=document.querySelector('iframe[name=contentFrame]');const d=f?f.contentDocument:document;const kb=[...d.querySelectorAll('button')].find(b=>/^Key$/i.test(b.textContent.trim()));if(kb)kb.click();})()`, 8000);
    await sleep(800);
  } catch (e) { }

  fs.mkdirSync(SHOTS, { recursive: true });
  const file = path.join(SHOTS, 'probe-' + tag + '.png');
  const ok = await cdp.screenshotPage(catTab.webSocketDebuggerUrl, file);
  console.log('截图：' + (ok ? file : '失败'));

  const expr = `(()=>{const f=document.querySelector('iframe[name=contentFrame]');const d=f?f.contentDocument:document;
    const clean=s=>String(s||'').replace(/\\s+/g,' ').trim();
    const items=[...d.querySelectorAll('et-item')].map((it,i)=>({i:i,text:clean(it.innerText).slice(0,600)}));
    const stems=[...d.querySelectorAll('et-stem')].map(s=>clean(s.textContent));
    const choices=[...d.querySelectorAll('et-choice')].map((el,i)=>({i:i,vis:!!el.offsetParent,
      opts:[...el.querySelectorAll('li,.wrapper span[ng-click]')].map(l=>({t:clean(l.textContent).slice(0,60),k:l.classList.contains('key')}))}));
    const tofs=[...d.querySelectorAll('et-tof')].map((el,i)=>({i:i,opts:[...el.querySelectorAll('.controls span')].map(s=>({t:clean(s.textContent),k:s.classList.contains('key')}))}));
    const scripts=[...d.querySelectorAll('et-script')].map((x,i)=>({i:i,text:clean(x.textContent)}));
    const body=clean(d.body.innerText).slice(0,1500);
    return JSON.stringify({stems,choices,tofs,items,scripts,body})})()`;
  const raw = await c.js(expr, 15000);
  const out = path.join(SHOTS, 'probe-' + tag + '.json');
  fs.writeFileSync(out, raw || '{}');
  console.log('结构：' + out);
  try {
    const j = JSON.parse(raw || '{}');
    console.log('题干：' + JSON.stringify(j.stems).slice(0, 600));
    console.log('选择：' + JSON.stringify(j.choices).slice(0, 1200));
    console.log('判断：' + JSON.stringify(j.tofs).slice(0, 600));
    console.log('正文：' + String(j.body || '').slice(0, 800));
    if (j.scripts && j.scripts.length) console.log('听力稿：' + String(j.scripts[0].text).slice(0, 2000));
  } catch (e) { console.log('解析失败'); }
  try { c.close(); } catch (e) { }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
