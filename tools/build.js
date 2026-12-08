// v2.1 打包脚本：Node 22 自带 SEA（Single Executable Application）→ 单文件 exe
//
// 为什么不用 pkg：@yao-pkg/pkg 在本地找不到预编译基础二进制时会尝试从源码编译 Node，
// 本机没装 NASM 直接失败（日志里 "Could not find NASM"），离线不可控。
// SEA 直接用本机 node.exe 注入脚本，不联网、不依赖基础二进制缓存。
//
// 流程：
//   1) data/ 答案库 → build/seed-data.js（内置默认答案，首次运行释放）
//   2) esbuild 把 src/*.js 打成单文件 build/app.cjs（SEA 只支持单脚本）
//   3) node --experimental-sea-config 生成 blob
//   4) 复制 node.exe → dist/AutoLearn.exe / AutoLearn-cli.exe
//   5) rcedit 写图标 → postject 注入 blob → 改 PE subsystem（GUI 2 / CLI 3）
//
// 用法：node tools/build.js [--no-icon]
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const BUILD = path.join(ROOT, 'build');
const DIST = path.join(ROOT, 'release');
const NODE = process.execPath;
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

function log(s) { console.log('[build] ' + s); }

function readJson(p, def) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return def; }
}

// 1) 内置默认答案库（首次运行由 src/config.js 释放到 exe 同级 data/）
function prepSeed() {
  const files = ['answers.json', 'answers-manual.json', 'answers-objective.json'];
  const seed = {};
  for (const f of files) {
    const p = path.join(ROOT, 'data', f);
    seed[f] = fs.existsSync(p) ? readJson(p, []) : [];
    // 客观题答案库只把「已填答案」的条目带进分发版，空模板不打包
    if (f === 'answers-objective.json' && Array.isArray(seed[f])) {
      seed[f] = seed[f].filter(e => e && ((e.answer && String(e.answer).trim()) || Array.isArray(e.answers)));
    }
    const n = Array.isArray(seed[f]) ? seed[f].length : (seed[f].entries || []).length;
    log('seed ' + f + '：' + n + ' 条');
  }
  fs.mkdirSync(BUILD, { recursive: true });
  // 窗口图标：`--app` 窗口的标题栏/任务栏图标取站点的 favicon，
  // 所以把 icon.ico 也内联进去，由本地服务以 /favicon.ico 提供（分发版没有 assets 目录）
  try {
    const ico = path.join(ROOT, 'assets', 'icon.ico');
    if (fs.existsSync(ico)) { seed.__icon = fs.readFileSync(ico).toString('base64'); log('seed icon.ico：' + Math.round(fs.statSync(ico).size / 1024) + 'KB'); }
    const svg = path.join(ROOT, 'assets', 'icon.svg');
    if (fs.existsSync(svg)) seed.__iconSvg = fs.readFileSync(svg, 'utf8');
  } catch (e) { log('seed icon 失败：' + e.message); }
  fs.writeFileSync(path.join(BUILD, 'seed-data.js'),
    '// 构建产物：内置默认答案库（构建时从 data/ 复制，勿手工编辑）\nmodule.exports = ' + JSON.stringify(seed) + ';\n');
}

// 2) esbuild 打成单文件
function bundle() {
  const esbuild = path.join(ROOT, 'node_modules', 'esbuild', 'bin', 'esbuild');
  log('打包 JS（esbuild）…');
  execFileSync(NODE, [esbuild, path.join(ROOT, 'src', 'main.js'),
    '--bundle', '--platform=node', '--target=node22', '--format=cjs',
    '--outfile=' + path.join(BUILD, 'app.cjs')], { stdio: 'inherit', cwd: ROOT });
}

// 3) 生成 SEA blob
function seaBlob() {
  const cfg = {
    main: path.join(BUILD, 'app.cjs'),
    output: path.join(BUILD, 'sea.blob'),
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: false
  };
  const cfgFile = path.join(BUILD, 'sea-config.json');
  fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2));
  log('生成 SEA blob…');
  execFileSync(NODE, ['--experimental-sea-config', cfgFile], { stdio: 'inherit', cwd: ROOT });
}

// 4) PE subsystem：2=GUI（双击无黑窗） 3=CLI
function setSubsystem(exe, sub) {
  const buf = fs.readFileSync(exe);
  const peOff = buf.readUInt32LE(0x3c);
  const subOff = peOff + 24 + 68;
  const cur = buf.readUInt16LE(subOff);
  if (cur !== sub) { buf.writeUInt16LE(sub, subOff); fs.writeFileSync(exe, buf); }
  log(path.basename(exe) + ' subsystem ' + cur + ' -> ' + sub);
}

async function icon(exe) {
  const ico = path.join(ROOT, 'assets', 'icon.ico');
  if (!fs.existsSync(ico)) return;
  try {
    await require('rcedit')(exe, { icon: ico });
    log('图标已写入 ' + path.basename(exe));
  } catch (e) {
    log('跳过图标：' + ((e && e.message) || e));
  }
}

function inject(exe, blob) {
  const postject = path.join(ROOT, 'node_modules', 'postject', 'dist', 'cli.js');
  log('注入 blob → ' + path.basename(exe));
  execFileSync(NODE, [postject, exe, 'NODE_SEA_BLOB', blob,
    '--sentinel-fuse', FUSE, '--overwrite'], { stdio: 'inherit', cwd: ROOT });
}

(async () => {
  // 只清理本脚本自己的产物，不整目录删除（避免误删运行期生成的 data/profile）
  fs.mkdirSync(DIST, { recursive: true });
  for (const n of ['AutoLearn.exe', 'AutoLearn-cli.exe']) {
    const f = path.join(DIST, n);
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  prepSeed();
  bundle();
  seaBlob();

  const blob = path.join(BUILD, 'sea.blob');
  if (!fs.existsSync(blob)) throw new Error('SEA blob 未生成');

  const gui = path.join(DIST, 'AutoLearn.exe');
  const cli = path.join(DIST, 'AutoLearn-cli.exe');
  for (const exe of [gui, cli]) {
    fs.copyFileSync(NODE, exe);
    if (!process.argv.includes('--no-icon')) await icon(exe);
    inject(exe, blob);
    setSubsystem(exe, exe === gui ? 2 : 3);
  }
  fs.rmSync(blob, { force: true });

  const mb = f => Math.round(fs.statSync(f).size / 1024 / 1024) + 'MB';
  log('完成：');
  log('  release/AutoLearn.exe      ' + mb(gui) + '   ← 发给别人就发这一个文件');
  log('  release/AutoLearn-cli.exe  ' + mb(cli) + '   ← 命令行/排错用');
  log('首次运行会在 exe 同级生成 data/ logs/ profile/ config.json');
})().catch(e => {
  console.error('[build] 失败：' + ((e && e.stack) || e));
  process.exit(1);
});
