// db-free 冒烟：验证 Part E 双模型互聊的核心链路。
// 关键：只 import orchestrator / progressBus（二者都不 import db），
// 绝不 import index.ts / db.ts，因此不会触发 better-sqlite3 的 Node24 雷。
import { dispatchChat } from '../server/orchestrator.js';
import { bus } from '../server/progressBus.js';

async function main() {
  console.log('▶ 启动双模型互聊冒烟（mock provider，不 import db）…\n');

  await dispatchChat('pm', 'ops', '我们该怎么给硬件价格雷达小程序做冷启动？', 2);

  const chatTask = Object.values(bus.state.tasks).find(
    (t: any) => t.title.includes('双模型互聊'),
  ) as any;
  if (!chatTask) {
    console.error('❌ 未生成互聊任务');
    process.exit(1);
  }

  const ta = chatTask;
  const comm = bus.state.log.filter((l: any) => l.text.includes('agent:communicate')).length;
  const rounds = (ta.result.match(/第\d+轮/g) || []).length;

  console.log('✅ 互聊任务：', ta.title);
  console.log('   最终进度：', ta.progress + '%');
  console.log('   agent:communicate 事件：', comm, '次');
  console.log('   对话片段数（第N轮）：', rounds);
  console.log('\n---- 对话节选 ----');
  console.log(ta.result.slice(0, 720));

  // 断言：每回合 A/B 各 emit 2 次 communicate（开始 + 到达），2 轮 ≥ 4 次
  if (comm < 4) {
    console.error('\n❌ agent:communicate 事件不足（应每轮 ≥ 4 次）');
    process.exit(1);
  }
  if (ta.progress !== 100) {
    console.error('\n❌ 最终进度非 100%（真实回合计数应到满）');
    process.exit(1);
  }
  if (rounds < 2) {
    console.error('\n❌ 对话轮数不足');
    process.exit(1);
  }

  console.log('\n🎉 冒烟通过：chatBetween 在 orchestrator.dispatchChat 内按真实回合驱动 motion（agent:communicate）并写入任务日志。');
  process.exit(0);
}

main().catch((e) => {
  console.error('❌ 冒烟异常：', e);
  process.exit(1);
});
