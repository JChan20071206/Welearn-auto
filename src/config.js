// 运行目录与配置读取。打包后以 exe 所在目录为根；开发时以项目根为根。
const fs = require('fs');
const path = require('path');

function rootDir() {
  try {
    const sea = require('node:sea');
    if (sea && typeof sea.isSea === 'function' && sea.isSea()) return path.dirname(process.execPath);
  } catch (e) { }
  if (process.pkg) return path.dirname(process.execPath);
  return path.resolve(__dirname, '..');
}

const ROOT = rootDir();
const DATA = path.join(ROOT, 'data');
const LOGS = path.join(ROOT, 'logs');
const PROFILE = path.join(ROOT, 'profile');

for (const d of [DATA, LOGS, PROFILE]) { try { fs.mkdirSync(d, { recursive: true }); } catch (e) { } }

const VERSION = '2.3';

const DEFAULTS = {
  // v2.1 分发版不再写死某人的课程/班级：首次运行由界面「扫描课程」选择后写回 config.json
  courseId: '',
  classId: '',
  units: [1, 2, 3, 4, 5, 6, 7, 8],
  settleSeconds: 5,
  dwellSeconds: 40,
  // 无题目页（纯视频/纯文本）的最长停留秒数；页面里有音视频时会改为等媒体播完
  passiveDwellSeconds: 8,
  // v2.2 取消「本次运行时长上限」：0 = 不限（刷完为止）。界面已不提供该选项，仅命令行 --minutes 可临时限时。
  sessionMinutes: 0,
  debugPort: 9222,
  // 未登录时最多等多久（秒）：新用户首次登录要输账号密码，给足时间；超时则明确中止本次刷题
  loginWaitSeconds: 300,
  browserPath: '',
  playbackRate: 16,
  profileDir: '',
  // 程序退出时是否关闭调试浏览器（关闭后窗口和登录态窗口一起退出；保留则下次免登录）
  closeBrowserOnExit: false,
  // 作答模式：objective = 只做客观题（选择/判断/填空），问答页整页跳过
  //           both      = 客观题 + 问答题（问答页按答案库/平台 key 作答）
  answerMode: 'both',
  // 是否看过新手引导（没选课程、也没看过时，界面首次打开会弹三步教程）
  onboarded: false,
  // 自然停留模式（防查作答时间，用户自选）：开启后音视频按原速（1x）播完不快进，
  // 并且提交前在 [naturalMinSec, naturalMaxSec] 区间内随机停留一段时间再 Submit
  naturalMode: false,
  naturalMinSec: 15,
  naturalMaxSec: 240,
  // v1.9 节律随机化：提交前再随机停一小段（即使不开自然停留也生效），模拟真人作答节奏
  humanize: true,
  answerDelayMinSec: 2,
  answerDelayMaxSec: 8,
  // v1.9 停止条件：0 = 不限制
  maxItemsPerDay: 0,      // 单日最多处理题数
  stopAtPercent: 0,       // 平台进度达到该百分比后停止（按所选单元合计）
  // v1.9 日志保留天数（按天滚动，超期自动清理）
  logKeepDays: 14,
  // v2.3 刷完自动补学时：题目刷完后自动把每个单元的平台「学习时长」补到目标分钟数
  //（平台的学习时长 = 单元内各项「用时」之和，满 60 分钟封顶；只打开页面停留，不提交、不改成绩）
  autoStudyTime: true,
  studyTargetMinutes: 60,
  studySliceSeconds: 150
};

function normMode(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase();
  if (!s) return null;
  if (/^(objective|obj|object|客观|客观题|只客观|only)$/.test(s)) return 'objective';
  if (/^(both|all|full|主观|主客观|全部|都做|全做)$/.test(s)) return 'both';
  return null;
}

function load() {
  const p = path.join(ROOT, 'config.json');
  let cfg = {};
  try {
    // 记事本另存可能带 BOM，先去掉再解析，否则整份配置会被忽略
    const raw = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
    cfg = JSON.parse(raw);
  } catch (e) { }
  const out = Object.assign({}, DEFAULTS, cfg);
  out.units = (Array.isArray(out.units) ? out.units : String(out.units).split(',')).map(Number).filter(n => n > 0);
  out.dwellSeconds = Math.max(10, Number(out.dwellSeconds) || 40);
  out.passiveDwellSeconds = Math.max(3, Number(out.passiveDwellSeconds) || 8);
  out.settleSeconds = Math.max(0, Number(out.settleSeconds == null ? 5 : out.settleSeconds));
  out.sessionMinutes = Math.max(0, Number(out.sessionMinutes) || 0);
  out.debugPort = Number(out.debugPort) || 9222;
  out.loginWaitSeconds = Math.max(3, Math.round(Number(out.loginWaitSeconds) || 300));
  out.answerMode = normMode(out.answerMode) || 'both';
  out.onboarded = !!out.onboarded;
  out.closeBrowserOnExit = !!out.closeBrowserOnExit;
  // 自然停留：min 至少 5s；max 不小于 min
  out.naturalMode = !!out.naturalMode;
  out.naturalMinSec = Math.max(5, Number(out.naturalMinSec) || 15);
  out.naturalMaxSec = Math.max(out.naturalMinSec, Number(out.naturalMaxSec) || 240);
  // v1.9 节律与停止条件
  out.humanize = out.humanize !== false;   // 默认开
  out.answerDelayMinSec = Math.max(0, Number(out.answerDelayMinSec) || 0);
  out.answerDelayMaxSec = Math.max(out.answerDelayMinSec, Number(out.answerDelayMaxSec) || 0);
  if (out.answerDelayMaxSec === 0) { out.answerDelayMinSec = 2; out.answerDelayMaxSec = 8; }
  out.maxItemsPerDay = Math.max(0, Math.round(Number(out.maxItemsPerDay) || 0));
  out.stopAtPercent = Math.min(100, Math.max(0, Math.round(Number(out.stopAtPercent) || 0)));
  out.logKeepDays = Math.max(1, Math.round(Number(out.logKeepDays) || 14));
  // v2.3 补学时
  out.autoStudyTime = out.autoStudyTime !== false;
  out.studyTargetMinutes = Math.min(600, Math.max(1, Math.round(Number(out.studyTargetMinutes) || 60)));
  out.studySliceSeconds = Math.min(1800, Math.max(30, Math.round(Number(out.studySliceSeconds) || 150)));
  return out;
}

const cfg = load();

// v2.1 分发版首次运行：把内置的默认答案库释放到 data/，并生成一份不含课程号的 config.json。
// 开发机上 data/ 与 config.json 都已存在，这段不会改动任何东西。
(function bootstrapDist() {
  try {
    // 构建时把默认答案库内联成 build/seed-data.js；开发环境没有这个文件就跳过
    let SEED = null;
    try { SEED = require('../build/seed-data'); } catch (e) { SEED = null; }
    const seedDir = path.join(__dirname, '..', 'seed');
    for (const name of ['answers.json', 'answers-manual.json', 'answers-objective.json']) {
      const dst = path.join(DATA, name);
      if (fs.existsSync(dst)) continue;
      if (SEED && SEED[name]) {
        fs.writeFileSync(dst, JSON.stringify(SEED[name], null, 1));
        continue;
      }
      const src = path.join(seedDir, name);
      if (fs.existsSync(src)) fs.copyFileSync(src, dst);
    }
    const cfgFile = path.join(ROOT, 'config.json');
    if (!fs.existsSync(cfgFile)) {
      fs.writeFileSync(cfgFile, JSON.stringify({
        courseId: '', classId: '', units: [1, 2, 3, 4, 5, 6, 7, 8],
        answerMode: 'both', settleSeconds: 5, dwellSeconds: 40, sessionMinutes: 0
      }, null, 2));
    }
  } catch (e) { }
})();

// v1.9 失败截图目录：logs/screenshots
const SHOTS = path.join(LOGS, 'screenshots');

// v1.9 把 courseId/classId 等运行期改动写回 config.json（换课程后下次启动仍生效）
function saveConfig(patch) {
  const p = path.join(ROOT, 'config.json');
  let o = {};
  try { o = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { o = {}; }
  Object.assign(o, patch || {});
  fs.writeFileSync(p, JSON.stringify(o, null, 2));
  Object.assign(cfg, patch || {});
}

// 本地时间字符串（YYYY-MM-DD HH:mm:ss）。旧代码用 toISOString，存进 done.json 的是 UTC，
// 中国区看起来总是差 8 小时，排查时容易误判记录时间。
function nowStr() {
  const d = new Date();
  const p = n => (n < 10 ? '0' : '') + n;
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
    p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

module.exports = {
  ROOT, DATA, LOGS, PROFILE, SHOTS, cfg, normMode, saveConfig, VERSION, nowStr,
  catalogUrl: () => `https://welearn.sflep.com/student/course_info.aspx${cfg.courseId ? '?cid=' + cfg.courseId : ''}`,
  studyUrl: sco => `https://welearn.sflep.com/student/StudyCourse.aspx?cid=${cfg.courseId}&classid=${cfg.classId}&sco=${sco}`,
  loginUrl: () => `https://welearn.sflep.com/student/course_info.aspx${cfg.courseId ? '?cid=' + cfg.courseId : ''}`,
  profilePath: () => cfg.profileDir || PROFILE,
  dataFile: name => path.join(DATA, name)
};
