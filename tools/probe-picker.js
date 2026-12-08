// 探针：打开 U4 H 第一个空的 picker，测试 .click() 与鼠标坐标点击两种方式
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
  await sleep(3500);
  c = await cdp.connect(tab.webSocketDebuggerUrl);
  const FRAME = `const f=document.querySelector('iframe[name=contentFrame]');const d=f?f.contentDocument:document;`;
  const js = c.js;

  const openPicker = async () => {
    const rc = JSON.parse(await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][0];if(!b)return 'null';b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();const fr=f.getBoundingClientRect();return JSON.stringify({x:r.left+fr.left+r.width/2,y:r.top+fr.top+r.height/2})})()`, 8000) || 'null');
    await c.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: rc.x, y: rc.y, button: 'left', clickCount: 1 }, 2000);
    await c.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rc.x, y: rc.y, button: 'left', clickCount: 1 }, 2000);
    await sleep(600);
  };
  const blankVal = () => js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][0];return b?b.textContent.trim():'(gone)'})()`, 8000);
  const inspect = async () => {
    const raw = await js(`(()=>{${FRAME}const pn=[...d.querySelectorAll('.optionsPicker')].find(e=>e.offsetParent!==null);if(!pn)return 'no picker';
      const leaves=[...pn.querySelectorAll('*')].filter(e=>e.children.length===0&&e.textContent.trim());
      return JSON.stringify({cls:String(pn.className),parentTag:pn.parentElement.tagName,parentCls:String(pn.parentElement.className||'').slice(0,40),
        leaves:leaves.map(e=>({tag:e.tagName,txt:e.textContent.trim().slice(0,30),ng:e.getAttribute('ng-click')||'',href:e.getAttribute('href')||'',cls:String(e.className||'').slice(0,30)})).slice(0,8)})})()`, 8000);
    console.log('PICKER:', raw);
  };

  await openPicker();
  await inspect();
  // 方式1：js .click() 第一个 leaf（big data）
  const r1 = await js(`(()=>{${FRAME}const pn=[...d.querySelectorAll('.optionsPicker')].find(e=>e.offsetParent!==null);if(!pn)return 'nopicker';const o=[...pn.querySelectorAll('*')].find(e=>e.children.length===0&&e.textContent.trim().toLowerCase()==='big data');if(!o)return 'noopt';o.click();return 'clicked'})()`, 8000);
  await sleep(500);
  console.log('js click:', r1, '-> blank =', await blankVal());
  // 若没填上，方式2：鼠标坐标点击
  if ((await blankVal()) === '') {
    const orc = JSON.parse(await js(`(()=>{${FRAME}const pn=[...d.querySelectorAll('.optionsPicker')].find(e=>e.offsetParent!==null);if(!pn)return 'null';const o=[...pn.querySelectorAll('*')].find(e=>e.children.length===0&&e.textContent.trim().toLowerCase()==='big data');if(!o)return 'null';const r=o.getBoundingClientRect();const fr=f.getBoundingClientRect();return JSON.stringify({x:r.left+fr.left+r.width/2,y:r.top+fr.top+r.height/2})})()`, 8000) || 'null');
    console.log('option rect:', orc);
    if (orc) {
      await c.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: orc.x, y: orc.y, button: 'left', clickCount: 1 }, 2000);
      await c.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: orc.x, y: orc.y, button: 'left', clickCount: 1 }, 2000);
      await sleep(500);
      console.log('mouse click -> blank =', await blankVal());
    }
  }
  c.close();
  process.exit(0);
})().catch(e => { console.error('ERR ' + (e.stack || e)); process.exit(1); });
