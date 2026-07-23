import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { runAgent } from '../server/agentRuntime.js';
import { toolsRegistry } from '../server/tools.js';
import { NODE_MAP } from '../server/org.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const TASK_ID = 't1-fe-demo-' + Date.now().toString(36);

async function main() {
  const fe = NODE_MAP['fe'];
  const instruction =
    '做一个硬件价格雷达小程序的 MVP。\n\n注意：你已配备 write_file 工具，请直接用该工具把最终交付物写成真实源码文件（如 PriceRadar.tsx），再用纯文本简要说明。';
  console.log('=== 启动 fe 工具闭环，taskId =', TASK_ID, '===');
  const result = await runAgent(fe, instruction, fe.model, {
    tools: [toolsRegistry.write_file],
    taskId: TASK_ID,
    onStep: (p, n) => console.log(`  [step ${p}%] ${n}`),
  });
  console.log('=== runAgent 返回（前 600 字）===');
  console.log(result.slice(0, 600));

  const dir = path.join(ROOT, 'data', 'tasks', TASK_ID);
  console.log('\n=== 任务工作区目录:', dir, '===');
  if (fs.existsSync(dir)) {
    const entries = fs.readdirSync(dir, { recursive: true } as any);
    const files = (Array.isArray(entries) ? entries : [entries]).map(String);
    console.log('写入的文件:', files);
    for (const f of files) {
      const fp = path.join(dir, f);
      if (fs.statSync(fp).isFile()) {
        console.log(`\n--- ${f}（前 800 字符）---`);
        console.log(fs.readFileSync(fp, 'utf8').slice(0, 800));
      }
    }
  } else {
    console.log('⚠️ 工作区目录不存在（fe 未写入文件）');
  }

  // 路径护栏测试
  console.log('\n=== 路径护栏测试 ===');
  try {
    await toolsRegistry.write_file.run({ path: '../escape.ts', content: 'evil' }, { taskId: TASK_ID });
    console.log('❌ 护栏失败：../ 路径竟被允许');
  } catch (e: any) {
    console.log('✅ 护栏生效，拒绝 ../ ：', e.message);
  }
  try {
    await toolsRegistry.write_file.run(
      { path: 'C:/Windows/System32/evil.ts', content: 'evil' },
      { taskId: TASK_ID },
    );
    console.log('❌ 护栏失败：绝对路径竟被允许');
  } catch (e: any) {
    console.log('✅ 护栏生效，拒绝绝对路径：', e.message);
  }
}
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
