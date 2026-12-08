// 浏览器定位与启动：优先 Edge，其次 Chrome；使用独立 profile 目录以保留调试能力
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { cfg, profilePath, catalogUrl } = require('./config');
const { probe, tidy, sleep } = require('./cdp');
const { log } = require('./logger');

function candidates() {
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
  const la = process.env['LOCALAPPDATA'] || '';
  const list = [];
  if (cfg.browserPath) list.push(cfg.browserPath);
  list.push(
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    la ? path.join(la, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : '',
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    la ? path.join(la, 'Google', 'Chrome', 'Application', 'chrome.exe') : ''
  );
  return list.filter(Boolean);
}

function findBrowser() {
  for (const p of candidates()) { if (fs.existsSync(p)) return p; }
  return '';
}

// 上次被强制结束会留下配置锁，导致新实例立刻退出、调试端口起不来
function clearLocks(profile) {
  for (const f of ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'Lockfile']) {
    try { fs.rmSync(path.join(profile, f), { force: true }); } catch (e) { }
  }
}

// 启动一次并等调试端口就绪；返回是否成功
async function spawnAndWait(exe, profile, seconds) {
  const args = [
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${cfg.debugPort}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=msEdgeSidebarV2',
    '--start-maximized',
    catalogUrl()
  ];
  try {
    const child = spawn(exe, args, { detached: true, stdio: 'ignore' });
    child.on('error', e => log('浏览器启动出错：' + ((e && e.message) || e), 'warn'));
    child.unref();
    log('已启动浏览器：' + exe);
  } catch (e) {
    log('启动浏览器失败：' + ((e && e.message) || e), 'error');
    return false;
  }
  for (let i = 0; i < (seconds || 30); i++) {
    await sleep(1000);
    if (await probe()) {
      log('调试端口就绪（' + (i + 1) + 's）');
      try { const n = await tidy(); if (n) log('清理了 ' + n + ' 个多余标签页'); } catch (e) { }
      return true;
    }
  }
  return false;
}

async function ensure() {
  if (await probe()) {
    try { const n = await tidy(); if (n) log('清理了 ' + n + ' 个多余标签页'); } catch (e) { }
    log('浏览器已在调试端口上运行，直接复用');
    return true;
  }
  const exe = findBrowser();
  if (!exe) { log('未找到 Edge / Chrome，请安装浏览器或在 config.json 填写 browserPath', 'error'); return false; }
  const profile = profilePath();
  fs.mkdirSync(profile, { recursive: true });

  // v2.2 第一次启动不删锁：旧版上来就删 SingletonLock，一旦探活误判（浏览器其实还活着），
  // 反而把正在用的锁删掉、把浏览器弄成半死状态，接着整批任务被判「浏览器无法恢复」。
  if (await spawnAndWait(exe, profile, 30)) return true;

  // 第二次才按「上次被强杀、残留锁」处理
  log('第一次启动未拿到调试端口，清理残留锁文件后重试', 'warn');
  clearLocks(profile);
  if (await spawnAndWait(exe, profile, 30)) return true;

  log('调试端口未就绪，启动失败（可关闭残留的浏览器窗口后重试，或在 config.json 指定 browserPath）', 'error');
  return false;
}

// v1.7：优雅关闭调试浏览器（通过 CDP Browser.close，只关我们启动的那个实例，不影响用户自己的浏览器）
async function shutdown() {
  try {
    if (!(await probe())) return false;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 5000);
    const r = await fetch(`http://127.0.0.1:${cfg.debugPort}/json/version`, { signal: ctl.signal });
    clearTimeout(timer);
    const v = await r.json();
    if (!v || !v.webSocketDebuggerUrl) return false;
    const c = await require('./cdp').connect(v.webSocketDebuggerUrl);
    await c.cmd('Browser.close', {}, 5000);
    c.close();
    return true;
  } catch (e) {
    return false;
  }
}

module.exports = { ensure, findBrowser, candidates, shutdown };
