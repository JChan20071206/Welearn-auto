// 临时探查脚本：dump ET-SELECT 结构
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
  const sco = 'ITEM-8fd47055-eda2-4378-a62c-44a07ea73756';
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
  if (!tab) { console.log('LOAD FAIL'); process.exit(1); }
  await sleep(3500);
  c = await cdp.connect(tab.webSocketDebuggerUrl);
  const FRAME = `const f=document.querySelector('iframe[name=contentFrame]');const d=f?f.contentDocument:document;`;

  const deep = await c.js(`(()=>{${FRAME}
    const clean=s=>String(s||'').replace(/\\s+/g,' ').trim();
    const sel=d.querySelector('et-select');
    if(!sel)return 'no et-select';
    return JSON.stringify({
      attrs:[...sel.attributes].map(a=>a.name+'='+String(a.value).slice(0,80)),
      html:sel.outerHTML.slice(0,3000)
    })})()`, 12000);
  console.log('=== ET-SELECT ===');
  console.log(deep);

  // span.blank 与 et-select 的关系，以及点击 span.blank 是否弹出选项
  const rel = await c.js(`(()=>{${FRAME}
    const clean=s=>String(s||'').replace(/\\s+/g,' ').trim();
    const sp=[...d.querySelectorAll('span.blank')];
    return JSON.stringify(sp.map((s,i)=>({i:i+1,txt:clean(s.textContent).slice(0,30),parentCls:String(s.parentElement.className||'').slice(0,50),inSelect:!!s.closest('et-select'),html:s.outerHTML.slice(0,150)})))})()`, 12000);
  console.log('=== SPAN.BLANKS ===');
  console.log(rel);

  // 点击第一个空，看是否出现 optionsPicker
  const click1 = await c.js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][0];if(!b)return 'no blank';b.scrollIntoView({block:'center'});return 'ok'})()`, 8000);
  console.log('scroll:', click1);
  const rect = JSON.parse(await c.js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][0];if(!b)return 'null';const r=b.getBoundingClientRect();const fr=f.getBoundingClientRect();return JSON.stringify({x:r.left+fr.left+r.width/2,y:r.top+fr.top+r.height/2})})()`, 8000) || 'null');
  if (rect) {
    await c.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 }, 2000);
    await c.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 }, 2000);
    await sleep(700);
    const picker = await c.js(`(()=>{${FRAME}const clean=s=>String(s||'').replace(/\\s+/g,' ').trim();
      const p=[...d.querySelectorAll('.optionsPicker,et-options,ul')].find(e=>e.offsetParent!==null&&clean(e.textContent));
      const sel=d.querySelector('et-select');
      const selOpen=sel?sel.className:'';
      return JSON.stringify({pickerFound:!!p,pickerCls:p?String(p.className||'').slice(0,60):'',pickerTxt:p?clean(p.textContent).slice(0,200):'',selCls:selOpen})})()`, 8000);
    console.log('AFTER CLICK:', picker);
  }
  c.close();
  process.exit(0);
})().catch(e => { console.error('ERR ' + (e.stack || e)); process.exit(1); });
