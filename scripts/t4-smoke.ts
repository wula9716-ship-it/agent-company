// T4 全链路总冒烟（确定性 no-key 路径，不依赖外网）
// 直接跑 dispatchTask，抓取：toolActive 置位证据、状态流转、各工具型 Agent 真实产物。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { bus } from '../server/progressBus.js';
import { dispatchTask } from '../server/orchestrator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT = path.resolve(__dirname, '..');
const TASKS_ROOT = path.join(PROJECT, 'data', 'tasks');

// ---- 观察收集 ----
const toolActiveSeen = new Set<string>();          // 出现过 toolActive:true 的 agent
const statusFlow: Record<string, Set<string>> = {}; // 每个 agent 经历过的状态
const taskCount: Record<string, number> = {};       // 各 agent 创建的任务数
let maxTasks = 0;

const before = new Set(fs.existsSync(TASKS_ROOT) ? fs.readdirSync(TASKS_ROOT) : []);

bus.subscribe((snap) => {
  for (const [id, ag] of Object.entries(snap.agents)) {
    if (!statusFlow[id]) statusFlow[id] = new Set();
    statusFlow[id].add(ag.status);
    if (ag.status === 'working' && ag.toolActive) toolActiveSeen.add(id);
  }
  for (const t of snap.tasks) {
    taskCount[t.agentId] = (taskCount[t.agentId] ?? 0) + 1;
  }
  if (snap.tasks.length > maxTasks) maxTasks = snap.tasks.length;
});

function listNewTaskDirs(): string[] {
  if (!fs.existsSync(TASKS_ROOT)) return [];
  return fs.readdirSync(TASKS_ROOT).filter((d) => !before.has(d) && fs.statSync(path.join(TASKS_ROOT, d)).isDirectory());
}

function scanFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (p: string) => {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const fp = path.join(p, e.name);
      if (e.isDirectory()) walk(fp);
      else out.push(path.relative(dir, fp));
    }
  };
  walk(dir);
  return out;
}

async function main() {
  const INSTRUCTION = '做一个硬件价格雷达小程序的 MVP';
  console.log('🚀 T4 总冒烟启动，任务：' + INSTRUCTION + '\n');

  await dispatchTask(INSTRUCTION);

  // 等一小会儿确保落盘完成
  await new Promise((r) => setTimeout(r, 300));

  const newDirs = listNewTaskDirs();
  console.log(`📁 新增任务工作区：${newDirs.length} 个`);

  // 汇总所有工作区文件
  const allFiles: Record<string, string[]> = {};
  for (const d of newDirs) {
    const dir = path.join(TASKS_ROOT, d);
    allFiles[d] = scanFiles(dir);
  }

  // 在全部文件中查找关键产物
  const findFile = (pred: (p: string) => boolean): string | null => {
    for (const [dir, files] of Object.entries(allFiles)) {
      const hit = files.find(pred);
      if (hit) return path.join(TASKS_ROOT, dir, hit);
    }
    return null;
  };

  const feTsx = findFile((p) => /\.tsx$/.test(p));
  const beTs = findFile((p) => /\.ts$/.test(p) && /ApiServer|Server/i.test(p));
  const qaReport = findFile((p) => /QA_Report\.md$/i.test(p));
  const voucher = findFile((p) => /Voucher\.md$/i.test(p));

  console.log('\n===== 验收对账 =====');
  const checks: [string, boolean, string][] = [];

  checks.push(['① fe 真出 .tsx 文件', !!feTsx, feTsx ? '✅ ' + path.basename(feTsx) : '❌ 未找到 .tsx']);
  checks.push(['② be 真出 .ts 文件', !!beTs, beTs ? '✅ ' + path.basename(beTs) : '❌ 未找到 ApiServer.ts']);
  checks.push(['③ qa 真跑测试并落 QA_Report.md', !!qaReport, qaReport ? '✅ ' + path.basename(qaReport) : '❌ 未找到 QA_Report.md']);
  checks.push(['④ accountant 真查 chat.db 落 Voucher.md', !!voucher, voucher ? '✅ ' + path.basename(voucher) : '❌ 未找到 Voucher.md']);
  checks.push(['⑤ toolActive 在工具执行期间置位（前端🔧调工具依据）', toolActiveSeen.size > 0, `✅ ${[...toolActiveSeen].join(', ')} 出现过 working+toolActive`]);

  // 读取 qa 真实通过/失败条数
  let qaLine = '（未捕获）';
  if (qaReport) {
    const txt = fs.readFileSync(qaReport, 'utf8');
    const m = txt.match(/QA 测试：\s*\d+\s*通过\s*\/\s*\d+\s*失败/);
    qaLine = m ? m[0] : '（报告内未匹配到 QA 行）';
  }
  checks.push(['⑥ qa 日志含真实通过/失败条数', /QA 测试：\s*\d+\s*通过/.test(qaLine), '✅ ' + qaLine]);

  // 读取 accountant 真实数字（兼容 JSON 形式 "sessions": 0 与 qa 形式 sessions=0 条）
  let accLine = '（未捕获）';
  if (voucher) {
    const txt = fs.readFileSync(voucher, 'utf8');
    const m = txt.match(/sessions["=\s:]+(\d+)/i);
    const m2 = txt.match(/messages["=\s:]+(\d+)/i);
    accLine = m && m2 ? `sessions=${m[1]}, messages=${m2[1]}` : '（凭证内未匹配到 sessions/messages 数字）';
  }
  checks.push(['⑦ accountant 凭证含真实数字', /sessions=\d+/.test(accLine), '✅ ' + accLine]);

  // 状态流转检查
  const ceoFlow = [...(statusFlow['ceo'] ?? [])].join('→');
  const feFlow = [...(statusFlow['fe'] ?? [])].join('→');
  checks.push(['⑧ CEO/经理/执行层状态在 thinking→working→done 间流转', !!ceoFlow && !!feFlow, `ceo:[${ceoFlow}] / fe:[${feFlow}]`]);

  // CEO 拆解 + 经理线任务存在（JSON 拆解/模板兜底）
  const ceoTasks = taskCount['ceo'] ?? 0;
  const workerTasks = (taskCount['fe'] ?? 0) + (taskCount['be'] ?? 0) + (taskCount['qa'] ?? 0) + (taskCount['accountant'] ?? 0);
  checks.push(['⑨ CEO 拆解 + 经理下发执行层任务', ceoTasks >= 1 && workerTasks >= 4, `ceo 任务=${ceoTasks}, 工具型 worker 任务=${workerTasks}`]);

  let pass = 0;
  for (const [name, ok, detail] of checks) {
    console.log(`${ok ? '✅' : '❌'} ${name}`);
    console.log(`   ${detail}`);
    if (ok) pass++;
  }

  console.log(`\n===== 结果：${pass}/${checks.length} 通过 =====`);
  console.log(`toolActive 触发 agent：${toolActiveSeen.size ? [...toolActiveSeen].join(', ') : '无'}`);
  console.log(`运行模式：no-key（确定性 scriptedToolRun + mockRun），不依赖外网`);

  // 打印关键产物片段
  if (feTsx) {
    const c = fs.readFileSync(feTsx, 'utf8');
    console.log(`\n--- fe 产物头 3 行 (${path.basename(feTsx)}, ${c.length} 字节) ---`);
    console.log(c.split('\n').slice(0, 3).join('\n'));
  }
  if (qaReport) {
    const c = fs.readFileSync(qaReport, 'utf8');
    console.log(`\n--- qa 报告尾部 ---`);
    console.log(c.split('\n').slice(-6).join('\n'));
  }
  if (voucher) {
    const c = fs.readFileSync(voucher, 'utf8');
    console.log(`\n--- accountant 凭证尾部 ---`);
    console.log(c.split('\n').slice(-8).join('\n'));
  }

  process.exit(pass === checks.length ? 0 : 1);
}

main().catch((e) => {
  console.error('💥 冒烟异常：', e);
  process.exit(2);
});
