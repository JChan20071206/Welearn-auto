// 全局终止开关：刷题过程中按 q / Esc / Ctrl+C 可随时停止
// 所有等待都走这里，停止时最长 120ms 内打断，不会卡在某个 sleep 上
const state = { stopped: false, reason: '', at: null };

class AbortError extends Error {
  constructor(msg) {
    super(msg || '已终止');
    this.name = 'AbortError';
    this.aborted = true;
  }
}

function stop(reason) {
  if (!state.stopped) {
    state.stopped = true;
    state.reason = reason || '用户终止';
    state.at = new Date();
  }
  return state.stopped;
}

function reset() { state.stopped = false; state.reason = ''; state.at = null; }
const isStopped = () => state.stopped;

function check() { if (state.stopped) throw new AbortError(state.reason); }

// 可中断 sleep：被终止时抛出 AbortError，由上层收尾
async function sleep(ms) {
  const end = Date.now() + Math.max(0, Number(ms) || 0);
  for (;;) {
    check();
    const left = end - Date.now();
    if (left <= 0) return;
    await new Promise(r => setTimeout(r, Math.min(left, 120)));
  }
}

let unhook = null;

// 安装终止入口：控制台按 q/Esc/Ctrl+C；同时捕获 SIGINT（非 raw 模式下）
function hook(onStop) {
  if (unhook) return unhook;
  const note = typeof onStop === 'function' ? onStop : () => {};

  const onSig = () => {
    if (state.stopped) { console.log('\n再次中断，立即退出'); process.exit(130); }
    stop('Ctrl+C');
    note(state.reason);
  };
  process.on('SIGINT', onSig);

  let raw = false;
  const onData = buf => {
    const s = String(buf);
    if (s.indexOf('\u0003') >= 0) { onSig(); return; }
    if (/[qQ\u001b]/.test(s)) {
      if (state.stopped) return;
      stop('按 ' + (/[qQ]/.test(s) ? 'q' : 'Esc') + ' 终止');
      note(state.reason);
    }
  };

  // 控制台里用 raw 模式做到「按一下立即生效」；非 TTY（管道/重定向）也监听输入
  if (process.stdin.isTTY) {
    try { process.stdin.setRawMode(true); raw = true; } catch (e) { raw = false; }
  }
  // GUI 版 exe 双击启动时标准输入可能是无效句柄：读它会抛 EINVAL/EBADF。
  // 挂一个空 error 监听，避免这个错误冒成未捕获异常把整个进程（连同跑了一半的批次）带走。
  const onStdinError = () => { };
  try {
    process.stdin.on('error', onStdinError);
    process.stdin.on('data', onData);
    process.stdin.resume();
  } catch (e) { }

  unhook = () => {
    process.removeListener('SIGINT', onSig);
    try { process.stdin.removeListener('data', onData); } catch (e) { }
    try { process.stdin.removeListener('error', onStdinError); } catch (e) { }
    if (raw) { try { process.stdin.setRawMode(false); } catch (e) { } }
    try { process.stdin.pause(); } catch (e) { }
    unhook = null;
  };
  return unhook;
}

module.exports = { state, stop, reset, check, isStopped, sleep, hook, AbortError };
