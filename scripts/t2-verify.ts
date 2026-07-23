// T2 验证脚本：工具层 + Agent 层双保险。
// 工具层：直接调用真实 Tool.run，验证 db_query 读写/护栏、run_command 真实执行+拒绝破坏性、
//          write_file 路径护栏、read_file、web_search、browser_navigate。
// Agent 层：用真实 runAgent 驱动 qa/accountant/content，验证它们真用工具产出（无 Key 兜底也真刀真枪）。
// 运行：npx tsx scripts/t2-verify.ts
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { toolsRegistry, resolveTools } from '../server/tools.js';
import { NODE_MAP } from '../server/org.js';
import { runAgent } from '../server/agentRuntime.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');
const TASKS = path.join(ROOT, 'data', 'tasks');

let pass = 0;
let fail = 0;
const createdTasks: string[] = [];
function newTaskId(prefix: string): string {
  const id = `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  createdTasks.push(id);
  return id;
}
function ok(name: string, cond: boolean, extra = '') {
  if (cond) {
    pass += 1;
    console.log(`  ✅ ${name}${extra ? ' — ' + extra : ''}`);
  } else {
    fail += 1;
    console.log(`  ❌ ${name}${extra ? ' — ' + extra : ''}`);
  }
}
async function expectThrow(name: string, fn: () => Promise<unknown>, kw: string) {
  try {
    await fn();
    ok(name, false, '竟未抛错');
  } catch (e: any) {
    ok(name, String(e?.message || e).includes(kw), String(e?.message || e).slice(0, 60));
  }
}

async function main() {
  console.log('\n========== 工具层验证 ==========');

  // --- db_query 只读真实数字 ---
  {
    const tid = newTaskId('t2-db');
    const r = await toolsRegistry.db_query.run({ sql: 'SELECT (SELECT COUNT(*) FROM sessions) AS s, (SELECT COUNT(*) FROM messages) AS m' }, { taskId: tid });
    ok('db_query 返回真实数字', /返回 \d+ 行/.test(r) && r.includes('"s"'), r.slice(0, 60));
  }
  // --- db_query 默认只读：拒绝 INSERT ---
  {
    const tid = newTaskId('t2-db');
    await expectThrow('db_query 默认拒绝写（INSERT）', () => toolsRegistry.db_query.run({ sql: "INSERT INTO sessions(id,title,model,created_at,updated_at) VALUES('x','t','m','now','now')" }, { taskId: tid }), '只读');
  }
  // --- db_query allowWrite：建临时表→插→查→删（不污染 chat.db）---
  {
    const tid = newTaskId('t2-dbw');
    const probe = `t2_probe_${tid.replace(/[^a-z0-9]/gi, '')}`;
    try {
      await toolsRegistry.db_query.run({ sql: `CREATE TABLE ${probe}(id INTEGER PRIMARY KEY, v TEXT)`, allowWrite: true }, { taskId: tid });
      await toolsRegistry.db_query.run({ sql: `INSERT INTO ${probe}(v) VALUES ('a'),('b'),('c')`, allowWrite: true }, { taskId: tid });
      const sel = await toolsRegistry.db_query.run({ sql: `SELECT COUNT(*) AS c FROM ${probe}` }, { taskId: tid });
      ok('db_query allowWrite 真实写入并查回', /"c":\s*3/.test(sel), sel.replace(/\s+/g, ' ').slice(0, 60));
      await toolsRegistry.db_query.run({ sql: `DROP TABLE ${probe}`, allowWrite: true }, { taskId: tid });
      const after = await toolsRegistry.db_query.run({ sql: `SELECT name FROM sqlite_master WHERE type='table' AND name='${probe}'`, allowWrite: true }, { taskId: tid });
      ok('db_query 临时表已清理（不留痕）', /0 行/.test(after), after.slice(0, 40));
    } finally {
      // 无论如何都清掉临时表，避免污染 chat.db
      await toolsRegistry.db_query.run({ sql: `DROP TABLE IF EXISTS ${probe}`, allowWrite: true }, { taskId: tid }).catch(() => {});
    }
  }
  // --- db_query allowWrite 仍禁 ATTACH ---
  {
    const tid = newTaskId('t2-db');
    await expectThrow('db_query allowWrite 仍禁 ATTACH', () => toolsRegistry.db_query.run({ sql: "ATTACH DATABASE ':memory:' AS ext", allowWrite: true }, { taskId: tid }), 'ATTACH');
  }

  // --- run_command 真实执行 ---
  {
    const tid = newTaskId('t2-cmd');
    const r = await toolsRegistry.run_command.run({ command: 'node -e "console.log(2+2)"' }, { taskId: tid });
    ok('run_command 真实执行 node', r.includes('4'), r.slice(0, 40));
  }
  // --- run_command 拒绝破坏性：rm ---
  {
    const tid = newTaskId('t2-cmd');
    await expectThrow('run_command 拒绝 rm -rf /', () => toolsRegistry.run_command.run({ command: 'rm -rf /' }, { taskId: tid }), '白名单');
  }
  // --- run_command 拒绝 del ---
  {
    const tid = newTaskId('t2-cmd');
    await expectThrow('run_command 拒绝 del', () => toolsRegistry.run_command.run({ command: 'del important.txt' }, { taskId: tid }), '白名单');
  }
  // --- run_command 拒绝 format ---
  {
    const tid = newTaskId('t2-cmd');
    await expectThrow('run_command 拒绝 format', () => toolsRegistry.run_command.run({ command: 'format C:' }, { taskId: tid }), '白名单');
  }

  // --- write_file 路径护栏 ---
  {
    const tid = newTaskId('t2-wf');
    await expectThrow('write_file 拒绝 ../ 逃逸', () => toolsRegistry.write_file.run({ path: '../escape.ts', content: 'x' }, { taskId: tid }), '任务工作区');
    await expectThrow('write_file 拒绝绝对路径', () => toolsRegistry.write_file.run({ path: 'C:/Windows/System32/evil.ts', content: 'x' }, { taskId: tid }), '任务工作区');
  }
  // --- write_file 真实落盘 ---
  {
    const tid = newTaskId('t2-wf');
    const r = await toolsRegistry.write_file.run({ path: 'hello.txt', content: 'hi from t2' }, { taskId: tid });
    const fp = path.join(TASKS, tid, 'hello.txt');
    ok('write_file 真实落盘', fs.existsSync(fp) && fs.readFileSync(fp, 'utf8') === 'hi from t2', r.slice(0, 30));
  }
  // --- read_file 读任务区内文件 ---
  {
    const tid = newTaskId('t2-rf');
    await toolsRegistry.write_file.run({ path: 'note.md', content: 'read me' }, { taskId: tid });
    const r = await toolsRegistry.read_file.run({ path: 'note.md' }, { taskId: tid });
    ok('read_file 读取任务区文件', r.includes('read me'), r.slice(0, 30));
  }

  // --- web_search / browser_navigate 桩 ---
  {
    const tid = newTaskId('t2-ws');
    const r = await toolsRegistry.web_search.run({ query: '硬件价格雷达' }, { taskId: tid });
    ok('web_search 返回结构化结果', r.includes('本地桩结果'));
    const b = await toolsRegistry.browser_navigate.run({ url: 'https://example.com' }, { taskId: tid });
    ok('browser_navigate 返回桩记录', b.includes('browser_navigate 桩'));
  }

  console.log('\n========== Agent 层验证（runAgent，无 Key 兜底也真用工具）==========');

  // qa：真跑测试，回报真实通过/失败条数
  {
    const tid = newTaskId('t2-qa');
    const qa = NODE_MAP['qa'];
    const out = await runAgent(qa, '对登录接口做冒烟测试', qa.model, {
      tools: resolveTools(qa.tools),
      taskId: tid,
      onStep: (p, n) => console.log(`    [qa ${p}%] ${n}`),
    });
    ok('qa 通过 run_command 真跑测试', out.includes('QA 测试：') && /\d+ 通过/.test(out), out.includes('QA 测试：') ? out.match(/QA 测试：.*/)?.[0] : '未含测试结果');
    const qaFile = path.join(TASKS, tid, 'QA_Report.md');
    ok('qa 落盘测试报告 QA_Report.md', fs.existsSync(qaFile) && fs.readFileSync(qaFile, 'utf8').includes('真实工具产出'));
  }

  // accountant：真查账，产出带真实数字的凭证
  {
    const tid = newTaskId('t2-acc');
    const acc = NODE_MAP['accountant'];
    const out = await runAgent(acc, '核算本月费用并出具凭证', acc.model, {
      tools: resolveTools(acc.tools),
      taskId: tid,
      onStep: (p, n) => console.log(`    [acc ${p}%] ${n}`),
    });
    ok('accountant 通过 db_query 真查账', out.includes('db_query 返回'), out.slice(0, 40));
    const vf = path.join(TASKS, tid, 'Voucher.md');
    ok('accountant 落盘凭证 Voucher.md（含真实数字）', fs.existsSync(vf) && /sessions|messages|真实/.test(fs.readFileSync(vf, 'utf8')));
  }

  // content：真搜素材，产出文章
  {
    const tid = newTaskId('t2-ct');
    const ct = NODE_MAP['content'];
    const out = await runAgent(ct, '写一篇硬件价格雷达产品介绍', ct.model, {
      tools: resolveTools(ct.tools),
      taskId: tid,
      onStep: (p, n) => console.log(`    [ct ${p}%] ${n}`),
    });
    ok('content 通过 web_search 真搜素材', out.includes('web_search') || out.includes('本地桩结果'));
    const af = path.join(TASKS, tid, 'Article.md');
    ok('content 落盘文章 Article.md', fs.existsSync(af));
  }

  // 无 Key 不卡死：纯文本节点（ceo 无 tools）也能跑
  {
    const tid = newTaskId('t2-ceo');
    const ceo = NODE_MAP['ceo'];
    const out = await runAgent(ceo, '拆解一个市场调研任务', ceo.model, { onStep: () => {} });
    ok('无 tools 节点（ceo）无 Key 不卡死', typeof out === 'string' && out.length > 0);
  }

  console.log(`\n========== 结果：${pass} 通过 / ${fail} 失败 ==========`);
}

main()
  .then(() => {
    // 清理本次验证产生的任务目录
    for (const id of createdTasks) {
      const d = path.join(TASKS, id);
      if (fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
    }
    console.log(`（已清理 ${createdTasks.length} 个验证任务目录）`);
    process.exit(fail > 0 ? 1 : 0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
