// 界面 HTML（内嵌进 exe，无需外部文件）
module.exports = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>AutoLearn</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20viewBox%3D'0%200%2024%2024'%3E%3Crect%20width%3D'24'%20height%3D'24'%20rx%3D'6.2'%20fill%3D'%232b2e32'%2F%3E%3Cpath%20d%3D'M6.1%2012.5l4%204%207.8-8.6'%20fill%3D'none'%20stroke%3D'white'%20stroke-width%3D'2.6'%20stroke-linecap%3D'round'%20stroke-linejoin%3D'round'%2F%3E%3C%2Fsvg%3E">
<meta name="theme-color" content="#17191b">
<style>
:root{
  --bg:#f1f1ef; --panel:#fcfcfb; --panel2:#f8f8f6;
  --line:#e8e7e4; --line-soft:#f0efec;
  --ink:#17191b; --text:#1d2023; --sub:#4e5358; --muted:#80858a; --faint:#aeb2b6;
  --ok:#1a6b45; --ok-bg:#edf5f0; --ok-line:#d7e7dd;
  --warn:#96660f; --warn-bg:#faf3e4; --warn-line:#ecdfc4;
  --bad:#b03024; --bad-bg:#fbf1ef; --bad-line:#efd7d3;
  --tint:#f6f6f4;
  --r:10px; --r-sm:8px; --r-lg:14px;
  --sh-sm:0 1px 2px rgba(20,22,24,.05);
  --sh-md:0 2px 8px rgba(20,22,24,.05),0 1px 2px rgba(20,22,24,.04);
  --sh-lg:0 16px 48px rgba(20,22,24,.16),0 4px 12px rgba(20,22,24,.08);
  --ff:"Segoe UI Variable Display","Segoe UI",system-ui,-apple-system,"PingFang SC","Microsoft YaHei","Helvetica Neue",sans-serif;
  --mono:"Cascadia Code","Cascadia Mono",Consolas,"SFMono-Regular","Courier New",monospace;
}
*{box-sizing:border-box}
html,body{margin:0;height:100%}
body{
  background:var(--bg);color:var(--text);overflow:hidden;
  font:13px/1.6 var(--ff);
  -webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;
}
button,input{font:inherit;color:inherit}
button{cursor:pointer}
/* hidden 属性要能压住 display:flex / inline-flex（登录按钮、课程区靠它切换） */
[hidden]{display:none !important}
::selection{background:#dcdedd}
:focus-visible{outline:2px solid #c5c8cb;outline-offset:2px;border-radius:4px}
::-webkit-scrollbar{width:10px;height:10px}
::-webkit-scrollbar-track{background:transparent}
::-webkit-scrollbar-thumb{background:#d3d4d1;border-radius:999px;border:3px solid transparent;background-clip:content-box}
::-webkit-scrollbar-thumb:hover{background:#c2c3c0;border:3px solid transparent;background-clip:content-box}

.app{display:grid;grid-template-columns:308px 1fr;grid-template-rows:58px 1fr;height:100%}

/* ---------- 顶栏 ---------- */
header{
  grid-column:1/3;display:flex;align-items:center;gap:10px;padding:0 20px;
  background:rgba(252,252,251,.9);backdrop-filter:blur(8px);
  border-bottom:1px solid var(--line);
}
.logo{width:28px;height:28px;border-radius:8px;background:linear-gradient(135deg,#2b2e32,#141618);
  display:grid;place-items:center;flex:0 0 auto;box-shadow:inset 0 1px 0 rgba(255,255,255,.14),var(--sh-sm)}
.logo svg{display:block}
.brand{font-weight:650;font-size:15px;letter-spacing:.015em}
.vtag{font-size:11px;color:var(--muted);border:1px solid var(--line);border-radius:999px;
  padding:1px 8px;margin-left:3px;font-variant-numeric:tabular-nums;background:var(--tint)}
.hright{margin-left:auto;display:flex;align-items:center;gap:9px}
.clock{font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums;min-width:38px;text-align:right}

/* ---------- 左栏 ---------- */
aside{background:var(--panel);border-right:1px solid var(--line);overflow:auto;padding:20px 18px 22px}
.sect{margin-bottom:24px}
.sect-hd{display:flex;align-items:baseline;justify-content:space-between;margin-bottom:10px}
.sect-hd h3{margin:0;font-size:10.5px;font-weight:650;letter-spacing:.14em;color:var(--muted);text-transform:uppercase}
.sect-hd .note{font-size:11px;color:var(--faint)}
.hint{margin-top:8px;font-size:11.5px;color:var(--muted);line-height:1.55}
.hint b{color:var(--sub);font-weight:550}

/* 新手引导：首次进入弹出，也可从顶栏「新手引导」再看一次 */
.obdlg{width:392px}
.obsteps{list-style:none;margin:16px 0 2px;padding:0;display:grid;gap:12px}
.obsteps li{display:flex;gap:11px;align-items:flex-start;font-size:12.5px;color:var(--sub);line-height:1.5}
.obsteps .n{flex:none;width:19px;height:19px;border-radius:50%;background:var(--ink);color:#fff;
  font-size:11px;display:grid;place-items:center;font-weight:600;margin-top:1px}
.obsteps b{display:block;color:var(--text);font-weight:600;margin-bottom:1px}
.obdlg .dacts{margin-top:20px}

/* 模式：卡片式单选，选中态非常明确 */
.modes{display:grid;gap:7px}
.mode{display:flex;gap:10px;align-items:flex-start;width:100%;text-align:left;
  border:1px solid var(--line);background:var(--panel);border-radius:var(--r);padding:11px 12px;
  transition:border-color .15s,background .15s,box-shadow .15s}
.mode:hover{border-color:#d2d4d6;box-shadow:var(--sh-sm)}
.mode .radio{width:15px;height:15px;border-radius:50%;border:1.5px solid #c7cacd;flex:0 0 auto;margin-top:2px;
  display:grid;place-items:center;background:#fff;transition:border-color .15s,background .15s}
.mode .radio i{width:7px;height:7px;border-radius:50%;background:transparent;transition:background .15s}
.mode .mt{font-size:12.5px;font-weight:550;color:var(--text);display:flex;align-items:center;gap:6px}
.mode .md{font-size:11.5px;color:var(--muted);margin-top:3px;line-height:1.5}
.mode[aria-pressed=true]{border-color:var(--ink);background:#fafaf8;box-shadow:inset 0 0 0 1px var(--ink);position:relative}
.mode[aria-pressed=true]::before{content:"";position:absolute;left:-1px;top:-1px;bottom:-1px;width:3px;
  background:var(--ink);border-radius:10px 0 0 10px}
.mode[aria-pressed=true] .radio{border-color:var(--ink);background:var(--ink)}
.mode[aria-pressed=true] .radio i{background:#fff}
.mode[aria-pressed=true] .mt{font-weight:650}
.tag-sel{font-size:10px;letter-spacing:.04em;color:#fff;background:var(--ink);border-radius:4px;
  padding:1px 5px;line-height:14px;font-weight:500}
.mode:disabled{cursor:default;opacity:.75}

/* 单元 */
.chips{display:grid;grid-template-columns:repeat(8,1fr);gap:5px}
.chip{height:32px;border:1px solid var(--line);background:var(--panel);border-radius:var(--r-sm);padding:0;
  font-size:12.5px;color:var(--sub);font-variant-numeric:tabular-nums;transition:border-color .15s,background .15s,color .15s}
.chip:hover{border-color:#c8cbce;background:var(--tint)}
.chip[aria-pressed=true]{background:var(--ink);border-color:var(--ink);color:#fff;font-weight:600;box-shadow:var(--sh-sm)}
.chip:disabled{cursor:default}
.minirow{display:flex;gap:2px;margin-top:6px;margin-left:-8px}
.linkish{border:0;background:transparent;padding:3px 8px;border-radius:6px;font-size:11.5px;
  color:var(--muted);text-decoration:none;transition:background .15s,color .15s}
.linkish:hover{background:var(--tint);color:var(--text)}
.linkish:disabled{color:var(--faint);background:transparent;cursor:default}

/* 参数 */
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:9px}
.natbox{margin-top:12px;border:1px solid var(--line-soft);border-radius:var(--r);padding:11px 12px;
  background:#fafaf8;transition:border-color .15s,background .15s}
.natbox:has(#natural:checked){border-color:#dfe6e1;background:var(--ok-bg)}
.natlbl{font-size:12.5px;color:var(--text);font-weight:550}
#naturalCfg{margin-top:9px}
.field label{display:block;font-size:11px;color:var(--muted);margin-bottom:5px}
.inp{position:relative}
.inp input{width:100%;height:34px;border:1px solid var(--line);border-radius:var(--r-sm);background:var(--panel);
  padding:0 36px 0 10px;outline:none;font-size:12.5px;font-variant-numeric:tabular-nums;
  transition:border-color .15s,box-shadow .15s}
.inp input:hover{border-color:#d2d4d6}
.inp input:focus{border-color:var(--ink);box-shadow:0 0 0 3px rgba(23,25,27,.08)}
.inp input:disabled{background:#fafaf8;color:var(--faint)}
.inp .unit{position:absolute;right:10px;top:50%;transform:translateY(-50%);font-size:11px;color:var(--faint);pointer-events:none}

/* 主操作 */
.acts{display:grid;grid-template-columns:1fr auto;gap:9px;margin-top:4px}
/* v2.3 开始按钮下方：补学说明 */
.actnote{margin:9px 0 0;padding:9px 11px;border-radius:9px;background:#f6f7f8;border:1px solid #eceef0;
  font-size:11.5px;line-height:1.6;color:#6b7076}
.actnote b{color:#3d4247;font-weight:600}
.actnote .sw{display:flex;align-items:center;gap:6px;margin-bottom:4px;color:#3d4247;font-size:12px;font-weight:550;cursor:pointer}
.actnote .sw input{width:14px;height:14px;accent-color:#2b2e32;margin:0;cursor:pointer}
.btn{height:38px;border-radius:9px;border:1px solid transparent;font-size:13px;font-weight:550;
  display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:0 15px;
  transition:background .15s,color .15s,border-color .15s,box-shadow .15s}
.btn-primary{background:var(--ink);color:#fff;box-shadow:var(--sh-sm)}
.btn-block{width:100%;height:34px;font-size:12.5px}
.btn-primary:hover{background:#24272b;box-shadow:var(--sh-md)}
.btn-primary:active{transform:translateY(1px)}
.btn-primary:disabled{background:#e8e9ea;color:#a9adb1;box-shadow:none;cursor:default}
.btn-ghost{background:var(--panel);border-color:var(--line);color:var(--sub)}
.btn-ghost:hover{background:var(--tint);color:var(--text)}
.btn-danger{background:var(--panel);border-color:var(--bad-line);color:var(--bad)}
.btn-danger:hover{background:var(--bad-bg)}
.btn-danger:disabled{border-color:var(--line);color:var(--faint);cursor:default;background:var(--panel)}
.btn kbd{font:inherit;font-size:10.5px;color:inherit;opacity:.55;border:1px solid currentColor;border-radius:3px;
  padding:0 4px;line-height:14px}

/* ---------- 右主区 ---------- */
main{display:grid;grid-template-rows:minmax(0,1fr) 34%;min-height:0;background:var(--panel)}
.panel{display:flex;flex-direction:column;min-height:0}
.panel+.panel{border-top:1px solid var(--line);background:var(--panel2)}
.ph{display:flex;align-items:center;gap:8px;height:44px;padding:0 22px;border-bottom:1px solid var(--line);flex:0 0 auto}
.ph h2{margin:0;font-size:10.5px;font-weight:650;letter-spacing:.14em;color:var(--muted);text-transform:uppercase}
.ph .r{margin-left:auto;display:flex;align-items:center;gap:10px;color:var(--muted);font-size:11.5px}
.pb{flex:1;overflow:auto;min-height:0;padding:18px 22px 22px}
.panel+.panel .pb{padding:0}

/* 概览 */
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:16px}
.card{border:1px solid var(--line);border-radius:var(--r-lg);padding:13px 16px;background:var(--panel);box-shadow:var(--sh-sm)}
.card .cl{font-size:11px;color:var(--muted);display:flex;align-items:center;gap:5px}
.card .cv{font-size:25px;font-weight:650;font-variant-numeric:tabular-nums;letter-spacing:-.02em;margin-top:3px;line-height:1.1}
.card .cv small{font-size:12.5px;font-weight:450;color:var(--faint);margin-left:2px}
.card.ok .cv{color:var(--ok)}
.card.warn .cv{color:var(--warn)}

.progcard{border:1px solid var(--line-soft);border-radius:var(--r-lg);background:var(--panel);
  padding:14px 16px;margin-bottom:16px;box-shadow:var(--sh-sm)}
.prog{display:flex;align-items:center;gap:12px;margin:0 0 10px}
.track{flex:1;height:6px;border-radius:999px;background:#e9e8e5;overflow:hidden}
.track i{display:block;height:100%;width:0;background:linear-gradient(90deg,#2e3237,var(--ink));border-radius:999px;transition:width .35s ease}
.prog .pct{font-size:12px;color:var(--sub);font-variant-numeric:tabular-nums;min-width:38px;text-align:right}

.now{display:flex;align-items:center;gap:9px;margin:0;min-height:20px}
.now .badge{font-size:10.5px;letter-spacing:.04em;color:var(--muted);border:1px solid var(--line);
  border-radius:4px;padding:1px 7px;flex:0 0 auto;background:var(--tint)}
.now .name{font-size:13.5px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.ugrid{display:grid;grid-template-columns:repeat(8,1fr);gap:7px;margin-bottom:16px}
.ucell{border:1px solid var(--line);border-radius:9px;padding:8px 10px 9px;min-width:0;background:var(--panel)}
.ucell .u{font-size:10.5px;color:var(--muted);letter-spacing:.04em}
.ucell .v{font-size:12px;color:var(--sub);font-variant-numeric:tabular-nums;margin:2px 0 5px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ucell .ubar{display:flex;height:3px;border-radius:2px;background:#e9e8e5;overflow:hidden}
.ucell .ubar i{display:block;height:100%;width:0;background:var(--ok);transition:width .3s ease}
.ucell .ubar b{display:block;height:100%;width:0;background:#7a90a6}
.ucell .ulk{font-size:9.5px;color:#5f7893;margin:-3px 0 4px;letter-spacing:.02em;white-space:nowrap}
.ucell.done{border-color:var(--ok-line);background:var(--ok-bg)}
.ucell.done .ubar i{background:var(--ok)}
.ucell.done .v{color:var(--ok)}
.uhint{grid-column:1/-1;color:var(--faint);font-size:11.5px;padding:2px 0}

/* 表格 */
table{width:100%;border-collapse:separate;border-spacing:0;font-size:12.5px}
thead th{position:sticky;top:0;z-index:1;background:var(--panel);text-align:left;font-weight:550;
  font-size:10.5px;letter-spacing:.08em;color:var(--faint);text-transform:uppercase;
  padding:8px 10px;border-bottom:1px solid var(--line);white-space:nowrap}
tbody td{padding:8px 10px;border-bottom:1px solid var(--line-soft);color:var(--sub);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:0}
tbody tr:hover td{background:#fafaf8}
td.num{font-variant-numeric:tabular-nums;color:var(--muted);text-align:right}
td.idx{color:var(--faint);font-variant-numeric:tabular-nums;text-align:right}
.badge2{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;padding:1px 8px;border-radius:999px;
  border:1px solid var(--line);color:var(--sub);background:var(--tint);white-space:nowrap}
.badge2 i{width:5px;height:5px;border-radius:50%;background:#babdc1}
.badge2.ok{border-color:var(--ok-line);background:var(--ok-bg);color:#1c5c3c}
.badge2.ok i{background:var(--ok)}
.badge2.warn{border-color:var(--warn-line);background:var(--warn-bg);color:var(--warn)}
.badge2.warn i{background:#b8821f}
.badge2.bad{border-color:var(--bad-line);background:var(--bad-bg);color:var(--bad)}
.badge2.bad i{background:var(--bad)}
.empty{padding:36px 0;text-align:center;color:var(--faint);font-size:12.5px;line-height:1.7}
.empty b{display:block;color:var(--muted);font-weight:550;margin-bottom:2px}

/* 日志 */
.logwrap{flex:1;overflow:auto;min-height:0;padding:12px 22px 18px;
  font:11.5px/1.8 var(--mono);color:#575c61}
.logwrap .ln{white-space:pre-wrap;word-break:break-word;display:flex;gap:9px}
.logwrap .t{color:#b4b7bb;flex:0 0 auto}
.logwrap .m{flex:1;min-width:0}
.logwrap .ln.bad .m{color:var(--bad)}
.logwrap .ln.warn .m{color:var(--warn)}
.logwrap .ln.good .m{color:var(--ok)}

/* 课程 */
.courses{display:grid;gap:6px;margin-top:9px}
.crow{display:flex;align-items:center;gap:9px;border:1px solid var(--line);border-radius:var(--r-sm);
  padding:8px 10px;background:var(--panel);cursor:pointer;text-align:left;width:100%;transition:border-color .15s,background .15s}
.crow:hover{border-color:#d2d4d6;background:var(--tint)}
.crow.on{border-color:var(--ink);box-shadow:inset 0 0 0 1px var(--ink);background:#fafaf8}
.crow .dot2{width:7px;height:7px;border-radius:50%;border:1.5px solid #c7cacd;flex:0 0 auto}
.crow.on .dot2{background:var(--ink);border-color:var(--ink)}
.crow .cn{flex:1;min-width:0;font-size:12px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.crow .ci{font-size:10.5px;color:var(--faint);font-variant-numeric:tabular-nums}

/* 进度热力图 */
.heat{border:1px solid var(--line-soft);border-radius:var(--r-lg);padding:13px 16px;margin-bottom:16px;background:#fafaf8}
.heat h4{margin:0 0 10px;font-size:10.5px;font-weight:650;letter-spacing:.14em;color:var(--muted);
  text-transform:uppercase;display:flex;align-items:center;gap:10px}
.hrow{display:flex;align-items:flex-start;gap:8px;margin-bottom:7px}
.hrow .hl{width:30px;flex:0 0 auto;font-size:10.5px;color:var(--muted);font-variant-numeric:tabular-nums;padding-top:1px}
.hcells{display:flex;flex-wrap:wrap;gap:4px}
.hcell{width:14px;height:14px;border-radius:4px;background:#ebecea;border:0;padding:0;cursor:default}
.hcell.done{background:#4c8c66}
.hcell.passive{background:#8fb9a3}
.hcell.locked{background:#7a90a6}
.hcell.manual,.hcell.writing,.hcell.need_answer,.hcell.subjective_skip{background:#dfc27f}
.hcell.incomplete,.hcell.map_fail,.hcell.no_submit,.hcell.error,.hcell.load_fail,.hcell.launch_fail,.hcell.login_lost,.hcell.no_body,.hcell.unknown_structure{background:#cf6e62}
.hlegend{margin-top:9px;font-size:10.5px;color:var(--faint);display:flex;gap:14px;flex-wrap:wrap}
.hloading{font-size:11.5px;color:var(--faint)}
.hlegend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:4px;vertical-align:-1px}
.tool{display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--muted)}
.switch{display:inline-flex;align-items:center;gap:6px;cursor:pointer;user-select:none}
.switch input{appearance:none;width:28px;height:16px;border-radius:999px;background:#dcdee0;position:relative;
  outline:none;cursor:pointer;transition:background .15s}
.switch input:checked{background:var(--ink)}
.switch input::after{content:"";position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;
  background:#fff;transition:transform .15s;box-shadow:0 1px 2px rgba(0,0,0,.15)}
.switch input:checked::after{transform:translateX(12px)}

/* 提示条 */
.toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,14px);background:#212428;color:#fff;
  font-size:12.5px;padding:9px 16px;border-radius:999px;opacity:0;pointer-events:none;transition:.22s ease;
  max-width:70%;box-shadow:var(--sh-lg);backdrop-filter:blur(6px)}
.toast.on{opacity:1;transform:translate(-50%,0)}
.toast.bad{background:var(--bad)}

/* 确认框 */
.mask{position:fixed;inset:0;background:rgba(22,24,26,.32);backdrop-filter:blur(2px);display:none;place-items:center;z-index:9}
.mask.on{display:grid}
.dlg{width:348px;background:var(--panel);border-radius:var(--r-lg);padding:20px 20px 16px;box-shadow:var(--sh-lg)}
.dlg h4{margin:0 0 7px;font-size:14.5px;font-weight:650;letter-spacing:.01em}
.dlg p{margin:0;color:var(--sub);font-size:12.5px;line-height:1.65}
.dlg .dacts{display:flex;justify-content:flex-end;gap:9px;margin-top:18px}
.dlg .btn{height:33px;font-size:12.5px}

@media(max-width:960px){
  .app{grid-template-columns:1fr;grid-template-rows:58px auto 1fr}
  aside{border-right:0;border-bottom:1px solid var(--line);max-height:44vh}
  main{min-height:420px}
  .ugrid{grid-template-columns:repeat(4,1fr)}
}
</style>
</head>
<body>
<div class="app">
  <header>
    <div class="logo">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4.5 12.8l4.6 4.5L19.5 6.9" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    </div>
    <div class="brand">AutoLearn</div>
    <div class="vtag" id="ver">v2.4</div>
    <div class="hright">
      <button class="linkish" id="btnHelp">新手引导</button>
      <div class="clock" id="clock"></div>
    </div>
  </header>

  <aside>
    <div class="sect">
      <div class="sect-hd"><h3>账号</h3><span class="note" id="accountNote">未登录</span></div>
      <button class="btn btn-primary btn-block" id="btnLogin">登录学习平台</button>
      <div class="hint" id="loginHint" hidden>已打开登录页，登录成功后课程会自动列出来</div>
      <div id="coursesBox" hidden>
        <div class="courses" id="courseList"></div>
        <div class="minirow">
          <button class="linkish" id="btnReload">刷新课程</button>
          <button class="linkish" id="btnLogout">退出登录</button>
        </div>
      </div>
    </div>

    <div class="sect">
      <div class="sect-hd"><h3>作答范围</h3></div>
      <div class="modes" id="modes">
        <button class="mode" data-mode="both" aria-pressed="true">
          <span class="radio"><i></i></span>
          <span>
            <span class="mt">主客观都做<span class="tag-sel" hidden>已选</span></span>
            <span class="md">问答也作答</span>
          </span>
        </button>
        <button class="mode" data-mode="objective" aria-pressed="false">
          <span class="radio"><i></i></span>
          <span>
            <span class="mt">只做客观题<span class="tag-sel" hidden>已选</span></span>
            <span class="md">跳过问答页</span>
          </span>
        </button>
      </div>
    </div>

    <div class="sect">
      <div class="sect-hd"><h3>单元</h3><span class="note" id="unitCount">已选 0 个</span></div>
      <div class="chips" id="unitChips"></div>
      <div class="minirow">
        <button class="linkish" id="uAll">全选</button>
        <button class="linkish" id="uInv">反选</button>
        <button class="linkish" id="uNone">清空</button>
      </div>
    </div>

    <div class="sect">
      <div class="sect-hd"><h3>运行参数</h3></div>
      <div class="field">
        <label for="settle">提交后停留</label>
        <div class="inp"><input id="settle" type="number" min="0" max="120" step="1" value="5"><span class="unit">秒</span></div>
      </div>
      <div class="natbox">
        <label class="switch"><input type="checkbox" id="natural"><span class="natlbl">自然停留模式</span></label>
        <div class="hint" id="naturalHint">视频原速播完，提交前随机停留</div>
        <div class="grid2" id="naturalCfg" hidden>
          <div class="field">
            <label for="natMin">最短停留</label>
            <div class="inp"><input id="natMin" type="number" min="5" max="600" step="5" value="15"><span class="unit">秒</span></div>
          </div>
          <div class="field">
            <label for="natMax">最长停留</label>
            <div class="inp"><input id="natMax" type="number" min="10" max="900" step="5" value="240"><span class="unit">秒</span></div>
          </div>
        </div>
      </div>
    </div>

    <div class="acts">
      <button class="btn btn-primary" id="btnStart">开始刷题 <kbd>Enter</kbd></button>
      <button class="btn btn-danger" id="btnStop" disabled>终止</button>
    </div>
    <div class="actnote">
      <label class="sw"><input type="checkbox" id="autoStudy" checked><span>刷完自动补学时</span></label>
      点「开始刷题」后先一刷到底，再自动把每个单元的学习时长补到
      <b id="studyTargetTxt">60</b> 分钟（补学时只打开学习页停留，不提交、不改成绩，可随时终止）
    </div>
  </aside>

  <main>
    <section class="panel">
      <div class="ph"><h2>运行过程</h2></div>
      <div class="pb">
        <div class="stats">
          <div class="card"><div class="cl">本轮进度</div><div class="cv"><span id="sIndex">0</span><small>/ <span id="sTotal">0</span></small></div></div>
          <div class="card ok"><div class="cl">已提交</div><div class="cv" id="sOk">0</div></div>
          <div class="card warn"><div class="cl">需留意</div><div class="cv" id="sWarn">0</div></div>
        </div>
        <div class="progcard">
          <div class="prog">
            <div class="track"><i id="bar"></i></div>
            <div class="pct" id="pct">0%</div>
          </div>
          <div class="now">
            <span class="badge" id="nowBadge">待开始</span>
            <span class="name" id="curName">点「开始刷题」</span>
          </div>
        </div>
        <div class="ugrid" id="ugrid"></div>
        <div class="heat" id="heat">
          <h4>单元 × 小节 进度视图<button class="linkish" id="heatRefresh" style="margin-left:auto">刷新</button></h4>
          <div id="heatBody"></div>
          <div class="hlegend">
            <span><i style="background:#4c8c66"></i>已提交 / 平台已打勾</span>
            <span><i style="background:#8fb9a3"></i>仅学习</span>
            <span><i style="background:#dfc27f"></i>需人工 / 跳过</span>
            <span><i style="background:#7a90a6"></i>未开放</span>
            <span><i style="background:#cf6e62"></i>未完成 / 异常</span>
            <span><i style="background:#ebecea"></i>未开始</span>
          </div>
        </div>
        <table>
          <thead><tr>
            <th style="width:44px;text-align:right">#</th>
            <th style="width:104px">状态</th>
            <th>题目</th>
            <th style="width:62px;text-align:right">正确率</th>
            <th style="width:54px;text-align:right">用时</th>
          </tr></thead>
          <tbody id="rows"></tbody>
        </table>
        <div class="empty" id="empty"><b>还没有记录</b></div>
      </div>
    </section>

    <section class="panel">
      <div class="ph">
        <h2>日志</h2>
        <div class="r">
          <label class="switch tool"><input type="checkbox" id="autoScroll" checked><span>自动滚动</span></label>
          <button class="linkish" id="btnClearLog">清空</button>
        </div>
      </div>
      <div class="logwrap" id="logBox"><div id="log"></div></div>
    </section>
  </main>
</div>

<div class="toast" id="toast"></div>
<div class="mask" id="mask">
  <div class="dlg">
    <h4 id="dlgTitle">确认</h4>
    <p id="dlgText"></p>
    <div class="dacts">
      <button class="btn btn-ghost" id="dlgNo">取消</button>
      <button class="btn btn-primary" id="dlgYes">确定</button>
    </div>
  </div>
</div>

<!-- 新手引导：首次进入自动弹出，之后可从顶栏「新手引导」再看 -->
<div class="mask" id="obMask">
  <div class="dlg obdlg">
    <h4>三步开始</h4>
    <ol class="obsteps">
      <li><span class="n">1</span><span><b>登录</b>点「登录学习平台」，在弹出的窗口里登录一次</span></li>
      <li><span class="n">2</span><span><b>选课</b>登录成功后课程会自动列出，点自己那门</span></li>
      <li><span class="n">3</span><span><b>开始</b>选好单元，点「开始刷题」：先把题刷完，再自动把学习时长补到 60 分钟/单元</span></li>
    </ol>
    <div class="dacts">
      <button class="btn btn-ghost" id="obClose">知道了</button>
      <button class="btn btn-primary" id="obLogin">打开浏览器登录</button>
    </div>
  </div>
</div>

<script>
(function(){
  var $ = function(id){ return document.getElementById(id); };
  var S = {running:false};
  var OK = {submitted:1, passive:1};
  var BAD = {error:1, launch_fail:1, login_lost:1, load_fail:1, no_body:1, incomplete:1, map_fail:1, no_submit:1};
  var ATTENTION = {need_answer:1, subjective_skip:1, manual:1, writing:1, incomplete:1, map_fail:1, no_submit:1, error:1, launch_fail:1, load_fail:1, no_body:1};
  var SHORT = {
    submitted:'已提交', passive:'仅学习', locked:'已完成',
    writing:'写作/口语', need_answer:'缺答案', subjective_skip:'问答页跳过',
    manual:'需人工', incomplete:'有空未填', map_fail:'答案未匹配',
    no_submit:'无提交按钮', launch_fail:'打开失败', load_fail:'加载失败', login_lost:'登录失效',
    no_body:'页面异常', error:'异常', aborted:'已终止'
  };
  var UNIT_MAX = 8;
  var lastLogs = [];

  function post(url, body){
    return fetch(url, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body||{})})
      .then(function(r){ return r.json().catch(function(){ return {}; }); })
      .catch(function(){ return {ok:false, error:'连接已断开，请重开程序'}; });
  }
  function esc(s){
    return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];
    });
  }

  // ---------- 轻提示 ----------
  var toastTimer = null;
  function toast(msg, bad){
    var el = $('toast');
    el.textContent = msg;
    el.className = 'toast on' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ el.className = 'toast'; }, 2600);
  }

  // ---------- 确认框 ----------
  var pending = null;
  function confirmBox(title, text, okText, onOk){
    $('dlgTitle').textContent = title;
    $('dlgText').textContent = text;
    $('dlgYes').textContent = okText || '确定';
    pending = onOk;
    $('mask').classList.add('on');
    $('dlgYes').focus();
  }
  function closeBox(){ $('mask').classList.remove('on'); pending = null; }
  $('dlgNo').onclick = closeBox;
  $('dlgYes').onclick = function(){ var f = pending; closeBox(); if (f) f(); };
  $('mask').onclick = function(e){ if (e.target === this) closeBox(); };

  // ---------- 日志 ----------
  var logBox = $('logBox'), logInner = $('log');
  function addLog(line, level){
    lastLogs.push(line);
    var follow = $('autoScroll').checked;
    var atBottom = logBox.scrollTop + logBox.clientHeight >= logBox.scrollHeight - 40;
    var ln = document.createElement('div');
    ln.className = 'ln';
    var m = String(line).match(/^\\[([^\\]]+)\\]\\s*([\\s\\S]*)$/);
    var t = m ? m[1] : '';
    var body = m ? m[2] : String(line);
    if (level === 'error' || BADTEST(body)) ln.className = 'ln bad';
    else if (level === 'warn') ln.className = 'ln warn';
    else if (GOODTEST(body)) ln.className = 'ln good';
    ln.innerHTML = (t ? '<span class="t">' + esc(t) + '</span>' : '') + '<span class="m">' + esc(body) + '</span>';
    logInner.appendChild(ln);
    while (logInner.childNodes.length > 1200) logInner.removeChild(logInner.firstChild);
    if (follow && atBottom) logBox.scrollTop = logBox.scrollHeight;
  }
  function BADTEST(s){ return /异常|失败|ERROR|ABORT|未就绪|断开/.test(s); }
  function GOODTEST(s){ return /已提交|登录状态有效|=== 本次处理结束 ===|100%/.test(s); }

  // ---------- 状态渲染 ----------
  function setDisabled(on){
    $('btnStart').disabled = on;
    $('btnStop').disabled = !on;
    $('settle').disabled = on;
    $('natural').disabled = on;
    $('natMin').disabled = on;
    $('natMax').disabled = on;
    $('autoStudy').disabled = on;
    var i, els;
    els = document.querySelectorAll('#unitChips button');
    for (i = 0; i < els.length; i++) els[i].disabled = on;
    els = document.querySelectorAll('#modes button');
    for (i = 0; i < els.length; i++) els[i].disabled = on;
    els = document.querySelectorAll('#courseList .crow');
    for (i = 0; i < els.length; i++) els[i].disabled = on;
    $('uAll').disabled = on; $('uInv').disabled = on; $('uNone').disabled = on;
    // 运行中禁用账号相关按钮（登录/刷新/退出会被服务端 busy 拒绝）
    $('btnLogin').disabled = on; $('btnReload').disabled = on; $('btnLogout').disabled = on;
  }

  function render(st){
    S = st || {running:false};
    var running = !!S.running;
    // 平台实际单元数可能多于 8：拿到进度后把单元按钮补齐（要在 setDisabled 之前做，否则新按钮是可用状态）
    var ups = S.unitsProgress || [];
    if (ups.length) ensureUnitChips(Math.max.apply(null, ups.map(function(p){ return p.unit; })));
    setDisabled(running);

    if (!running) $('clock').textContent = '';

    var items = S.items || [];
    var total = S.total || 0;
    var idx = total ? Math.min(S.index || 0, total) : 0;

    $('sIndex').textContent = idx;
    $('sTotal').textContent = total;
    var ok = 0, warn = 0;
    for (var i = 0; i < items.length; i++){
      if (OK[items[i].status]) ok++;
      if (ATTENTION[items[i].status]) warn++;
    }
    $('sOk').textContent = ok;
    $('sWarn').textContent = warn;

    var pct = total ? Math.round(idx / total * 100) : 0;
    $('bar').style.width = pct + '%';
    $('pct').textContent = pct + '%';

    var badge = $('nowBadge'), name = $('curName');
    if (S.current){ badge.textContent = S.phase === 'study' ? '补学时' : '正在处理'; name.textContent = S.current.name; }
    else if (running){ badge.textContent = S.phase === 'preparing' ? '准备中' : '收尾中'; name.textContent = '正在准备浏览器与目录…'; }
    else if (total){ badge.textContent = '本轮结束'; name.textContent = S.stopReason || '共处理 ' + items.length + ' 项'; }
    else { badge.textContent = '待开始'; name.textContent = S.stopReason || '点「开始刷题」'; }

    // 单元完成度
    var up = S.unitsProgress || [];
    var ug = $('ugrid'), html = '';
    if (!up.length) html = '<div class="uhint">开始后显示各单元进度</div>';
    for (var u = 0; u < up.length; u++){
      var t = up[u].total || 0, L = up[u].locked || 0;
      var pDone = t ? Math.round(up[u].done / t * 100) : 0;
      var pLock = t && L ? Math.round(L / t * 100) : 0;
      html += '<div class="ucell' + (t && up[u].done >= t ? ' done' : '') + '">'
        + '<div class="u">U' + up[u].unit + '</div>'
        + '<div class="v">' + (t ? up[u].done + '/' + t : '—') + '</div>'
        + (L ? '<div class="ulk">' + L + ' 未开放</div>' : '')
        + '<div class="ubar"><i style="width:' + pDone + '%"></i>' + (pLock ? '<b style="width:' + pLock + '%"></b>' : '') + '</div></div>';
    }
    ug.innerHTML = html;

    // 逐项表
    var frag = document.createDocumentFragment();
    for (var k = 0; k < items.length; k++){
      var it = items[k];
      var tr = document.createElement('tr');
      var kind = OK[it.status] ? 'ok' : (BAD[it.status] ? 'bad' : (ATTENTION[it.status] ? 'warn' : ''));
      tr.innerHTML = '<td class="idx">' + it.i + '</td>'
        + '<td><span class="badge2 ' + kind + '" title="' + esc(it.text || it.status) + '"><i></i>'
        + esc(SHORT[it.status] || it.text || it.status) + '</span></td>'
        + '<td title="' + esc(it.name) + '">' + esc(it.name) + '</td>'
        + '<td class="num">' + (it.acc == null ? '—' : it.acc + '%') + '</td>'
        + '<td class="num">' + (it.sec == null ? '—' : it.sec + 's') + '</td>';
      frag.appendChild(tr);
    }
    $('rows').innerHTML = '';
    $('rows').appendChild(frag);
    $('empty').style.display = items.length ? 'none' : 'block';
    $('empty').innerHTML = running ? '<b>正在处理第一项</b>' : '<b>还没有记录</b>';

  }

  // ---------- 计时 ----------
  setInterval(function(){
    if (!S.running || !S.startedAt){ return; }
    var s = Math.max(0, Math.round((Date.now() - S.startedAt) / 1000));
    var m = Math.floor(s / 60), ss = s % 60;
    $('clock').textContent = m + ':' + (ss < 10 ? '0' + ss : ss);
  }, 1000);

  // ---------- 控件 ----------
  // v2.2 单元数量不再写死 8：课程单元更多时按实际数量补齐按钮，否则 9 单元以后的题永远选不到、也刷不完
  var unitMax = UNIT_MAX;
  function buildChips(){
    var box = $('unitChips');
    var keep = selectedUnits();
    box.innerHTML = '';
    for (var n = 1; n <= unitMax; n++){
      var b = document.createElement('button');
      b.className = 'chip';
      b.textContent = n;
      b.setAttribute('data-unit', n);
      b.setAttribute('aria-pressed', 'false');
      b.onclick = function(){
        if (this.disabled) return;
        var on = this.getAttribute('aria-pressed') === 'true';
        this.setAttribute('aria-pressed', on ? 'false' : 'true');
        syncUnits();
      };
      box.appendChild(b);
    }
    if (keep.length) chipsOn(keep.filter(function(x){ return x <= unitMax; }));
    else syncUnits();
  }
  function ensureUnitChips(max){
    var m = Math.max(UNIT_MAX, Number(max) || 0);
    if (m <= unitMax) return;
    unitMax = m;
    buildChips();
  }
  function chipsOn(units){
    var els = document.querySelectorAll('#unitChips button');
    for (var i = 0; i < els.length; i++){
      var n = Number(els[i].getAttribute('data-unit'));
      els[i].setAttribute('aria-pressed', units.indexOf(n) >= 0 ? 'true' : 'false');
    }
    syncUnits();
  }
  function selectedUnits(){
    var out = [], els = document.querySelectorAll('#unitChips button[aria-pressed=true]');
    for (var i = 0; i < els.length; i++) out.push(Number(els[i].getAttribute('data-unit')));
    return out.sort(function(a,b){ return a-b; });
  }
  function syncUnits(){
    var u = selectedUnits();
    $('unitCount').textContent = '已选 ' + u.length + ' 个';
    try { window.localStorage.setItem('autolearn.units', JSON.stringify(u)); } catch (e) {}
  }
  $('uAll').onclick = function(){ var all = []; for (var n = 1; n <= unitMax; n++) all.push(n); chipsOn(all); };
  $('uNone').onclick = function(){ chipsOn([]); };
  $('uInv').onclick = function(){
    var cur = selectedUnits(), all = [];
    for (var n = 1; n <= unitMax; n++) if (cur.indexOf(n) < 0) all.push(n);
    chipsOn(all);
  };

  function setMode(m){
    var els = document.querySelectorAll('#modes button');
    for (var i = 0; i < els.length; i++){
      var on = els[i].getAttribute('data-mode') === m;
      els[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      var tag = els[i].querySelector('.tag-sel');
      if (tag) tag.hidden = !on;
    }
    try { window.localStorage.setItem('autolearn.mode', m); } catch (e) {}
  }
  function curMode(){
    var b = document.querySelector('#modes button[aria-pressed=true]');
    return b ? b.getAttribute('data-mode') : 'both';
  }

  buildChips();
  var modeEls = document.querySelectorAll('#modes button');
  for (var i = 0; i < modeEls.length; i++){
    modeEls[i].onclick = function(){ if (!this.disabled) setMode(this.getAttribute('data-mode')); };
  }

  function setNatural(on){
    $('natural').checked = !!on;
    $('naturalCfg').hidden = !on;
    try { window.localStorage.setItem('autolearn.natural', on ? '1' : '0'); } catch (e) {}
  }
  $('natural').onchange = function(){ setNatural(this.checked); };

  // v2.3 刷完自动补学时
  function setAutoStudy(on){
    $('autoStudy').checked = !!on;
    try { window.localStorage.setItem('autolearn.study', on ? '1' : '0'); } catch (e) {}
  }
  $('autoStudy').onchange = function(){ setAutoStudy(this.checked); };

  // ---------- v2.2 账号：登录 → 自动列出课程 → 退出登录 ----------
  var sessionBusy = false;

  function setAccount(loggedIn){
    window._loggedIn = !!loggedIn;
    $('accountNote').textContent = loggedIn
      ? ('已登录' + (window._cfgCourse ? ' · cid=' + window._cfgCourse : ''))
      : '未登录';
    $('btnLogin').hidden = !!loggedIn;
    $('loginHint').hidden = true;
    $('coursesBox').hidden = !loggedIn;
    if (loggedIn) scanCourses(true);
  }

  function renderCourses(list, curCid){
    var box = $('courseList');
    box.innerHTML = '';
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++){
      (function(co){
        var b = document.createElement('button');
        b.className = 'crow' + (co.cid === curCid ? ' on' : '');
        b.innerHTML = '<span class="dot2"></span><span class="cn" title="' + esc(co.name) + '">' + esc(co.name) + '</span><span class="ci">cid=' + esc(co.cid) + '</span>';
        b.onclick = function(){
          if (this.disabled) return;
          post('/api/use_course', {cid: co.cid, classId: co.classId, name: co.name}).then(function(r){
            if (r && r.ok){
              window._cfgCourse = co.cid;
              $('accountNote').textContent = '已登录 · cid=' + co.cid;
              var els = box.querySelectorAll('.crow');
              for (var k = 0; k < els.length; k++) els[k].classList.remove('on');
              b.classList.add('on');
              toast('已切换课程：' + co.name);
            } else toast((r && r.error) || '切换失败', true);
          });
        };
        box.appendChild(b);
      })(list[i]);
    }
  }

  function scanCourses(silent){
    if (sessionBusy) return;
    sessionBusy = true;
    $('btnReload').textContent = '刷新中…';
    post('/api/scan_courses').then(function(r){
      sessionBusy = false;
      $('btnReload').textContent = '刷新课程';
      if (r && r.ok){
        renderCourses(r.courses, window._cfgCourse);
        if ((!r.courses || !r.courses.length) && !silent) toast('没读到课程，确认浏览器里已登录', true);
      } else if (!silent) toast((r && r.error) || '读取课程失败', true);
      // 登录后顺手读一次平台目录：单元卡片和进度视图直接有数据，不用再手动刷新
      post('/api/progress').then(function(pr){
        if (pr && !pr.error) loadHeat(false);
      });
    });
  }

  function waitLogin(tries){
    if (window._loggedIn) return;
    if (!tries){
      $('loginHint').textContent = '还没等到登录，点「登录学习平台」重试';
      $('loginHint').hidden = false;
      return;
    }
    setTimeout(function(){
      fetch('/api/session').then(function(r){ return r.json(); }).then(function(d){
        if (d && d.loggedIn){ toast('登录成功'); setAccount(true); }
        else waitLogin(tries - 1);
      }).catch(function(){ waitLogin(tries - 1); });
    }, 2000);
  }

  function doLogin(){
    var b = $('btnLogin');
    if (b.disabled) return;
    b.disabled = true;
    b.textContent = '正在打开浏览器…';
    post('/api/login').then(function(r){
      b.disabled = false;
      b.textContent = '登录学习平台';
      if (r && r.error){ toast(r.error, true); return; }
      $('loginHint').textContent = '已打开登录页，登录成功后课程会自动列出来';
      $('loginHint').hidden = false;
      waitLogin(120);
    });
  }
  $('btnLogin').onclick = doLogin;
  $('btnReload').onclick = function(){ if (!this.disabled) scanCourses(false); };
  $('btnLogout').onclick = function(){
    confirmBox('退出登录', '会清掉学习浏览器的登录状态，下次需要重新登录。', '退出登录', function(){
      post('/api/logout').then(function(r){
        if (r && r.error){ toast(r.error, true); return; }
        window._cfgCourse = '';
        $('courseList').innerHTML = '';
        setAccount(false);
        toast('已退出登录');
      });
    });
  };
  // ---------- 新手引导（首次进入弹出；顶栏可再看一次） ----------
  function showOnboard(){ $('obMask').classList.add('on'); }
  function closeOnboard(mark){
    $('obMask').classList.remove('on');
    if (mark) post('/api/onboarded');
  }
  $('obClose').onclick = function(){ closeOnboard(true); };
  $('obLogin').onclick = function(){
    closeOnboard(true);
    doLogin();
  };
  $('obMask').onclick = function(e){ if (e.target === this) closeOnboard(true); };
  $('btnHelp').onclick = function(){
    if (S.running){ toast('运行中不能打开引导'); return; }
    showOnboard();
  };

  // ---------- v1.9 进度热力图 ----------
  function renderHeat(d){
    var body = $('heatBody');
    var html = '';
    var units = d.units || [];
    for (var i = 0; i < units.length; i++){
      var u = units[i];
      html += '<div class="hrow"><span class="hl">U' + u.unit + '</span><span class="hcells">';
      var cells = u.cells || [];
      for (var k = 0; k < cells.length; k++){
        var st = cells[k].state;
        html += '<span class="hcell ' + st + '" title="' + esc(cells[k].name) + (st !== 'new' ? '（' + esc(st) + '）' : '') + '"></span>';
      }
      html += '</span></div>';
    }
    body.innerHTML = html || '<span class="hloading">目录里没有可显示的学习项</span>';
  }
  // 任务忙时（登录后在扫描课程/读目录）稍等再试，避免两个入口抢 busy
  function requestProgress(done, tries){
    post('/api/progress').then(function(r){
      if (r && r.error && /任务|运行|busy/i.test(r.error) && tries > 0){
        setTimeout(function(){ requestProgress(done, tries - 1); }, 3000);
        return;
      }
      done(r);
    });
  }

  // 打开进度视图就直接出图：没缓存时自动读一次平台目录，不再让用户手动点「读取平台进度」
  function loadHeat(auto){
    fetch('/api/heatmap').then(function(r){ return r.json(); }).then(function(d){
      if (!d.units || !d.units.length){
        if (auto === false){ renderHeat(d); return; }
        $('heatBody').textContent = '正在读取平台目录…';
        requestProgress(function(r){
          if (r && r.error){ $('heatBody').textContent = '读取失败：' + r.error; return; }
          return fetch('/api/heatmap').then(function(r){ return r.json(); }).then(renderHeat);
        }, 3);
      }
      renderHeat(d);
    }).catch(function(){ $('heatBody').textContent = '读取失败，点「刷新」重试'; });
  }
  // 进度视图常驻，只有一个「刷新」按钮
  $('heatRefresh').onclick = function(){
    var b = this;
    if (b.disabled) return;
    b.textContent = '刷新中…';
    post('/api/progress').then(function(r){
      b.textContent = '刷新';
      if (r && r.error){ toast(r.error, true); return; }
      loadHeat(false);
    });
  };

  function start(){
    var units = selectedUnits();
    if (!units.length){ toast('请至少选择一个单元', true); return; }
    var body = {
      mode: curMode(),
      units: units,
      settle: Number($('settle').value) >= 0 ? Number($('settle').value) : 5,
      natural: $('natural').checked,
      naturalMin: Number($('natMin').value) || 15,
      naturalMax: Number($('natMax').value) || 240,
      study: $('autoStudy').checked
    };
    try { window.localStorage.setItem('autolearn.cfg', JSON.stringify(body)); } catch (e) {}
    $('btnStart').disabled = true;
    loadHeat(false); // 开始刷题时刷新一次进度视图
    post('/api/start', body).then(function(r){
      if (r && r.error){ toast(r.error, true); $('btnStart').disabled = false; }
    });
  }
  $('btnStart').onclick = start;
  $('btnStop').onclick = function(){
    $('btnStop').disabled = true;
    post('/api/stop').then(function(){ toast('已请求终止，正在收尾'); });
  };

  $('btnClearLog').onclick = function(){ logInner.innerHTML = ''; lastLogs = []; };

  // Enter 开始；引导/确认框打开时不响应
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape'){
      closeBox();
      var ob = $('obMask'); if (ob) ob.classList.remove('on');
      return;
    }
    if (e.key === 'Enter' && !S.running){
      if ($('obMask').classList.contains('on') || $('mask').classList.contains('on')) return;
      var t = document.activeElement;
      if (t && t.tagName === 'INPUT') { start(); }
    }
  });

  // 关窗口 = 退出程序（空闲时）：通知服务端；如果正在刷题，服务端会继续在后台跑
  window.addEventListener('beforeunload', function(){
    try { navigator.sendBeacon('/api/bye', '{}'); } catch (e) { }
  });

  // ---------- 事件流 ----------
  function connect(){
    var es = new EventSource('/api/events');
    es.onmessage = function(e){
      var d;
      try { d = JSON.parse(e.data); } catch (err) { return; }
      if (d.type === 'log') addLog(d.line, d.level);
      else if (d.type === 'state') render(d.state);
    };
    es.onerror = function(){
      if (!window._offline){ window._offline = true; toast('连接断开，正在重试…', true); }
    };
  }

  fetch('/api/state').then(function(r){ return r.json(); }).then(function(d){
    if (d.version) $('ver').textContent = 'v' + d.version;
    var c = d.cfg || {};
    $('settle').value = c.settle == null ? 5 : c.settle;
    $('natMin').value = c.naturalMin || 15;
    $('natMax').value = c.naturalMax || 240;
    window._cfgCourse = c.courseId || '';
    // 账号状态：登录了才显示课程列表（浏览器没起来时按未登录处理，点登录会顺带把它拉起来）
    $('accountNote').textContent = c.courseId ? ('已登录 · cid=' + c.courseId) : '未登录';
    fetch('/api/session').then(function(r){ return r.json(); }).then(function(s){
      setAccount(!!(s && s.loggedIn));
    }).catch(function(){ setAccount(false); });
    setMode(c.mode || 'both');
    setNatural(!!c.natural);
    setAutoStudy(c.autoStudy !== false);
    if (c.studyTarget) $('studyTargetTxt').textContent = c.studyTarget;
    var cfgUnits = c.units || [1,2,3,4,5];
    var seenUnits = ((d.state && d.state.unitsProgress) || []).map(function(p){ return p.unit; });
    ensureUnitChips(Math.max.apply(null, cfgUnits.concat(seenUnits, [UNIT_MAX])));
    chipsOn(cfgUnits);
    try {
      var savedMode = window.localStorage.getItem('autolearn.mode');
      if (savedMode) setMode(savedMode);
      var savedNatural = window.localStorage.getItem('autolearn.natural');
      if (savedNatural != null) setNatural(savedNatural === '1');
      var savedStudy = window.localStorage.getItem('autolearn.study');
      if (savedStudy != null) setAutoStudy(savedStudy === '1');
      var savedUnits = JSON.parse(window.localStorage.getItem('autolearn.units') || 'null');
      if (savedUnits && savedUnits.length) chipsOn(savedUnits);
      var saved = JSON.parse(window.localStorage.getItem('autolearn.cfg') || 'null');
      if (saved && saved.settle != null) $('settle').value = saved.settle;
    } catch (e) {}
    if (d.log && d.log.length){ for (var i = 0; i < d.log.length; i++) addLog(d.log[i]); }
    logBox.scrollTop = logBox.scrollHeight;
    render(d.state || {running:false});
    loadHeat(true); // 进度视图常驻，进来就自动读目录
    // 新用户：还没选课、也没看过引导 → 弹出三步教程
    if (!c.courseId && !c.onboarded) showOnboard();
    connect();
  }).catch(function(){
    toast('连不上本地服务，请重开程序', true);
  });
})();
</script>
</body>
</html>`;
