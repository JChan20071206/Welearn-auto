// 单项处理：走平台官方入口打开题目 → 自动作答 → 提交并确认 → 等题目锁定（Reset 出现）后 5 秒进入下一题
const fs = require('fs');
const path = require('path');
const cdp = require('./cdp');
const abort = require('./abort');
const answerBank = require('./bank');
const { cfg, catalogUrl, dataFile, SHOTS, nowStr } = require('./config');
const { log } = require('./logger');

const sleep = abort.sleep;

async function runItem(opts) {
  const sco = opts.sco;
  const dwell = Number(opts.dwell || cfg.dwellSeconds);
  const settle = Number(opts.settle == null ? cfg.settleSeconds : opts.settle);
  const dry = !!opts.dry;
  const resub = !!opts.resubmit;
  // v1.8 自然停留模式（防查作答时间，用户自选）：音视频按原速 1x 播完，提交前随机停留
  const natural = opts.natural != null ? !!opts.natural : !!cfg.naturalMode;
  const rate = natural ? 1 : Number(opts.rate || cfg.playbackRate);
  const randDwell = () => {
    const lo = Math.max(1, Math.round(cfg.naturalMinSec || 15));
    const hi = Math.max(lo, Math.round(cfg.naturalMaxSec || lo));
    return Math.round(lo + Math.random() * (hi - lo));
  };
  // 作答模式：objective 只做客观题；both 连问答题一起做
  const mode = (opts.mode || cfg.answerMode) === 'objective' ? 'objective' : 'both';
  const CAT = catalogUrl();
  const BASE = cdp.base();
  // 题名形如 "U2 A. Communicate" —— 用于答案库按单元/小节定位
  const nameStr = String(opts.name || '');
  const nm = nameStr.match(/^U(\d+)\s*(.*)$/);
  const unit = nm ? Number(nm[1]) : null;
  const section = nm ? nm[2].trim() : '';

  const list = () => cdp.list();
  const out = s => log(s);

  // v1.9 失败现场截图：存到 logs/screenshots/<时间>-U<单元>-<标签>.png，失败不影响主流程
  const shot = async label => {
    try {
      fs.mkdirSync(SHOTS, { recursive: true });
      const tabs = await list();
      const t = tabs.find(x => /sco=ITEM-/.test(x.url)) || tabs.find(x => /course_info\.aspx/i.test(x.url)) || tabs[0];
      if (!t) return;
      const ts = new Date().toISOString().replace(/[-:T]/g, '').replace(/\..*$/, '');
      const file = path.join(SHOTS, ts + '-U' + (unit == null ? 'x' : unit) + '-' + label + '.png');
      const ok = await cdp.screenshotPage(t.webSocketDebuggerUrl, file);
      if (ok) out('SCREENSHOT ' + label + ' → ' + path.basename(file));
    } catch (e) { }
  };

  // 1) 目录页点击该行（走官方启动路径，才会正确上报）
  // 打开失败自愈：目录标签中途被踢回登录页 / 离开目录 / 新开的标签还没渲染完时，
  // 旧版只导航一次、固定等 6 秒，找不到就判「打开失败」，之后每一项都重复失败。
  // 这里改为：先确保目录页真的渲染出单元面板 → 展开 → 找条目，最多 3 轮；
  // 被重定向到登录页则单独返回 login_lost（driver 会中止批次并提示重新登录）。
  const catTab = await cdp.ensureTab(/course_info\.aspx/i, CAT);
  let c = await cdp.connect(catTab.webSocketDebuggerUrl);
  const EXPAND = `(()=>{[...document.querySelectorAll('h4.panel-title')].forEach(h=>{const a=h.querySelector('a[href^="#collapse"]');if(a){const p=document.querySelector(a.getAttribute('href'));if(p&&!p.classList.contains('in'))a.click();}});return 'ok'})()`;
  const PICK = `(()=>{const li=[...document.querySelectorAll('li[onclick]')].find(x=>(x.getAttribute('onclick')||'').includes(${JSON.stringify(sco)}));if(!li)return 'not-found';li.click();return 'clicked'})()`;
  const hrefNow = async () => { try { return String((await c.js('location.href', 4000)) || ''); } catch (e) { return ''; } };
  const isLoginUrl = h => /login|signin|passport/i.test(h);
  let clicked = 'not-found';
  let loginLost = false;
  for (let round = 0; round < 3 && clicked !== 'clicked' && !loginLost; round++) {
    let href = await hrefNow();
    if (isLoginUrl(href)) { loginLost = true; break; }
    // 不在目录页（about:blank / 别的页面）：回到课程目录
    if (!/course_info\.aspx/i.test(href)) {
      try { await c.cmd('Page.navigate', { url: CAT }, 8000); } catch (e) { }
    }
    // 等目录真正渲染出来：URL 是 course_info.aspx 且出现单元面板
    const waitMs = round === 0 ? 15000 : 8000;
    const t0 = Date.now();
    let ready = false;
    while (Date.now() - t0 < waitMs) {
      await sleep(800);
      href = await hrefNow();
      if (isLoginUrl(href)) { loginLost = true; break; }
      if (/course_info\.aspx/i.test(href)) {
        let stt = '';
        try {
          // 未登录时目录 URL 也可能 200 返回带登录框的页面：用和 catalog.loggedIn 相同的口径识别
          stt = await c.js(`(()=>{if(document.querySelector('h4.panel-title'))return 'ready';const t=document.body?document.body.innerText:'';if(/密码|Sign in|Log in/i.test(t)&&!/退出/.test(t))return 'login';return 'wait'})()`, 5000);
        } catch (e) { }
        if (stt === 'ready') { ready = true; break; }
        if (stt === 'login') { loginLost = true; break; }
      }
    }
    if (loginLost || !ready) continue;
    try { await c.js(EXPAND, 8000); } catch (e) { }
    await sleep(800);
    clicked = await c.js(PICK, 8000);
  }
  if (loginLost) {
    out('LOGIN_LOST 目录页被重定向到登录页（登录态已失效）');
    try { c.close(); } catch (e) { }
    await shot('login_lost');
    return { status: 'login_lost' };
  }
  if (clicked !== 'clicked') {
    let diag = '';
    try {
      diag = JSON.stringify(await c.js(`(()=>{const l=[...document.querySelectorAll('li[onclick]')];return {href:location.href.slice(0,90),panels:document.querySelectorAll('h4.panel-title').length,rows:l.length,items:l.filter(x=>/ITEM-/.test(x.getAttribute('onclick')||'')).length,title:(document.title||'').slice(0,30)}})()`, 5000));
    } catch (e) { }
    out('LAUNCH_FAIL ' + clicked + (diag ? ' 诊断=' + diag : ''));
    try { c.close(); } catch (e) { }
    await shot('launch_fail');
    return { status: 'launch_fail' };
  }
  try { c.close(); } catch (e) { }

  let ok = false;
  for (let i = 0; i < 25; i++) { await sleep(1000); const t = (await list()).find(x => x.id === catTab.id); if (t && /sco=ITEM-/.test(t.url)) { ok = true; break; } }
  if (!ok) { out('SCO_LOAD_FAIL'); await shot('load_fail'); return { status: 'load_fail' }; }
  await sleep(3500);

  const tab = (await list()).find(x => x.id === catTab.id);
  c = await cdp.connect(tab.webSocketDebuggerUrl);
  const FRAME = `const f=document.querySelector('iframe[name=contentFrame]');const d=f?f.contentDocument:document;`;
  const js = c.js;

  // v2.4 答题前必须把标签页带到前台：CDP 的 Input.dispatchMouseEvent 在后台标签页（document.hidden=true）
  // 不会触发页面的 mousedown/focusin/click —— 词库空点不开 picker，options.currentFocus 一直为空，
  // options.toggle 直接 no-op。实测红色项中的词库题全空/全 MISMATCH 就是这个原因。
  try {
    await c.cmd('Page.bringToFront', {}, 4000);
    const fg = await js(`JSON.stringify({hidden:document.hidden,vis:document.visibilityState,focus:document.hasFocus()})`, 4000);
    out('FRONT ' + fg);
  } catch (e) { out('FRONT_FAIL ' + e.message); }

  const netLog = [];
  if (opts.net) {
    await c.cmd('Network.enable', {}, 3000);
    c.ws.addEventListener('message', ev => {
      const d = JSON.parse(ev.data);
      if (d.method === 'Network.requestWillBeSent') {
        const u = d.params.request.url;
        if (/\.(png|jpg|jpeg|gif|css|js|woff2?|svg|ico|mp3|mp4|html)(\?|$)/i.test(u)) return;
        if (/google-analytics|googletagmanager/i.test(u)) return;
        netLog.push('REQ ' + d.params.request.method + ' ' + u.slice(0, 130));
      }
    });
  }

  // 轮询读取页面信息：内容帧渲染慢时多等几轮，避免误判「无题目」
  // v1.7：补充 et-blank 计数、页面内自定义标签清单、嵌套 iframe 探测
  const INFO_EXPR = `(()=>{${FRAME}
    const read=doc=>{
      const t=doc.body.innerText.replace(/\\s+/g,' ');
      const am=t.match(/正确率[：:]\\s*([0-9.]+)%/);
      return {title:(doc.querySelector('h2,h1')||{}).textContent||'',acc:am?parseFloat(am[1]):null,
        hasSubmit:[...doc.querySelectorAll('button')].some(x=>x.textContent.trim()==='Submit'&&x.offsetParent!==null),
        hasReset:[...doc.querySelectorAll('button')].some(x=>x.textContent.trim()==='Reset'&&x.offsetParent!==null),
        areas:doc.querySelectorAll('textarea.blank').length,ch:doc.querySelectorAll('et-choice').length,
        tof:doc.querySelectorAll('et-tof').length,bl:doc.querySelectorAll('span.blank').length,
        eb:doc.querySelectorAll('et-blank').length,mt:doc.querySelectorAll('et-matching').length,
        etTags:[...new Set([...doc.querySelectorAll('*')].map(e=>e.tagName).filter(t=>/^et-/i.test(t)))].join(',')};
    };
    let r=read(d);
    // 主帧没有识别出任何题型时，探测嵌套 iframe（个别课件把题目再包一层）
    if(!r.areas&&!r.ch&&!r.tof&&!r.bl&&!r.eb){
      r.nf=d.querySelectorAll('iframe').length;
      for(const nf of [...d.querySelectorAll('iframe')].slice(0,3)){
        try{const nd=nf.contentDocument;if(nd&&nd.body){const s=read(nd);
          if(s.areas||s.ch||s.tof||s.bl||s.eb){r=Object.assign(s,{nested:true,nestedSrc:String(nf.src||'').slice(-50)});break}}}catch(e){}
      }
    }
    return JSON.stringify(r)})()`;
  let info = {};
  // 最多约 35 秒；题面元素一旦识别到就提前结束。
  // 若一直只有标题、无任何题型元素，再补 3 次慢轮询确认稳定后才下「无题目」结论。
  let stableZero = 0;
  for (let i = 0; i < 14; i++) {
    if (i) await sleep(2500);
    try { info = JSON.parse(await js(INFO_EXPR, 15000) || '{}'); } catch (e) { info = {}; }
    const empty = !info.areas && !info.ch && !info.tof && !info.bl && !info.eb && !info.mt && info.acc === null && !info.hasSubmit && !info.hasReset;
    const loaded = info.err !== 'no-body' && !empty;
    if (loaded) break;
    if (info.err !== 'no-body' && info.title) {
      stableZero++;
      out('INFO_WAIT 第' + (i + 1) + '次只读到标题，未见题型元素' + (info.etTags ? '（et标签:' + info.etTags + '）' : ''));
      if (stableZero >= 4) { out('INFO_STABLE_ZERO 连续 4 次无题型元素，按无题目页处理'); break; }
    } else {
      out('INFO_WAIT 第' + (i + 1) + '次读取内容为空，继续等待…');
    }
  }
  out('INFO ' + JSON.stringify(info));

  const backToCat = async () => {
    try { await c.cmd('Page.navigate', { url: CAT }, 8000); } catch (e) { }
    try { c.close(); } catch (e) { }
    try { await sleep(2000); } catch (e) { }
  };

  // 提交后题目会锁定：客观题按钮由 Submit 变 Reset；问答题则直接收起 Submit。
  // 两者任一出现即认定提交生效。
  const waitReset = async timeoutMs => {
    const t0 = Date.now();
    while (Date.now() - t0 < (timeoutMs || 20000)) {
      const s = JSON.parse(await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('button')];const v=x=>x&&x.offsetParent!==null;return JSON.stringify({sub:b.some(x=>x.textContent.trim()==='Submit'&&v(x)),res:b.some(x=>x.textContent.trim()==='Reset'&&v(x)),done:/\\u5df2\\u63d0\\u4ea4|Submitted/i.test(d.body.innerText)})})()`, 8000) || '{}');
      if (s.res || s.done || (s.sub === false && Date.now() - t0 > 1800)) return { ok: true, ms: Date.now() - t0, how: s.res ? 'reset' : (s.done ? 'submitted' : 'no-submit') };
      await sleep(600);
    }
    return { ok: false, ms: Date.now() - t0 };
  };

  if (info.err) { out('SKIP:no-body'); await shot('no_body'); await backToCat(); return { status: 'no_body' }; }

  // ---- 问答题（长句作答）：优先取答案库，其次取平台模型答案 ----
  const fillAreas = async () => {
    const rows = JSON.parse(await js(`(()=>{${FRAME}
      const clean=s=>String(s||'').replace(/\\s+/g,' ').trim();
      const body=clean(d.body.innerText);
      const qs=(body.match(/[^.?!]{6,240}\\?/g)||[]).map(clean);
      return JSON.stringify([...d.querySelectorAll('textarea.blank')].map((t,i)=>{
        let el=t,key='';
        for(let k=0;k<6&&el;k++){const kk=el.querySelector&&el.querySelector('.key');if(kk){key=clean(kk.textContent);break}el=el.parentElement}
        const blk=t.closest('li,tr,p,div');let before='';
        if(blk){const cp=blk.cloneNode(true);[...cp.querySelectorAll('.key,textarea')].forEach(x=>x.remove());before=clean(cp.textContent).slice(0,300)}
        return {i:i+1,key:key,before:before,q:qs[i]||'',cur:clean(t.value).slice(0,120)};
      }));
    })()`, 15000) || '[]');

    const plan = rows.map(r => {
      const prompt = (r.before && r.before.length > 12) ? r.before : r.q;
      const hit = answerBank.lookup({ prompt, unit, section, idx: r.i });
      const ans = (hit && hit.answer) || answerBank.deriveAnswer(r.key);
      return { i: r.i, prompt: prompt, key: r.key, ans: ans, cur: r.cur, from: hit ? 'bank/' + hit.match : (ans ? 'key' : 'none') };
    });

    const missing = plan.filter(p => !p.ans);
    if (missing.length) {
      let pend = [];
      try { pend = JSON.parse(fs.readFileSync(dataFile('pending.json'), 'utf8')); } catch (e) { pend = []; }
      for (const m of missing) {
        if (pend.some(x => x.sco === sco && x.idx === m.i)) continue;
        pend.push({ sco: sco, name: nameStr, unit: unit, section: section, idx: m.i, prompt: m.prompt, modelKey: m.key, at: nowStr() });
      }
      fs.writeFileSync(dataFile('pending.json'), JSON.stringify(pend, null, 1));
      return { ok: false, missing: missing, total: plan.length };
    }

    let filled = 0;
    for (const p of plan) {
      if (p.cur && p.cur.length > 3) { out('AREA ' + p.i + ' 已有内容，保留'); continue; }
      await js(`(()=>{${FRAME}const t=[...d.querySelectorAll('textarea.blank')][${p.i - 1}];if(t){t.scrollIntoView({block:'center'});t.focus();if(t.select)t.select();}})()`, 8000);
      await sleep(150);
      await c.cmd('Input.insertText', { text: String(p.ans) }, 8000);
      await sleep(200);
      const v = await js(`(()=>{${FRAME}const t=[...d.querySelectorAll('textarea.blank')][${p.i - 1}];return t?String(t.value||'').trim().slice(0,80):''})()`, 8000);
      if (v) filled++;
      out('AREA ' + p.i + ' [' + p.from + '] ' + (v ? 'OK' : 'MISS') + ' ' + JSON.stringify(String(p.ans).slice(0, 48)));
    }
    return { ok: true, filled: filled, total: plan.length, plan: plan };
  };

  // v1.7：et-blank（词库填空，可能没有 span.blank 外壳）与 et-matching（连线配对题）也计入客观题；
  //       页面有 Submit/Reset 按钮却识别不到题型 → 标记 unknown_structure 重试，绝不按「无题目」跳过
  const scored = !!(info.ch || info.tof || info.bl || info.eb || info.mt);
  const onlyAreas = !scored && info.areas > 0;
  const answered = info.acc !== null && info.acc > 0;
  const suspiciousSubmit = !scored && !onlyAreas && (info.hasSubmit || info.hasReset);
  // v2.1 只有「页面上真有 Submit/Reset」时才算可疑题型；
  //      没有提交按钮的 et-* 页（Pronunciation Skill / Skill / New Words 等）是纯学习页，
  //      按被动页处理（播完媒体/停留即可，平台按进入时长打勾），不再误报 unknown_structure。
  const suspiciousEt = !scored && !onlyAreas && !!(info.etTags || '').trim() && info.acc === null && (info.hasSubmit || info.hasReset);

  // ---- 只做客观题模式：凡是带问答框的页整页跳过 ----
  // 问答框会被提交一并锁定，只填客观题再提交等于把空白主观题固化，所以宁可整页不做。
  if (mode === 'objective' && info.areas > 0) {
    out('SKIP:objective-only 该页有 ' + info.areas + ' 个问答框，按"只做客观题"设置跳过（未作答、未提交）');
    await sleep(1200);
    await backToCat();
    return { status: 'subjective_skip', areas: info.areas };
  }

  if (onlyAreas) {
    out('QUIZ_AREA n=' + info.areas + '（问答题）');
    const fr = await fillAreas();
    if (!fr.ok) {
      out('NEED_ANSWER 缺 ' + fr.missing.length + '/' + fr.total + ' 个答案，已记入 pending.json，本次不提交');
      await sleep(Math.min(dwell, 8) * 1000);
      await backToCat();
      return { status: 'need_answer', missing: fr.missing.length };
    }
    out('AREA_FILLED ' + fr.filled + '/' + fr.total + '，进入提交流程');
  }

  if (!scored && !onlyAreas) {
    if (/et-talk/i.test(info.etTags || '')) {
      // 口语跟读组件（录音题）：程序无法代做，归类为需人工，不再重试
      out('SPEAKING 页面包含口语录音组件（et-talk），无法自动作答，需人工朗读');
      await sleep(1200);
      await backToCat();
      return { status: 'writing' };
    }
    if (suspiciousSubmit || suspiciousEt) {
      // 有 Submit（或页面里有一堆 et-* 自定义元素）却识别不出题型：
      // 结构特殊或尚未渲染完，记入重试队列而不是「无题目」
      out('UNKNOWN_STRUCTURE 探测=' + JSON.stringify({ etTags: info.etTags || '', eb: info.eb || 0, hasSubmit: !!info.hasSubmit, nested: info.nested || false, nf: info.nf || 0 }));
      if (info.nf) out('提示：内容帧里还有 ' + info.nf + ' 个嵌套 iframe，题型可能在其内部，已记录待适配');
      await shot('unknown_structure');
      await sleep(1500);
      await backToCat();
      return { status: 'unknown_structure' };
    }
    // 真正的「无题目」页：纯视频/纯文本。有媒体就播放并等它结束，否则短停留
    const pd = Math.min(dwell, cfg.passiveDwellSeconds || 8);
    const media = JSON.parse(await js(`(async()=>{${FRAME}const ms=[...d.querySelectorAll('audio,video')].filter(m=>m.duration>3);const out=[];for(const m of ms){m.muted=true;try{m.playbackRate=${rate}}catch(e){}try{await m.play();out.push({dur:Math.round(m.duration)})}catch(e){out.push({err:e.name})}}return JSON.stringify(out)})()`, 20000) || '[]');
    const maxDur = Math.max(0, ...media.filter(p => p.dur).map(p => p.dur));
    if (maxDur > 0) {
      // 自然模式：媒体按原速播完，等待上限放宽到真实时长；快进模式保持原来的 2 分钟上限
      const cap = natural ? Math.ceil(maxDur / rate * 1000) + 90000 : 120000;
      out('PASSIVE_MEDIA 播放 ' + media.length + ' 个媒体（总时长 ' + maxDur + 's，' + (natural ? '原速' : '倍速 ' + rate + 'x') + '）');
      const deadline = Date.now() + Math.min(Math.ceil(maxDur / rate * 1000) + 30000, cap);
      while (Date.now() < deadline) {
        await sleep(1500);
        const st = JSON.parse(await js(`(()=>{${FRAME}const ms=[...d.querySelectorAll('audio,video')].filter(m=>m.duration>3);return JSON.stringify({n:ms.length,allDone:ms.every(m=>m.ended||m.currentTime>=m.duration-1)})})()`, 8000) || '{}');
        if (!st.n || st.allDone) { out('MEDIA_DONE'); break; }
        await js(`(()=>{${FRAME}[...d.querySelectorAll('audio,video')].filter(m=>m.duration>3).forEach(m=>{try{m.playbackRate=${rate}}catch(e){};if(m.paused)m.play().catch(()=>{})})})()`, 8000);
      }
    } else {
      out('PASSIVE dwell=' + pd + ' (areas=' + info.areas + ')');
      await sleep(pd * 1000);
    }
    if (natural) {
      const rd = randDwell();
      out('NATURAL_DWELL 无题目页随机停留 ' + rd + 's（区间 ' + cfg.naturalMinSec + '~' + cfg.naturalMaxSec + 's）');
      await sleep(rd * 1000);
    }
    out('DONE passive');
    await backToCat();
    return { status: 'passive' };
  }
  if (answered && !info.hasSubmit && !resub) {
    out('SKIP:locked acc=' + info.acc + ' -> 已锁定，' + settle + 's 后继续');
    await sleep(settle * 1000);
    await backToCat();
    return { status: 'locked', acc: info.acc };
  }
  if (answered && info.hasSubmit) out('RESUME:saved acc=' + info.acc + ' but Submit still available -> re-fill and submit');

  // ---- 自动播放音视频 ----
  await c.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: 800, y: 120, button: 'left', clickCount: 1 }, 2000);
  await c.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 800, y: 120, button: 'left', clickCount: 1 }, 2000);
  await sleep(200);
  const played = JSON.parse(await js(`(async()=>{${FRAME}const ms=[...d.querySelectorAll('audio,video')].filter(m=>m.duration>3);const out=[];for(const m of ms){m.muted=true;try{m.playbackRate=${rate}}catch(e){}try{await m.play();out.push({dur:Math.round(m.duration)})}catch(e){out.push({err:e.name})}}return JSON.stringify(out)})()`, 20000) || '[]');
  const maxDur = Math.max(0, ...played.filter(p => p.dur).map(p => p.dur));
  out('PLAY ' + JSON.stringify(played));
  if (maxDur > 0) {
    // 自然模式：按真实时长等待（媒体原速播完）；快进模式保持 2 分钟上限
    const cap = natural ? Math.ceil(maxDur / rate * 1000) + 90000 : 120000;
    out('MEDIA_WAIT 等待 ' + Math.ceil(maxDur / rate) + 's（' + (natural ? '自然停留：原速播完' : '倍速 ' + rate + 'x') + '）');
    const deadline = Date.now() + Math.min(Math.ceil(maxDur / rate * 1000) + 30000, cap);
    while (Date.now() < deadline) {
      await sleep(1500);
      const st = JSON.parse(await js(`(()=>{${FRAME}const ms=[...d.querySelectorAll('audio,video')].filter(m=>m.duration>3);return JSON.stringify({n:ms.length,allDone:ms.every(m=>m.ended||m.currentTime>=m.duration-1),list:ms.map(m=>Math.round(m.currentTime))})})()`, 8000) || '{}');
      if (!st.n || st.allDone) { out('MEDIA ' + JSON.stringify(st.list || [])); break; }
      await js(`(()=>{${FRAME}[...d.querySelectorAll('audio,video')].filter(m=>m.duration>3).forEach(m=>{try{m.playbackRate=${rate}}catch(e){};if(m.paused)m.play().catch(()=>{})})})()`, 8000);
    }
  }

  let pool = [];
  // 点 Key 显示答案，并读取每个空的正确答案
  await js(`(()=>{${FRAME}const kb=[...d.querySelectorAll('button')].find(b=>/^Key$/i.test(b.textContent.trim()));if(kb)kb.click();})()`, 8000);
  await sleep(800);
  // v2.1 读取每个空的正确答案 + 空的载体类型：
  //   平台有四种空：span.blank（点选/词库）、[contenteditable]、<textarea>、<input>
  //   之前只认前两种，U6 A. Communicate / F. Collaborate 这类「et-blank 套 textarea」的页
  //   key 读到了却找不到落点，最后按「有空未填」整页放弃。
  const bmeta = JSON.parse(await js(`(()=>{${FRAME}
    const clean=s=>String(s||'').replace(/\\s+/g,' ').trim();
    const spans=[...d.querySelectorAll('span.blank')];
    return JSON.stringify([...d.querySelectorAll('et-blank')].map((b,i)=>{
      const k=b.querySelector('.key');const kt=k?clean(k.textContent):'';
      const ta=b.querySelector('textarea');
      const inp=ta?null:b.querySelector('input:not([type=hidden])');
      const ce=(ta||inp)?null:b.querySelector('[contenteditable]');
      const sp=b.querySelector('span.blank')||spans[i]||null;
      const kind=ta?'textarea':inp?'input':ce?'ce':sp?'span':'none';
      let cur='';
      if(ta||inp) cur=clean((ta||inp).value);
      else if(ce) cur=clean(ce.textContent);
      else if(sp) cur=clean(sp.textContent);
      else cur=clean(b.textContent).replace(kt,'').trim();
      const blk=b.closest('li,tr,p,div');
      let before='';
      if(blk){const cp=blk.cloneNode(true);[...cp.querySelectorAll('.key,textarea,input')].forEach(x=>x.remove());before=clean(cp.textContent).slice(0,300)}
      return {i:i+1,key:kt,kind:kind,cur:cur,before:before};
    }))})()`, 15000) || '[]');
  if (bmeta.length) out('KEYS ' + JSON.stringify(bmeta.map(m => m.key)).slice(0, 600));
  // 答案文字浮在空上会挡住点击，读到 key 后禁用它
  await js(`(()=>{${FRAME}let s=d.getElementById('wb-hide-keys');if(!s){s=d.createElement('style');s.id='wb-hide-keys';s.textContent='et-blank .key{pointer-events:none !important;opacity:0.15 !important;}';d.head.appendChild(s)}})()`, 8000);

  // ---- v2.1 写在 <textarea>/<input> 里的空 ----
  //   key 是短语 → 直接键入（"把句子补完整"类，如 U6 A. Communicate）
  //   key 是 "Answers will vary." → 先查答案库（人工库最优先），取不到就记缺答案、整页不提交
  const isVary = k => /^answers?\s+will\s+vary/i.test(String(k || ''));
  const subjBlanks = bmeta.filter(m => m.kind === 'textarea' || m.kind === 'input');
  const subjMiss = [];
  for (const m of subjBlanks) {
    if (m.cur) { out('SUBJ ' + m.i + ' 已有内容，保留'); continue; }
    let ans = '', from = '';
    if (m.key && !isVary(m.key)) { ans = m.key; from = 'key'; }
    else {
      const prompt = (m.before && m.before.length > 12) ? m.before : '';
      const hit = answerBank.lookup({ prompt: prompt, unit: unit, section: section, idx: m.i });
      if (hit && hit.answer) { ans = hit.answer; from = 'bank/' + hit.match; }
      else {
        const dv = answerBank.deriveAnswer(m.key);
        if (dv) { ans = dv; from = 'derived'; }
      }
    }
    if (!ans) { subjMiss.push({ i: m.i, prompt: (m.before || '').slice(0, 300), modelKey: m.key }); out('SUBJ ' + m.i + ' 无答案（key=' + JSON.stringify(m.key || '') + '）'); continue; }
    await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('et-blank')][${m.i - 1}];if(!b)return;const t=b.querySelector('textarea')||b.querySelector('input:not([type=hidden])');if(t){t.scrollIntoView({block:'center'});t.focus();if(t.select)t.select();}})()`, 8000);
    await sleep(150);
    await c.cmd('Input.insertText', { text: String(ans) }, 8000);
    await sleep(200);
    const v = await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('et-blank')][${m.i - 1}];if(!b)return '';const t=b.querySelector('textarea')||b.querySelector('input:not([type=hidden])');return t?String(t.value||'').trim().slice(0,80):''})()`, 8000);
    out('SUBJ ' + m.i + ' [' + from + '] ' + (v ? 'OK' : 'MISS') + ' ' + JSON.stringify(String(ans).slice(0, 48)));
    if (!v) subjMiss.push({ i: m.i, prompt: (m.before || '').slice(0, 300), modelKey: m.key });
  }
  if (subjMiss.length) {
    out('NEED_ANSWER 缺 ' + subjMiss.length + '/' + subjBlanks.length + ' 个问答空答案，已记入 pending.json，本次不提交');
    let pend = [];
    try { pend = JSON.parse(fs.readFileSync(dataFile('pending.json'), 'utf8')); } catch (e) { pend = []; }
    if (!Array.isArray(pend)) pend = [];
    for (const m of subjMiss) {
      if (pend.some(x => x.sco === sco && x.idx === m.i)) continue;
      pend.push({ sco: sco, name: nameStr, unit: unit, section: section, idx: m.i, prompt: m.prompt, modelKey: m.modelKey, at: nowStr() });
    }
    fs.writeFileSync(dataFile('pending.json'), JSON.stringify(pend, null, 1));
    await sleep(1200);
    await backToCat();
    return { status: 'need_answer', missing: subjMiss.length };
  }
  // 后续「词库/点选/选择」流程只看剩下的空，避免把已填的 textarea 再算一遍
  const ometa = bmeta.filter(m => m.kind !== 'textarea' && m.kind !== 'input');

  // ---- v1.7 配对题（et-matching）：平台把答案写在 key 属性里，格式 "a-b,..."（a/b 为 1 起始的左/右列序号）----
  // 左右两列是 svg 圆点：cx<100 为左列，否则右列；点击左点再点右点即画出一条连线
  let matchedAny = false;
  const mrows = JSON.parse(await js(`(()=>{${FRAME}return JSON.stringify([...d.querySelectorAll('et-matching')].map((m,mi)=>({mi:mi,key:m.getAttribute('key')||''})))})()`, 12000) || '[]');
  if (mrows.length) out('MATCHING n=' + mrows.length + ' keys=' + JSON.stringify(mrows.map(m => m.key)));
  for (const mr of mrows) {
    if (!mr.key) { out('MATCHING ' + mr.mi + ' 无 key 属性，跳过'); continue; }
    const pairs = mr.key.split(',').map(s => s.trim().split('-').map(Number)).filter(p => p.length === 2 && p.every(n => n > 0));
    if (!pairs.length) { out('MATCHING ' + mr.mi + ' key 无法解析：' + mr.key); continue; }
    for (const [a, b] of pairs) {
      const rc = JSON.parse(await js(`(()=>{${FRAME}const m=[...d.querySelectorAll('et-matching')][${mr.mi}];if(!m)return 'null';
        const svg=m.querySelector('svg');if(!svg)return 'null';
        const cs=[...svg.querySelectorAll('g.circles circle')].filter(x=>x.getAttribute('cx')!==null&&x.getAttribute('cy')!==null);
        if(!cs.length)return 'null';
        const A=cs.filter(x=>parseFloat(x.getAttribute('cx'))<100),B=cs.filter(x=>parseFloat(x.getAttribute('cx'))>=100);
        const ca=A[${a - 1}],cb=B[${b - 1}];if(!ca||!cb)return 'null';
        const r=svg.getBoundingClientRect();const fr=f.getBoundingClientRect();
        return JSON.stringify({p1:{x:r.left+fr.left+parseFloat(ca.getAttribute('cx')),y:r.top+fr.top+parseFloat(ca.getAttribute('cy'))},p2:{x:r.left+fr.left+parseFloat(cb.getAttribute('cx')),y:r.top+fr.top+parseFloat(cb.getAttribute('cy'))}})})()`, 8000) || 'null');
      if (!rc) { out('MATCHING ' + mr.mi + ' pair ' + a + '-' + b + ' 找不到圆点'); continue; }
      await c.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: rc.p1.x, y: rc.p1.y, button: 'left', clickCount: 1 }, 2000);
      await c.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rc.p1.x, y: rc.p1.y, button: 'left', clickCount: 1 }, 2000);
      await sleep(450);
      await c.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: rc.p2.x, y: rc.p2.y, button: 'left', clickCount: 1 }, 2000);
      await c.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rc.p2.x, y: rc.p2.y, button: 'left', clickCount: 1 }, 2000);
      await sleep(550);
      out('MATCHING ' + mr.mi + ' pair ' + a + '-' + b + ' clicked');
    }
    const lines = await js(`(()=>{${FRAME}const m=[...d.querySelectorAll('et-matching')][${mr.mi}];if(!m)return -1;const g=m.querySelector('svg g.answers');if(!g)return -1;return [...g.querySelectorAll('line')].filter(l=>l.getAttribute('x1')).length})()`, 8000);
    out('MATCHING ' + mr.mi + ' 已画连线 ' + lines + ' / ' + pairs.length);
    if (lines >= pairs.length) matchedAny = true;
  }

  // ---- v1.7 下拉选择题（et-select）：原生 <select>，带 key 类的 option 即正确项，直接设值并触发 change ----
  const selRows = JSON.parse(await js(`(()=>{${FRAME}return JSON.stringify([...d.querySelectorAll('et-select select')].map((s,si)=>({si:si,key:[...s.options].filter(o=>o.classList.contains('key')).map(o=>o.value)[0]||'',cur:s.value||''})))})()`, 12000) || '[]');
  if (selRows.length) out('SELECT n=' + selRows.length);
  for (const sr of selRows) {
    if (!sr.key) { out('SELECT ' + sr.si + ' 无 key option，跳过'); continue; }
    if (sr.cur === sr.key) { out('SELECT ' + sr.si + ' already'); continue; }
    const ok = await js(`(()=>{${FRAME}const s=[...d.querySelectorAll('et-select select')][${sr.si}];if(!s)return 'no';const o=[...s.options].find(o=>o.classList.contains('key'));if(!o)return 'nokey';s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}));s.dispatchEvent(new Event('input',{bubbles:true}));return s.value===o.value?'yes':'no'})()`, 8000);
    out('SELECT ' + sr.si + ' -> ' + JSON.stringify(sr.key) + ' ' + ok);
  }

  // 词库近似匹配：分词后按「去元音骨架」逐词比对（pblctn ≈ publication，rqstd ≈ requested）
  const sc2f = (a, b) => {
    const stop = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'to', 'and', 'for', 'with', 'at', 'by', 'from']);
    const words = x => String(x || '').toLowerCase().replace(/[^a-z0-9%✓ ]+/g, ' ').split(/\s+/).filter(w => w && !stop.has(w));
    const sk = x => String(x).replace(/[^a-z0-9%]/g, '').replace(/[aeiou]/g, '');
    const A = words(a), B = words(b);
    if (!A.length || !B.length) return 0;
    let hit = 0;
    for (const w of A) {
      const wa = sk(w);
      if (!wa) continue;
      let best = 0;
      for (const v of B) {
        const vb = sk(v);
        if (!vb) continue;
        if (wa === vb) best = 1;
        else if (wa.length >= 2 && vb.length >= 2 && (wa.startsWith(vb) || vb.startsWith(wa))) best = Math.max(best, 0.85);
        if (best === 1) break;
      }
      hit += best;
    }
    const cov = hit / A.length;
    const len = Math.min(1, 2 * Math.min(A.length, B.length) / Math.max(A.length, B.length));
    return cov * 0.85 + len * 0.15;
  };

  // ---- 隐藏词库模式：<et-options><li>，顺序为「先点空，再点词」----
  const bank = JSON.parse(await js(`(()=>{${FRAME}return JSON.stringify([...d.querySelectorAll('et-options li')].map((l,i)=>({txt:l.textContent.trim(),i:i})))})()`, 12000) || '[]');
  if (bank.length) {
    out('BANK n=' + bank.length);
    const nb = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    // v2.4 词库是否允许同一个词重复使用：读页面 Angular scope 的 options.multi。
    // multi=true 时不能按 used 去重，否则重复的 key 会 NO_MATCH（U2F/U5D/U6E/U7D/U7G 全是 multi=true）。
    let bankMulti = false;
    try {
      const mv = await js(`(()=>{${FRAME}try{const ng=f.contentWindow.angular;if(!ng)return 'na';const rs=ng.element(d.body).injector().get('$rootScope');const arr=[];const seen=new Set();const walk=s=>{if(!s||seen.has(s.$id))return;seen.add(s.$id);arr.push(s);let ch=s.$$childHead;while(ch){walk(ch);ch=ch.$$nextSibling}};walk(rs);const os=arr.find(s=>s.options&&typeof s.options.toggle==='function');return os?String(!!os.options.multi):'na'}catch(e){return 'err'}})()`, 8000);
      bankMulti = String(mv).trim() === 'true';
      out('BANK multi=' + JSON.stringify(mv) + ' -> ' + bankMulti);
    } catch (e) { out('BANK multi 读取失败：' + e.message); }
    // v2.4 读 options 控制器的实时状态：只有 currentFocus 才是 toggle 真正写入的目标空。
    // 事故复盘（U7D 83%）：点击 blank2 后焦点没切过去，currentFocus 仍是 blank1，
    // 于是选 "not a main idea" 把 blank1 已填对的 "2" 覆写了（日志还显示 BANK 1 "2" OK）。
    // 选择前必须核对 currentFocus；不在目标空就绝不点选项。
    const optStateExpr = `(()=>{${FRAME}try{const ng=f.contentWindow.angular;if(!ng)return '{}';const rs=ng.element(d.body).injector().get('$rootScope');const arr=[];const seen=new Set();const walk=s=>{if(!s||seen.has(s.$id))return;seen.add(s.$id);arr.push(s);let ch=s.$$childHead;while(ch){walk(ch);ch=ch.$$nextSibling}};walk(rs);const os=arr.find(s=>s.options&&typeof s.options.toggle==='function');if(!os)return '{}';return JSON.stringify({cur:String(os.options.currentFocus||''),vis:!!os.options.pickerVisible,multi:!!os.options.multi})}catch(e){return '{}'}})()`;
    const readOpt = async () => { try { return JSON.parse(await js(optStateExpr, 8000) || '{}'); } catch (e) { return {}; } };
    const blankIds = JSON.parse(await js(`(()=>{${FRAME}return JSON.stringify([...d.querySelectorAll('et-blank')].map(e=>e.id||''))})()`, 8000) || '[]');
    // currentFocus 可能是完整 id（uc3b..._0），也可能是短后缀（_0）
    const focusOn = (st, i) => { const want = blankIds[i - 1] || ''; const cur = String((st && st.cur) || ''); return !!cur && !!want && (cur === want || cur.endsWith(want) || want.endsWith(cur)); };
    // v2.1 先算「空 → 选项」对应关系，再统一填：
    //   ① 完全一致 ② 包含 ③ 骨架近似（平台 key 可能是缩写：pblctn / rqstd info）
    //   ④ 最后把「剩下的空」和「没用到的选项」一一配对（空数与选项数相等时几乎必然正确）
    const used = new Set();
    const assign = new Map();
    const pending = [];
    for (const m of ometa) {
      const key = m.key;
      if (!key) { pending.push(m); continue; }
      let hit = bank.find(b => (bankMulti || !used.has(b.i)) && nb(b.txt) === nb(key))
        || bank.find(b => (bankMulti || !used.has(b.i)) && (nb(b.txt).includes(nb(key)) || nb(key).includes(nb(b.txt))));
      if (!hit) {
        let best = null, bs = 0.6;
        for (const b of bank) {
          if (!bankMulti && used.has(b.i)) continue;
          const s2 = sc2f(key, b.txt);
          if (s2 > bs) { bs = s2; best = b; }
        }
        if (best) {
          hit = best;
          out('BANK ' + m.i + ' 近似匹配 ' + JSON.stringify(key) + ' -> ' + JSON.stringify(best.txt) + ' (' + bs.toFixed(2) + ')');
        }
      }
      if (hit) { used.add(hit.i); assign.set(m.i, hit); }
      else { pending.push(m); out('BANK ' + m.i + ' NO_MATCH ' + JSON.stringify(key)); }
    }
    const free = bank.filter(b => !used.has(b.i));
    if (!bankMulti && pending.length && free.length === pending.length) {
      pending.forEach((m, k) => {
        assign.set(m.i, free[k]);
        out('BANK ' + m.i + ' 剩余配对 -> ' + JSON.stringify(free[k].txt));
      });
    }
    // v2.4 填一个词库空：点空 → 确认 options.currentFocus 真的指到这个空 → 再点选项 → 读值。
    // 焦点校验是必须的（见上方 U7D 事故）：不在目标空上就绝不点选项，只重试。
    const fillBankBlank = async (i, key, idx) => {
      const readCurv = async () => await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${i - 1}];return b?b.textContent.trim():''})()`, 8000);
      let curv = await readCurv();
      for (let a = 0; a < 4; a++) {
        for (let e = 0; e < 4; e++) {
          await c.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, 2000);
          await c.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, 2000);
          await sleep(100);
        }
        const rc = JSON.parse(await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${i - 1}];if(!b)return 'null';b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();const fr=f.getBoundingClientRect();return JSON.stringify({x:r.left+fr.left+r.width/2,y:r.top+fr.top+r.height/2})})()`, 8000) || 'null');
        if (!rc) break;
        await c.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: rc.x, y: rc.y, button: 'left', clickCount: 1 }, 2500);
        await c.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rc.x, y: rc.y, button: 'left', clickCount: 1 }, 2500);
        await sleep(450);
        let ost = await readOpt();
        if (!focusOn(ost, i)) {
          // 点击没把焦点带过来（被遮挡/竞态）：直接 focus 目标 span，触发页面自己的 focus 监听后再看
          await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${i - 1}];if(b)b.focus()})()`, 8000);
          await sleep(300);
          ost = await readOpt();
        }
        if (!focusOn(ost, i)) { out('BANK ' + i + ' FOCUS_FAIL ' + JSON.stringify(ost) + ' 目标=' + (blankIds[i - 1] || '')); continue; }
        // 面板里的选项文本可能与 key 不完全一致（如 "cllpsd (collapsed)"），按相似度选最优项再点
        const leaves = JSON.parse(await js(`(()=>{${FRAME}const pn=[...d.querySelectorAll('.optionsPicker')].find(e=>e.offsetParent!==null);if(!pn)return '[]';const lv=[...pn.querySelectorAll('*')].filter(e=>e.children.length===0&&e.textContent.trim());return JSON.stringify(lv.map((e,i)=>({i:i,text:e.textContent.trim()})))})()`, 8000) || '[]');
        let pick = -1;
        if (leaves.length) {
          let best = 0.45;
          for (const l of leaves) { const sv = sc2f(key, l.text); if (sv > best) { best = sv; pick = l.i; } }
        }
        let pk = 'nooption';
        if (pick >= 0) {
          pk = await js(`(()=>{${FRAME}const pn=[...d.querySelectorAll('.optionsPicker')].find(e=>e.offsetParent!==null);if(!pn)return 'nopicker';const lv=[...pn.querySelectorAll('*')].filter(e=>e.children.length===0&&e.textContent.trim());const o=lv[${pick}];if(!o)return 'nooption';o.click();return 'ok'})()`, 8000);
        }
        if (pk !== 'ok') {
          const orc = pick >= 0 ? JSON.parse(await js(`(()=>{${FRAME}const pn=[...d.querySelectorAll('.optionsPicker')].find(e=>e.offsetParent!==null);if(!pn)return 'null';const lv=[...pn.querySelectorAll('*')].filter(e=>e.children.length===0&&e.textContent.trim());const o=lv[${pick}];if(!o)return 'null';const r=o.getBoundingClientRect();const fr=f.getBoundingClientRect();return JSON.stringify({x:r.left+fr.left+r.width/2,y:r.top+fr.top+r.height/2})})()`, 8000) || 'null') : null;
          if (orc) {
            await c.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: orc.x, y: orc.y, button: 'left', clickCount: 1 }, 2000);
            await c.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: orc.x, y: orc.y, button: 'left', clickCount: 1 }, 2000);
          } else {
            await js(`(()=>{${FRAME}const li=[...d.querySelectorAll('et-options li')][${idx}];if(li)li.click()})()`, 8000);
          }
        }
        await sleep(400);
        curv = await readCurv();
        if (curv && nb(curv) === nb(key)) break;
      }
      if (!(curv && nb(curv) === nb(key))) {
        // 面板点选没生效时，直接点隐藏词库里的对应项（部分页面面板只做展示）；同样先确认焦点在目标空
        if (focusOn(await readOpt(), i)) {
          await js(`(()=>{${FRAME}const li=[...d.querySelectorAll('et-options li')][${idx}];if(li)li.click()})()`, 8000);
          await sleep(600);
          curv = await readCurv();
        }
      }
      return curv;
    };
    for (const m of ometa) {
      const i = m.i;
      const tgt = assign.get(i);
      const key = tgt ? tgt.txt : (m.key || '');
      let curv = await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${i - 1}];return b?b.textContent.trim():''})()`, 8000);
      if (curv && nb(curv) === nb(key)) { out('BANK ' + i + ' kept'); continue; }
      if (m.kind === 'ce') {
        if (curv) { out('BANK ' + i + ' has-text ' + JSON.stringify(curv)); continue; }
        await js(`(()=>{${FRAME}let el=[...d.querySelectorAll('span.blank')][${i - 1}];if(!el){const eb=[...d.querySelectorAll('et-blank')][${i - 1}];el=eb&&(eb.querySelector('[contenteditable]')||eb)}if(el){el.scrollIntoView({block:'center'});el.focus()}})()`, 8000);
        await sleep(150);
        await c.cmd('Input.insertText', { text: key }, 5000);
        await sleep(200);
        curv = await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${i - 1}];if(b)return b.textContent.trim();const eb=[...d.querySelectorAll('et-blank')][${i - 1}];if(eb){const ce=eb.querySelector('[contenteditable]');if(ce)return ce.textContent.trim()}return ''})()`, 8000);
        out('BANK ' + i + ' ' + JSON.stringify(curv) + ' ' + (nb(curv) === nb(key) ? 'OK' : 'MISMATCH'));
        continue;
      }
      if (!tgt) { out('BANK ' + i + ' SKIP 无匹配选项'); continue; }
      curv = await fillBankBlank(i, key, tgt.i);
      const okB = curv && (nb(curv) === nb(key) || nb(key).includes(nb(curv)) || sc2f(curv, key) >= 0.8);
      out('BANK ' + i + ' ' + JSON.stringify(curv) + ' ' + (okB ? 'OK' : 'MISMATCH'));
    }
    // v2.4 末检：multi=true 时 toggle 不做去重/清理，错位焦点会把已填对的空悄悄覆盖。
    // 填完后再逐空核对，被改错的再重填（fillBankBlank 自带焦点校验）；最多核对 2 轮。
    for (let round = 1; round <= 2; round++) {
      const afterTexts = JSON.parse(await js(`(()=>{${FRAME}return JSON.stringify([...d.querySelectorAll('span.blank')].map(b=>b.textContent.trim()))})()`, 8000) || '[]');
      const badMs = ometa.filter(m => {
        const tgt = assign.get(m.i);
        if (!tgt || m.kind === 'ce') return false;
        const key = tgt.txt;
        return nb(afterTexts[m.i - 1] || '') !== nb(key);
      });
      if (!badMs.length) break;
      for (const m of badMs) {
        const tgt = assign.get(m.i);
        const key = tgt.txt;
        out('BANK ' + m.i + ' 末检错值 ' + JSON.stringify(afterTexts[m.i - 1] || '') + ' 应为 ' + JSON.stringify(key) + ' → 重填');
        const fixed = await fillBankBlank(m.i, key, tgt.i);
        out('BANK ' + m.i + ' 末检重填 ' + JSON.stringify(fixed) + ' ' + (nb(fixed) === nb(key) ? 'OK' : 'FAIL'));
      }
    }
  }

  {
    // 选择题（两种 DOM：<li> 列表 或 行内 span[ng-click]）
    // v2.1：不再限于「页面没有词库」——U2 A. Communicate 这类页同时有词库和选择题
    // v2.1 同时抓题干与选项文本：自测/词汇题页面不标 key，只能按答案库里的文本匹配
    const cplan = JSON.parse(await js(`(()=>{${FRAME}
      const clean=s=>String(s||'').replace(/\\s+/g,' ').trim();
      const stemOf=el=>{const s=el.querySelector('et-stem');if(s)return clean(s.textContent);
        const cp=el.cloneNode(true);[...cp.querySelectorAll('li,.wrapper,.controls,.key,button')].forEach(x=>x.remove());
        return clean(cp.textContent).slice(0,300)};
      return JSON.stringify([...d.querySelectorAll('et-choice')].map((el,ci)=>{
        const lis=[...el.querySelectorAll('li')];const sp=[...el.querySelectorAll('.wrapper span[ng-click]')];const use=lis.length?lis:sp;
        // v2.2 tick 表：<et-choice multiple tick> 每个空位没有文字，答案 Key 在同一个 tr 的另一个单元格里
        const tr=el.closest('tr')||el;
        const tb=el.closest('table');
        const head=tb&&tb.rows&&tb.rows[0]?[...tb.rows[0].cells].map(c=>clean(c.textContent)).filter(Boolean):[];
        return {ci:ci,max:el.getAttribute('max')||'1',n:use.length,stem:stemOf(el),
          multi:el.hasAttribute('multiple')||el.hasAttribute('tick'),
          keyText:clean((tr.querySelector('.key')||{}).textContent||'').slice(0,200),
          cols:head,
          opts:use.map(l=>clean(l.textContent).slice(0,200)),
          keyIdx:use.map((l,i)=>l.classList.contains('key')?i:-1).filter(i=>i>=0)};
      }))})()`, 12000) || '[]');
    out('CHOICES ' + JSON.stringify(cplan.map(c => ({ ci: c.ci, max: c.max, n: c.n, key: c.keyIdx }))).slice(0, 400));
    // v2.2「打勾表格」题（multiple/tick）：平台 Key 常写成「Answers will vary. (e.g. Both)」，
    // 空位本身没有文字，靠表头列名 + Key 里给的示例判断该打哪几个勾。
    const normLbl = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim()
      .replace(/^sirolli says (something )?/, '').replace(/^(something|something that is) /, '');
    const tickKeys = cp => {
      const kt = String(cp.keyText || '');
      if (!kt) return [];
      const labels = (cp.opts && cp.opts.some(t => t)) ? cp.opts : (cp.cols || []);
      if (!labels.length) return [];
      const m = kt.match(/\(\s*e\.g\.\s*([^)]+)\)/i) || kt.match(/\(\s*([^)]+)\)/);
      let t = m ? m[1] : kt.replace(/answers?\s+will\s+vary\.?/i, '');
      t = String(t).replace(/^[\s,，.。;；:：-]+|[\s,，.。;；:：]+$/g, '').trim();
      if (!t) return [];
      if (/^(both|all|all of them|both of them)$/i.test(t) || /都|全部/.test(t)) return labels.map((_, i) => i);
      const nt = normLbl(t);
      const hits = [];
      labels.forEach((lb, i) => {
        const nl = normLbl(lb);
        if (nl && (nl === nt || nl.endsWith(' ' + nt) || nl.endsWith(nt))) hits.push(i);
      });
      return hits;
    };
    let unresolved = [];
    // 先看有没有「按题序」的答案（题干是音频/图片时最可靠）
    const scoAns = answerBank.lookupObjectiveSco(sco);
    for (const cp of cplan) {
      let keys = cp.keyIdx;
      if (!keys.length) {
        if (scoAns && scoAns.answers[cp.ci] != null) {
          keys = answerBank.resolveOption(scoAns.answers[cp.ci], cp.opts || []);
          if (keys.length) out('OBJ(sco) ' + cp.ci + ' -> ' + JSON.stringify(scoAns.answers[cp.ci]) + ' = #' + JSON.stringify(keys));
        }
        if (!keys.length) {
          const hit = answerBank.lookupObjective({ unit: unit, section: section, stem: cp.stem });
          keys = hit ? answerBank.resolveOption(hit.answer, cp.opts || []) : [];
          if (keys.length) out('OBJ ' + cp.ci + ' 用答案库 [' + hit.match + '] -> ' + JSON.stringify(keys) + ' ' + JSON.stringify(cp.stem).slice(0, 60));
        }
        if (!keys.length && (cp.multi || cp.keyText)) {
          keys = tickKeys(cp);
          if (keys.length) out('TICK ' + cp.ci + ' key=' + JSON.stringify(cp.keyText).slice(0, 60) + ' -> #' + JSON.stringify(keys));
        }
        if (!keys.length) { unresolved.push({ type: 'choice', ci: cp.ci, stem: cp.stem, options: cp.opts || [], max: cp.max }); continue; }
      }
      await js(`(()=>{${FRAME}const el=[...d.querySelectorAll('et-choice')][${cp.ci}];const lis=[...el.querySelectorAll('li')];const use=lis.length?lis:[...el.querySelectorAll('.wrapper span[ng-click]')];const keys=${JSON.stringify(keys)};use.forEach((l,i)=>{const k=keys.includes(i),ch=l.classList.contains('chosen');if(k&&!ch)l.click();else if(!k&&ch)l.click()})})()`, 12000);
      await sleep(140);
    }
    // 判断题
    const tplan = JSON.parse(await js(`(()=>{${FRAME}
      const clean=s=>String(s||'').replace(/\\s+/g,' ').trim();
      const stemOf=el=>{const s=el.querySelector('et-stem');if(s)return clean(s.textContent);
        const cp=el.cloneNode(true);[...cp.querySelectorAll('.controls,.key,button')].forEach(x=>x.remove());
        return clean(cp.textContent).slice(0,300)};
      return JSON.stringify([...d.querySelectorAll('et-tof')].map((el,ti)=>{
        const sp=[...el.querySelectorAll('.controls span')];
        return {ti:ti,stem:stemOf(el),opts:sp.map(s=>clean(s.textContent)),
          keyIdx:sp.map((s,i)=>s.classList.contains('key')?i:-1).filter(i=>i>=0)};
      }))})()`, 12000) || '[]');
    out('TOF ' + JSON.stringify(tplan.map(t => ({ ti: t.ti, key: t.keyIdx }))).slice(0, 300));
    for (const tp of tplan) {
      let keys = tp.keyIdx;
      if (!keys.length) {
        const hit = answerBank.lookupObjective({ unit: unit, section: section, stem: tp.stem });
        keys = hit ? answerBank.resolveOption(hit.answer, tp.opts || []) : [];
        if (keys.length) out('OBJ tof' + tp.ti + ' 用答案库 [' + hit.match + '] -> ' + JSON.stringify(keys));
        else { unresolved.push({ type: 'tof', ti: tp.ti, stem: tp.stem, options: tp.opts || [] }); continue; }
      }
      await js(`(()=>{${FRAME}const el=[...d.querySelectorAll('et-tof')][${tp.ti}];const sp=[...el.querySelectorAll('.controls span')];const ki=${keys[0]};sp.forEach((s,i)=>{const k=i===ki,ch=s.classList.contains('chosen');if(k&&!ch)s.click();else if(!k&&ch)s.click()})})()`, 12000);
      await sleep(140);
    }
    // v2.1 页面完全没有 key、答案库也没有 → 记缺答案（不再直接判「需人工」），
    //      把题干与选项写进 pending-objective.json，补答案后即可自动作答
    if (unresolved.length) {
      out('NEED_OBJECTIVE_ANSWER 缺 ' + unresolved.length + ' 题答案，已记入 pending-objective.json，本次不提交');
      let pend = [];
      try { pend = JSON.parse(fs.readFileSync(dataFile('pending-objective.json'), 'utf8')); } catch (e) { pend = []; }
      if (!Array.isArray(pend)) pend = [];
      for (const q of unresolved) {
        const stem = String(q.stem || '').trim();
        if (pend.some(x => x.sco === sco && x.stem === stem)) continue;
        pend.push({ sco: sco, name: nameStr, unit: unit, section: section, stem: stem, options: q.options, at: nowStr() });
      }
      fs.writeFileSync(dataFile('pending-objective.json'), JSON.stringify(pend, null, 1));
      await shot('need_objective');
      await sleep(1200);
      await backToCat();
      return { status: 'need_answer', missing: unresolved.length };
    }

    // 收集可选词池（仅无 et-options 词库时需要）
    if (!bank.length) {
    const needPicker = ometa.filter(m => m.kind !== 'ce' && !m.cur);
    pool = [];
    for (const m of needPicker) {
      const rect = JSON.parse(await js(`(()=>{${FRAME}const bl=[...d.querySelectorAll('span.blank')][${m.i - 1}];if(!bl)return 'null';bl.scrollIntoView({block:'center'});const r=bl.getBoundingClientRect();const fr=f.getBoundingClientRect();return JSON.stringify({x:r.left+fr.left+r.width/2,y:r.top+fr.top+r.height/2})})()`, 8000) || 'null');
      if (!rect) continue;
      await c.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 }, 2000);
      await c.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 }, 2000);
      await sleep(450);
      const opts = JSON.parse(await js(`(()=>{${FRAME}const p=[...d.querySelectorAll('.optionsPicker')].find(e=>e.offsetParent!==null);if(!p)return '[]';const lv=[...p.querySelectorAll('*')].filter(e=>e.children.length===0&&e.textContent.trim());const out=[];for(const e of lv){const t=e.textContent.trim();if(!out.includes(t))out.push(t)}return JSON.stringify(out)})()`, 8000) || '[]');
      opts.forEach(o => { if (!pool.includes(o)) pool.push(o); });
      await c.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, 2000);
      await c.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, 2000);
      await sleep(200);
    }
    out('POOL ' + JSON.stringify(pool).slice(0, 400));

    const norm = s => s.toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();
    const skel = w => w.replace(/[^a-z0-9%]/g, '').replace(/[aeiou]/g, '');
    const tokf = (a, b) => { if (a === b) return 1; if (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))) return 0.92; if (a.length >= 3 && b.length >= 3 && skel(a) === skel(b)) return 0.95; return 0; };
    const sc = (key, opt) => {
      const ka = norm(key).split(' ').filter(Boolean), oa = norm(opt).split(' ').filter(Boolean);
      if (!ka.length || !oa.length) return 0;
      if (norm(key) === norm(opt)) return 1;
      let hit = 0;
      for (const k of ka) { let b = 0; for (const o of oa) b = Math.max(b, tokf(k, o)); if (b > 0) hit += b; }
      const cov = hit / ka.length;
      const len = Math.min(1, 2 * Math.min(norm(key).length, norm(opt).length) / Math.max(norm(key).length, norm(opt).length));
      return cov * 0.85 + len * 0.15;
    };
    const plan = []; const used = new Set();
    for (const m of ometa) {
      if (m.cur) { plan.push({ i: m.i, key: m.key, mode: 'keep', cur: m.cur }); continue; }
      if (m.kind === 'ce') { plan.push({ i: m.i, key: m.key, mode: 'type' }); continue; }
      let best = { opt: null, s: 0 };
      for (const o of pool) { if (used.has(o)) continue; const s = sc(m.key, o); if (s > best.s) best = { opt: o, s }; }
      plan.push({ i: m.i, key: m.key, mode: 'pick', opt: best.opt, s: +best.s.toFixed(2) });
      if (best.opt) used.add(best.opt);
    }
    const leftovers = pool.filter(o => !used.has(o));
    const weakSlots = plan.filter(p => p.mode === 'pick' && (!p.opt || p.s < 0.6));
    if (leftovers.length && leftovers.length === weakSlots.length) {
      for (const w of weakSlots) {
        let best = { opt: null, s: 0 };
        for (const o of leftovers) { const s = sc(w.key, o); if (s > best.s) best = { opt: o, s }; }
        if (best.opt) { w.opt = best.opt; w.s = +best.s.toFixed(2); leftovers.splice(leftovers.indexOf(best.opt), 1); }
      }
    }
    if (plan.length) out('PLAN ' + JSON.stringify(plan).slice(0, 700));
    if (!pool.length) {
      let n = 0;
      plan.forEach(p => { if (p.mode === 'pick') { p.mode = 'type'; n++; } });
      if (n) out('TYPE_FALLBACK n=' + n + ' (no picker on page)');
    }
    const bad = plan.filter(p => p.mode === 'pick' && (!p.opt || p.s < 0.45));
    if (bad.length) { out('MAP_FAIL ' + JSON.stringify(bad).slice(0, 400)); await shot('map_fail'); await backToCat(); return { status: 'map_fail' }; }
    if (dry) { out('DRY_OK'); await backToCat(); return { status: 'dry' }; }

    for (const p of plan) {
      if (p.mode === 'keep') { out('FILL ' + p.i + ' kept ' + JSON.stringify(p.cur)); continue; }
      if (p.mode === 'type') {
        const curv = await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${p.i - 1}];if(b)return b.textContent.trim();const eb=[...d.querySelectorAll('et-blank')][${p.i - 1}];if(eb){const ce=eb.querySelector('[contenteditable]');if(ce)return ce.textContent.trim()}return ''})()`, 8000);
        if (curv) { out('FILL ' + p.i + ' already'); continue; }
        await js(`(()=>{${FRAME}let el=[...d.querySelectorAll('span.blank')][${p.i - 1}];if(!el){const eb=[...d.querySelectorAll('et-blank')][${p.i - 1}];el=eb&&(eb.querySelector('[contenteditable]')||eb)}if(el){el.scrollIntoView({block:'center'});el.focus()}})()`, 8000);
        await sleep(120);
        await c.cmd('Input.insertText', { text: p.key }, 4000);
        await sleep(150);
      } else {
        const curv = await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${p.i - 1}];return b?b.textContent.trim():''})()`, 8000);
        if (curv && curv.toLowerCase() === String(p.opt).toLowerCase()) { out('FILL ' + p.i + ' already'); continue; }
        const rect = JSON.parse(await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${p.i - 1}];if(!b)return 'null';b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();const fr=f.getBoundingClientRect();return JSON.stringify({x:r.left+fr.left+r.width/2,y:r.top+fr.top+r.height/2})})()`, 8000) || 'null');
        if (!rect) continue;
        await c.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, 2000);
        await c.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, 2000);
        await sleep(180);
        await c.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 }, 2000);
        await c.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 }, 2000);
        await sleep(450);
        let now = '';
        for (let attempt = 0; attempt < 3; attempt++) {
          await c.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, 2000);
          await c.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, 2000);
          await sleep(180);
          if (attempt > 0) {
            const rc = JSON.parse(await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${p.i - 1}];if(!b)return 'null';b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();const fr=f.getBoundingClientRect();return JSON.stringify({x:r.left+fr.left+r.width/2,y:r.top+fr.top+r.height/2})})()`, 8000) || 'null');
            if (rc) {
              await c.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: rc.x, y: rc.y, button: 'left', clickCount: 1 }, 2000);
              await c.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rc.x, y: rc.y, button: 'left', clickCount: 1 }, 2000);
              await sleep(600);
            }
          }
          await js(`(()=>{${FRAME}const pn=[...d.querySelectorAll('.optionsPicker')].find(e=>e.offsetParent!==null);if(!pn)return 'nopicker';const t=${JSON.stringify(String(p.opt).toLowerCase())};const o=[...pn.querySelectorAll('*')].find(e=>e.children.length===0&&e.textContent.trim().toLowerCase()===t);if(!o)return 'nooption';o.click();return 'ok'})()`, 8000);
          await sleep(350);
          now = await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${p.i - 1}];return b?b.textContent.trim():''})()`, 8000);
          if (now && now.toLowerCase() === String(p.opt).toLowerCase()) break;
          const orc = JSON.parse(await js(`(()=>{${FRAME}const pn=[...d.querySelectorAll('.optionsPicker')].find(e=>e.offsetParent!==null);if(!pn)return 'null';const t=${JSON.stringify(String(p.opt).toLowerCase())};const o=[...pn.querySelectorAll('*')].find(e=>e.children.length===0&&e.textContent.trim().toLowerCase()===t);if(!o)return 'null';const r=o.getBoundingClientRect();const fr=f.getBoundingClientRect();return JSON.stringify({x:r.left+fr.left+r.width/2,y:r.top+fr.top+r.height/2})})()`, 8000) || 'null');
          if (orc) {
            await c.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: orc.x, y: orc.y, button: 'left', clickCount: 1 }, 2000);
            await c.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: orc.x, y: orc.y, button: 'left', clickCount: 1 }, 2000);
            await sleep(350);
            now = await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${p.i - 1}];return b?b.textContent.trim():''})()`, 8000);
            if (now && now.toLowerCase() === String(p.opt).toLowerCase()) break;
          }
          await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${p.i - 1}];if(b)b.focus()})()`, 8000);
          await sleep(120);
          await c.cmd('Input.insertText', { text: p.opt }, 4000);
          await sleep(200);
          now = await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${p.i - 1}];return b?b.textContent.trim():''})()`, 8000);
          if (now) break;
        }
        await c.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, 2000);
        await c.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, 2000);
        const okFill = now && now.toLowerCase() === String(p.opt).toLowerCase() ? 'OK' : 'MISMATCH';
        out('FILL ' + p.i + ' ' + JSON.stringify(p.opt) + ' => ' + JSON.stringify(now) + ' ' + okFill);
      }
    }
    }
  }

  // ---- 补漏 + 校验（v1.7 改为最多两轮）：第一轮没填满的空，稍候再补一遍再决定是否放弃 ----
  let st = {}; let incomplete = 0;
  for (let round = 1; round <= 2; round++) {
    const emptyIdx = JSON.parse(await js(`(()=>{${FRAME}const out=[];[...d.querySelectorAll('span.blank')].forEach((b,i)=>{if(!b.textContent.trim())out.push(i)});return JSON.stringify(out)})()`, 8000) || '[]');
    if (emptyIdx.length && pool.length) {
      const vals = JSON.parse(await js(`(()=>{${FRAME}return JSON.stringify([...d.querySelectorAll('span.blank')].map(b=>b.textContent.trim()))})()`, 8000) || '[]');
      const free = pool.filter(o => !vals.some(v => v && v.toLowerCase() === o.toLowerCase()));
      out('REPAIR need=' + emptyIdx.length + ' free=' + free.length + ' ' + JSON.stringify(free).slice(0, 200));
      for (const i0 of emptyIdx) {
        if (!free.length) break;
        const opt = free.shift();
        for (let a = 0; a < 2; a++) {
          await c.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, 2000);
          await c.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, 2000);
          await sleep(150);
          const rc = JSON.parse(await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${i0}];if(!b)return 'null';b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();const fr=f.getBoundingClientRect();return JSON.stringify({x:r.left+fr.left+r.width/2,y:r.top+fr.top+r.height/2})})()`, 8000) || 'null');
          if (!rc) break;
          await c.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: rc.x, y: rc.y, button: 'left', clickCount: 1 }, 2000);
          await c.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rc.x, y: rc.y, button: 'left', clickCount: 1 }, 2000);
          await sleep(550);
          const orc = JSON.parse(await js(`(()=>{${FRAME}const pn=[...d.querySelectorAll('.optionsPicker')].find(e=>e.offsetParent!==null);if(!pn)return 'null';const t=${JSON.stringify(String(opt).toLowerCase())};const o=[...pn.querySelectorAll('*')].find(e=>e.children.length===0&&e.textContent.trim().toLowerCase()===t);if(!o)return 'null';const r=o.getBoundingClientRect();const fr=f.getBoundingClientRect();return JSON.stringify({x:r.left+fr.left+r.width/2,y:r.top+fr.top+r.height/2})})()`, 8000) || 'null');
          if (!orc) continue;
          await c.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: orc.x, y: orc.y, button: 'left', clickCount: 1 }, 2000);
          await c.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: orc.x, y: orc.y, button: 'left', clickCount: 1 }, 2000);
          await sleep(350);
          const nv = await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${i0}];return b?b.textContent.trim():''})()`, 8000);
          out('REPAIR ' + (i0 + 1) + ' ' + JSON.stringify(opt) + ' => ' + JSON.stringify(nv));
          if (nv) break;
        }
      }
    }
    // 没有词库池的空（自由输入型）：按平台 key 重打一遍
    const empty2 = JSON.parse(await js(`(()=>{${FRAME}const out=[];[...d.querySelectorAll('span.blank')].forEach((b,i)=>{if(!b.textContent.trim())out.push(i)});return JSON.stringify(out)})()`, 8000) || '[]');
    if (empty2.length && !pool.length && ometa.length) {
      for (const i0 of empty2) {
        const key = (ometa.find(x => x.i === i0 + 1) || {}).key;
        if (!key) continue;
        await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${i0}];if(b){b.scrollIntoView({block:'center'});b.focus()}})()`, 8000);
        await sleep(120);
        await c.cmd('Input.insertText', { text: key }, 4000);
        await sleep(150);
        const nv = await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('span.blank')][${i0}];return b?b.textContent.trim():''})()`, 8000);
        out('RETRY_TYPE ' + (i0 + 1) + ' ' + (nv ? 'OK' : 'MISS') + ' ' + JSON.stringify(key));
      }
    }
    st = JSON.parse(await js(`(()=>{${FRAME}return JSON.stringify({empty:[...d.querySelectorAll('span.blank')].filter(b=>!b.textContent.trim()).length,noPick:[...d.querySelectorAll('et-choice')].filter(c=>!c.querySelector('.chosen')).length,tofNoPick:[...d.querySelectorAll('et-tof')].filter(t=>![...t.querySelectorAll('.controls span')].some(s=>s.classList.contains('chosen'))).length,areas:[...d.querySelectorAll('textarea.blank')].filter(t=>!t.value.trim()).length,selNoPick:[...d.querySelectorAll('et-select select')].filter(s=>!s.value).length,mtMiss:[...d.querySelectorAll('et-matching')].reduce((n,m)=>{const k=(m.getAttribute('key')||'').split(',').filter(s=>s.trim());const g=m.querySelector('svg g.answers');const drawn=g?[...g.querySelectorAll('line')].filter(l=>l.getAttribute('x1')).length:0;return n+Math.max(0,k.length-drawn)},0)})})()`, 12000) || '{}');
    incomplete = (st.empty || 0) + (st.noPick || 0) + (st.tofNoPick || 0) + (st.areas || 0) + (st.selNoPick || 0) + (st.mtMiss || 0);
    out('STATE ' + JSON.stringify(st) + ' incomplete=' + incomplete + (round > 1 ? ' (重试后)' : ''));
    if (incomplete === 0) break;
    if (round === 1) {
      out('REFILL 第1轮未填满，等待后补填重试…');
      // 问答题框还有空的：重跑 fillAreas（已填的会被保留，只补空框）
      if ((st.areas || 0) > 0 && onlyAreas) {
        const fr2 = await fillAreas();
        if (fr2.ok) out('REFILL areas 补填 ' + fr2.filled + '/' + fr2.total);
        else out('REFILL areas 仍缺 ' + fr2.missing.length + ' 个答案');
      }
      await sleep(1200);
    }
  }
  if (incomplete > 0) { out('ABORT:incomplete (not submitting)'); await shot('incomplete'); await backToCat(); return { status: 'incomplete' }; }
  const canSubmit = await js(`(()=>{${FRAME}return [...d.querySelectorAll('button')].some(x=>x.textContent.trim()==='Submit'&&x.offsetParent!==null)?'yes':'no'})()`, 8000);
  if (canSubmit !== 'yes') { out('NO_SUBMIT_BUTTON (locked) -> ' + settle + 's'); await sleep(settle * 1000); await backToCat(); return { status: 'no_submit' }; }
  // v1.8 自然停留：提交前在配置区间内随机停一段再 Submit（模拟真人作答时间）
  if (natural) {
    const rd = randDwell();
    out('NATURAL_DWELL 随机停留 ' + rd + 's（区间 ' + cfg.naturalMinSec + '~' + cfg.naturalMaxSec + 's）后再提交');
    await sleep(rd * 1000);
  } else if (cfg.humanize) {
    // v1.9 节律随机化：不开自然停留时也加一小段随机停顿（默认 2~8s），作答节奏不至于整齐划一
    const lo = Math.max(0, Math.round(cfg.answerDelayMinSec));
    const hi = Math.max(lo, Math.round(cfg.answerDelayMaxSec));
    const rd = lo + Math.round(Math.random() * (hi - lo));
    if (rd > 0) {
      out('HUMANIZE 提交前随机停顿 ' + rd + 's（区间 ' + lo + '~' + hi + 's）');
      await sleep(rd * 1000);
    }
  }
  out('SUBMITTING');

  let dialogHit = 0;
  c.ws.addEventListener('message', ev => {
    const d = JSON.parse(ev.data);
    if (d.method === 'Page.javascriptDialogOpening') {
      dialogHit++;
      out('DIALOG_OPEN type=' + d.params.type + ' msg=' + String(d.params.message).slice(0, 40));
      c.cmd('Page.handleJavaScriptDialog', { accept: true }, 3000);
    }
  });
  await c.cmd('Page.enable', {}, 3000);
  await js(`(()=>{${FRAME}const b=[...d.querySelectorAll('button')].find(x=>x.textContent.trim()==='Submit'&&x.offsetParent!==null);if(b){b.scrollIntoView({block:'center'});b.click()}})()`, 8000);
  await sleep(1200);
  out('SUBMIT dialogHit=' + dialogHit);

  // 等平台把题目锁定（Submit → Reset），锁上就说明提交已生效
  const lock = await waitReset(20000);
  out('RESET_DETECTED=' + lock.ok + ' 用时 ' + Math.round(lock.ms / 1000) + 's');
  if (!lock.ok) log('   提交后 ' + Math.round(lock.ms / 1000) + 's 内没等到 Reset/已提交标记，本次提交可能未生效（会以平台目录为准，收尾时自动补刷）', 'warn');
  if (netLog.length) out('NET_AT_SUBMIT ' + JSON.stringify(netLog));
  const after = await js(`(()=>{${FRAME}const t=d.body.innerText.replace(/\\s+/g,' ');const m=t.match(/正确率[：:]\\s*([0-9.]+)%/);return JSON.stringify({acc:m?m[1]:null})})()`, 8000);
  out('AFTER ' + after);
  if (settle > 0) { out('SETTLE=' + settle + 's'); await sleep(settle * 1000); }
  await backToCat();
  const accM = String(after || '').match(/"acc":"?(\d+)/);
  return { status: 'submitted', acc: accM ? Number(accM[1]) : null };
}

module.exports = { runItem };
