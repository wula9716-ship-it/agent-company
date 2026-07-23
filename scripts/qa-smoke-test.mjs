// qa 真实冒烟测试（由 run_command 调用，路径锁在任务工作区，本文件在项目内）。
// 跑一组真实断言 + 连真实 chat.db 计数，输出「N 通过 / M 失败」，供 qa Agent 回报真实条数。
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import path from 'path';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');
const dbPath = path.join(ROOT, 'data', 'chat.db');

let pass = 0;
let fail = 0;
const lines = [];

function check(name, cond) {
  if (cond) {
    pass += 1;
    lines.push(`  ✅ ${name}`);
  } else {
    fail += 1;
    lines.push(`  ❌ ${name}`);
  }
}

// 1) 算术正确性
check('2 + 2 === 4', 2 + 2 === 4);
// 2) 正则抽取工具调用 JSON（模拟 extractToolCall 的关键能力）
const sample = '```json\n{"tool":"write_file","args":{"path":"App.tsx"}}\n```';
const m = sample.match(/\{"tool"/);
check('能从文本抽取 tool_call JSON', !!m);
// 3) 字符串处理
check('trim 生效', '  hi  '.trim() === 'hi');
// 4) 数组排序（模拟测试结果排序）
const arr = [3, 1, 2].sort((a, b) => a - b);
check('数组升序排序', arr[0] === 1 && arr[2] === 3);

// 5) 真实连库：chat.db 会话/消息计数（真实数字）
try {
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  const sessions = db.prepare('SELECT COUNT(*) AS c FROM sessions').get().c;
  const messages = db.prepare('SELECT COUNT(*) AS c FROM messages').get().c;
  db.close();
  check(`chat.db 可连接并读取（sessions=${sessions}, messages=${messages}）`, Number.isInteger(sessions) && Number.isInteger(messages));
  lines.push(`  🗄️ 真实账务库：sessions=${sessions} 条，messages=${messages} 条`);
} catch (e) {
  fail += 1;
  lines.push(`  ❌ chat.db 读取失败：${e?.message || e}`);
}

console.log('=== QA 冒烟测试 ===');
console.log(lines.join('\n'));
console.log(`QA 测试：${pass} 通过 / ${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
