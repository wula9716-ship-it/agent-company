// 任务编排器：用户发布任务 -> CEO 拆解 -> 经理并行推进 -> 执行层落地。
// 所有状态变更都通过 progressBus 广播给前端。
import { randomUUID } from 'crypto';
import {
  NODE_MAP,
  MANAGER_IDS,
  MANAGER_TEAMS,
  CompanyNode,
  TaskState,
  AgentStatus,
  MOTION_EVENTS,
  OFFICE_LAYOUT,
  OFFICE_POINTS,
} from './org.js';
import { bus } from './progressBus.js';
import { runAgent, chatBetween } from './agentRuntime.js';
import { resolveTools } from './tools.js';

// 模型解析：unified=全局统一；tiered=各 tier 用自己的默认模型（体现"接入不同大模型"）
function resolveModel(node: CompanyNode): string {
  const { modelPolicy, currentModel } = bus.state;
  if (modelPolicy === 'unified') return currentModel;
  return node.model;
}

function now() {
  return Date.now();
}

function makeTask(
  id: string,
  title: string,
  instruction: string,
  agentId: string,
  parentTaskId: string | null,
  model?: string,
): TaskState {
  return {
    id,
    title,
    instruction,
    agentId,
    parentTaskId,
    status: 'thinking',
    progress: 0,
    model,
    createdAt: now(),
    updatedAt: now(),
  };
}

function updateTask(t: TaskState, patch: Partial<TaskState>) {
  Object.assign(t, patch, { updatedAt: now() });
  bus.upsertTask(t);
}

// Part D：把 agentRuntime 的每个真实子步骤转成 agent:work 事件 + 进度留痕。
// 进度本身已由 runAgent 内部 onProgress 广播（真实步数计数），这里补语义事件与步骤日志，
// 保证「移动/工作只因真实进展而生」这条铁律在每一步都可追溯。
function stepReporter(agentId: string) {
  return (progress: number, note: string) => {
    // agent:work —— 该 agent 正在真实调模型干活（工位 typing，progress 随真实步数增长）
    bus.emitMotionEvent(MOTION_EVENTS.agentWork, agentId);
    bus.emitMotion(agentId, { activity: 'typing' });
    const node = NODE_MAP[agentId];
    bus.addLog('info', `⌨️ ${node?.name ?? agentId} · ${note}（${progress}%）`);
  };
}

// 从模型文本里尽量抠出第一个 JSON 对象
function extractJson(text: string): any | null {
  try {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

// ---- CEO 拆解 ----
function buildCeoPrompt(text: string): string {
  return (
    `老板（用户）发布的任务：\n"""${text}"""\n\n` +
    `请拆解为子任务并分配给三位经理：pm（产品/研发）、ops（运营）、fin（财务）。\n` +
    `只输出 JSON：{"plan":[{"assignee":"pm","subtask":"子任务标题","detail":"具体要求"}, ...]}`
  );
}

interface SubTask {
  assignee: string;
  subtask: string;
  detail: string;
}

// 模板兜底拆解：把同一任务按三条业务线各发一份
function templatePlan(text: string): SubTask[] {
  return [
    { assignee: 'pm', subtask: `「${text}」的产品/技术落地`, detail: '设计实现方案与技术排期' },
    { assignee: 'ops', subtask: `「${text}」的推广与增长`, detail: '策划内容与用户增长动作' },
    { assignee: 'fin', subtask: `「${text}」的成本与合规`, detail: '核算预算并评估合规风险' },
  ];
}

function parsePlan(ceoOut: string): SubTask[] | null {
  const obj = extractJson(ceoOut);
  if (!obj || !Array.isArray(obj.plan)) return null;
  const valid = obj.plan.filter(
    (p: any) => p && MANAGER_IDS.includes(p.assignee) && typeof p.subtask === 'string',
  );
  return valid.length ? valid : null;
}

// ---- 经理推进 ----
function buildManagerPrompt(sub: SubTask): string {
  return (
    `你负责推进子任务：「${sub.subtask}」。\n要求：${sub.detail}\n` +
    `先推进本条线，若需执行层动手，拆给团队成员并只输出 JSON：` +
    `{"summary":"你完成的部分","workerTasks":[{"assignee":"fe","task":"具体工作"}, ...]}`
  );
}

interface WorkerTask {
  assignee: string;
  task: string;
}

function templateManager(managerId: string, sub: SubTask): { summary: string; workerTasks: WorkerTask[] } {
  const team = MANAGER_TEAMS[managerId] || [];
  return {
    summary: `已完成本条线统筹：${sub.subtask}`,
    workerTasks: team.map((cid) => ({
      assignee: cid,
      task: `${sub.subtask} —— ${NODE_MAP[cid]?.title || cid} 负责落地`,
    })),
  };
}

function parseManager(mgrOut: string, managerId: string): { summary: string; workerTasks: WorkerTask[] } | null {
  const obj = extractJson(mgrOut);
  if (!obj) return null;
  const team = MANAGER_TEAMS[managerId] || [];
  const wt: WorkerTask[] = Array.isArray(obj.workerTasks)
    ? obj.workerTasks.filter((w: any) => w && team.includes(w.assignee) && typeof w.task === 'string')
    : [];
  const summary = typeof obj.summary === 'string' ? obj.summary : `已完成本条线统筹`;
  return { summary, workerTasks: wt };
}

function buildWorkerPrompt(task: string, sub: SubTask): string {
  return `上级经理交付的工作：${task}\n背景：${sub.subtask}。请直接给出可交付结果，简洁务实。`;
}

// ---- 单条经理支线的执行（含其执行层）----
async function runManagerBranch(sub: SubTask) {
  const manager = NODE_MAP[sub.assignee];
  if (!manager) return;

  const mTask = makeTask(randomUUID(), sub.subtask, sub.detail, manager.id, null, resolveModel(manager));
  bus.setAgentStatus(manager.id, 'working', mTask.id);
  updateTask(mTask, { status: 'working' as AgentStatus });
  // agent:work —— 经理真实推进本条线
  bus.emitMotionEvent(MOTION_EVENTS.agentWork, manager.id);

  const mOut = await runAgent(manager, buildManagerPrompt(sub), resolveModel(manager), {
    onStep: stepReporter(manager.id),
  });
  const dec = parseManager(mOut, manager.id) || templateManager(manager.id, sub);

  // 执行层并行/顺序落地（这里顺序，日志更清晰）
  for (const wt of dec.workerTasks) {
    const worker = NODE_MAP[wt.assignee];
    if (!worker) continue;
    const wTask = makeTask(randomUUID(), wt.task, wt.task, worker.id, mTask.id, resolveModel(worker));
    bus.setAgentStatus(worker.id, 'working', wTask.id);
    updateTask(wTask, { status: 'working' as AgentStatus });

    // task:assigned —— 执行层走向经理工位接活，到达时标记与经理交流，随后折返自己工位 typing
    const mDesk = OFFICE_LAYOUT[manager.id];
    const wDesk = OFFICE_LAYOUT[worker.id];
    bus.emitMotionEvent(MOTION_EVENTS.taskAssigned, worker.id);
    bus.walkTo(
      worker.id,
      mDesk.deskX,
      mDesk.deskY,
      'talking',
      {
        talkingWith: manager.id,
        onArrive: () => bus.emitMotionEvent(MOTION_EVENTS.agentCommunicate, worker.id),
        returnTo: { x: wDesk.deskX, y: wDesk.deskY, activity: 'typing' },
      },
    );
    // agent:work —— 真实调模型干活（在工位 typing/thinking，progress 增长）
    bus.emitMotionEvent(MOTION_EVENTS.agentWork, worker.id);

    // T1/T2 工具化改造：若 worker 声明了工具，解析为真实 Tool[] 并连同 taskId 传入
    // runAgent，驱动「模型返回 tool_call → 本地执行 → 结果回灌」闭环。
    // 未声明工具的 Agent 不传 tools，行为完全不变。
    const workerTools = resolveTools(NODE_MAP[wt.assignee]?.tools);
    const workerInstruction = workerTools.length
      ? (() => {
          const toolList = workerTools.map((t) => t.name).join('、');
          return (
            `${buildWorkerPrompt(wt.task, sub)}\n\n` +
            `注意：你已配备以下工具：${toolList}。` +
            `请优先用这些真实工具产出可交付物——例如 write_file 写真实文件、run_command 跑命令/测试、` +
            `db_query 查账务库、web_search 检索素材、read_file 读文件、browser_navigate 实地调研。` +
            `最终用纯文本简要说明你做了什么。`
          );
        })()
      : buildWorkerPrompt(wt.task, sub);
    const wOut = await runAgent(worker, workerInstruction, resolveModel(worker), {
      onStep: stepReporter(worker.id),
      ...(workerTools.length ? { tools: workerTools, taskId: wTask.id } : {}),
    });
    updateTask(wTask, { status: 'done' as AgentStatus, progress: 100, result: wOut });
    bus.setAgentStatus(worker.id, 'done', wTask.id);
    // agent:done —— 走回工位 idle
    bus.emitMotionEvent(MOTION_EVENTS.agentDone, worker.id);
    bus.walkTo(worker.id, wDesk.deskX, wDesk.deskY, 'idle');
    bus.addLog('success', `✅ ${worker.name} 完成：${wt.task.slice(0, 24)}`);
  }

  updateTask(mTask, { status: 'done' as AgentStatus, progress: 100, result: dec.summary });
  bus.setAgentStatus(manager.id, 'done', mTask.id);
  // agent:done —— 经理走回工位 idle
  bus.emitMotionEvent(MOTION_EVENTS.agentDone, manager.id);
  const mDesk2 = OFFICE_LAYOUT[manager.id];
  bus.walkTo(manager.id, mDesk2.deskX, mDesk2.deskY, 'idle');
  bus.addLog('success', `✅ ${manager.name} 完成本条线`);
}

// ---- 总入口 ----
export async function dispatchTask(text: string) {
  if (!text || !text.trim()) return;
  bus.setMeta({ running: true });
  bus.resetAgents();
  bus.addLog('info', `📋 收到老板任务：${text.slice(0, 40)}${text.length > 40 ? '…' : ''}`);

  // task:received —— CEO 在自己工位开始思考拆解
  bus.emitMotionEvent(MOTION_EVENTS.taskReceived, 'ceo');
  bus.emitMotion('ceo', { activity: 'thinking' });

  const ceo = NODE_MAP['ceo'];
  const rootTask = makeTask(randomUUID(), 'CEO 任务拆解', text, 'ceo', null, resolveModel(ceo));
  bus.setAgentStatus('ceo', 'working', rootTask.id);
  updateTask(rootTask, { status: 'working' as AgentStatus });

  const ceoOut = await runAgent(ceo, buildCeoPrompt(text), resolveModel(ceo), {
    onStep: (progress, note) => {
      // CEO 拆解阶段：思考态 + 真实步骤留痕（不发 agent:work 的 typing，保持 thinking）
      bus.emitMotionEvent(MOTION_EVENTS.agentWork, 'ceo');
      bus.addLog('info', `🧠 CEO · ${note}（${progress}%）`);
    },
  });
  const plan = parsePlan(ceoOut) || templatePlan(text);
  updateTask(rootTask, { status: 'done' as AgentStatus, progress: 100, result: `拆解完成，下发 ${plan.length} 条业务线` });
  bus.setAgentStatus('ceo', 'done', rootTask.id);
  bus.emitMotion('ceo', { activity: 'idle' });
  bus.addLog('info', `🧠 CEO 拆解完成，下发 ${plan.length} 条经理线`);

  // task:delegated —— 各经理走向 CEO 工位接活（到达标记交流，随后折返自己工位 typing）
  for (const sub of plan) {
    const mDesk = OFFICE_LAYOUT[sub.assignee];
    if (!mDesk) continue;
    bus.emitMotionEvent(MOTION_EVENTS.taskDelegated, sub.assignee);
    bus.walkTo(
      sub.assignee,
      OFFICE_POINTS.ceoOffice.x,
      OFFICE_POINTS.ceoOffice.y,
      'talking',
      {
        talkingWith: 'ceo',
        onArrive: () => bus.emitMotionEvent(MOTION_EVENTS.agentCommunicate, sub.assignee),
        returnTo: { x: mDesk.deskX, y: mDesk.deskY, activity: 'typing' },
      },
    );
  }

  // 经理线并行推进（真实节点内部继续 emit 移动事件，见 runManagerBranch）
  await Promise.all(plan.map((sub) => runManagerBranch(sub)));

  // company:done —— 全员 idle，可加庆祝动画
  bus.emitMotionEvent(MOTION_EVENTS.companyDone, 'ceo');
  bus.setAllIdle();
  bus.setMeta({ running: false });
  bus.addLog('success', '🎉 一人公司全员收工，任务全部完成');
}

// ============ 双模型互聊入口（Part E）============
// 本函数即「合适节点」：在 orchestrator 内调用 Part E 的 chatBetween，
// chatBetween 内部每回合前调用 bus.emitMotion 发 agent:communicate
// （A 走向 B 工位，talkingWith=B.id，双方 activity='talking'），
// 回合结束各自 emit agent:work / agent:done。
// 复用 Part C 同一套 walkTo/emitMotion helper，无需新增事件名。
export async function dispatchChat(aId: string, bId: string, topic: string, rounds = 3) {
  if (bus.state.running) {
    bus.addLog('warn', '⚠️ 已有任务执行中，忽略本次互聊请求');
    return;
  }
  bus.setMeta({ running: true });
  bus.resetAgents();
  bus.addLog(
    'info',
    `💬 双模型互聊启动：${NODE_MAP[aId]?.name ?? aId}（ProviderA）↔ ${NODE_MAP[bId]?.name ?? bId}（ProviderB），主题「${topic.slice(0, 30)}」`,
  );
  try {
    await chatBetween(aId, bId, topic, rounds);
  } catch (e: any) {
    bus.addLog('error', `互聊异常：${e?.message || e}`);
  }
  // company:done —— 全员 idle，可加庆祝动画
  bus.emitMotionEvent(MOTION_EVENTS.companyDone, 'ceo');
  bus.setAllIdle();
  bus.setMeta({ running: false });
  bus.addLog('success', '💬 双模型互聊结束，全员回工位');
}
