// 批次调度：确保浏览器与登录 → 刷新目录 → 生成队列 → 逐项处理（同进程，不派生子进程）
// 运行状态通过 bus 推给界面；界面/命令行都用同一套逻辑
const fs = require('fs');
const path = require('path');
const cdp = require('./cdp');
const abort = require('./abort');
const edge = require('./edge');
const catalog = require('./catalog');
const { runItem } = require('./item');
const { cfg, dataFile, catalogUrl, SHOTS, VERSION } = require('./config');
const { log, logFile } = require('./logger');
const bus = require('./bus');

const sleep = abort.sleep;
const INTERACTIVE = !!process.stdin.isTTY;

// 单题结果 → 中文说明
const STATUS_TEXT = {
  submitted: '已提交',
  passive: '仅学习（该页无题目）',
  writing: '写作/口语题（需人工作答）',
  need_answer: '问答题缺答案',
  subjective_skip: '问答页（只做客观题时跳过）',
  locked: '平台显示已完成，跳过',
  manual: '需人工（题型无法自动作答）',
  incomplete: '未完成（有空未填，未提交）',
  map_fail: '未完成（答案未匹配到选项）',
  no_submit: '已填写但页面无提交按钮',
  unknown_structure: '未知题型结构（下一轮自动重试）',
  aborted: '已终止（该题未完成）',
  launch_fail: '打开失败（题目入口异常）',
  login_lost: '登录已失效（页面被重定向到登录页，请重新登录后再点「开始」）',
  load_fail: '页面加载失败',
  no_body: '页面结构异常',
  error: '处理异常'
};

// 结果好坏：用于界面着色
const GOOD = new Set(['submitted', 'passive']);
const BAD = new Set(['error', 'launch_fail', 'login_lost', 'load_fail', 'no_body', 'incomplete', 'map_fail', 'no_submit', 'unknown_structure']);

// ---------------- 运行状态 ----------------
const state = {
  running: false,
  phase: 'idle',        // idle | preparing | running | finishing
  mode: 'both',
  units: [],
  total: 0,
  index: 0,
  current: null,        // {name, sco, i}
  items: [],            // {i, name, status, text, acc, sec}
  tally: {},
  unitsProgress: [],    // {unit, done, total}
  startedAt: null,
  endedAt: null,
  stopReason: ''
};

function snapshot() {
  return {
    running: state.running,
    phase: state.phase,
    mode: state.mode,
    units: state.units.slice(),
    total: state.total,
    index: state.index,
    current: state.current,
    items: state.items.slice(-400),
    tally: Object.assign({}, state.tally),
    unitsProgress: state.unitsProgress.slice(),
    startedAt: state.startedAt,
    endedAt: state.endedAt,
    stopReason: state.stopReason
  };
}
function setState(patch) {
  Object.assign(state, patch || {});
  try { bus.emit('state', snapshot()); } catch (e) { }
}
function getState() { return snapshot(); }

async function waitEnter(tip) {
  return new Promise(res => {
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
    rl.question(tip, () => { rl.close(); res(); });
  });
}

// opts.wait === false：只把登录页打开、不在这里等（界面「打开浏览器登录」用，避免占着任务锁 5 分钟）
async function ensureLogin(opts) {
  const shouldWait = !(opts && opts.wait === false);
  try { await catalog.ensureCatalogTab(); } catch (e) {
    log('打开课程目录失败：' + ((e && e.message) || e), 'error');
    return false;
  }
  if (await catalog.loggedIn().catch(() => false)) { log('登录状态有效'); return true; }
  if (!shouldWait) {
    try { await cdp.newTab(catalogUrl()); } catch (e) { }
    log('已打开登录页：登录完成后回到界面点「开始」即可（登录态会保存，以后免登录）');
    return true;
  }
  // 新用户第一次登录可能要输账号/密码/验证码，等一下是应该的；
  // 但等不到就明确判定失败，不要带着空目录继续跑（旧版会「点了开始，一分半后什么都没干就结束」）。
  const pollMs = 4000;
  const maxWait = Math.max(3, Number(cfg.loginWaitSeconds) || 300) * 1000;
  log('未检测到登录状态，请在弹出的学习浏览器里完成登录（最多等 ' + Math.round(maxWait / 1000) + ' 秒，登录成功会自动继续）');
  try { await cdp.newTab(catalogUrl()); } catch (e) { }
  const t0 = Date.now();
  let nextTip = 15000;
  while (Date.now() - t0 < maxWait) {
    await sleep(pollMs);
    if (abort.isStopped()) return false;
    if (await catalog.loggedIn().catch(() => false)) {
      log('检测到登录成功（等待 ' + Math.round((Date.now() - t0) / 1000) + 's），继续任务');
      return true;
    }
    const elapsed = Date.now() - t0;
    if (elapsed >= nextTip) {
      nextTip += 15000;
      log('等待登录中…（已等 ' + Math.round(elapsed / 1000) + 's，剩余 ' + Math.round((maxWait - elapsed) / 1000) + 's）');
    }
  }
  log('等待登录超时（' + Math.round(maxWait / 1000) + ' 秒）：完成登录后重新点「开始」即可', 'error');
  return false;
}

// 同一进程内处理一题：异常不会中断整批
async function runItemSafe(it, opts) {
  try {
    const r = await runItem({ sco: it.sco, name: it.name, dwell: opts.dwell, settle: opts.settle, mode: opts.mode });
    return r || { status: 'error' };
  } catch (e) {
    if (e && e.aborted) { log('   已终止当前题目'); return { status: 'aborted' }; }
    log('   异常：' + ((e && e.message) || e), 'error');
    // v1.9 异常现场截图，便于排查
    try {
      const tabs = await cdp.list();
      const t = tabs.find(x => /sco=ITEM-/.test(x.url));
      if (t) {
        fs.mkdirSync(SHOTS, { recursive: true });
        const ts = new Date().toISOString().replace(/[-:T]/g, '').replace(/\..*$/, '');
        const um = String(it.name).match(/^U(\d+)/);
        const f = path.join(SHOTS, ts + '-U' + (um ? um[1] : 'x') + '-exception.png');
        if (await cdp.screenshotPage(t.webSocketDebuggerUrl, f)) log('   异常截图：' + path.basename(f));
      }
    } catch (e2) { }
    try { await catalog.ensureCatalogTab(); } catch (e2) { }
    return { status: 'error', err: String((e && e.message) || e) };
  }
}

// ---------- 断线自愈 ----------
// 疑似浏览器/调试端口故障的错误特征（fetch failed = CDP HTTP 不通；Target closed = 标签页没了）
const HEALABLE = /fetch failed|ECONNREFUSED|socket hang up|EPIPE|WebSocket|Target closed|Session closed|Navigation error|timeout/i;
const HEAL_LIMIT = 6;      // 本次批次内自动恢复次数上限（防死循环）
let healCount = 0;

// 探活：连续多次失败才认定浏览器真的失联。
// 旧版只探一次、1.5s 超时，机器一卡就误判成崩溃，进而整批中止；这里改成 2~3 次重试。
async function probeAlive(attempts) {
  const n = Math.max(1, attempts || 3);
  for (let i = 0; i < n; i++) {
    if (await cdp.probe()) return true;
    if (i < n - 1) await new Promise(r => setTimeout(r, 800));
  }
  return false;
}

// 心跳：每题开始前确认调试端口存活；确实失联才自动重启浏览器并继续。
// 返回 true 表示可用；返回字符串表示不可用及原因（用于停止原因，别再把「掉登录」说成「浏览器崩溃」）
async function heartbeat() {
  if (await probeAlive(3)) return true;
  log('心跳：连续 3 次探活失败（浏览器可能被关闭或崩溃），尝试自动恢复…', 'warn');
  if (healCount >= HEAL_LIMIT) {
    log('   自动恢复次数已达上限（' + HEAL_LIMIT + ' 次），本次不再重启浏览器', 'warn');
    return '浏览器多次失联，已达自动恢复上限';
  }
  healCount++;
  try {
    if (!(await edge.ensure())) return '学习浏览器无法启动';
    if (!(await ensureLogin())) {
      log('   浏览器已恢复，但登录态失效，请重新登录后再点「开始」', 'warn');
      return '浏览器已恢复但登录态失效';
    }
    log('   浏览器已恢复，继续任务（第 ' + healCount + '/' + HEAL_LIMIT + ' 次）');
    return true;
  } catch (e) {
    return '浏览器恢复失败（' + ((e && e.message) || e) + '）';
  }
}

// 出错后判断是否浏览器故障：是则自动恢复并重试本题，业务性错误照常返回
async function runItemHeal(it, opts) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await runItemSafe(it, opts);
    if (r.status !== 'error') return r;
    const dead = !(await probeAlive(2));
    if (!dead && !(r.err && HEALABLE.test(r.err))) return r;   // 题目本身的问题，不重启浏览器
    if (healCount >= HEAL_LIMIT) { log('   自动恢复已达上限（' + HEAL_LIMIT + ' 次），按原结果记录', 'warn'); return r; }
    healCount++;
    log('   判定为浏览器/调试端口故障，自动恢复（第 ' + healCount + '/' + HEAL_LIMIT + ' 次）后重试本题…', 'warn');
    try { await edge.ensure(); await ensureLogin(); } catch (e) { }
  }
  return { status: 'error' };
}

// ---------- 单日题量计数（达到上限自动停） ----------
// 注意：按本地日期算，不能用 toISOString（那是 UTC，中国区 08:00 才算“新的一天”）
function localDate(d) {
  const x = d || new Date();
  const p = n => (n < 10 ? '0' : '') + n;
  return x.getFullYear() + '-' + p(x.getMonth() + 1) + '-' + p(x.getDate());
}
function dayTally() {
  const today = localDate();
  try {
    const j = JSON.parse(fs.readFileSync(dataFile('day-tally.json'), 'utf8'));
    if (j && j.date === today) return Number(j.count) || 0;
  } catch (e) { }
  return 0;
}
function bumpDay(n) {
  try { fs.writeFileSync(dataFile('day-tally.json'), JSON.stringify({ date: localDate(), count: dayTally() + n }, null, 1)); } catch (e) { }
}

// 终止后把还停着题目的标签页关掉，浏览器留在干净状态
async function closeItemTabs() {
  try {
    const tabs = await cdp.list();
    for (const t of tabs) {
      if (/sco=ITEM-/.test(t.url)) { try { await cdp.closeTab(t.id); } catch (e) { } }
    }
  } catch (e) { }
}

function pct(a, b) { return b ? Math.round((a / b) * 100) : 0; }

// 打印并推送各单元完成度（可做项完成率 + 未开放数量）
function logProgress(rows, units) {
  const prog = catalog.progress(rows, units);
  setState({ unitsProgress: prog });
  prog.forEach(p => log('  Unit ' + p.unit + '：' + p.done + ' / ' + p.total + '（' + pct(p.done, p.total) + '%）' +
    (p.locked ? '  另有 ' + p.locked + ' 项未开放' : '')));
  const lockedTotal = prog.reduce((n, p) => n + (p.locked || 0), 0);
  if (lockedTotal) log('提示：标「未开放」的是老师还没开放的考核/小节，程序做不了，不计入完成率；开放后再点「开始」即可补上', 'warn');
  return prog;
}

// 本批次跑完后对账：把「这次提交过、但平台没打勾」的项当场补进队列再刷一遍（只补一次，防死循环）
const RECHECK = new Set(['submitted', 'passive', 'no_submit']);
async function requeueUnticked(q, touched, units, mode) {
  let rows = null;
  try { rows = await catalog.dumpRows(); } catch (e) {
    log('   对账失败（读取目录出错，跳过补刷）：' + ((e && e.message) || e), 'warn');
    return 0;
  }
  if (!rows || !rows.length) return 0;
  try {
    setState({ unitsProgress: catalog.progress(rows, units) });
    const fresh = catalog.buildQueue(rows, units, catalog.readDone(), mode);
    // 只补回「本批次确实处理过、且平台仍没打勾」的项；
    // 不能用「是否已在队列里」做去重——队列里那批已经跑完了，正是要补的对象。
    const add = fresh.items.filter(x => touched.has(x.sco) && RECHECK.has(touched.get(x.sco)));
    // 同一 sco 只补一次（防止目录里重复行导致重复作答）
    const seen = new Set();
    const uniq = add.filter(x => (seen.has(x.sco) ? false : (seen.add(x.sco), true)));
    if (!uniq.length) return 0;
    log('对账：' + uniq.length + ' 项本批次已提交但平台未打勾，当场补刷一遍');
    uniq.forEach(x => log('  · ' + x.name));
    q.items = q.items.concat(uniq);
    catalog.writeQueue(q);
    setState({ total: q.items.length });
    return uniq.length;
  } catch (e) {
    log('   对账补刷失败（不影响已完成的进度）：' + ((e && e.message) || e), 'warn');
    return 0;
  }
}

async function runBatch(opts) {
  opts = opts || {};
  const units = opts.units && opts.units.length ? opts.units : cfg.units;
  const dwell = opts.dwell || cfg.dwellSeconds;
  const settle = Number(opts.settle == null ? cfg.settleSeconds : opts.settle);
  const mode = (opts.mode || cfg.answerMode) === 'objective' ? 'objective' : 'both';
  // v2.2：取消「本次运行时长上限」——默认刷完为止（budget=0 表示不限时）。
  // 仍保留命令行 --minutes 作为排错/临时限时手段，界面不再暴露该参数。
  const budget = Number(opts.minutes) > 0 ? Number(opts.minutes) * 60 : 0;
  // v1.8 自然停留模式：界面/命令行可临时覆盖 config 默认值
  if (opts.natural != null) cfg.naturalMode = !!opts.natural;
  if (opts.naturalMin != null && Number(opts.naturalMin) > 0) cfg.naturalMinSec = Math.max(5, Number(opts.naturalMin));
  if (opts.naturalMax != null && Number(opts.naturalMax) > 0) cfg.naturalMaxSec = Math.max(cfg.naturalMinSec, Number(opts.naturalMax));
  // v2.2 停止条件：界面已去掉这两个选项，只有命令行 --max-items / --stop-at 会传；
  // 配置里的旧值不再参与运行（否则升级后还会莫名停在中途）
  const maxItems = Number(opts.maxItems) > 0 ? Math.round(Number(opts.maxItems)) : 0;
  const stopPct = Number(opts.stopAtPct) > 0 ? Math.min(100, Math.max(0, Math.round(Number(opts.stopAtPct)))) : 0;
  // v2.3 补学时：opts.study 可覆盖（界面开关），0 = 本次不补
  const studyTarget = opts.study === false ? 0
    : Math.max(0, Math.round(Number(opts.studyTarget != null ? opts.studyTarget : cfg.studyTargetMinutes) || 0));
  let dayCount = dayTally();
  healCount = 0;
  const t0 = Date.now();
  abort.reset();

  setState({
    running: true, phase: 'preparing', mode: mode, units: units.slice(),
    total: 0, index: 0, current: null, items: [], tally: {},
    startedAt: t0, endedAt: null, stopReason: ''
  });

  log('=== 自动学习助手 v' + VERSION + ' 启动 ===');
  log('单元=' + units.join(',') + '  提交后停留=' + settle + 's  视频/阅读页停留=' + dwell + 's  ' + (budget ? '本次上限=' + Math.round(budget / 60) + '分钟' : '不限时长（刷到没有可做的题为止）'));
  log('作答模式=' + (mode === 'objective' ? '只做客观题（问答页整页跳过）' : '主客观都做（问答页用答案库/平台答案作答）'));
  log('自然停留=' + (cfg.naturalMode
    ? '开（音视频原速播完不快进，提交前随机停留 ' + cfg.naturalMinSec + '~' + cfg.naturalMaxSec + 's）'
    : '关（音视频 ' + cfg.playbackRate + 'x 快进，提交前不额外停留）'));
  const limitNotes = [];
  if (maxItems) limitNotes.push('单日上限 ' + maxItems + ' 项（今日已处理 ' + dayCount + ' 项）');
  if (stopPct) limitNotes.push('所选单元进度达 ' + stopPct + '% 即停');
  if (limitNotes.length) log('停止条件：' + limitNotes.join('，'));
  if (INTERACTIVE) log('提示：运行中在本窗口按 q（或 Esc、Ctrl+C）可随时终止，进度会保存');

  const tally = {};
  let processed = 0;
  let stopReason = '';
  let unhook = null;
  let q = { items: [], cursor: 0, built: new Date().toISOString() };
  let lastRows = [];

  // 外层 try/finally：不管中间抛什么、怎么 return，都保证界面不会卡在「运行中」
  try {
    try {
      if (!cfg.courseId) {
        stopReason = '未选择课程';
        log('尚未选择课程：请在界面左侧点「扫描课程」选中课程后再开始（也可直接在 config.json 里填 courseId/classId）', 'error');
        return 1;
      }
      if (!(await edge.ensure())) {
        stopReason = '学习浏览器未能启动';
        log('浏览器未能就绪，已退出（可检查是否有安全软件拦截，或在 config.json 指定 browserPath）', 'error');
        return 1;
      }
      // 未登录时不再带着空目录硬跑：等不到就明确中止，避免「点了开始，几十秒后什么都没干就结束」
      if (!(await ensureLogin())) {
        stopReason = '未登录或登录等待超时';
        log('登录未完成：请在弹出的学习浏览器里登录后重新点「开始」（登录态会保存在 profile 目录，以后免登录）', 'error');
        return 1;
      }

      lastRows = await catalog.dumpRows();
      if (!lastRows.length) {
        stopReason = '未读取到课程目录';
        log('未读取到目录条目：请确认课程页已正常加载且已登录；若刚换过课程，先点「扫描课程」重选一次', 'error');
        return 1;
      }
      log('目录读取到 ' + lastRows.length + ' 条学习项');
      logProgress(lastRows, units);

      q = catalog.buildQueue(lastRows, units, catalog.readDone(), mode);
      log('本次待处理 ' + q.items.length + ' 项');
      setState({ phase: 'running', total: q.items.length });

      // 终止热键：q / Esc / Ctrl+C（仅交互窗口）；界面用 /api/stop
      unhook = abort.hook(reason => {
        log('');
        log('>>> 收到终止请求（' + reason + '），正在收尾并保存进度……');
      });

      // 进度阈值：开跑前先看一眼平台进度，已达阈值就不动了
      const sumProg = a => a.reduce((s, p) => ({ done: s.done + p.done, total: s.total + p.total }), { done: 0, total: 0 });
      const curPct = () => { const s = sumProg(state.unitsProgress); return s.total ? Math.round(s.done / s.total * 100) : 0; };

      if (stopPct && curPct() >= stopPct) {
        log('所选单元当前进度 ' + curPct() + '% 已达到阈值 ' + stopPct + '%，本次不处理任何题目');
      } else if (q.items.length) {
        const touched = new Map();     // sco → 本批次最后一次结果
        let rescanned = 0;
        for (let i = 0; i < q.items.length; i++) {
          if (abort.isStopped()) { stopReason = '已终止（' + abort.state.reason + '）'; break; }
          if (budget && (Date.now() - t0) / 1000 > budget) { stopReason = '达到本次时长上限'; break; }
          if (maxItems && dayCount >= maxItems) { stopReason = '达到单日题量上限（' + maxItems + ' 项）'; break; }
          if (stopPct && curPct() >= stopPct) { stopReason = '达到进度阈值（' + stopPct + '%）'; break; }
          // 心跳：每题前确认浏览器存活，确实失联才重启
          const hb = await heartbeat();
          if (hb !== true) {
            stopReason = hb;
            log('本次批次中止：' + hb + '。已完成的进度已保存，重新点「开始」可从剩下的继续', 'error');
            break;
          }
          const it = q.items[i];
          processed++;
          log('[' + processed + '/' + q.items.length + '] ' + it.name + '  ' + it.sco);
          setState({ index: processed, current: { name: it.name, sco: it.sco, i: processed } });
          const t1 = Date.now();
          const r = await runItemHeal(it, { dwell, settle, mode });
          if (r.status === 'aborted') {
            processed--;
            stopReason = '已终止（' + abort.state.reason + '）';
            log('   当前题目未完成，已放弃，不计入本次处理');
            setState({ index: state.items.length });
            break;
          }
          // 登录态中途失效：后续每一项都只会白等失败，直接中止并让用户重新登录
          if (r.status === 'login_lost') {
            processed--;
            stopReason = '登录已失效';
            log('   登录已失效：学习浏览器被重定向到登录页（可能是会话过期或在别处登录被踢）。请在浏览器里重新登录后再点「开始」，已完成的进度已保存', 'error');
            setState({ index: state.items.length });
            break;
          }
          const txt = STATUS_TEXT[r.status] || String(r.status);
          const sec = Math.round((Date.now() - t1) / 1000);
          // 错误分级：失败类结果按 error 级别记录，界面红色高亮
          log('   结果：' + txt + (r.acc != null ? '，正确率 ' + r.acc + '%' : '') + '，用时 ' + sec + 's', BAD.has(r.status) ? 'error' : 'info');
          // 落盘失败（杀软锁文件/磁盘满）不该把整批任务带走：记一条警告继续跑
          try { catalog.markDone(it.sco, { status: r.status, acc: r.acc, name: it.name }); }
          catch (e) { log('   写入进度记录失败（不影响继续跑）：' + ((e && e.message) || e), 'warn'); }
          touched.set(it.sco, r.status);
          tally[r.status] = (tally[r.status] || 0) + 1;
          dayCount++; bumpDay(1);
          // 进度估算：只把「确实完成了」的结果算进去，locked 不算（平台本来就算过）
          if (['submitted', 'passive'].includes(r.status)) {
            const up = state.unitsProgress.map(p => (p.unit === it.unit || String(it.name).startsWith('U' + p.unit + ' ')) ? Object.assign({}, p, { done: Math.min(p.total, p.done + 1) }) : p);
            setState({ unitsProgress: up });
          }
          state.items.push({ i: processed, name: it.name, status: r.status, text: txt, acc: r.acc == null ? null : r.acc, sec: sec });
          setState({ tally: tally, items: state.items });
          try {
            const cur = catalog.readQueue();
            if (cur) { cur.cursor = i + 1; catalog.writeQueue(cur); }
          } catch (e) { }

          // 进度阈值：每 10 项用平台目录刷新一次真实进度，避免本地估算把没打勾的也算上
          if (stopPct && processed % 10 === 0 && !abort.isStopped()) {
            const r2 = await catalog.dumpRows().catch(() => null);
            if (r2 && r2.length) { lastRows = r2; setState({ unitsProgress: catalog.progress(r2, units) }); }
          }

          // 队列跑完：对账一次，把「这次提交了但平台没打勾」的项当场补刷（只补一次）
          if (i === q.items.length - 1 && rescanned < 1 && !abort.isStopped() && !stopReason) {
            rescanned++;
            await requeueUnticked(q, touched, units, mode);
          }

          // 题间节奏抖动 0.6~2s，避免整齐划一
          await sleep(600 + Math.round(Math.random() * 1400));
        }
      }
      setState({ phase: 'finishing', current: null, stopReason: stopReason });
    } catch (e) {
      // 终止时 sleep 会抛出 AbortError，这里当作正常收尾
      if (e && e.aborted) {
        if (!stopReason) stopReason = '已终止（' + abort.state.reason + '）';
      } else {
        log('运行异常：' + ((e && e.message) || e), 'error');
        if (!stopReason) stopReason = '异常中止（' + ((e && e.message) || e) + '）';
      }
      setState({ phase: 'finishing', current: null, stopReason: stopReason });
    }

    if (abort.isStopped()) await closeItemTabs();
    log(abort.isStopped() ? '=== 已终止，本次处理结束 ===' : '=== 本次处理结束 ===');
    if (processed) {
      log('共处理 ' + processed + ' 项：' + Object.keys(tally).map(k => (STATUS_TEXT[k] || k) + ' ' + tally[k] + ' 项').join('，'));
      if (healCount) log('本次运行中自动恢复浏览器 ' + healCount + ' 次');
      if (maxItems) log('今日已累计处理 ' + dayCount + ' 项（上限 ' + maxItems + '）');
    } else if (stopReason) {
      log(abort.isStopped() ? '本次没有完成任何题目（已被终止）' : '本次没有完成任何题目（' + stopReason + '）');
    } else {
      log('没有需要处理的项');
    }
    if (stopReason) log('停止原因：' + stopReason + '，剩余 ' + Math.max(0, q.items.length - processed) + ' 项下次继续');

    // 被手动终止时不再刷新目录（省得还要等页面加载），直接收尾
    if (abort.isStopped()) {
      log('进度已保存，下次运行会从剩下未打勾的项继续。');
    } else {
      await reportTail(lastRows, units);
      // v2.3 刷完之后自动补学时：题目刷完 = 再保证各单元学习时长达标
      if (studyTarget > 0) await topUpStudy(units, studyTarget);
    }
  } catch (e) {
    log('收尾阶段出错（进度已保存）：' + ((e && e.message) || e), 'error');
  } finally {
    try { if (unhook) unhook(); } catch (e) { }
    // 任何路径下只要用户点了终止，停止原因就统一按「已终止」呈现，不显示成别的错误
    if (abort.isStopped() && !/终止/.test(stopReason)) stopReason = '已终止（' + abort.state.reason + '）';
    log('日志文件：' + logFile);
    log('=== 结束，用时 ' + Math.round((Date.now() - t0) / 1000) + 's ===');
    if (state.running) setState({ running: false, phase: 'idle', endedAt: Date.now(), current: null, stopReason: stopReason });
  }
  return 0;
}

// v2.3 补学时阶段：题目刷完后，把各单元的平台「学习时长」补到目标分钟数
// 只打开学习页停留（平台按真实墙钟 1:1 记用时），不提交、不改动作答，因此不影响成绩
async function topUpStudy(units, targetMin) {
  const study = require('./study');
  setState({ phase: 'study', current: { name: '补学时：核对各单元学习时长…', sco: '' } });
  log('=== 补学时阶段（目标 ' + targetMin + ' 分钟/单元）===');
  try {
    const r = await study.farmTime({
      units: units,
      targetMin: targetMin,
      sliceSec: cfg.studySliceSeconds,
      abort: abort,
      log: log,
      onTick: info => setState({ phase: 'study', current: { name: '补学时 · U' + info.unit + ' 还差 ' + study.fmt(info.gap) + ' · ' + info.label, sco: '' } })
    });
    if (r && r.reached) log('学习时长已全部达标 ✅');
    else if (r) log('学习时长未全部达标：已加的时长时间平台已记录，下次点「开始」会接着补', 'warn');
  } catch (e) {
    log('补学时阶段出错（不影响已刷的题）：' + ((e && e.message) || e), 'error');
  } finally {
    setState({ current: null });
  }
}

// 收尾对账：以平台目录为准，报告仍未打勾的项与原因
async function reportTail(rows, units) {
  const after = await catalog.dumpRows().catch(() => rows);
  if (!after || !after.length) { log('未能刷新平台目录，跳过收尾对账'); return; }

  const doneNow = catalog.readDone();
  const stale = [];
  for (const r of after) {
    if (!r.sco || catalog.isDone(r) || catalog.isLocked(r)) continue;
    const note = doneNow[r.sco];
    if (note && ['submitted', 'passive', 'locked'].includes(note.status)) stale.push(r);
  }
  if (stale.length) {
    const byUnit = {};
    stale.forEach(r => { byUnit[r.unit] = (byUnit[r.unit] || 0) + 1; });
    log('对账：本地记为已完成但平台未打勾 ' + stale.length + ' 项（' +
      Object.keys(byUnit).sort((a, b) => a - b).map(k => 'U' + k + ' ' + byUnit[k]).join('，') + '）', 'warn');
    log('      这些项本轮已补刷过一次，平台仍未打勾，通常是考核未开放/成绩未同步，稍后再点「开始」即可', 'warn');
  }

  const allUnits = [...new Set(after.map(r => r.unit))].sort((a, b) => a - b);
  log('平台目录现状：');
  const prog2 = logProgress(after, allUnits);
  const lockedRows = after.filter(r => catalog.isLocked(r));
  if (lockedRows.length) {
    log('另有 ' + lockedRows.length + ' 项平台显示「未开放」（老师还没开放答题，程序不会处理，也不计入上面的百分比）', 'warn');
  }

  const rest = after.filter(r => r.sco && !catalog.isDone(r) && !catalog.isLocked(r));
  // 把轮末汇总推给界面（结构化），便于操作盘直接展示剩余项与建议
  try {
    bus.emit('summary', {
      units: prog2,
      rest: rest.slice(0, 40).map(r => {
        const note = doneNow[r.sco];
        return { name: 'U' + r.unit + ' ' + String(r.text).replace(/开始学习.*/, '').replace(/\s+/g, ' ').trim().slice(0, 40), status: note && note.status ? note.status : 'new' };
      })
    });
  } catch (e) { }

  if (rest.length) {
    log('仍未打勾 ' + rest.length + ' 项：');
    rest.forEach(r => {
      const note = doneNow[r.sco];
      const st = note && note.status ? '（' + (STATUS_TEXT[note.status] || note.status) + '）' : '（尚未尝试）';
      log('  · U' + r.unit + ' ' + String(r.text).replace(/开始学习.*/, '').replace(/\s+/g, ' ').trim().slice(0, 40) + ' ' + st);
    });
    const manual = rest.filter(r => doneNow[r.sco] && ['writing', 'need_answer', 'subjective_skip', 'manual', 'incomplete', 'map_fail', 'no_submit'].includes(doneNow[r.sco].status)).length;
    const skippedQ = rest.filter(r => doneNow[r.sco] && doneNow[r.sco].status === 'subjective_skip').length;
    const gaveUp = rest.filter(r => doneNow[r.sco] && (doneNow[r.sco].gaveUp)).length;
    if (manual) log('提示：上述 ' + manual + ' 项属于写作/口语/问答/特殊题型，程序按当前设置未代做，需要手工完成或切换到"主客观都做"再跑。');
    if (skippedQ) log('      其中 ' + skippedQ + ' 项是问答页被"只做客观题"模式跳过，若答案库已补全可改用"主客观都做"再跑一遍。');
    if (gaveUp) log('      其中 ' + gaveUp + ' 项已连续失败 ' + 3 + ' 次，暂不再自动重试（补好答案或等题型修复后点「清空本地记录」可重新排队）。');
  } else if (lockedRows.length) {
    log('可做的项已全部打勾；另有 ' + lockedRows.length + ' 项未开放（老师还没开放答题），等开放后再点「开始」补上。');
  } else {
    log('配置单元内已全部打勾。');
  }
}

// 只读扫描：各单元完成情况 + 未完成清单
async function showProgress() {
  setState({ phase: 'preparing' });
  try {
    if (!cfg.courseId) {
      log('尚未选择课程：请先点「扫描课程」选课，再看平台进度', 'error');
      return 1;
    }
    if (!(await edge.ensure())) {
      log('浏览器未能就绪', 'error');
      return 1;
    }
    await catalog.ensureCatalogTab();
    if (!(await catalog.loggedIn().catch(() => false))) log('提示：当前未登录，进度可能为空（请先「打开浏览器登录」）', 'warn');
    const rows = await catalog.dumpRows();
    if (!rows.length) { log('未读取到目录条目：请确认课程页已正常加载且已登录', 'error'); return 1; }
    const units = [...new Set(rows.map(r => r.unit))].sort((a, b) => a - b);
    logProgress(rows, units);
    const rest = rows.filter(r => r.sco && !catalog.isDone(r) && !catalog.isLocked(r));
    log('未完成 ' + rest.length + ' 项：');
    rest.slice(0, 80).forEach(r => log('  U' + r.unit + '  ' + String(r.text).replace(/开始学习.*/, '').replace(/\s+/g, ' ').trim().slice(0, 46)));
    if (rest.length > 80) log('  ……等共 ' + rest.length + ' 项');
    return 0;
  } catch (e) {
    log('读取平台进度失败：' + ((e && e.message) || e), 'error');
    return 1;
  } finally {
    setState({ phase: 'idle' });
  }
}

module.exports = { runBatch, showProgress, ensureLogin, getState, snapshot, STATUS_TEXT, GOOD, BAD, setState };
