// 临时探查脚本：打开指定 sco 的题目页，dump ET-MATCHING 结构（点 Key 前后各一次）
(async () => {
  const path = require('path');
  const S = p => path.join(__dirname, '..', 'src', p);
  const cdp = require(S('cdp'));
  const { catalogUrl } = require(S('config'));
  const edge = require(S('edge'));
  const driver = require(S('driver'));
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  if (!(await edge.ensure())) { console.log('EDGE FAIL'); process.exit(1); }
  await driver.ensureLogin();

  const CAT = catalogUrl();
  const sco = process.argv[2] || 'ITEM-056d2de0-6526-4ceb-8425-721ce09e573c';
  const catTab = await cdp.ensureTab(/course_info\.aspx/i, CAT);
  let c = await cdp.connect(catTab.webSocketDebuggerUrl);
  const cur = await c.js('location.href', 5000);
  if (!/course_info\.aspx/.test(cur || '')) { await c.cmd('Page.navigate', { url: CAT }, 8000); await sleep(6000); }
  await c.js(`(()=>{[...document.querySelectorAll('h4.panel-title')].forEach(h=>{const a=h.querySelector('a[href^="#collapse"]');if(a){const p=document.querySelector(a.getAttribute('href'));if(p&&!p.classList.contains('in'))a.click()}});return 'ok'})()`, 8000);
  await sleep(1000);
  const clicked = await c.js(`(()=>{const li=[...document.querySelectorAll('li[onclick]')].find(x=>(x.getAttribute('onclick')||'').includes(${JSON.stringify(sco)}));if(!li)return 'not-found';li.click();return 'clicked'})()`, 8000);
  console.log('click:', clicked);
  c.close();
  let tab = null;
  for (let i = 0; i < 25; i++) { await sleep(1000); const t = (await cdp.list()).find(x => x.id === catTab.id); if (t && /sco=ITEM-/.test(t.url)) { tab = t; break; } }
  if (!tab) { console.log('LOAD FAIL'); process.exit(1); }
  await sleep(3500);
  c = await cdp.connect(tab.webSocketDebuggerUrl);
  const FRAME = `const f=document.querySelector('iframe[name=contentFrame]');const d=f?f.contentDocument:document;`;

  const dump = async label => {
    const raw = await c.js(`(()=>{${FRAME}
      const clean=s=>String(s||'').replace(/\\s+/g,' ').trim();
      const ms=[...d.querySelectorAll('et-matching')];
      const out=ms.map((m,mi)=>({mi:mi,
        stems:[...m.querySelectorAll('et-stem')].map(s=>({txt:clean(s.textContent).slice(0,70),cls:String(s.className||''),idx:s.getAttribute('idx')||s.getAttribute('data-idx')||s.getAttribute('id')||''})),
        items:[...m.querySelectorAll('et-item')].map(it=>({txt:clean(it.textContent).slice(0,70),cls:String(it.className||''),idx:it.getAttribute('idx')||it.getAttribute('data-idx')||it.getAttribute('id')||''})),
        slots:[...m.querySelectorAll('[class*=slot],[class*=drop],[class*=target]')].map(x=>({tag:x.tagName,cls:String(x.className||'').slice(0,50)})).slice(0,10),
        keyEls:[...m.querySelectorAll('.key')].map(k=>clean(k.textContent).slice(0,50)),
        htmlLen:m.outerHTML.length}));
      const dirs=[...d.querySelectorAll('et-direction')].map(x=>clean(x.textContent).slice(0,150));
      const btns=[...d.querySelectorAll('button')].map(b=>b.textContent.trim()).filter(Boolean);
      return JSON.stringify({n:ms.length,dirs:dirs,btns:btns.slice(0,12),matchings:out}).slice(0,4000);
    })()`, 15000);
    console.log('=== ' + label + ' ===');
    console.log(raw);
  };

  await dump('BEFORE KEY');
  await c.js(`(()=>{${FRAME}const kb=[...d.querySelectorAll('button')].find(b=>/^Key$/i.test(b.textContent.trim()));if(kb)kb.click();})()`, 8000);
  await sleep(900);
  await dump('AFTER KEY');
  // 再 dump 一次更完整的单个 matching 外层结构片段（前 2000 字符）
  const frag = await c.js(`(()=>{${FRAME}const m=d.querySelector('et-matching');return m?m.outerHTML.slice(0,2500):'none'})()`, 12000);
  console.log('=== RAW HTML SNIPPET ===');
  console.log(frag);
  // 关键结构：key 属性、左右两列可点击项、circles 坐标
  const deep = await c.js(`(()=>{${FRAME}
    const clean=s=>String(s||'').replace(/\\s+/g,' ').trim();
    const m=d.querySelector('et-matching');
    if(!m)return 'none';
    const clicks=[...m.querySelectorAll('[ng-click]')].map(x=>({tag:x.tagName,cls:String(x.className||'').slice(0,60),ng:x.getAttribute('ng-click').slice(0,80),txt:clean(x.textContent).slice(0,40)}));
    const spans=[...m.querySelectorAll('.wrapper > * > *, .lines ~ *')].slice(0,0);
    const lis=[...m.querySelectorAll('li')].map(x=>({cls:String(x.className||'').slice(0,50),ng:(x.getAttribute('ng-click')||'').slice(0,60),txt:clean(x.textContent).slice(0,40)}));
    const svgG=[...m.querySelectorAll('svg g')].map(g=>({cls:String(g.className&&g.className.baseVal||'').slice(0,40),n:g.children.length}));
    return JSON.stringify({keyAttr:m.getAttribute('key'),attrAll:[...m.attributes].map(a=>a.name+'='+String(a.value).slice(0,60)),clicks:clicks.slice(0,20),lis:lis.slice(0,24),svgG:svgG},null,1).slice(0,4000);
  })()`, 12000);
  console.log('=== DEEP STRUCTURE ===');
  console.log(deep);
  c.close();
  process.exit(0);
})().catch(e => { console.error('ERR ' + (e.stack || e)); process.exit(1); });
