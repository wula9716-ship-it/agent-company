// 验证「真实模型路径」闭环逻辑：断网环境下用桩 fetch 模拟 Gemini 返回 JSON 工具指令，
// 让 runWithTools + extractToolCall + 真实 write_file 完整跑一遍（仅网络层被替换）。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { runAgent } from '../server/agentRuntime.js';
import { toolsRegistry } from '../server/tools.js';
import { NODE_MAP } from '../server/org.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

// 1) 把 .env 的 GEMINI_API_KEY 注入，使 hasKey() 为真、走 Gemini 分支
const envRaw = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');
const km = envRaw.match(/GEMINI_API_KEY=(\S+)/);
if (km) process.env.GEMINI_API_KEY = km[1];

// 2) 桩 fetch：第 1 次返回 JSON 工具指令，第 2 次返回纯文本（最终交付）
let callN = 0;
const REAL_CODE = `import React from 'react';\nexport function App(){ return <div>硬件价格雷达</div>; }\n`;
(globalThis as any).fetch = async (_url: string, _opts: any) => {
  callN += 1;
  let content: string;
  if (callN === 1) {
    content = '```json\n' + JSON.stringify({ tool: 'write_file', args: { path: 'App.tsx', content: REAL_CODE } }) + '\n```';
  } else {
    content = '已完成：已通过 write_file 写入 App.tsx。';
  }
  return {
    ok: true,
    status: 200,
    text: async () => '',
    json: async () => ({ choices: [{ message: { content } }] }),
  };
};

const TASK_ID = 't1-realpath-' + Date.now().toString(36);

async function main() {
  const fe = NODE_MAP['fe'];
  const instruction = '做一个硬件价格雷达小程序的 MVP。请用 write_file 产出源码文件。';
  console.log('=== 真实模型路径闭环（桩 fetch 模拟 Gemini），taskId =', TASK_ID, '===');
  const result = await runAgent(fe, instruction, fe.model, {
    tools: [toolsRegistry.write_file],
    taskId: TASK_ID,
    onStep: (p, n) => console.log(`  [step ${p}%] ${n}`),
  });
  console.log('=== runAgent 返回 ===');
  console.log(result);

  const dir = path.join(ROOT, 'data', 'tasks', TASK_ID);
  console.log('\n=== 工作区:', dir, '===');
  if (fs.existsSync(dir)) {
    const files = fs.readdirSync(dir);
    console.log('文件:', files);
    const fp = path.join(dir, 'App.tsx');
    if (fs.existsSync(fp)) {
      console.log('--- App.tsx 内容 ---');
      console.log(fs.readFileSync(fp, 'utf8'));
      const okContent = fs.readFileSync(fp, 'utf8').includes('硬件价格雷达');
      console.log('✅ 文件内容真实含交付物:', okContent);
    }
  } else {
    console.log('❌ 工作区目录不存在');
  }
  console.log('\nfake fetch 调用次数:', callN, '(应为 2：一次工具调用 + 一次最终文本)');
}
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
