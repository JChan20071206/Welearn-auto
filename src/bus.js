// 进程内事件总线：把日志行与运行状态推给界面（导出即 EventEmitter 本身）
const { EventEmitter } = require('events');

const bus = new EventEmitter();
bus.setMaxListeners(60);

// 最近若干行日志，供界面首次加载时补齐
const ring = [];
const MAX = 1200;

bus.pushLine = function (line, level) {
  ring.push(line);
  while (ring.length > MAX) ring.shift();
  bus.emit('log', line, level || 'info');
};
bus.lines = function (n) {
  return ring.slice(-(n || 300));
};

module.exports = bus;
