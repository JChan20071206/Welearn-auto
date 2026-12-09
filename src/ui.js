// 本地界面服务：127.0.0.1 上的极简控制台，双击 exe 时自动打开为独立应用窗口
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const bus = require('./bus');
const { log, logFile } = require('./logger');
const { cfg, dataFile, saveConfig, VERSION } = require('./config');
const HTML = require('./ui-html');

const PREFERRED_PORT = 17380;
const PORT_TRIES = 12;

let server = null;
let port = 0;
let busy = false;          // 同一时刻只允许一个动作（跑批/扫描/采集）
const clients = new Set();

function json(res, obj, code) {
  const body = JSON.stringify(obj);
  res.writeHead(code || 200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise(resolve => {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 65536) req.destroy(); });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}

function snapshot() {
  const driver = require('./driver');
  let bank = null;
  try {
    const b = require('./bank');
    const st = b.stats();
    bank = { total: st.total, manual: st.manual, auto: st.auto, updatedAt: st.updatedAt };
  } catch (e) { }
  return {
    version: VERSION,
    state: driver.getState(),
    cfg: {
      units: cfg.units,
      settle: cfg.settleSeconds,
      dwell: cfg.dwellSeconds,
      mode: cfg.answerMode,
      courseId: cfg.courseId,
      natural: cfg.naturalMode,
      naturalMin: cfg.naturalMinSec,
      naturalMax: cfg.naturalMaxSec,
      autoStudy: cfg.autoStudyTime !== false,
      studyTarget: cfg.studyTargetMinutes,
      onboarded: !!cfg.onboarded
    },
    bank: bank,
    busy: busy,
    log: bus.lines(200)
  };
}

function broadcast(type, payload) {
  const msg = 'data: ' + JSON.stringify(Object.assign({ type: type }, payload)) + '\n\n';
  for (const res of clients) {
    try { res.write(msg); } catch (e) { clients.delete(res); }
  }
}

// 引擎状态 → 界面
function hookEvents() {
  const driver = require('./driver');
  bus.on('state', st => broadcast('state', { state: st }));
  bus.on('log', line => broadcast('log', { line: line }));
  driver.setState({});   // 触发一次，保证界面拿到初始快照
}

// ---------- 动作 ----------
async function actStart(body) {
  const driver = require('./driver');
  const st = driver.getState();
  if (st.running) return { ok: false, error: '上一轮还没收尾完成，请稍等几秒再点开始' };
  const units = (Array.isArray(body.units) ? body.units : String(body.units || '').split(','))
    .map(Number).filter(n => n > 0);
  if (!units.length) return { ok: false, error: '未选择单元' };
  const opts = {
    units: units,
    mode: body.mode === 'objective' ? 'objective' : 'both'
  };
  if (body.settle != null && body.settle !== '') opts.settle = Number(body.settle);
  if (body.dwell != null && body.dwell !== '') opts.dwell = Number(body.dwell);
  // v1.8 自然停留开关（用户自选是否启用）
  if (body.natural != null) opts.natural = !!body.natural;
  if (body.naturalMin != null && Number(body.naturalMin) > 0) opts.naturalMin = Number(body.naturalMin);
  if (body.naturalMax != null && Number(body.naturalMax) > 0) opts.naturalMax = Number(body.naturalMax);
  // v2.3 刷完是否自动补学时（界面开关，默认开）
  if (body.study != null) {
    opts.study = !!body.study;
    try { saveConfig({ autoStudyTime: !!body.study }); } catch (e) { }
  }

  busy = true;
  // 不 await：立刻把控制权交回界面，进度通过事件流推送
  driver.runBatch(opts)
    .catch(e => log('运行异常：' + ((e && e.message) || e)))
    .finally(() => { busy = false; });
  return { ok: true };
}

async function actProgress() {
  const driver = require('./driver');
  busy = true;
  try { await driver.showProgress(); }
  catch (e) { log('读取进度失败：' + ((e && e.message) || e)); }
  finally { busy = false; }
  return { ok: true };
}

// 窗口图标：Edge 的 --app 窗口取站点 favicon。开发时读 assets/icon.ico，
// 分发版没有 assets 目录，用构建时内联进 seed-data.js 的那份。
let ICON_BUF = null;
function iconBuf() {
  if (ICON_BUF) return ICON_BUF;
  try {
    const p = path.join(__dirname, '..', 'assets', 'icon.ico');
    if (fs.existsSync(p)) { ICON_BUF = fs.readFileSync(p); return ICON_BUF; }
  } catch (e) { }
  try {
    const b64 = require('../build/seed-data').__icon;
    if (b64) { ICON_BUF = Buffer.from(b64, 'base64'); return ICON_BUF; }
  } catch (e) { }
  return null;
}

function iconSvg() {
  try {
    const p = path.join(__dirname, '..', 'assets', 'icon.svg');
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
  } catch (e) { }
  try { return require('../build/seed-data').__iconSvg || null; } catch (e) { return null; }
}

// 关窗口即退出（只在空闲时）：刷题中关掉窗口仍继续后台跑，重新双击会连回来。
// beforeunload 发 beacon，这里等 4 秒；期间若有新 SSE 连上（刷新页面）就取消。
let byeTimer = null;
function actBye() {
  const driver = require('./driver');
  if (busy || driver.getState().running) return { ok: true, kept: true };
  if (byeTimer) clearTimeout(byeTimer);
  byeTimer = setTimeout(() => {
    if (byeTimer) { clearTimeout(byeTimer); byeTimer = null; }
    if (clients.size) return;
    if (busy || require('./driver').getState().running) return;
    log('界面窗口已关闭，程序退出');
    setTimeout(() => process.exit(0), 200);
  }, 4000);
  if (byeTimer.unref) byeTimer.unref();
  return { ok: true };
}

// 账号状态：浏览器没起来就按未登录处理（前端点「登录」会顺带把浏览器拉起来）
async function actSession() {
  const cdp = require('./cdp');
  if (!(await cdp.probe())) return { ok: true, loggedIn: false, browser: false, courseId: cfg.courseId || '' };
  try {
    const logged = await require('./catalog').loggedIn();
    return { ok: true, loggedIn: !!logged, browser: true, courseId: cfg.courseId || '' };
  } catch (e) {
    return { ok: true, loggedIn: false, browser: true, error: (e && e.message) || String(e) };
  }
}

// 退出登录：清学习浏览器的 Cookie，并关掉平台标签页（下次登录重新打开）
async function actLogout() {
  const cdp = require('./cdp');
  if (busy) return { ok: false, error: '正在刷题，先终止再退出登录' };
  if (!(await cdp.probe())) return { ok: false, error: '学习浏览器没在运行' };
  busy = true;
  try {
    if (!(await cdp.clearCookies())) return { ok: false, error: '清除登录状态失败' };
    try {
      const tabs = await cdp.list();
      for (const t of tabs) if (/welearn\.sflep\.com/i.test(t.url)) await cdp.closeTab(t.id);
    } catch (e) { }
    log('已退出登录：清除了学习浏览器的登录状态，下次需要重新登录');
    return { ok: true };
  } catch (e) {
    log('退出登录失败：' + ((e && e.message) || e), 'error');
    return { ok: false, error: (e && e.message) || String(e) };
  } finally { busy = false; }
}

async function actLogin() {
  const edge = require('./edge');
  const driver = require('./driver');
  busy = true;
  try {
    if (!(await edge.ensure())) return { ok: false, error: '学习浏览器没能启动（可检查安全软件，或在 config.json 指定 browserPath）' };
    await driver.ensureLogin({ wait: false });
    return { ok: true };
  } catch (e) {
    log('打开登录页失败：' + ((e && e.message) || e), 'error');
    return { ok: false, error: (e && e.message) || String(e) };
  } finally { busy = false; }
}

function actBank() {
  const bank = require('./bank');
  const st = bank.stats();
  log('答案库：' + bank.FILE());
  log('共 ' + st.total + ' 条（人工 ' + st.manual + ' / 采集 ' + st.auto + '）  更新于 ' + (st.updatedAt || '-'));
  if (st.manualExt) log('另有独立人工答案库 ' + st.manualExt + ' 条（data\\answers-manual.json，作答时最优先使用）');
  log('按单元：' + Object.keys(st.byUnit).sort().map(k => 'U' + k + ' ' + st.byUnit[k]).join('  '));
  return { ok: true, stats: st };
}

function actReset() {
  for (const f of ['done.json', 'queue.json']) {
    try { fs.unlinkSync(dataFile(f)); } catch (e) { }
  }
  log('已清空本地处理记录，下次开始会重新扫描全部条目');
  return { ok: true };
}

// ---------- v1.9 课程扫描 / 切换 ----------
async function actScanCourses() {
  const edge = require('./edge');
  const catalog = require('./catalog');
  busy = true;
  try {
    if (!(await edge.ensure())) return { ok: false, error: '浏览器未能启动' };
    const list = await catalog.scanCourses();
    if (!list.length) log('课程扫描：未在学生首页识别到课程链接（请确认已登录后重试）', 'warn');
    else log('课程扫描：共识别到 ' + list.length + ' 门课程');
    return { ok: true, courses: list };
  } catch (e) {
    log('课程扫描失败：' + ((e && e.message) || e), 'error');
    return { ok: false, error: (e && e.message) || String(e) };
  } finally { busy = false; }
}

function actUseCourse(body) {
  const cid = String(body.cid || '').trim();
  const classId = String(body.classId || '').trim() || cfg.classId;
  if (!/^\d+$/.test(cid)) return { ok: false, error: 'cid 无效' };
  saveConfig({ courseId: cid, classId: classId, onboarded: true });
  log('已切换课程：cid=' + cid + '，classId=' + classId + (body.name ? '（' + body.name + '）' : '') + '，下次「开始」即对新课程生效');
  return { ok: true };
}

// 新手引导看过一次就不再自动弹（顶栏「新手引导」仍可随时打开）
function actOnboarded() {
  if (!cfg.onboarded) saveConfig({ onboarded: true });
  return { ok: true };
}

// ---------- v1.9 进度热力图数据：目录行 × 本地状态 ----------
function heatmapData() {
  let rows = [];
  try { rows = JSON.parse(fs.readFileSync(dataFile('status-rows.json'), 'utf8')); } catch (e) { }
  const catalog = require('./catalog');
  const done = catalog.readDone();
  const units = {};
  for (const r of rows) {
    const lockedRow = catalog.isLocked(r);
    // 普通小节标题行（没有 ITEM 号）不入图；但「未开放」的行要画出来，否则用户以为全做完了
    if (!r.sco && !lockedRow) continue;
    const u = units[r.unit] || (units[r.unit] = { unit: r.unit, cells: [] });
    const note = r.sco ? done[r.sco] : null;
    let st = 'new';
    if (catalog.isDone(r)) st = 'done';
    else if (lockedRow) st = 'locked';
    else if (note && note.status) st = note.status;
    u.cells.push({ idx: (r.idx || 0) + 1, name: String(r.text || '').replace(/开始学习.*/, '').replace(/\s+/g, ' ').trim().slice(0, 30), state: st });
  }
  return Object.values(units).sort((a, b) => a.unit - b.unit);
}

function actExit() {
  log('界面请求退出程序');
  setTimeout(async () => {
    try { if (server) server.close(); } catch (e) { }
    try { for (const res of clients) res.end(); } catch (e) { }
    // v1.7：按配置决定退出时是否顺带关闭调试浏览器（保留登录态时可在 config.json 设 true 保持原样）
    if (cfg.closeBrowserOnExit) {
      try { const edge = require('./edge'); await edge.shutdown(); } catch (e) { }
    }
    process.exit(0);
  }, 250);
  return { ok: true };
}

// ---------- 路由 ----------
async function handle(req, res) {
  const url = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && (url === '/' || url === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(HTML);
    return;
  }
  if (url === '/favicon.svg') {
    const svg = iconSvg();
    if (svg) {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'max-age=86400' });
      return res.end(svg);
    }
    res.writeHead(204); res.end(); return;
  }
  if (url === '/favicon.ico') {
    const buf = iconBuf();
    if (buf) {
      res.writeHead(200, { 'Content-Type': 'image/x-icon', 'Content-Length': buf.length, 'Cache-Control': 'max-age=86400' });
      return res.end(buf);
    }
    res.writeHead(204); res.end(); return;
  }
  if (req.method === 'GET' && url === '/api/session') return json(res, await actSession());

  if (req.method === 'GET' && url === '/api/state') return json(res, snapshot());

  // v1.9 进度热力图
  if (req.method === 'GET' && url === '/api/heatmap') return json(res, { ok: true, units: heatmapData() });

  if (req.method === 'GET' && url === '/api/logs') {
    let lines = [];
    try { lines = fs.readFileSync(logFile, 'utf8').trim().split(/\r?\n/).slice(-400); } catch (e) { }
    return json(res, { file: logFile, lines: lines });
  }

  if (req.method === 'GET' && url === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write('retry: 1500\n\n');
    clients.add(res);
    // 页面重新连上（刷新/重开窗口）就取消待执行的退出
    if (byeTimer) { clearTimeout(byeTimer); byeTimer = null; }
    // 先补一份当前状态，避免刚连上时空白
    const snap = snapshot();
    res.write('data: ' + JSON.stringify({ type: 'state', state: snap.state }) + '\n\n');
    const ka = setInterval(() => { try { res.write(': ka\n\n'); } catch (e) { } }, 15000);
    req.on('close', () => { clearInterval(ka); clients.delete(res); });
    return;
  }

  if (req.method === 'POST' && url.startsWith('/api/')) {
    const name = url.slice(5);
    const body = await readBody(req);
    try {
      if (name === 'start') {
        if (busy) return json(res, { ok: false, error: '有任务正在运行，请先终止或等待完成' }, 409);
        return json(res, await actStart(body));
      }
      if (name === 'stop') {
        const abort = require('./abort');
        abort.stop('界面终止');
        log('界面请求终止，正在收尾……');
        return json(res, { ok: true });
      }
      if (name === 'progress') {
        if (busy) return json(res, { ok: false, error: '有任务正在运行' }, 409);
        return json(res, await actProgress());
      }
      if (name === 'login') {
        if (busy) return json(res, { ok: false, error: '有任务正在运行' }, 409);
        return json(res, await actLogin());
      }
      if (name === 'logout') return json(res, await actLogout());
      if (name === 'bank') return json(res, actBank());
      // 运行中不许清空记录：done.json 是跳过已完成项的依据，跑到一半删掉等于把本轮进度全丢
      if (name === 'reset') {
        const driver = require('./driver');
        if (busy || driver.getState().running) {
          return json(res, { ok: false, error: '正在刷题，先点「终止」再清空记录' }, 409);
        }
        return json(res, actReset());
      }
      if (name === 'bye') return json(res, actBye());
      if (name === 'exit') return json(res, actExit());
      // v1.9 课程扫描 / 切换
      if (name === 'scan_courses') {
        if (busy) return json(res, { ok: false, error: '有任务正在运行' }, 409);
        return json(res, await actScanCourses());
      }
      if (name === 'use_course') {
        if (busy) return json(res, { ok: false, error: '有任务正在运行' }, 409);
        return json(res, actUseCourse(body));
      }
      if (name === 'onboarded') return json(res, actOnboarded());
      return json(res, { ok: false, error: '未知操作 ' + name }, 404);
    } catch (e) {
      log('操作失败（' + name + '）：' + ((e && e.message) || e));
      return json(res, { ok: false, error: (e && e.message) || String(e) }, 500);
    }
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('not found');
}

// ---------- 打开界面窗口（v2.0：独立数据目录 + 会话治理） ----------
// 实测结论（v2.0 排查）：WebView2 运行时 msedgewebview2.exe 必须由宿主程序嵌入才有窗口，
// 直接 --app 启动只会静默退出（进程存活但 hwnd=0），故窗口仍用 Edge 应用模式。
// 防残留的关键改为数据目录治理：独立 webview2-data（不再用 ui-profile），
// 首次生成即写入 Preferences：启动只开应用页、不恢复上次会话——残留标签页从根上杜绝。
function wv2DataDir() {
  const dir = path.join(require('./config').ROOT, 'webview2-data');
  try {
    fs.mkdirSync(dir, { recursive: true });
    const def = path.join(dir, 'Default');
    fs.mkdirSync(def, { recursive: true });
    const pf = path.join(def, 'Preferences');
    if (!fs.existsSync(pf)) {
      // restore_on_startup=5：启动时开新标签页（应用页由 --app 指定，永不恢复旧标签）
      fs.writeFileSync(pf, JSON.stringify({
        session: { restore_on_startup: 5 },
        profile: { exit_type: 'Normal', exited_cleanly: true },
        browser: { has_seen_welcome_page: true }
      }));
    }
  } catch (e) { }
  return dir;
}

function openWindow(url) {
  const edge = require('./edge');
  const exe = edge.findBrowser();
  if (exe) {
    const args = [
      '--app=' + url,
      '--user-data-dir=' + wv2DataDir(),
      '--window-size=1220,840',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-session-crashed-bubble',
      '--disable-features=msEdgeSidebarV2'
    ];
    try {
      const child = spawn(exe, args, { detached: true, stdio: 'ignore' });
      child.unref();
      return true;
    } catch (e) { }
  }
  // 兜底：系统默认浏览器
  try {
    const child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    return true;
  } catch (e) { }
  return false;
}

function listenOn(p) {
  return new Promise((resolve, reject) => {
    const s = http.createServer((req, res) => { handle(req, res); });
    s.once('error', reject);
    s.listen(p, '127.0.0.1', () => resolve(s));
  });
}

// v1.9 单实例判定：端口被占用时先确认占用者是不是 AutoLearn（/api/state 会返回 version），
// 是则唤起已有实例的界面并退出；是别的程序占着端口就换下一个端口，绝不把别人的页面当界面打开
function isAutoLearnOnPort(p) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port: p, path: '/api/state', timeout: 1200 }, r => {
      let raw = '';
      r.on('data', c => { raw += c; if (raw.length > 4096) r.destroy(); });
      r.on('end', () => { try { resolve(!!JSON.parse(raw).version); } catch (e) { resolve(false); } });
      r.on('error', () => resolve(false));
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

async function start(opts) {
  opts = opts || {};
  // 已有实例在跑就直接把窗口唤到它上面，不再起第二个服务
  for (let i = 0; i < PORT_TRIES; i++) {
    const p = PREFERRED_PORT + i;
    try {
      server = await listenOn(p);
      port = p;
      break;
    } catch (e) {
      if (e && e.code === 'EADDRINUSE') {
        if (i === 0 && await isAutoLearnOnPort(p)) {
          log('检测到已有一个 AutoLearn 在运行，直接打开它的界面');
          openWindow('http://127.0.0.1:' + PREFERRED_PORT + '/');
          return 0;
        }
        continue;
      }
      throw e;
    }
  }
  if (!server) {
    log('本地端口被占用，界面无法启动（可稍后再试或关闭占用端口的程序）');
    return 1;
  }

  const url = 'http://127.0.0.1:' + port + '/';
  log('=== 自动学习助手 v' + VERSION + ' 界面已启动 ===');
  log('界面地址：' + url);
  log('界面壳：Edge 应用窗口 + 治理数据目录 webview2-data（启动只开应用页，无会话残留）');
  log('日志文件：' + logFile);
  if (opts.open !== false) openWindow(url);

  process.on('SIGINT', () => { try { server.close(); } catch (e) { } process.exit(0); });
  return new Promise(() => { });   // 常驻
}

module.exports = { start, openWindow, hookEvents, snapshot };
