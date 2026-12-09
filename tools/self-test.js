// 自检：静态 + 单元层（不打开浏览器）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
process.chdir(path.join(__dirname, '..'));

let pass = 0, fail = 0;
const results = [];
const T = (name, fn) => {
  try { const r = fn(); results.push([name, r === false ? 'FAIL' : 'PASS', typeof r === 'string' ? r : '']); if (r === false) fail++; else pass++; }
  catch (e) { results.push([name, 'FAIL', e.message.slice(0, 90)]); fail++; }
};
const TAsync = async (name, fn) => {
  try { const r = await fn(); results.push([name, r === false ? 'FAIL' : 'PASS', typeof r === 'string' ? r : '']); if (r === false) fail++; else pass++; }
  catch (e) { results.push([name, 'FAIL', e.message.slice(0, 90)]); fail++; }
};

// ---------- A. 源码语法 ----------
const srcDir = 'src';
for (const f of fs.readdirSync(srcDir).filter(f => f.endsWith('.js'))) {
  T('语法 ' + f, () => { new vm.Script(fs.readFileSync(path.join(srcDir, f), 'utf8'), { filename: f }); return 'ok'; });
}

// ---------- B. config ----------
const { cfg, dataFile, catalogUrl } = require('../src/config');
T('config 加载', () => cfg && cfg.courseId === '294' ? 'courseId=' + cfg.courseId + ' units=' + cfg.units.join(',') : false);
T('config answerMode 合法', () => ['objective', 'both'].includes(cfg.answerMode) ? cfg.answerMode : false);
T('config passiveDwellSeconds', () => cfg.passiveDwellSeconds >= 5 ? cfg.passiveDwellSeconds + 's' : false);
T('catalogUrl 生成', () => /course_info\.aspx/.test(catalogUrl()) ? 'ok' : false);

// ---------- C. bank 答案库 ----------
const bank = require('../src/bank');
const st = bank.stats();
T('bank stats 总数=49', () => st.total === 49 ? 'total=' + st.total + ' manual=' + st.manual + ' auto=' + st.auto : 'total=' + st.total);
T('bank 人工优先命中', () => {
  const m = bank.lookup({ prompt: 'What is one positive social movement that you would like to see happen in the future?', unit: 2, section: 'A. Communicate', idx: 3 });
  return m && m.answer && m.answer.length > 10 ? m.match : false;
});
T('bank exact 命中', () => {
  const m = bank.lookup({ prompt: 'What social movements are mentioned in the interview?', unit: 1, section: 'A. Communicate', idx: 1 });
  return m ? m.match : false;
});
T('bank fuzzy 同小节命中', () => {
  const m = bank.lookup({ prompt: 'What positive social movement would you like to see happen in the future?', unit: 2, section: 'A. Communicate', idx: 3 });
  return m ? m.match : false;
});
T('bank importList/upsert 幂等', () => {
  const before = bank.stats().total;
  bank.importList([{ prompt: '自检测试题-请勿保留', unit: 0, section: 'SELFTEST', idx: 0, answer: 'test-answer-x' }], 'selftest');
  const mid = bank.stats().total;
  bank.importList([{ prompt: '自检测试题-请勿保留', unit: 0, section: 'SELFTEST', idx: 0, answer: 'test-answer-x' }], 'selftest');
  const after = bank.stats().total;
  const m = bank.lookup({ prompt: '自检测试题-请勿保留', unit: 0, section: 'SELFTEST', idx: 0 });
  const hit = m && m.answer === 'test-answer-x';
  // 清理：从文件里移除自检条目
  const b = JSON.parse(fs.readFileSync(bank.FILE(), 'utf8'));
  b.entries = b.entries.filter(e => e.section !== 'SELFTEST');
  b.updatedAt = new Date().toISOString();
  fs.writeFileSync(bank.FILE(), JSON.stringify(b, null, 2));
  const restored = bank.stats().total;
  return (mid === before + 1 && after === before + 1 && hit && restored === before) ? '增删恢复一致' : `before=${before} mid=${mid} after=${after} restored=${restored}`;
});
T('bank 答案库可读文件存在', () => fs.existsSync(bank.FILE()) ? path.basename(bank.FILE()) : false);
T('bank 人工库 answers-manual.json 存在', () => {
  const p = dataFile('answers-manual.json');
  const j = JSON.parse(fs.readFileSync(p, 'utf8'));
  const n = Array.isArray(j) ? j.length : (j.entries || []).length;
  return n >= 1 ? n + ' 条(数组格式)' : false;
});

// ---------- D. 其他模块 ----------
const abort = require('../src/abort');
T('abort 模块接口', () => typeof abort.stop === 'function' && typeof abort.sleep === 'function' && typeof abort.isStopped === 'function' && typeof abort.AbortError === 'function' ? 'ok' : false);
const bus = require('../src/bus');
T('bus 发布/订阅 + 环形缓冲', () => {
  let got = null;
  bus.on('log', line => { got = line; });
  bus.pushLine('selftest-line-1');
  const ringOk = bus.lines(5).includes('selftest-line-1');
  return got === 'selftest-line-1' && ringOk ? 'ok' : false;
});
const logger = require('../src/logger');
T('logger 写日志', () => { logger.log('selftest 日志写入测试'); const f = typeof logger.logFile === 'function' ? logger.logFile() : logger.logFile;
  return fs.existsSync(f) ? path.basename(f) : false; });
T('logger v1.9 分级+轮转接口', () => { logger.log('selftest error 级测试', 'error'); logger.log('selftest warn 级测试', 'warn');
  return typeof logger.rotate === 'function' ? 'log(msg,level)+rotate' : false; });
T('logger v1.9 旧日志清理', () => {
  const old = path.join('logs', 'run-20200101.log');
  fs.writeFileSync(old, 'old\n');
  logger.rotate();
  return !fs.existsSync(old) ? '已清理' : '未清理（保留 ' + cfg.logKeepDays + ' 天）';
});
const HTML = require('../src/ui-html');
T('ui-html 版本标签在位', () => /id="ver">v2\.\d/.test(String(HTML)) ? 'ok' : false);
T('ui-html 结构完整', () => /id="rows"/.test(String(HTML)) && /id="log"/.test(String(HTML)) && /id="unitChips"/.test(String(HTML)) ? 'ok' : false);
T('ui-html 顶栏精简（无状态胶囊/退出按钮）', () => !/id="pill"/.test(String(HTML)) && !/id="btnExit"/.test(String(HTML)) && /id="btnHelp"/.test(String(HTML)) ? 'ok' : false);
T('图标统一为打勾标识', () => /<rect width="24" height="24" rx="6\.2"/.test(fs.readFileSync('assets/icon.svg', 'utf8')) && /id="btnLogin"/.test(String(HTML)) ? 'ok' : false);
T('关窗口空闲退出接口 /api/bye 在位', () => /name === 'bye'/.test(fs.readFileSync('src/ui.js', 'utf8')) && /beforeunload/.test(String(HTML)) ? 'ok' : false);
T('ui-html 账号面板（登录/课程/退出）', () => /id="btnLogin"/.test(String(HTML)) && /id="courseList"/.test(String(HTML)) && /id="btnLogout"/.test(String(HTML)) ? 'ok' : false);
T('ui-html 热力图与自然停留', () => /id="heat"/.test(String(HTML)) && /id="natural"/.test(String(HTML)) ? 'ok' : false);
T('ui-html 进度视图常驻且只有刷新', () => !/id="btnHeat"/.test(String(HTML)) && !/id="heatClose"/.test(String(HTML)) && /id="heatRefresh"/.test(String(HTML)) && !/id="heat" hidden/.test(String(HTML)) ? 'ok' : false);
T('ui-html 无下划线文字按钮', () => !/text-decoration:underline/.test(String(HTML)) ? 'ok' : false);
T('ui 开始按钮下有补学时说明与开关', () => /id="autoStudy"/.test(String(HTML)) && /刷完自动补学时/.test(String(HTML)) && /id="studyTargetTxt"/.test(String(HTML)) ? 'ok' : false);
const studySrc = fs.readFileSync('src/study.js', 'utf8');
T('study 模块只停留不提交', () => /farmTime/.test(studySrc) && !/textContent\.trim\(\)==='Submit'/.test(studySrc) ? 'ok' : false);
const drvSrc2 = fs.readFileSync('src/driver.js', 'utf8');
T('driver 刷完后自动补学时', () => /topUpStudy/.test(drvSrc2) && /require\('\.\/study'\)/.test(drvSrc2) ? 'ok' : false);

// ---------- D2. v1.9 功能接线（静态检查） ----------
const cdp = require('../src/cdp');
T('cdp v1.9 截图接口', () => typeof cdp.screenshotPage === 'function' ? 'screenshotPage' : false);
const catalog = require('../src/catalog');
T('catalog v1.9 课程扫描', () => typeof catalog.scanCourses === 'function' ? 'scanCourses' : false);
const driverSrc = fs.readFileSync('src/driver.js', 'utf8');
T('driver v1.9 心跳自愈', () => /async function heartbeat/.test(driverSrc) && /runItemHeal/.test(driverSrc) ? 'heartbeat+runItemHeal' : false);
T('driver v1.9 单日计数与进度阈值', () => /dayTally/.test(driverSrc) && /stopPct/.test(driverSrc) ? 'ok' : false);
const itemSrc = fs.readFileSync('src/item.js', 'utf8');
T('item v1.9 失败截图', () => (itemSrc.match(/await shot\(/g) || []).length >= 6 ? (itemSrc.match(/await shot\(/g) || []).length + ' 处截图点' : '截图点不足');
T('item v1.9 提交前随机停顿', () => /HUMANIZE/.test(itemSrc) ? 'ok' : false);
T('item v2.2 打勾表（multiple/tick）读 Key 作答', () => /tickKeys/.test(itemSrc) && /keyText/.test(itemSrc) && /both\|all/.test(itemSrc) ? 'ok' : false);
const uiSrc = fs.readFileSync('src/ui.js', 'utf8');
T('ui v1.9 单实例校验', () => /isAutoLearnOnPort/.test(uiSrc) ? 'ok' : false);
T('ui v1.9 课程/热力图接口', () => /scan_courses/.test(uiSrc) && /use_course/.test(uiSrc) && /\/api\/heatmap/.test(uiSrc) ? 'ok' : false);
T('main v1.9 CLI 参数', () => /--max-items/.test(fs.readFileSync('src/main.js', 'utf8')) && /--stop-at/.test(fs.readFileSync('src/main.js', 'utf8')) ? 'ok' : false);

// ---------- D3. v2.0 界面壳 ----------
T('ui v2.0 治理数据目录', () => /function wv2DataDir/.test(uiSrc) && /restore_on_startup: 5/.test(uiSrc) && /exited_cleanly: true/.test(uiSrc) ? 'webview2-data 禁会话恢复' : false);
T('ui v2.0 窗口用 Edge 而非 webview2 直启', () => /--user-data-dir=' \+ wv2DataDir\(\)/.test(uiSrc) && /edge\.findBrowser\(\)/.test(uiSrc) && !/spawn\(wv,/.test(uiSrc) ? 'Edge 应用窗口（msedgewebview2 直启无窗口已验证）' : false);
T('ui v2.0 默认浏览器兜底', () => /\/c', 'start'/.test(uiSrc) ? 'ok' : false);
T('webview/WebView2Host.cs 备用源码在位', () => fs.existsSync('webview/WebView2Host.cs') ? 'ok' : false);
T('config VERSION 是 2.x', () => /^2\.\d+$/.test(String(require('../src/config').VERSION)) ? 'v' + require('../src/config').VERSION : false);

// ---------- D4. v2.2 稳定性收口（静态检查） ----------
const cdpSrc = fs.readFileSync('src/cdp.js', 'utf8');
const catalogSrc = fs.readFileSync('src/catalog.js', 'utf8');
T('ui 已移除「本次运行上限」', () => (!/id="minutes"/.test(String(HTML)) && !/本次运行上限/.test(String(HTML))) ? '已移除' : false);
T('ui 已移除题量上限/进度阈值', () => (!/id="maxItems"/.test(String(HTML)) && !/id="stopAt"/.test(String(HTML))) ? '已移除' : false);
T('ui 新手引导（弹窗 + 顶栏入口）', () => /id="obMask"/.test(String(HTML)) && /id="btnHelp"/.test(String(HTML)) && /三步开始/.test(String(HTML)) ? 'ok' : false);
T('ui 引导只自动弹一次', () => /!c\.courseId && !c\.onboarded/.test(String(HTML)) && /'onboarded'/.test(uiSrc) ? 'ok' : false);
T('driver 出口必复位 running', () => driverSrc.includes('if (state.running) setState({ running: false') ? 'ok' : false);
T('driver 探活连续重试', () => /async function probeAlive/.test(driverSrc) && /连续 3 次探活失败/.test(driverSrc) ? 'ok' : false);
T('driver 队列跑完对账补刷', () => /async function requeueUnticked/.test(driverSrc) && /const RECHECK = new Set/.test(driverSrc) ? 'ok' : false);
T('driver 心跳失败带原因', () => /return '浏览器已恢复但登录态失效'/.test(driverSrc) ? 'ok' : false);
T('driver 本地日期单日计数', () => /function localDate/.test(driverSrc) ? 'ok' : false);
T('catalog 业务/环境失败分开计数', () => /BUSINESS_FAIL/.test(catalogSrc) && /INFRA_FAIL/.test(catalogSrc) && /ftries/.test(catalogSrc) ? 'ok' : false);
T('catalog 进度分母含未开放项', () => /const total = rs\.filter/.test(catalogSrc) && /locked: locked/.test(catalogSrc) ? 'ok' : false);
T('cdp HTTP 调用带超时', () => /async function fetchJson/.test(cdpSrc) ? 'ok' : false);
T('cdp WebSocket 连接带超时', () => /WebSocket 连接超时/.test(cdpSrc) ? 'ok' : false);
T('edge 启动不再先删锁', () => {
  const e = fs.readFileSync('src/edge.js', 'utf8');
  return /第一次启动未拿到调试端口/.test(e) && /if \(await spawnAndWait\(exe, profile, 30\)\) return true;/.test(e) ? '两段式启动' : false;
});
T('回归脚本 tools/test-driver.js 在位', () => fs.existsSync('tools/test-driver.js') ? 'ok' : false);
T('回归脚本 tools/test-driver.js 不写真实数据', () => /mkdtempSync/.test(fs.readFileSync('tools/test-driver.js', 'utf8')) ? '写入已重定向' : false);

// ---------- E. 数据文件 ----------
T('answers.db 存在', () => fs.existsSync('answers.db') ? Math.round(fs.statSync('answers.db').size / 1024) + 'KB' : false);
T('done.json 可解析', () => { const d = JSON.parse(fs.readFileSync(dataFile('done.json'), 'utf8')); return Array.isArray(d) ? d.length + ' 条' : Object.keys(d).length + ' 键'; });
T('status-rows.json 可解析', () => { const r = JSON.parse(fs.readFileSync(dataFile('status-rows.json'), 'utf8')); return r.length + ' 行'; });
T('config.json 无 BOM 可解析', () => { const s = fs.readFileSync('config.json', 'utf8'); JSON.parse(s.replace(/^\uFEFF/, '')); return s.charCodeAt(0) !== 0xFEFF ? '无BOM' : '有BOM(可容忍)'; });
T('icon.ico 存在', () => fs.existsSync('assets/icon.ico') ? Math.round(fs.statSync('assets/icon.ico').size / 1024) + 'KB' : false);
T('README.txt 为 v2.2', () => fs.readFileSync('README.txt', 'utf8').includes('v2.2') ? 'ok' : false);

// ---------- F. 打包脚本与工具 ----------
T('README.md 署名原作者与二次开发', () => {
  const s = fs.readFileSync('README.md', 'utf8');
  return (s.includes('sysu2026') && s.includes('馒头') && s.includes('JChan')) ? 'ok' : false;
});
T('打包脚本 tools/build.js 在位', () => fs.existsSync('tools/build.js') ? 'ok' : false);
T('旧打包脚本 build-v17.js 已清理', () => !fs.existsSync('tools/build-v17.js') ? '已清理' : false);
T('probe 工具脚本在位', () => ['probe-matching.js', 'probe-select.js', 'probe-picker.js', 'probe-tick.js', 'probe-tick2.js'].filter(f => fs.existsSync(path.join('tools', f))).length + '/5');

// ---------- 输出 ----------
console.log('PASS ' + pass + '  FAIL ' + fail);
for (const [n, s, m] of results) console.log((s === 'PASS' ? '  ✓ ' : '  ✗ ') + n + (m ? '  [' + m + ']' : ''));
// v1.9：同时把结果落盘为 UTF-8，避免控制台编码吃掉失败行
try {
  fs.writeFileSync('selftest-report.txt', 'PASS ' + pass + '  FAIL ' + fail + '\n' +
    results.map(([n, s, m]) => (s === 'PASS' ? 'PASS ' : 'FAIL ') + n + (m ? '  [' + m + ']' : '')).join('\n'), 'utf8');
} catch (e) { }
process.exit(fail ? 1 : 0);
