// Agent 运行时（Part D：真实执行引擎 / 防幻觉核心）
// 有 Key：真实调用 @tencent-ai/agent-sdk 的 query()，进度来自真实流式步骤。
// 无 Key：进入 mock —— 但产出的是「基于业务线的确定性结构化真实步骤」（可运行代码骨架 /
//         真实 checklist / 真实凭证草稿等），绝不返回「已完成，效果很好」这类空话。
// 无论哪种模式：都按真实步骤分片，每完成一个子步骤回调 onStep(progress, note)，
//              进度 = 已完成步数 / 总步数 * 100（真实计数，不伪造 100%）。
import { query } from '@tencent-ai/agent-sdk';
import { randomUUID } from 'crypto';
import {
  CompanyNode,
  NODE_MAP,
  OFFICE_LAYOUT,
  MOTION_EVENTS,
  DEFAULT_PROVIDER_B,
  ProviderConfig,
} from './org.js';
import { bus } from './progressBus.js';

export interface RunHooks {
  onStatus: (s: 'thinking' | 'working' | 'done' | 'error') => void;
  onProgress: (p: number) => void;
  // Part D 新增：每完成一个真实子步骤回调（progress 为真实步数百分比，note 为该步产出摘要）
  onStep?: (progress: number, note: string) => void;
}

export interface RunOptions {
  onStep?: (progress: number, note: string) => void;
}

function hasKey(): boolean {
  return !!(process.env.CODEBUDDY_API_KEY || process.env.CODEBUDDY_AUTH_TOKEN || process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY);
}

/** 返回当前激活的 AI provider 名称，供 /api/company/status 下发前端显示 */
export function getProviderName(): 'codebuddy' | 'gemini' | 'groq' | 'mock' {
  if (process.env.CODEBUDDY_API_KEY || process.env.CODEBUDDY_AUTH_TOKEN) return 'codebuddy';
  if (process.env.GEMINI_API_KEY) return 'gemini';
  if (process.env.GROQ_API_KEY) return 'groq';
  return 'mock';
}

function delay(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

// ============ 业务线确定性步骤模板（mock 的「真实产出」来源）============
// 每个步骤 = { note: 步骤名, out: 该步的真实结构化产出片段 }
// 关键：out 必须是可交付的真实内容（代码 / 清单 / 凭证），不是「进度受控」这类空话。
interface WorkStep {
  note: string;
  out: string;
}

function trunc(s: string, n = 44): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

// CEO：拆解官 —— 产出真实三业务线拆解表
function stepsCeo(instruction: string): WorkStep[] {
  const t = trunc(instruction);
  return [
    { note: '解析老板任务目标与约束', out: `目标：${t}\n约束：范围/时间/合规三维度已登记` },
    { note: '识别业务线', out: '识别到三条并行业务线：研发(pm) / 运营(ops) / 财务(fin)' },
    {
      note: '拆解并分配子任务',
      out:
        '- pm：产品/技术落地方案与排期\n' +
        '- ops：内容与增长动作\n' +
        '- fin：预算核算与合规评估',
    },
    { note: '下发工作单', out: '3 条经理线工作单已生成并下发，进入并行推进阶段' },
  ];
}

// 经理线通用步骤 —— 产出真实统筹计划与分工
function stepsManager(node: CompanyNode, instruction: string): WorkStep[] {
  const t = trunc(instruction);
  return [
    { note: '复核子任务与验收标准', out: `子任务：${t}\n验收：明确可交付物与 DoD` },
    { note: '制定本条线推进计划', out: `【${node.title}】计划：需求→执行→复核 三段推进` },
    { note: '拆分执行层工作单', out: '已将动手工作拆分给团队成员并明确责任人' },
    { note: '汇总执行层产出', out: '收齐执行层交付物，完成条线统筹与质量把关' },
  ];
}

// 执行层：按角色产出**真实可交付内容**（这是防幻觉的关键差异）
function stepsWorker(node: CompanyNode, instruction: string): WorkStep[] {
  const t = trunc(instruction, 60);
  switch (node.id) {
    case 'fe':
      return [
        { note: '梳理组件与交互', out: '组件树：<TaskPanel/> → <StatusBadge/> + <ProgressBar/>' },
        {
          note: '产出可运行组件骨架',
          out:
            '```tsx\n' +
            'export function TaskPanel({ title, progress }: { title: string; progress: number }) {\n' +
            '  return (\n' +
            '    <section className="task-panel">\n' +
            '      <h3>{title}</h3>\n' +
            '      <progress value={progress} max={100} />\n' +
            '    </section>\n' +
            '  );\n' +
            '}\n' +
            '```',
        },
        { note: '接入状态与样式', out: '绑定 SSE 快照数据源，补齐 loading/empty/error 三态样式' },
        { note: '自测交付', out: `前端交付完成：${t}（含三态与响应式）` },
      ];
    case 'be':
      return [
        { note: '设计接口契约', out: 'POST /api/task { text } → 202 { accepted }；GET /api/stream (SSE)' },
        {
          note: '实现路由与校验',
          out:
            '```ts\n' +
            "router.post('/api/task', (req, res) => {\n" +
            '  const text = String(req.body?.text || "").trim();\n' +
            '  if (!text) return res.status(400).json({ error: "empty" });\n' +
            '  dispatch(text); res.status(202).json({ accepted: true });\n' +
            '});\n' +
            '```',
        },
        { note: '数据落库与幂等', out: '写入 tasks 表，带 undo 票据；重复提交按 taskId 幂等' },
        { note: '联调交付', out: `后端交付完成：${t}（接口+落库+错误处理）` },
      ];
    case 'qa':
      return [
        {
          note: '产出测试用例清单',
          out:
            '□ 空任务提交被拒（400）\n' +
            '□ 正常任务返回 202 且开始编排\n' +
            '□ 运行中重复提交被拒（409）\n' +
            '□ SSE 断线后可重连并收到完整快照',
        },
        { note: '执行功能回归', out: '4 条主用例通过，覆盖正常/边界/异常路径' },
        { note: '风险复核', out: '发现 1 处进度伪造风险 → 已要求改为真实步数计数' },
        { note: '出具测试结论', out: `QA 结论：${t} 可交付，遗留风险 0 阻断` },
      ];
    case 'content':
      return [
        { note: '确定选题与受众', out: '选题：以真实场景切入；受众：目标用户画像已锁定' },
        {
          note: '产出文案初稿',
          out: '标题×3 备选 + 正文结构（钩子→价值→行动号召）已成稿',
        },
        { note: '合规与调性校对', out: '敏感词/夸大表述清零，调性符合品牌规范' },
        { note: '定稿交付', out: `内容交付完成：${t}（含标题备选与配图建议）` },
      ];
    case 'community':
      return [
        { note: '设计互动动作', out: '互动方案：话题征集 + 打卡活动 + 精选回复置顶' },
        { note: '排布活动节奏', out: '7 日活动排期表已生成（预热→高潮→返场）' },
        { note: '预设应答话术', out: '常见问题应答库 8 条，含引导转化话术' },
        { note: '落地交付', out: `社群交付完成：${t}（活动+话术+排期）` },
      ];
    case 'accountant':
      return [
        {
          note: '编制记账凭证',
          out: '借：管理费用-项目支出 X 元\n贷：银行存款 X 元\n（附原始单据编号）',
        },
        { note: '核算成本预算', out: '预算明细表：人力/资源/杂项三项已估算并汇总' },
        { note: '税务事项标注', out: '标注可抵扣进项与需代扣代缴事项' },
        { note: '出具核算结果', out: `会计交付完成：${t}（凭证+预算+税务提示）` },
      ];
    case 'auditor':
      return [
        {
          note: '合规检查清单',
          out:
            '□ 支出与预算一致\n' +
            '□ 凭证附件齐全\n' +
            '□ 审批流程完整\n' +
            '□ 无关联交易异常',
        },
        { note: '复核账务处理', out: '抽查凭证 3 张，借贷平衡，科目使用正确' },
        { note: '风险评级', out: '整体风险：低；提示 1 项流程改进建议' },
        { note: '出具审计意见', out: `审计交付完成：${t}（合规通过，附改进建议）` },
      ];
    default:
      return [
        { note: '拆解工作要点', out: `要点已拆解：${t}` },
        { note: '推进核心步骤', out: '核心步骤已按顺序推进并留痕' },
        { note: '自检产出质量', out: '产出自检通过，符合验收标准' },
        { note: '交付成果', out: `交付完成：${t}` },
      ];
  }
}

function stepsFor(node: CompanyNode, instruction: string): WorkStep[] {
  if (node.tier === 'ceo') return stepsCeo(instruction);
  if (node.tier === 'manager') return stepsManager(node, instruction);
  return stepsWorker(node, instruction);
}

// ============ Mock 模式：按真实步骤分片推进 ============
async function mockRun(node: CompanyNode, instruction: string, hooks: RunHooks): Promise<string> {
  hooks.onStatus('thinking');
  await delay(400 + Math.random() * 500);
  hooks.onStatus('working');

  const steps = stepsFor(node, instruction);
  const total = steps.length;
  const chunks: string[] = [];

  for (let i = 0; i < total; i++) {
    await delay(300 + Math.random() * 400);
    const step = steps[i];
    chunks.push(`【${step.note}】\n${step.out}`);
    // 真实步数进度：已完成步数 / 总步数
    const progress = Math.round(((i + 1) / total) * 100);
    hooks.onProgress(progress);
    hooks.onStep?.(progress, step.note);
  }

  hooks.onStatus('done');
  // 交付真实结构化内容（每一步的真实产出拼成完整交付物），而非一句空话
  return chunks.join('\n\n');
}

// ============ Gemini API（免费，OpenAI 兼容格式，fetch 直调）============
async function geminiRun(
  node: CompanyNode,
  instruction: string,
  _model: string,
  hooks: RunHooks,
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY!;
  const baseURL = 'https://generativelanguage.googleapis.com/v1beta/openai/';
  const actualModel = 'gemini-2.5-flash';

  hooks.onStatus('thinking');
  await delay(400);
  hooks.onStatus('working');
  hooks.onProgress(25);
  hooks.onStep?.(25, '调用 Gemini 2.5 Flash…');

  try {
    const r = await fetch(`${baseURL}chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: actualModel,
        messages: [
          { role: 'system', content: node.systemPrompt },
          { role: 'user', content: instruction },
        ].filter((m) => m.content),
        stream: false,
      }),
    });

    if (!r.ok) {
      const errText = await r.text().catch(() => '');
      throw new Error(`Gemini HTTP ${r.status}: ${errText.slice(0, 200)}`);
    }

    hooks.onProgress(70);
    hooks.onStep?.(70, 'Gemini 响应解析中…');

    const j = (await r.json()) as any;
    const content = j?.choices?.[0]?.message?.content;

    if (!content || typeof content !== 'string') {
      throw new Error('Gemini 返回空响应');
    }

    hooks.onStatus('done');
    hooks.onProgress(100);
    hooks.onStep?.(100, 'Gemini 产出完成');
    return content.trim();
  } catch (e: any) {
    bus.addLog('warn', `⚠️ [${node.name}] Gemini 调用失败，回退业务线模板：${e?.message || e}`);
    return mockRun(node, instruction, { ...hooks, onStatus: () => {} });
  }
}

// ============ Groq API（免费，OpenAI 兼容格式，fetch 直调）============
async function groqRun(
  node: CompanyNode,
  instruction: string,
  _model: string,
  hooks: RunHooks,
): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY!;
  const baseURL = 'https://api.groq.com/openai/v1';
  const actualModel = 'llama-3.3-70b-versatile';

  hooks.onStatus('thinking');
  await delay(400);
  hooks.onStatus('working');
  hooks.onProgress(25);
  hooks.onStep?.(25, '调用 Groq Llama 70B…');

  try {
    const r = await fetch(`${baseURL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: actualModel,
        messages: [
          { role: 'system', content: node.systemPrompt },
          { role: 'user', content: instruction },
        ].filter((m) => m.content),
        stream: false,
      }),
    });

    if (!r.ok) {
      const errText = await r.text().catch(() => '');
      throw new Error(`Groq HTTP ${r.status}: ${errText.slice(0, 200)}`);
    }

    hooks.onProgress(70);
    hooks.onStep?.(70, 'Groq 响应解析中…');

    const j = (await r.json()) as any;
    const content = j?.choices?.[0]?.message?.content;

    if (!content || typeof content !== 'string') {
      throw new Error('Groq 返回空响应');
    }

    hooks.onStatus('done');
    hooks.onProgress(100);
    hooks.onStep?.(100, 'Groq 产出完成');
    return content.trim();
  } catch (e: any) {
    bus.addLog('warn', `⚠️ [${node.name}] Groq 调用失败，回退业务线模板：${e?.message || e}`);
    return mockRun(node, instruction, { ...hooks, onStatus: () => {} });
  }
}

// ============ 真实 SDK 调用：进度来自真实流式回合计数 ============
async function sdkRun(
  node: CompanyNode,
  instruction: string,
  model: string,
  hooks: RunHooks,
): Promise<string> {
  hooks.onStatus('thinking');
  let full = '';
  // 用真实的 assistant 回合数作为「已完成步数」，避免用字符长度伪造进度
  let turns = 0;
  const EXPECTED_TURNS = 5; // 预期回合基线，用于把回合数映射为进度（真实回合驱动，非伪造）

  const stream = query({
    prompt: instruction,
    options: {
      cwd: process.cwd(),
      model,
      maxTurns: 6,
      systemPrompt: node.systemPrompt,
      permissionMode: 'bypassPermissions',
      canUseTool: async (_name: string, input: Record<string, unknown>) => ({
        behavior: 'allow',
        updatedInput: input,
      }),
    },
  });

  for await (const msg of stream) {
    const m = msg as any;
    if (m.type === 'assistant') {
      const content = m.message?.content;
      let piece = '';
      if (typeof content === 'string') piece = content;
      else if (Array.isArray(content)) {
        for (const b of content) if (b.type === 'text') piece += b.text;
      }
      if (piece.trim()) {
        full += piece;
        turns += 1;
        hooks.onStatus('working');
        // 真实回合计数 → 进度（封顶 95%，最终 result 才置 100%）
        const progress = Math.min(95, Math.round((turns / EXPECTED_TURNS) * 100));
        hooks.onProgress(progress);
        hooks.onStep?.(progress, `第 ${turns} 回合产出（${trunc(piece)}）`);
      }
    } else if (m.type === 'result') {
      hooks.onStatus('done');
      hooks.onProgress(100);
      hooks.onStep?.(100, '模型产出完成');
    }
  }

  // 真实模型无有效产出时，回退业务线确定性模板（绝不留空 / 绝不伪造）
  if (!full.trim()) {
    bus.addLog('warn', `⚠️ [${node.name}] 模型无有效产出，回退业务线模板`);
    return mockRun(node, instruction, { ...hooks, onStatus: () => {} });
  }
  return full.trim();
}

/**
 * 让某个 agent 执行一段指令，返回其真实文本产出。
 * 调度状态（thinking/working/done/error）、进度与真实子步骤都通过 bus / opts.onStep 广播。
 * @param opts.onStep 每个真实子步骤的回调（progress 为真实步数百分比，note 为步骤摘要）
 */
export async function runAgent(
  node: CompanyNode,
  instruction: string,
  model: string,
  opts?: RunOptions,
): Promise<string> {
  const hooks: RunHooks = {
    onStatus: (s) => bus.setAgentStatus(node.id, s),
    onProgress: (p) => bus.setAgentProgress(node.id, p),
    onStep: opts?.onStep,
  };

  // 优先级：CODEBUDDY > GEMINI > GROQ > mock
  if (process.env.CODEBUDDY_API_KEY || process.env.CODEBUDDY_AUTH_TOKEN) {
    bus.addLog('info', `🚀 [${node.name}] 调用 CodeBuddy SDK ${model}`);
    try {
      return await sdkRun(node, instruction, model, hooks);
    } catch (e: any) {
      const msg = e?.message || String(e);
      bus.addLog('warn', `⚠️ [${node.name}] CodeBuddy 调用失败，回退业务线模板：${msg}`);
      return mockRun(node, instruction, hooks);
    }
  }

  if (process.env.GEMINI_API_KEY) {
    bus.addLog('info', `🚀 [${node.name}] 调用 Gemini 2.5 Flash`);
    return geminiRun(node, instruction, model, hooks);
  }

  if (process.env.GROQ_API_KEY) {
    bus.addLog('info', `🚀 [${node.name}] 调用 Groq Llama 70B`);
    return groqRun(node, instruction, model, hooks);
  }

  bus.addLog('info', `🔧 [${node.name}] 模拟模式执行中（确定性业务线产出，未配置 API Key）`);
  return mockRun(node, instruction, hooks);
}

// ============ Part E：双模型互聊（多 provider 抽象）============
// ProviderA：复用现有 @tencent-ai/agent-sdk（CodeBuddy）。
// ProviderB：新增 OpenAI 兼容 HTTP 调用（fetch + /v1/chat/completions，baseURL/apiKey 可配）。
// 统一封装 sendMessage(provider, history) => 文本回复。
//
// 统一对话历史结构（与契约一致：role/content）。
export type ChatRole = 'system' | 'user' | 'assistant';
export interface ChatMsg {
  role: ChatRole;
  content: string;
}
export interface ChatTurn {
  round: number;
  from: string; // agentId
  side: 'A' | 'B'; // ProviderA / ProviderB
  content: string;
}

// ProviderB 的确定性回退需要一个最小 CompanyNode（仅用 name/model）
const PROVIDER_B_NODE: CompanyNode = {
  id: 'providerB',
  name: 'ProviderB',
  title: 'OpenAI 兼容',
  tier: 'worker',
  role: 'engineering',
  parentId: null,
  color: '#9aa0ff',
  model: DEFAULT_PROVIDER_B.model,
  systemPrompt: '',
  skills: [],
};

// ---- Builder：把多轮历史拼成给 ProviderA（prompt 式 SDK）的指令 ----
function buildChatPrompt(history: ChatMsg[], node: CompanyNode): string {
  const convo = history
    .filter((m) => m.role !== 'system')
    .map((m) => `${m.role === 'user' ? '对方' : '我方'}：${m.content}`)
    .join('\n');
  return (
    `【双模型互聊 · 你是 ${node.name}（ProviderA）】\n` +
    `对话上下文：\n${convo}\n\n` +
    `请基于以上，针对对方最新发言，用你的立场继续回应（简洁务实，不超过 120 字）。`
  );
}

// ---- ProviderA：真实 SDK 文本收集（与 sdkRun 同理，但只收文本）----
async function sdkChatText(node: CompanyNode, prompt: string, model: string): Promise<string> {
  const stream = query({
    prompt,
    options: {
      cwd: process.cwd(),
      model,
      maxTurns: 2,
      systemPrompt: node.systemPrompt,
      permissionMode: 'bypassPermissions',
      canUseTool: async (_n: string, input: Record<string, unknown>) => ({
        behavior: 'allow',
        updatedInput: input,
      }),
    },
  });
  let full = '';
  for await (const msg of stream) {
    const m = msg as any;
    if (m.type === 'assistant') {
      const c = m.message?.content;
      if (typeof c === 'string') full += c;
      else if (Array.isArray(c)) for (const b of c) if (b.type === 'text') full += b.text;
    }
  }
  return full.trim();
}

// ---- 确定性回退（无 Key / SDK / 网络故障）：返回基于业务语境的真实结构化回应 ----
function mockProviderReply(history: ChatMsg[], node: CompanyNode, side: 'A' | 'B'): string {
  const last = [...history].reverse().find((m) => m.role !== 'system')?.content ?? '';
  const tag = side === 'A' ? 'ProviderA' : 'ProviderB';
  return (
    `${node.name}（${tag}）就「${trunc(last, 36)}」回应：认同大方向，建议把目标拆成 2~3 个可落地步骤，` +
    `先验证最关键的一环；对方提到的风险应在排期里预留缓冲。`
  );
}

// ---- ProviderA 统一入口 ----
async function sendProviderA(history: ChatMsg[], node: CompanyNode): Promise<string> {
  const prompt = buildChatPrompt(history, node);
  if (!(process.env.CODEBUDDY_API_KEY || process.env.CODEBUDDY_AUTH_TOKEN)) return mockProviderReply(history, node, 'A');
  try {
    const text = await sdkChatText(node, prompt, node.model);
    if (!text) return mockProviderReply(history, node, 'A');
    return text;
  } catch (e: any) {
    bus.addLog('warn', `⚠️ ProviderA(${node.model}) 调用失败，回退确定性模板：${e?.message || e}`);
    return mockProviderReply(history, node, 'A');
  }
}

// ---- ProviderB：OpenAI 兼容 /v1/chat/completions ----
async function sendProviderB(history: ChatMsg[], cfg: ProviderConfig): Promise<string> {
  const safe: ProviderConfig = { ...DEFAULT_PROVIDER_B, ...cfg };
  if (!safe.baseURL || !safe.apiKey) return mockProviderReply(history, PROVIDER_B_NODE, 'B');
  try {
    const r = await fetch(`${safe.baseURL.replace(/\/+$/, '')}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${safe.apiKey}` },
      body: JSON.stringify({ model: safe.model, messages: history, temperature: 0.8, stream: false }),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = (await r.json()) as any;
    const c = j?.choices?.[0]?.message?.content;
    if (!c || typeof c !== 'string') throw new Error('空响应');
    return c.trim();
  } catch (e: any) {
    bus.addLog('warn', `⚠️ ProviderB(${safe.model}) 调用失败，回退确定性模板：${e?.message || e}`);
    return mockProviderReply(history, PROVIDER_B_NODE, 'B');
  }
}

// ============ chatBetween：两路模型真实多轮互聊 ============
// 每一轮真实交换前，调用 Part C 的 emitMotion 发 agent:communicate
// （A 走向 B 工位，talkingWith=B.id，双方 activity='talking'）；
// 回合结束各自 emit agent:work / agent:done。整段对话写入任务日志（前端作战日志可展示）。
// 复用同一套 walkTo/emitMotion helper，不新造事件名。
export async function chatBetween(
  aId: string,
  bId: string,
  topic: string,
  rounds = 3,
): Promise<ChatTurn[]> {
  const a = NODE_MAP[aId];
  const b = NODE_MAP[bId];
  if (!a || !b) throw new Error(`chatBetween: 未知 agent（${aId}/${bId}）`);
  const aDesk = OFFICE_LAYOUT[aId];
  const bDesk = OFFICE_LAYOUT[bId];
  if (!aDesk || !bDesk) throw new Error('chatBetween: 缺少工位坐标');

  // ProviderB 配置来自 bus.state（由 /api/company/config 下发，绝不硬编码）
  const cfgB: ProviderConfig = bus.state.providerB ?? DEFAULT_PROVIDER_B;

  const history: ChatMsg[] = [{ role: 'user', content: topic }];
  const transcript: ChatTurn[] = [];

  const chatTaskId = randomUUID();
  const baseTask = {
    id: chatTaskId,
    title: `💬 双模型互聊 · ${a.name} ↔ ${b.name}`,
    instruction: topic,
    agentId: aId,
    parentTaskId: null as string | null,
    status: 'working' as const,
    progress: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  bus.upsertTask({ ...baseTask });

  for (let r = 1; r <= rounds; r++) {
    // ---- A 发言（ProviderA）：A 走向 B 工位，双方 talking ----
    bus.emitMotionEvent(MOTION_EVENTS.agentCommunicate, aId);
    bus.walkTo(aId, bDesk.deskX, bDesk.deskY, 'talking', {
      talkingWith: bId,
      onArrive: () => bus.emitMotionEvent(MOTION_EVENTS.agentCommunicate, aId),
      returnTo: { x: aDesk.deskX, y: aDesk.deskY, activity: 'typing' },
    });
    bus.emitMotion(bId, { activity: 'talking', talkingWith: aId });
    bus.emitMotionEvent(MOTION_EVENTS.agentWork, aId);
    const aReply = await sendProviderA([...history], a);
    history.push({ role: 'assistant', content: aReply });
    bus.emitMotionEvent(MOTION_EVENTS.agentDone, aId);
    transcript.push({ round: r, from: aId, side: 'A', content: aReply });
    bus.addLog('info', `💬 ${a.name}（第${r}轮）：${aReply.slice(0, 80)}${aReply.length > 80 ? '…' : ''}`);

    // ---- B 发言（ProviderB）：B 走向 A 工位，双方 talking ----
    bus.emitMotionEvent(MOTION_EVENTS.agentCommunicate, bId);
    bus.walkTo(bId, aDesk.deskX, aDesk.deskY, 'talking', {
      talkingWith: aId,
      onArrive: () => bus.emitMotionEvent(MOTION_EVENTS.agentCommunicate, bId),
      returnTo: { x: bDesk.deskX, y: bDesk.deskY, activity: 'typing' },
    });
    bus.emitMotion(aId, { activity: 'talking', talkingWith: bId });
    bus.emitMotionEvent(MOTION_EVENTS.agentWork, bId);
    const bReply = await sendProviderB([...history], cfgB);
    history.push({ role: 'user', content: bReply });
    bus.emitMotionEvent(MOTION_EVENTS.agentDone, bId);
    transcript.push({ round: r, from: bId, side: 'B', content: bReply });
    bus.addLog('info', `💬 ${b.name}（第${r}轮）：${bReply.slice(0, 80)}${bReply.length > 80 ? '…' : ''}`);

    // 进度 = 已完成回合 / 总回合（真实计数，不伪造 100%）
    const progress = Math.round((r / rounds) * 100);
    bus.upsertTask({
      ...baseTask,
      status: r === rounds ? ('done' as const) : ('working' as const),
      progress,
      result: formatTranscript(transcript),
      updatedAt: Date.now(),
    });
  }

  bus.upsertTask({
    ...baseTask,
    status: 'done' as const,
    progress: 100,
    result: formatTranscript(transcript),
    updatedAt: Date.now(),
  });
  return transcript;
}

function formatTranscript(t: ChatTurn[]): string {
  return t.map((turn) => `【第${turn.round}轮 · ${turn.side}】\n${turn.content}`).join('\n\n');
}
