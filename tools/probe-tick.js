// 探针：tick-style 选择题——点 Key 前后对比 et-choice 选项的 class 变化
(async () => {
  const path = require('path');
  const S = p => path.join(__dirname, '..', 'src', p);
  const cdp = require(S('cdp'));
  const { catalogUrl } = require(S('config'));
  const edge = require(S('edge'));
  const driver = require(S('driver'));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (!(await edge.ensure())) process.exit(1);
  await driver.ensureLogin();
  const CAT = catalogUrl();
  const sco = process.argv[2] || 'ITEM-5d5c3a1e-0b25-481a-9159-dd62a996e270';
  const catTab = await cdp.ensureTab(/course_info\.aspx/i, CAT);
  let c = await cdp.connect(catTab.webSocketDebuggerUrl);
  const cur = await c.js('location.href', 5000);
  if (!/course_info\.aspx/.test(cur || '')) { await c.cmd('Page.navigate', { url: CAT }, 8000); await sleep(6000); }
  await c.js(`(()=>{[...document.querySelectorAll('h4.panel-title')].forEach(h=>{const a=h.querySelector('a[href^="#collapse"]');if(a){const p=document.querySelector(a.getAttribute('href'));if(p&&!p.classList.contains('in'))a.click()}});return 'ok'})()`, 8000);
  await sleep(1000);
  await c.js(`(()=>{const li=[...document.querySelectorAll('li[onclick]')].find(x=>(x.getAttribute('onclick')||'').includes(${JSON.stringify(sco)}));if(li)li.click();return 'ok'})()`, 8000);
  c.close();
  let tab = null;
  for (let i = 0; i < 25; i++) { await sleep(1000); const t = (await cdp.list()).find(x => x.id === catTab.id); if (t && /sco=ITEM-/.test(t.url)) { tab = t; break; } }
  await sleep(3500);
  c = await cdp.connect(tab.webSocketDebuggerUrl);
  const FRAME = `const f=document.querySelector('iframe[name=contentFrame]');const d=f?f.contentDocument:document;`;
  const js = c.js;

  const dumpChoices = async label => {
    const raw = await js(`(()=>{${FRAME}
      const clean=s=>String(s||'').replace(/\\s+/g,' ').trim();
      return JSON.stringify([...d.querySelectorAll('et-choice')].map((el,ci)=>({
        ci:ci,
        opts:[...el.querySelectorAll('li')].map((l,i)=>({i:i,txt:clean(l.textContent).slice(0,50),cls:String(l.className||'')})),
        html:el.outerHTML.slice(0,120)
      })))})()`, 12000);
    console.log('=== ' + label + ' ===');
    console.log(raw);
  };

  await dumpChoices('BEFORE KEY');
  const kbRes = await js(`(()=>{${FRAME}const kb=[...d.querySelectorAll('button')].find(b=>/^Key$/i.test(b.textContent.trim()));if(!kb)return 'no-key-btn';kb.click();return 'clicked'})()`, 8000);
  console.log('key btn:', kbRes);
  await sleep(1200);
  await dumpChoices('AFTER KEY');
  // 也看看整个页面里 class 含 key 的元素
  const allKeys = await js(`(()=>{${FRAME}return JSON.stringify([...d.querySelectorAll('[class*=key]')].map(e=>({tag:e.tagName,cls:String(e.className||'').slice(0,40),txt:String(e.textContent||'').replace(/\\s+/g,' ').trim().slice(0,40)})).slice(0,20))})()`, 12000);
  console.log('=== ALL .key ELEMENTS ===');
  console.log(allKeys);
  c.close();
  process.exit(0);
})().catch(e => { console.error('ERR ' + (e.stack || e)); process.exit(1); });
