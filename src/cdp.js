// 极简 CDP 客户端（基于 Node 内置 WebSocket / fetch）
const fs = require('fs');
const { cfg } = require('./config');

const base = () => `http://127.0.0.1:${cfg.debugPort}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 带超时的 HTTP 调用：浏览器假死时不能无限挂着（旧版 fetch 无 timeout，单次最长可卡 300s），
// 超时统一抛成 "fetch failed: ..." 形式，好让 driver 的断线自愈逻辑识别。
async function fetchJson(path, opts, timeoutMs) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs || 8000);
  try {
    const r = await fetch(base() + path, Object.assign({ signal: ctl.signal }, opts || {}));
    return await r.json();
  } catch (e) {
    throw new Error('fetch failed: ' + ((e && e.message) || e));
  } finally {
    clearTimeout(timer);
  }
}

async function list() {
  const all = await fetchJson('/json/list', {}, 8000);
  return (Array.isArray(all) ? all : []).filter(t => t.type === 'page');
}

async function newTab(url) {
  return await fetchJson('/json/new?' + encodeURIComponent(url), { method: 'PUT' }, 10000);
}

async function closeTab(id) { try { await fetchJson('/json/close/' + id, {}, 5000); } catch (e) { } }

// 取一个可用标签页：已有匹配的直接用，否则把遗留的空白页导航过去，都没有才新建
async function ensureTab(match, url) {
  const tabs = await list();
  const hit = tabs.find(t => match.test(t.url));
  if (hit) return hit;
  const blank = tabs.find(t => /^about:blank/i.test(t.url));
  if (blank) {
    try {
      const c = await connect(blank.webSocketDebuggerUrl);
      await c.cmd('Page.navigate', { url: url }, 10000);
      c.close();
    } catch (e) { }
    await sleep(400);
    return (await list()).find(t => t.id === blank.id) || blank;
  }
  const nt = await newTab(url);
  await sleep(400);
  return nt;
}

// 清掉遗留的空白页与重复的目录页，避免浏览器窗口里堆一串 about:blank
async function tidy() {
  let closed = 0;
  try {
    const tabs = await list();
    let keptCatalog = false;
    for (const t of tabs) {
      if (/^about:blank/i.test(t.url)) { await closeTab(t.id); closed++; continue; }
      if (/course_info\.aspx/i.test(t.url) && !/sco=/i.test(t.url)) {
        if (keptCatalog) { await closeTab(t.id); closed++; }
        else keptCatalog = true;
      }
    }
  } catch (e) { }
  return closed;
}

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  // 连 WebSocket 必须带超时：标签页假死时 onopen 永远不来，整个批次会卡死在这里（旧版没有超时）
  await new Promise((res, rej) => {
    const timer = setTimeout(() => {
      try { ws.close(); } catch (e) { }
      rej(new Error('fetch failed: WebSocket 连接超时'));
    }, 10000);
    ws.onopen = () => { clearTimeout(timer); res(); };
    ws.onerror = () => { clearTimeout(timer); rej(new Error('fetch failed: WebSocket 连接失败')); };
  });
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.addEventListener('message', ev => {
    const d = JSON.parse(ev.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    if (d.method) events.push(d);
  });
  const cmd = (method, params, timeoutMs) => new Promise(res => {
    const cid = ++id;
    const timer = setTimeout(() => { pending.delete(cid); res({ timeout: true }); }, timeoutMs || 8000);
    pending.set(cid, d => { clearTimeout(timer); res(d); });
    ws.send(JSON.stringify({ id: cid, method, params: params || {} }));
  });
  const val = r => (r && r.result && r.result.result) ? r.result.result.value : null;
  const js = async (expr, t) => val(await cmd('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, t || 15000));
  await cmd('Runtime.enable', {}, 2000);
  return { ws, cmd, js, val, events, close: () => { try { ws.close(); } catch (e) { } } };
}

// 探活：不仅要通，还要确认对面真是浏览器（端口被别的程序占用时不能误判成浏览器已就绪）
async function probe() {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 1500);
    const r = await fetch(base() + '/json/version', { signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) return false;
    const j = await r.json().catch(() => null);
    return !!(j && (j.Browser || j.webSocketDebuggerUrl));
  } catch { return false; }
}

// v1.9 失败现场截图：对指定标签页截一张 PNG 存到指定路径；失败不抛错（截图只是辅助诊断）
async function screenshotPage(wsUrl, filePath) {
  try {
    const c = await connect(wsUrl);
    const r = await c.cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, 8000);
    c.close();
    if (r && r.result && r.result.data) {
      fs.writeFileSync(filePath, Buffer.from(r.result.data, 'base64'));
      return true;
    }
  } catch (e) { }
  return false;
}

// 退出登录：清掉学习浏览器里的全部 Cookie（浏览器级 Network.clearBrowserCookies）
// 只动我们自己的 profile，不影响用户平时的浏览器
async function clearCookies() {
  const v = await fetchJson('/json/version', {}, 8000);
  if (!v || !v.webSocketDebuggerUrl) return false;
  const c = await connect(v.webSocketDebuggerUrl);
  try {
    await c.cmd('Network.enable', {}, 5000).catch(() => { });
    await c.cmd('Network.clearBrowserCookies', {}, 8000);
    return true;
  } finally {
    try { c.close(); } catch (e) { }
  }
}

module.exports = { base, list, newTab, closeTab, ensureTab, tidy, connect, probe, clearCookies, screenshotPage, sleep };
