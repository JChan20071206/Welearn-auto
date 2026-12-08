// 探针：U3 H tick 题——题干 / p.key / tick 选项属性对应关系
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
  const raw = await c.js(`(()=>{${FRAME}
    const clean=s=>String(s||'').replace(/\\s+/g,' ').trim();
    const stems=[...d.querySelectorAll('et-stem')].map(s=>clean(s.textContent).slice(0,220));
    const keys=[...d.querySelectorAll('p.key')].map(k=>clean(k.textContent));
    const choices=[...d.querySelectorAll('et-choice')].map(el=>({
      tick:el.getAttribute('tick')||'',multiple:el.getAttribute('multiple')||'',
      opts:[...el.querySelectorAll('li')].map(l=>({txt:clean(l.textContent),title:l.getAttribute('title')||'',aria:l.getAttribute('aria-label')||'',html:l.outerHTML.slice(0,220)}))
    }));
    const dirs=[...d.querySelectorAll('et-direction')].map(x=>clean(x.textContent).slice(0,300));
    return JSON.stringify({dirs,stems,keys,choices},null,1).slice(0,5000);
  })()`, 15000);
  console.log(raw);
  c.close();
  process.exit(0);
})().catch(e => { console.error('ERR ' + (e.stack || e)); process.exit(1); });
