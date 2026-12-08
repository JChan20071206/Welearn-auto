// 生成应用图标：内页那个「黑底圆角 + 白对勾」的标志
// 产出 assets/icon.svg（favicon 用）与 assets/icon.ico（exe / 任务栏用）
// 用法：node tools/make-icon.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const TMP = path.join(ROOT, 'build', '_icon');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const SIZES = [256, 128, 64, 48, 32, 16];

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#2b2e32"/>
      <stop offset="1" stop-color="#141618"/>
    </linearGradient>
  </defs>
  <rect width="24" height="24" rx="6.2" fill="url(#g)"/>
  <path d="M6.1 12.5l4 4 7.8-8.6" fill="none" stroke="#ffffff" stroke-width="2.6"
        stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

function html(size) {
  return `<!doctype html><meta charset="utf-8">
<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}
svg{display:block;width:${size}px;height:${size}px}</style>${SVG}`;
}

function render(size) {
  const htmlFile = path.join(TMP, 'i' + size + '.html');
  const pngFile = path.join(TMP, 'i' + size + '.png');
  fs.writeFileSync(htmlFile, html(size));
  execFileSync(EDGE, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--default-background-color=00000000',
    '--force-device-scale-factor=1',
    '--user-data-dir=' + path.join(TMP, 'prof' + size),
    '--window-size=' + size + ',' + size,
    '--screenshot=' + pngFile,
    'file:///' + htmlFile.replace(/\\/g, '/')
  ], { stdio: 'ignore' });
  return fs.readFileSync(pngFile);
}

// PNG ICO：ICONDIR + ICONDIRENTRY(每项16字节) + PNG 数据
function buildIco(entries) {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(entries.length, 4);
  let offset = 6 + entries.length * 16;
  const dirs = [];
  for (const e of entries) {
    const b = Buffer.alloc(16);
    b.writeUInt8(e.size >= 256 ? 0 : e.size, 0);
    b.writeUInt8(e.size >= 256 ? 0 : e.size, 1);
    b.writeUInt8(0, 2); b.writeUInt8(0, 3);
    b.writeUInt16LE(1, 4); b.writeUInt16LE(32, 6);
    b.writeUInt32LE(e.png.length, 8);
    b.writeUInt32LE(offset, 12);
    offset += e.png.length;
    dirs.push(b);
  }
  return Buffer.concat([head, ...dirs, ...entries.map(e => e.png)]);
}

fs.mkdirSync(TMP, { recursive: true });
const entries = [];
for (const size of SIZES) {
  const png = render(size);
  entries.push({ size, png });
  console.log('渲染 ' + size + 'px → ' + png.length + ' bytes');
}
fs.writeFileSync(path.join(ROOT, 'assets', 'icon.svg'), SVG + '\n');
fs.writeFileSync(path.join(ROOT, 'assets', 'icon.ico'), buildIco(entries));
console.log('已写入 assets/icon.svg、assets/icon.ico（' + Math.round(fs.statSync(path.join(ROOT, 'assets', 'icon.ico')).size / 1024) + 'KB）');
