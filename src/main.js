// 入口：双击 = 打开图形界面；命令行参数 = 直接执行对应动作；--menu = 旧版字符菜单
const args = process.argv.slice(2);
const has = f => args.includes(f);
const val = f => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const tty = !!process.stdin.isTTY;

// GUI 版 exe（双击，无控制台）下 stdout 无效，先把 console 变成空操作
(function calmConsole() {
  let ok = false;
  try { require('fs').fstatSync(1); ok = true; } catch (e) { ok = false; }
  if (!ok) {
    const noop = () => { };
    console.log = noop; console.info = noop; console.warn = noop; console.error = noop; console.debug = noop;
  }
})();

let rl = null;
function ask(q) {
  return new Promise(res => {
    if (!tty) return res('');
    if (!rl) rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
    rl.question(q, a => res(String(a || '').trim()));
  });
}
// 进入刷题前先关掉 readline，避免和「按 q 终止」的按键接管冲突
function closeAsk() {
  if (rl) { try { rl.close(); } catch (e) { } rl = null; }
}

function modeLabel(m) {
  return m === 'objective' ? '只做客观题' : '主客观都做';
}

// 每次开跑前问一次，回车沿用当前设置
async function askMode(cur) {
  console.log('\n作答模式：');
  console.log('  1) 只做客观题 —— 选择题/判断题/填空题；带问答框的页整页跳过（不提交）');
  console.log('  2) 主客观都做 —— 问答页按答案库/平台给的答案填长句，然后提交');
  const a = await ask('输入序号后回车（回车＝沿用「' + modeLabel(cur) + '」）：');
  if (a === '1') return 'objective';
  if (a === '2') return 'both';
  return cur;
}

// 菜单里切换默认模式并写回 config.json，省得每次都要选
function saveMode(m) {
  const fs = require('fs');
  const path = require('path');
  const { ROOT, cfg } = require('./config');
  const p = path.join(ROOT, 'config.json');
  let o = {};
  try { o = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { o = {}; }
  o.answerMode = m;
  fs.writeFileSync(p, JSON.stringify(o, null, 2));
  cfg.answerMode = m;
}

const HELP = `自动学习助手 v${require('./config').VERSION}

双击 AutoLearn.exe 直接打开图形界面（操作盘 / 运行过程 / 日志 三块分开）。
AutoLearn.exe 没有控制台，要敲命令请改用 AutoLearn-cli.exe（参数完全相同）。

用法：

  AutoLearn.exe                     打开图形界面
  AutoLearn-cli.exe --ui --no-open   只起界面服务，不自动开窗口（调试用）
  AutoLearn-cli.exe --menu              旧版字符菜单（控制台）
  AutoLearn-cli.exe --units 1,2,3       指定单元直接开始（控制台输出）
  AutoLearn-cli.exe --mode objective    只做客观题（选择/判断/填空），问答页整页跳过
  AutoLearn-cli.exe --mode both         主客观都做（问答页也用答案库作答，默认）
  AutoLearn-cli.exe --minutes 20        临时限制本次运行时长（分钟；默认不限，刷完为止）
  AutoLearn-cli.exe --settle 5          提交成功后停留秒数（识别到 Reset 才开始计时）
  AutoLearn-cli.exe --dwell 40          视频/阅读页停留秒数（这类页面没有题目）
  AutoLearn-cli.exe --natural           自然停留模式：音视频原速播完不快进，
                                        提交前在区间内随机停留（防查作答时间）
  AutoLearn-cli.exe --natural-min 15    随机停留最短秒数（默认 15）
  AutoLearn-cli.exe --natural-max 240   随机停留最长秒数（默认 240，建议 180~240）
  AutoLearn-cli.exe --max-items 50      单日最多处理题数（默认 0 = 不限）
  AutoLearn-cli.exe --stop-at 90        所选单元进度达 90% 即停（默认 0 = 不限）
  AutoLearn-cli.exe --progress          只查看各单元完成情况，不作答
  AutoLearn-cli.exe --login             只打开浏览器，用于登录
  AutoLearn-cli.exe --reset-done        清空本地处理记录，重新扫描全部条目
  AutoLearn-cli.exe --harvest           采集问答题答案入库（只浏览不提交，不影响成绩）
  AutoLearn-cli.exe --harvest --filter Communicate   只采集题名含该词的页
  AutoLearn-cli.exe --scan --units 6,7,8 只读扫描题型与缺答案清单，写 data\scan.json（不提交）
  AutoLearn-cli.exe --bank              查看答案库统计
  AutoLearn-cli.exe --import a.json     导入答案（JSON 数组或 CSV：unit,section,idx,prompt,answer）

v2.4 变更：
  · 词库填空 / 多选词库题修复：答题前把标签页带到前台（后台标签页里 CDP 点击不触发页面事件，
    词库空点不开、选项面板不显示）；读取 options.multi，允许同一个词重复使用；
    选选项前校验 currentFocus，填完末检重填，避免焦点错位覆盖已填对的空。
  · 目录页打开失败自动重试自愈；登录态失效时中止并提示重新登录（界面新增「登录失效」状态）。

v2.3 变更：
  · 刷完自动补学时：点「开始」= 先刷完所选单元未打勾的题，再自动把每个单元的学习时长
    补到 60 分钟（平台口径：单元内各项「用时」之和；只打开学习页停留，不提交、不改成绩）。
    界面可用「刷完自动补学时」开关关掉，也可以中途终止，已加的时长平台会记住。

v2.2 变更：
  · 取消「本次运行时长上限」：界面已删掉该选项，点「开始」就一刷到底，
    直到所选单元没有可做的题（或手动终止）才停。
  · config.json 里的 sessionMinutes 不再参与运行；命令行 --minutes 仍可临时限时，便于排错。
  · 稳定性：出错一律复位成「已结束」，不会卡在运行中；浏览器探活改连续 3 次失败才判失联；
    重试计数分业务失败（3 次）与浏览器故障（8 次）且成功即清零；队列跑完自动对账补刷一次；
    进度百分比不再算小节标题行与平台锁定项；未登录最多等 5 分钟（loginWaitSeconds）后明确中止。
  · 界面：首次打开自动弹「三步开始」引导（登录 → 选课 → 开始），顶栏可再看；
    去掉「单日题量上限 / 进度阈值」与各分区的大段说明文字（对应参数仅命令行可用）。

v2.1 新增：
  · 题型适配：et-blank 内嵌 textarea/input（U6 A. Communicate / F. Collaborate 这类）现在能填；
    平台 key 为「Answers will vary.」时自动查答案库，缺答案整页不提交。
  · 「已提交但平台没打勾」不再永久跳过：以平台目录为事实来源，每项最多重试 3 次（版本升级后重新计数）。
  · 仅学习页（Pronunciation Skill / New Words 等无提交按钮的页）判定为被动页，不再误报未知题型。
  · 词库填空支持缩写匹配与剩余配对（pblctn ≈ publication、rqstd ≈ requested）。
  · 无 key 的选择/判断题支持答案库作答（data\answers-objective.json），缺答案记入 pending-objective.json。
  · 新增 --scan 只读扫描（题型结构 + 缺答案清单）、--todo 重新生成清单。
  · 分发版不再写死课程号：首次运行在界面里「扫描课程」选课后写回 config.json。

v2.0 新增：
  · 界面数据目录治理：改用独立 webview2-data 目录（不再用 ui-profile），首次生成即写入
    「启动只开应用页、不恢复上次会话」的配置，不再出现残留标签页（如猴油官网）反复弹出。
  · 进度视图自动展开：点「开始」或「读取平台进度」时自动显示，无需再找按钮。

v1.9 新增：
  · 浏览器失联自动恢复：每题前心跳检测，调试端口失联自动重启浏览器并重试本题（每批最多 3 次）。
  · 失败现场截图：作答/加载失败、异常时截图存到 logs\\screenshots\\。
  · 日志分级与轮转：error 红色高亮；超过保留期（默认 14 天）的旧日志自动清理。
  · 界面可扫描并切换课程（自动写回 config.json）。
  · 节律随机化：提交前随机停顿 2~8s（humanize），题间 0.6~2s 抖动。
  · 停止条件：单日题量上限、进度阈值；界面「运行过程」新增单元×小节进度热力图。

自然停留模式（用户自选）：
  · 关（默认）：视频 16x 快进、随到随交，速度最快。
  · 开（--natural 或界面开关）：视频/语音按 1x 原速播完 + 提交前随机停留
    [min, max] 秒；页面停留时间 ≈ 媒体真实时长 + 随机停留，更接近真人节奏。

界面怎么用：
  · 左侧操作盘选模式、单元、时长、自然停留开关，点「开始」；运行中可随时点「终止」。
  · 右上「运行过程」实时显示当前题目、进度条与逐项结果；右下「日志」是完整流水。
  · 界面窗口关闭不影响任务，重新双击 exe 会把界面重新打开（同一实例）。

作答模式怎么选：
  · objective（只做客观题）：最快最稳，凡页面上有问答文本框的题一律整页跳过。
  · both（主客观都做）：问答页先查答案库，再用平台 Key 里的参考句兜底；
    全部问答框都有答案才提交，缺答案则不提交并记入 data\\pending.json。

说明：
  · 首次运行需要在弹出的浏览器窗口里登录一次，登录态保存在 profile 目录，以后免登录。
  · 学习用的浏览器窗口不要关闭，作答期间请不要抢鼠标。
  · 答案库文件为 data\\answers.json，可直接文本编辑；
    人工答案请写入 data\\answers-manual.json（格式 [{unit,section,idx,prompt,answer}]），作答时最优先使用。
  · 也可直接改 config.json：naturalMode / naturalMinSec / naturalMaxSec / maxItemsPerDay /
    stopAtPercent / humanize / answerDelayMinSec / answerDelayMaxSec / logKeepDays。
`;

async function menu() {
  const driver = require('./driver');
  const { cfg } = require('./config');
  console.log('\n========== 自动学习助手 v' + require('./config').VERSION + '（字符菜单） ==========');
  for (;;) {
    console.log('\n当前作答模式：' + modeLabel(cfg.answerMode) + (cfg.answerMode === 'objective' ? '（问答页会跳过）' : '（问答页也会作答）'));
    console.log('请选择要执行的操作：');
    console.log('  1) 开始自动刷题（按配置：单元 ' + cfg.units.join(',') + '，' + (cfg.sessionMinutes ? cfg.sessionMinutes + ' 分钟' : '不限时长，刷完为止') + '，提交后停留 ' + cfg.settleSeconds + 's）');
    console.log('  2) 自定义单元 / 时长 / 模式后开始');
    console.log('  3) 查看各单元完成情况');
    console.log('  4) 打开浏览器登录');
    console.log('  5) 清空本地处理记录（下次重新扫描全部条目）');
    console.log('  6) 查看本次日志（最后 25 行）');
    console.log('  7) 采集问答题答案入库（只浏览不提交）');
    console.log('  8) 查看答案库统计');
    console.log('  9) 切换作答模式（只做客观题 / 主客观都做，并保存为默认）');
    console.log('  0) 退出');
    const a = (await ask('输入序号后回车：')) || '0';
    if (a === '0' || a.toLowerCase() === 'q') break;

    if (a === '1') {
      const mode = await askMode(cfg.answerMode);
      console.log('\n运行中在本窗口按 q（或 Esc、Ctrl+C）可随时终止，进度会自动保存。');
      await ask('按回车开始...');
      closeAsk();
      await driver.runBatch({ mode: mode });
      await ask('\n按回车返回菜单...');
    } else if (a === '2') {
      const u = await ask('输入单元，逗号分隔（如 6,7,8）：');
      const m = await ask('本次运行多少分钟（回车=不限，刷完为止）：');
      const s = await ask('提交成功后停留几秒（回车=' + cfg.settleSeconds + '）：');
      const mode = await askMode(cfg.answerMode);
      const units = (u || cfg.units.join(',')).split(/[,，\s]+/).map(Number).filter(n => n > 0);
      const minutes = Math.max(0, Number(m) || 0);
      const settle = s === '' ? null : Number(s);
      console.log('\n将处理单元 ' + units.join(',') + '，' + (minutes ? '上限 ' + minutes + ' 分钟' : '不限时长') + '，作答模式：' + modeLabel(mode));
      console.log('运行中在本窗口按 q（或 Esc、Ctrl+C）可随时终止，进度会自动保存。');
      await ask('按回车开始...');
      closeAsk();
      await driver.runBatch({ units, minutes, settle: settle == null ? undefined : settle, mode: mode });
      await ask('\n按回车返回菜单...');
    } else if (a === '3') {
      await driver.showProgress();
      await ask('\n按回车返回菜单...');
    } else if (a === '4') {
      const edge = require('./edge');
      if (await edge.ensure()) {
        await driver.ensureLogin();
        console.log('浏览器保持打开，登录完成后可直接回车回到菜单');
      }
      await ask('\n按回车返回菜单...');
    } else if (a === '5') {
      const { dataFile } = require('./config');
      try { require('fs').unlinkSync(dataFile('done.json')); } catch (e) { }
      console.log('已清空本地处理记录');
      await ask('\n按回车返回菜单...');
    } else if (a === '6') {
      const fs = require('fs');
      const { logFile } = require('./logger');
      try {
        const lines = fs.readFileSync(logFile, 'utf8').trim().split('\n');
        console.log('\n----- ' + logFile + ' -----');
        console.log(lines.slice(-25).join('\n'));
      } catch (e) { console.log('暂无日志'); }
      await ask('\n按回车返回菜单...');
    } else if (a === '7') {
      const u = await ask('采集哪些单元（回车=' + cfg.units.join(',') + '）：');
      const f = await ask('只采集题名含某词的页（如 Communicate，回车=全部）：');
      const units = (u || cfg.units.join(',')).split(/[,，\s]+/).map(Number).filter(n => n > 0);
      const harvest = require('./harvest');
      const r = await harvest.harvest({ units: units, minutes: 30, filter: f || null });
      console.log('采集完成：' + r.pages + ' 个问答页，答案库共 ' + r.entries + ' 条');
      await ask('\n按回车返回菜单...');
    } else if (a === '8') {
      const bank = require('./bank');
      const st = bank.stats();
      console.log('\n答案库：' + bank.FILE());
      console.log('共 ' + st.total + ' 条（人工 ' + st.manual + ' 条 / 采集 ' + st.auto + ' 条）  更新于 ' + (st.updatedAt || '-'));
      console.log('按单元分布：' + Object.keys(st.byUnit).sort().map(k => 'U' + k + ' ' + st.byUnit[k]).join('  '));
      await ask('\n按回车返回菜单...');
    } else if (a === '9') {
      const m = await askMode(cfg.answerMode);
      saveMode(m);
      console.log('已切换为「' + modeLabel(m) + '」，并写入 config.json，以后默认用它');
      await ask('\n按回车返回菜单...');
    }
  }
  closeAsk();
  return 0;
}

async function startUi() {
  const ui = require('./ui');
  ui.hookEvents();
  return await ui.start({ open: !has('--no-open') });
}

async function main() {
  if (has('--help') || has('-h')) { console.log(HELP); return 0; }

  if (has('--reset-done')) {
    const { dataFile } = require('./config');
    try { require('fs').unlinkSync(dataFile('done.json')); } catch (e) { }
    console.log('已清空本地处理记录');
    return 0;
  }

  const driver = require('./driver');

  if (has('--ui') || has('--gui')) return await startUi();
  if (has('--menu')) return await menu();

  if (has('--progress')) return await driver.showProgress();

  if (has('--bank')) {
    const bank = require('./bank');
    const st = bank.stats();
    console.log('答案库：' + bank.FILE());
    console.log('共 ' + st.total + ' 条（人工 ' + st.manual + ' / 采集 ' + st.auto + '）  更新于 ' + (st.updatedAt || '-'));
    console.log('按单元：' + Object.keys(st.byUnit).sort().map(k => 'U' + k + ' ' + st.byUnit[k]).join('  '));
    const obj = bank.loadObjective();
    const objDone = obj.filter(x => (x.answer && String(x.answer).trim()) || (Array.isArray(x.answers) && x.answers.length)).length;
    if (obj.length) console.log('客观题答案（无 key 题）：' + objDone + ' / ' + obj.length + ' 题已填  ' + bank.OBJ_FILE());
    return 0;
  }

  if (has('--import')) {
    const fs = require('fs');
    const bank = require('./bank');
    const f = val('--import');
    if (!f) { console.log('用法：--import <answers.json|answers.csv>'); return 1; }
    const txt = fs.readFileSync(f, 'utf8');
    let list;
    if (/\.csv$/i.test(f)) {
      const lines = txt.split(/[\r\n]+/).filter(x => x.trim());
      const head = lines.shift().split(',').map(x => x.trim().toLowerCase());
      list = lines.map(line => {
        const cells = line.match(/(?:"([^"]*)"|([^,]*))(,|$)/g) || [];
        const vals = cells.map(c => c.replace(/,$/, '').replace(/^"|"$/g, '').trim());
        const o = {};
        head.forEach((h, i) => { o[h] = vals[i] === undefined ? '' : vals[i]; });
        return o;
      });
    } else {
      list = JSON.parse(txt);
    }
    // v2.1：带 stem 的条目是「客观题答案」（无 key 的选择/判断题），合并进 answers-objective.json
    if (Array.isArray(list) && list.length && list[0] && (list[0].stem !== undefined || list[0].question !== undefined)) {
      const old = bank.loadObjective();
      const idx = new Map(old.map(e => [bank.norm(e.stem) + '|' + e.unit, e]));
      let n = 0;
      for (const e of list) {
        const stem = String(e.stem || e.question || '').trim();
        const ans = e.answer != null ? e.answer : e.ans;
        if (!stem || ans == null || String(ans).trim() === '') continue;
        const k = bank.norm(stem) + '|' + e.unit;
        const cur = idx.get(k);
        if (cur) { cur.answer = ans; n++; }
        else {
          const item = { unit: e.unit == null ? null : Number(e.unit), section: e.section || '', type: e.type || '', stem: stem, options: e.options || [], answer: ans };
          old.push(item); idx.set(k, item); n++;
        }
      }
      bank.saveObjective(old);
      const filled = bank.loadObjective().filter(x => x.answer && String(x.answer).trim()).length;
      console.log('已导入客观题答案 ' + n + ' 条，答案库共 ' + filled + ' 题可用');
      return 0;
    }
    const n = bank.importList(list, 'import');
    console.log('已导入 ' + n + ' 条，答案库共 ' + bank.stats().total + ' 条');
    return 0;
  }

  if (has('--scan')) {
    const scan = require('./scan');
    const u = val('--units') ? String(val('--units')).split(/[,，\s]+/).map(Number).filter(n => n > 0) : null;
    const mins = val('--minutes') ? Number(val('--minutes')) : 30;
    const r = await scan.scan({ units: u, minutes: mins, filter: val('--filter') || null, all: has('--all') });
    console.log('扫描完成：' + r.total + ' 项，明细见 ' + r.file);
    return 0;
  }

  if (has('--todo')) {
    const scan = require('./scan');
    const fs = require('fs');
    const { dataFile } = require('./config');
    let d = null;
    try { d = JSON.parse(fs.readFileSync(dataFile('scan.json'), 'utf8')); } catch (e) { }
    if (!d) { console.log('还没有扫描结果，请先运行 --scan --units 6,7,8'); return 1; }
    const r = scan.buildTodo(d.items || []);
    console.log('待补客观题答案 ' + r.todo + ' 题，清单：' + r.mdFile);
    return 0;
  }

  if (has('--harvest')) {
    const harvest = require('./harvest');
    const u = val('--units') ? String(val('--units')).split(/[,，\s]+/).map(Number).filter(n => n > 0) : null;
    const mins = val('--minutes') ? Number(val('--minutes')) : 20;
    const r = await harvest.harvest({ units: u, minutes: mins, filter: val('--filter') || null, all: has('--all') });
    console.log('采集完成：' + r.pages + ' 个问答页，答案库共 ' + r.entries + ' 条');
    return 0;
  }

  if (has('--login')) {
    const edge = require('./edge');
    if (!(await edge.ensure())) return 1;
    await driver.ensureLogin();
    console.log('登录流程结束');
    if (tty) await ask('\n按回车退出...');
    return 0;
  }

  const units = val('--units') ? String(val('--units')).split(/[,，\s]+/).map(Number).filter(n => n > 0) : null;
  const minutes = val('--minutes') ? Number(val('--minutes')) : null;
  const dwell = val('--dwell') ? Number(val('--dwell')) : null;
  const settle = val('--settle') != null ? Number(val('--settle')) : null;
  const maxItems = val('--max-items') != null ? Math.max(0, Math.round(Number(val('--max-items')) || 0)) : null;
  const stopAtPct = val('--stop-at') != null ? Math.min(100, Math.max(0, Math.round(Number(val('--stop-at')) || 0))) : null;
  const { normMode } = require('./config');
  const modeArg = val('--mode');
  const mode = normMode(modeArg);
  if (modeArg != null && !mode) {
    console.log('无法识别的模式：' + modeArg + '（可用 objective / both）');
    return 1;
  }
  // v1.8 自然停留开关：--natural 开、--no-natural 关、不给则用 config 默认
  const naturalArg = has('--natural') ? true : (has('--no-natural') ? false : null);
  const natMin = val('--natural-min') != null ? Number(val('--natural-min')) : null;
  const natMax = val('--natural-max') != null ? Number(val('--natural-max')) : null;

  const explicit = units || minutes || dwell != null || settle != null || mode || naturalArg != null || natMin != null || natMax != null || maxItems != null || stopAtPct != null;
  if (!explicit && args.length === 0) return await startUi();

  const code = await driver.runBatch({ units, minutes, dwell, settle, mode: mode || null, natural: naturalArg, naturalMin: natMin, naturalMax: natMax, maxItems, stopAtPct });
  if (tty) await ask('\n按回车退出...');
  return code;
}

main().then(code => process.exit(code || 0)).catch(e => {
  try { console.error('运行出错：' + ((e && e.stack) || e)); } catch (e2) { }
  if (tty) {
    try {
      const r = require('readline').createInterface({ input: process.stdin, output: process.stdout });
      r.question('\n按回车退出...', () => { r.close(); process.exit(1); });
    } catch (e2) { process.exit(1); }
  } else process.exit(1);
});
