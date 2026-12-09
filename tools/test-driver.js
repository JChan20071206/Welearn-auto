// 临时集成测试：用假浏览器/假目录驱动 driver.runBatch，验证「不卡死、能补刷、异常不吞批」
// 运行方式：node build/_test_driver.js
const path = require('path');
const fs = require('fs');
const assert = require('assert');

const SRC = path.join(__dirname, '..', 'src');
const cache = (name, exports) => {
  const p = require.resolve(path.join(SRC, name));
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
};

// ---------- 假模块 ----------
const state = {
  rows: [],
  dumpCalls: 0,
  itemResults: [],
  itemCalls: [],
  throwOnDump: null
};
cache('cdp', {
  base: () => 'http://127.0.0.1:9222', sleep: ms => new Promise(r => setTimeout(r, 0)),
  list: async () => [], newTab: async () => ({}), closeTab: async () => { },
  ensureTab: async () => ({}), tidy: async () => 0, connect: async () => ({}),
  probe: async () => true, screenshotPage: async () => true
});
cache('edge', { ensure: async () => true, findBrowser: () => 'x', candidates: () => [], shutdown: async () => true });
cache('item', { runItem: async () => state.itemResults.shift() || { status: 'submitted', acc: 100 } });
cache('catalog', {
  ensureCatalogTab: async () => ({}),
  loggedIn: async () => true,
  dumpRows: async () => {
    state.dumpCalls++;
    if (state.throwOnDump && state.dumpCalls === state.throwOnDump) throw new Error('fetch failed: boom');
    return state.rows.map(r => Object.assign({}, r));
  },
  progress: (rows, units) => units.map(u => {
    const rs = rows.filter(r => r.unit === u && r.sco);
    if (!rs.length) return null;
    return { unit: u, done: rs.filter(r => /check-circle/.test(r.icon)).length, total: rs.length };
  }).filter(Boolean),
  buildQueue: (rows, units, done, mode) => ({
    items: rows.filter(r => r.sco && !/check-circle|fa-ban/.test(r.icon) && units.includes(r.unit))
      .map(r => ({ sco: r.sco, unit: r.unit, name: 'U' + r.unit + ' ' + r.text })),
    cursor: 0, built: ''
  }),
  readQueue: () => null, writeQueue: () => { },
  readDone: () => ({}), markDone: () => { },
  isDone: r => /check-circle/.test(r.icon), isLocked: r => /fa-ban/.test(r.icon),
  shouldSkip: () => false, FINAL: new Set(['writing', 'locked']), scanCourses: async () => []
});

const os = require('os');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'autolearn-test-'));
const { DATA, LOGS } = require(path.join(SRC, 'config'));
const realWrite = fs.writeFileSync, realAppend = fs.appendFileSync;
const mapPath = p => {
  const s = String(p);
  if (s.startsWith(DATA)) return path.join(TMP, 'data', path.relative(DATA, s));
  if (s.startsWith(LOGS)) return path.join(TMP, 'logs', path.relative(LOGS, s));
  return s;
};
const ensureDir = p => { try { fs.mkdirSync(path.dirname(p), { recursive: true }); } catch (e) { } };
fs.writeFileSync = function (p, ...a) { const q = mapPath(p); ensureDir(q); return realWrite.call(fs, q, ...a); };
fs.appendFileSync = function (p, ...a) { const q = mapPath(p); ensureDir(q); return realAppend.call(fs, q, ...a); };
const cfg = require(path.join(SRC, 'config')).cfg;
cfg.loginWaitSeconds = 3;
const driver = require(path.join(SRC, 'driver'));

// v2.3 补学时阶段用假模块，避免回归里真的去驱动浏览器
const studyPath = require.resolve(path.join(SRC, 'study'));
let studyCalled = 0, studyArgs = null;
require.cache[studyPath] = {
  id: studyPath, filename: studyPath, loaded: true, exports: {
    fmt: s => Math.round(s) + 's',
    farmTime: async (o) => { studyCalled++; studyArgs = o; return { per: null, reached: true, gained: 0 }; }
  }
};

const row = (unit, sco, done, text) => ({ unit, idx: 0, sco, icon: done ? 'fa fa-check-circle-o' : 'fa fa-circle', text: text || sco });

(async () => {
  // A) 正常跑完 3 项；收尾对账发现第 1 项平台没打勾 → 当场补刷一次
  state.rows = [row(1, 'ITEM-a'), row(1, 'ITEM-b'), row(1, 'ITEM-c')];
  state.dumpCalls = 0;
  state.itemResults = [
    { status: 'submitted', acc: 100 }, { status: 'submitted', acc: 80 }, { status: 'submitted', acc: 90 },
    { status: 'submitted', acc: 100 }
  ];
  state.itemCalls = [];
  // 第 2 次 dumpRows（补刷对账）时 a 仍未打勾，b/c 已打勾
  const realDump = require.cache[require.resolve(path.join(SRC, 'catalog'))].exports.dumpRows;
  let v = 0;
  require.cache[require.resolve(path.join(SRC, 'catalog'))].exports.dumpRows = async () => {
    v++;
    state.dumpCalls = v;
    if (v === 1) return state.rows.map(r => Object.assign({}, r));
    return [row(1, 'ITEM-a'), row(1, 'ITEM-b', true), row(1, 'ITEM-c', true)];
  };
  const code = await driver.runBatch({ units: [1], study: true });
  const st = driver.getState();
  assert.equal(code, 0, '正常批次应返回 0');
  assert.equal(st.running, false, '批次结束后 running 必须复位');
  assert.equal(st.phase, 'idle');
  assert.equal(st.total, 4, '补刷后总数应变成 4（3 + 补回 1）');
  assert.equal(st.items.length, 4, '应处理 4 次（含补刷）');
  console.log('A 通过：补刷一次，running 复位，total=' + st.total + ' items=' + st.items.length);
  assert.equal(studyCalled, 1, 'A 场景应进入补学时阶段（study 开关为 true）');
  assert.equal(studyArgs.targetMin, 60, '补学时目标应为 60 分钟');
  assert.equal(st.phase, 'idle', '补学时结束后 phase 应复位');
  console.log('A2 通过：刷完自动进入补学时阶段，targetMin=' + studyArgs.targetMin);

  // B) 目录读取抛异常：不能卡在「运行中」
  state.rows = [row(1, 'ITEM-a')];
  state.dumpCalls = 0;
  require.cache[require.resolve(path.join(SRC, 'catalog'))].exports.dumpRows = async () => {
    throw new Error('fetch failed: 目录挂了');
  };
  const code2 = await driver.runBatch({ units: [1], study: false });
  const st2 = driver.getState();
  assert.equal(st2.running, false, '异常批次结束后 running 必须复位');
  assert.ok(/异常中止|未读取到/.test(st2.stopReason), '应带停止原因，实际：' + st2.stopReason);
  console.log('B 通过：异常后 running 复位，stopReason=' + st2.stopReason);

  // C) 目录为空：明确中止且复位
  require.cache[require.resolve(path.join(SRC, 'catalog'))].exports.dumpRows = async () => [];
  const code3 = await driver.runBatch({ units: [1], study: false });
  const st3 = driver.getState();
  assert.equal(code3, 1);
  assert.equal(st3.running, false);
  assert.equal(st3.stopReason, '未读取到课程目录');
  console.log('C 通过：空目录明确中止');

  // D) 登录失败：不进入刷题
  require.cache[require.resolve(path.join(SRC, 'catalog'))].exports.loggedIn = async () => false;
  require.cache[require.resolve(path.join(SRC, 'catalog'))].exports.dumpRows = async () => state.rows;
  const code4 = await driver.runBatch({ units: [1], study: false });
  const st4 = driver.getState();
  assert.equal(code4, 1);
  assert.equal(st4.running, false);
  assert.equal(st4.total, 0, '未登录不该开始处理题目');
  console.log('D 通过：未登录直接中止，total=0，stopReason=' + st4.stopReason);

  // E) 只读进度：正常返回 0，phase 复位
  require.cache[require.resolve(path.join(SRC, 'catalog'))].exports.loggedIn = async () => true;
  require.cache[require.resolve(path.join(SRC, 'catalog'))].exports.dumpRows = async () => [row(1, 'ITEM-a'), row(1, 'ITEM-b', true)];
  const code5 = await driver.showProgress();
  assert.equal(code5, 0);
  assert.equal(driver.getState().phase, 'idle', '读取进度后 phase 必须复位');
  console.log('E 通过：读取进度后 phase=idle');

  // F) 只读进度出错：不能留 phase=preparing
  require.cache[require.resolve(path.join(SRC, 'catalog'))].exports.dumpRows = async () => { throw new Error('fetch failed: x'); };
  const code6 = await driver.showProgress();
  assert.equal(code6, 1);
  assert.equal(driver.getState().phase, 'idle', '出错后 phase 也要复位');
  console.log('F 通过：读取进度出错也有复位');

  console.log('\n全部集成断言通过');
})().catch(e => { console.error('测试失败：', e && e.message); process.exit(1); });
