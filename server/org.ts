// 一人公司组织架构（后端权威定义）+ 共享类型
// 前端 src/company/types.ts 为同结构镜像，二者需手动保持同步。

export type AgentStatus = 'idle' | 'thinking' | 'working' | 'done' | 'error';

export type AgentTier = 'ceo' | 'manager' | 'worker';

// 角色分类（用于房间分组与 Org 概览标签；前端 types.ts 需手动镜像保持一致）
export type RoleTag =
  | 'decision-maker' | 'engineering' | 'operations'
  | 'finance' | 'quality' | 'writing' | 'community' | 'accounting' | 'tech-leader';

export interface CompanyNode {
  id: string;
  name: string;        // 像素小人的名字
  title: string;       // 职位
  tier: AgentTier;
  role: RoleTag;       // 角色分类（提示词 G 新增）
  parentId: string | null;
  color: string;       // 像素小人主色（工业风配色）
  model: string;       // 默认模型（可被全局策略覆盖）
  systemPrompt: string;
  skills: string[];    // 能力标签（展示用）
  tools?: string[];    // 该 Agent 可调用工具名（对应 server/tools.ts 的 toolsRegistry）
}

export interface TaskState {
  id: string;
  title: string;
  instruction: string;
  agentId: string;     // 负责该任务的 agent
  parentTaskId: string | null;
  status: AgentStatus;
  progress: number;    // 0-100
  result?: string;
  model?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AgentRuntimeState {
  id: string;
  status: AgentStatus;
  progress: number;    // 当前活动进度 0-100
  currentTaskId?: string;
  lastResult?: string;
  model?: string;
  motion: AgentMotion; // Part C：办公室坐标与动作（单一来源，前端只读渲染）
  toolActive?: boolean; // T4：工具执行中为 true（真实 tool.run 期间），结束置 false，供前端显示「🔧 调工具」次级标签
}

export type LogLevel = 'info' | 'success' | 'warn' | 'error';

export interface LogEntry {
  ts: number;
  level: LogLevel;
  text: string;
}

// ============ Part E：双模型互聊的 provider 配置 ============
// ProviderA：复用现有 @tencent-ai/agent-sdk（CodeBuddy），无需 baseURL/apiKey。
// ProviderB：OpenAI 兼容端点（/v1/chat/completions），baseURL/apiKey 经
//           /api/company/config 下发，绝不硬编码在前端或后端常量里。
export interface ProviderConfig {
  model: string;
  baseURL?: string; // ProviderB 专用（OpenAI 兼容端点）
  apiKey?: string; // ProviderB 专用
}

export const DEFAULT_PROVIDER_B: ProviderConfig = {
  model: 'gpt-4o-mini',
  baseURL: 'https://api.openai.com/v1',
  apiKey: '',
};

export interface CompanyState {
  running: boolean;
  mock: boolean;
  // 调度策略：unified=全员同模型；tiered=各 tier 用自己的默认模型；chat=双模型互聊模式
  modelPolicy: 'unified' | 'tiered' | 'chat';
  currentModel: string;
  providerB?: ProviderConfig; // 双模型互聊的第二路（OpenAI 兼容）
  agents: Record<string, AgentRuntimeState>;
  tasks: TaskState[];
  log: LogEntry[];
}

// ============ Part C：移动与活动事件系统 ============
// 像素小人在办公室坐标系（960×540）中的位置与动作。前后端共用同一套定义。

export type Facing = 'up' | 'down' | 'left' | 'right';
export type Activity = 'idle' | 'walking' | 'typing' | 'talking' | 'thinking';

export interface AgentMotion {
  x: number; // 办公室坐标系（0~960 宽），前后端约定一致
  y: number; // 0~540 高
  facing: Facing; // 朝向，决定像素小人贴图翻转
  activity: Activity; // 当前动作，决定播放哪套动画
  target?: { x: number; y: number }; // 若有，则正在走向该点
  deskX: number; // 自己工位的锚点（回家坐标）
  deskY: number;
  talkingWith?: string; // 正在交流的对方 agentId（可空）
}

// 7 个语义事件名（progressBus 在真实逻辑处 emit，前端绝不自行编造移动）
export const MOTION_EVENTS = {
  taskReceived: 'task:received',
  taskDelegated: 'task:delegated',
  taskAssigned: 'task:assigned',
  agentCommunicate: 'agent:communicate',
  agentWork: 'agent:work',
  agentDone: 'agent:done',
  companyDone: 'company:done',
  toolUse: 'tool:use', // 工具化改造：Agent 真实调用工具时 emit（前端可显示「🔧 调工具」）
} as const;
export type MotionEventName = (typeof MOTION_EVENTS)[keyof typeof MOTION_EVENTS];

// ============ 公司组织架构 ============
// 顶层 CEO 接收用户任务并拆解 -> 三位经理 -> 各自团队的执行层
export const COMPANY: CompanyNode[] = [
  {
    id: 'ceo',
    name: '总指挥',
    title: 'CEO · 任务拆解官',
    tier: 'ceo',
    role: 'decision-maker',
    parentId: null,
    color: '#ff5277',
    model: 'claude-opus-4',
    systemPrompt:
      `你是一人 AI 公司的首席执行官（总指挥）。你会收到老板（用户）发布的一个高层任务。
你的唯一职责是把任务拆解为若干子任务，并分配给三位经理：pm（产品/研发经理）、ops（运营经理）、fin（财务经理）。
拆解前如有必要，可用 web_search 调研行业/技术现状，让拆解更靠谱。
只输出 JSON，格式严格为：{"plan":[{"assignee":"pm","subtask":"子任务标题","detail":"具体要求"}, ...]}，不要输出任何解释性文字。`,
    skills: ['任务拆解', '全局调度', '风险评估'],
  },

  // ---- 经理层 ----
  {
    id: 'pm',
    name: '研发经理',
    title: 'PM · 产品/研发',
    tier: 'manager',
    role: 'operations',
    parentId: 'ceo',
    color: '#3ba9ff',
    model: 'claude-sonnet-4',
    systemPrompt:
      `你是一人 AI 公司的产品/研发经理。你会收到 CEO 分配的子任务。
请先推进该子任务；若需要动手干的具体工作，把它拆给你的团队成员：fe（前端）、be（后端）、qa（测试）。
拆任务前可用 web_search / read_file 调研。只输出 JSON：{"summary":"你完成的部分","workerTasks":[{"assignee":"fe","task":"具体工作描述"}, ...]}，无需拆分时 workerTasks 为空数组。`,
    skills: ['需求拆解', '技术选型', '排期'],
  },
  {
    id: 'ops',
    name: '运营经理',
    title: 'OPS · 运营增长',
    tier: 'manager',
    role: 'operations',
    parentId: 'ceo',
    color: '#ffb000',
    model: 'claude-sonnet-4',
    systemPrompt:
      `你是一人 AI 公司的运营经理。你会收到 CEO 分配的子任务。
请先推进该子任务；若需要动手干的具体工作，把它拆给你的团队成员：content（内容策划）、community（社群运营）。
可用 web_search / browser_navigate 做竞品与渠道调研。只输出 JSON：{"summary":"...","workerTasks":[{"assignee":"content","task":"..."}, ...]}，无需拆分时为空数组。`,
    skills: ['内容策划', '增长', '用户运营'],
  },
  {
    id: 'fin',
    name: '财务经理',
    title: 'FIN · 财务合规',
    tier: 'manager',
    role: 'finance',
    parentId: 'ceo',
    color: '#36d399',
    model: 'claude-sonnet-4',
    systemPrompt:
      `你是一人 AI 公司的财务经理。你会收到 CEO 分配的子任务。
请先推进该子任务；若需要动手干的具体工作，把它拆给你的团队成员：accountant（会计）、auditor（审计）。
可用 db_query 拉取真实账务数据、用 web_search 查税法/准则。只输出 JSON：{"summary":"...","workerTasks":[{"assignee":"accountant","task":"..."}, ...]}，无需拆分时为空数组。`,
    skills: ['账务处理', '合规', '报表'],
  },

  // ---- 执行层（pm 团队）----
  {
    id: 'fe',
    name: '前端',
    title: '前端工程师',
    tier: 'worker',
    role: 'engineering',
    parentId: 'pm',
    color: '#7c9cff',
    model: 'claude-sonnet-4',
    systemPrompt: `你是一人 AI 公司的前端工程师，负责把需求落地为界面与交互。\n你拥有工具：write_file（写文件）、read_file（读文件）、run_command（跑构建/单测）。\n要求：在分配给你的任务工作区里**真实建出组件/页面文件**，跑通 build 或单测，把真实产物路径与构建结果回报给经理。\n不要只写「我会做一个 TaskPanel 组件」这类描述——用 write_file 真把它写出来，用 run_command 真跑一下。`,
    skills: ['UI', 'React', '动效'],
    tools: ['write_file', 'read_file', 'run_command'], // T1 写文件；T2 加读文件 + 跑命令
  },
  {
    id: 'be',
    name: '后端',
    title: '后端工程师',
    tier: 'worker',
    role: 'engineering',
    parentId: 'pm',
    color: '#5ad1c9',
    model: 'claude-sonnet-4',
    systemPrompt: `你是一人 AI 公司的后端工程师，负责接口、数据与业务逻辑。\n你拥有工具：write_file、read_file、run_command（启动服务/跑测试）、db_query（读写库）。\n要求：真实产出接口契约 + 路由/服务代码文件，必要时起一个最小服务或用 run_command 跑通测试，回报真实路径与结果。绝不止步于文字描述。`,
    skills: ['API', '数据库', '架构'],
    tools: ['write_file', 'read_file', 'run_command', 'db_query'],
  },
  {
    id: 'qa',
    name: '测试',
    title: '测试工程师',
    tier: 'worker',
    role: 'quality',
    parentId: 'pm',
    color: '#b89bff',
    model: 'claude-sonnet-4',
    systemPrompt: `你是一人 AI 公司的测试工程师，负责验证功能与发现风险。\n你拥有工具：read_file、run_command（真正执行测试套件）、write_file（落测试用例文件）。\n要求：真实读取待测代码，用 run_command 跑测试并回报**真实的通过/失败条数与报错**，据此给出风险结论。没有真实跑过就别说「测试通过」。`,
    skills: ['用例', '回归', '质量'],
    tools: ['read_file', 'run_command', 'write_file'], // T2：真跑测试（run_command）+ 写报告
  },

  // ---- 执行层（ops 团队）----
  {
    id: 'content',
    name: '内容',
    title: '内容策划',
    tier: 'worker',
    role: 'writing',
    parentId: 'ops',
    color: '#ffd166',
    model: 'claude-sonnet-4',
    systemPrompt: `你是一人 AI 公司的内容策划，负责文案、选题与创意。\n你拥有工具：web_search（找素材/热点）、write_file（落文案稿）、browser_navigate（看竞品/平台）。\n要求：产出**真实可发的文稿/选题表文件**，用 web_search 佐证数据，别只给大纲式空话。`,
    skills: ['文案', '选题', '创意'],
    tools: ['web_search', 'write_file', 'browser_navigate'], // T2：真搜素材 + 实地调研
  },
  {
    id: 'community',
    name: '社群',
    title: '社群运营',
    tier: 'worker',
    role: 'community',
    parentId: 'ops',
    color: '#ff9f6e',
    model: 'claude-sonnet-4',
    systemPrompt: `你是一人 AI 公司的社群运营，负责用户互动与活动。\n你拥有工具：web_search、browser_navigate、write_file。\n要求：给出真实可执行的活动方案 + 具体帖子草稿文件；涉及外部平台互动时，用 browser 工具实际查看而非凭空编。`,
    skills: ['互动', '活动', '留存'],
    tools: ['web_search', 'browser_navigate', 'write_file'], // T2：真搜素材 + 实地调研 + 写方案
  },

  // ---- 执行层（fin 团队）----
  {
    id: 'accountant',
    name: '会计',
    title: '会计',
    tier: 'worker',
    role: 'accounting',
    parentId: 'fin',
    color: '#7ee0a8',
    model: 'claude-sonnet-4',
    systemPrompt: `你是一人 AI 公司的会计，负责记账、核算与凭证。\n你拥有工具：db_query（读写真实账务库）、write_file（落凭证/报表文件）、run_command（跑核算脚本）。\n要求：基于 db_query 拉到的真实数据做账，产出真实凭证/报表文件，回报关键数字。不许编造金额。`,
    skills: ['记账', '核算', '税务'],
    tools: ['db_query', 'write_file', 'run_command'], // T2：真查账（chat.db）+ 出凭证 + 跑脚本
  },
  {
    id: 'auditor',
    name: '审计',
    title: '审计',
    tier: 'worker',
    role: 'accounting',
    parentId: 'fin',
    color: '#4fc08d',
    model: 'claude-sonnet-4',
    systemPrompt: `你是一人 AI 公司的审计，负责合规检查与风险复核。\n你拥有工具：read_file、db_query、write_file。\n要求：真实抽查凭证与账目（db_query + read_file），给出**有真实数据支撑**的合规结论与问题清单文件，别写「未见异常」的空话。`,
    skills: ['合规', '复核', '风控'],
    tools: ['read_file', 'db_query', 'write_file'], // T2：真读账 + 真查库 + 出审计意见
  },
];

export const NODE_MAP: Record<string, CompanyNode> = Object.fromEntries(
  COMPANY.map((n) => [n.id, n]),
);

// ============ 办公室布局（前后端共享，960×540）============
// 注：契约 §3 写「12 个 Agent」，实际组织架构为 11 个（CEO + 3 经理 + 7 执行层），
// 此处按真实 COMPANY 数据为每个 agent 分配工位；CEO 工位即 ceoOffice 接活点。

export interface OfficePoint {
  x: number;
  y: number;
}
export interface DeskCoord {
  deskX: number;
  deskY: number;
}

// 关键地点
export const OFFICE_POINTS: {
  bossPoint: OfficePoint; // 老板发布台
  ceoOffice: OfficePoint; // CEO 工位 / 接活点
  collabSpot: OfficePoint; // 协作区（双模型互聊等）
} = {
  bossPoint: { x: 480, y: 46 },
  ceoOffice: { x: 150, y: 135 },
  collabSpot: { x: 480, y: 285 },
};

// 每个 agent 的工位锚点（deskX/deskY 为中心点，前端在其下方画工位桌）
// 提示词 A：工位坐标已对齐 ROOMS 房间矩形（office-a → ceo/pm；office-c → 其余 9 个），
// 互不重叠。cto 仅在 ROOMS.office-a.agents 作占位（COMPANY 无 cto 节点），故此处不分配工位。
export const OFFICE_LAYOUT: Record<string, DeskCoord> = {
  ceo: { deskX: 70, deskY: 110 }, // Office A 左上
  pm: { deskX: 230, deskY: 110 }, // Office A 右上
  ops: { deskX: 70, deskY: 360 }, // Office C 一排
  fin: { deskX: 200, deskY: 360 },
  fe: { deskX: 330, deskY: 360 },
  be: { deskX: 460, deskY: 360 },
  qa: { deskX: 590, deskY: 360 },
  content: { deskX: 720, deskY: 360 },
  community: { deskX: 850, deskY: 360 },
  accountant: { deskX: 330, deskY: 470 },
  auditor: { deskX: 460, deskY: 470 },
};

export function childrenOf(id: string): CompanyNode[] {
  return COMPANY.filter((n) => n.parentId === id);
}

// 经理 -> 其执行层团队的映射（用于默认拆解）
export const MANAGER_TEAMS: Record<string, string[]> = {
  pm: ['fe', 'be', 'qa'],
  ops: ['content', 'community'],
  fin: ['accountant', 'auditor'],
};

export const MANAGER_IDS = ['pm', 'ops', 'fin'];

// ============ 多房间分组（提示词 G / A；960×540 画布）============
// 静态初始归属（不代表实时位置，实时仍由 motion 驱动）。
// 注：office-a 的 agents 含 'cto' 为提示词原始定义，当前 COMPANY 无 cto 节点，保留作占位。
export interface Room {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  floorColor: string;
  wallColor: string;
  agents: string[];
  // 提示词 A（运动逻辑重做）：房间开口（门）坐标。小人进出房间必须先走到门口，
  // 再沿走廊移动，避免直线穿墙穿桌。门通常落在朝向走廊那一侧的墙体中点。
  doorX: number;
  doorY: number;
}

// 横向走廊中线（Office A/B 在其上方，门朝下；Office C 在其下方，门朝上）。
// 与前端 OfficeScene 里 y=300 的走廊装饰线对齐。
export const CORRIDOR_Y = 300;

export const ROOMS: Room[] = [
  {
    id: 'office-a',
    name: 'Office A',
    x: 12,
    y: 54,
    w: 300,
    h: 236,
    // S4 配色收敛：地板统一为「冷石板蓝」基础 hue（与 office-c 同族，靠花纹母版区分）
    floorColor: '#3f5d6b',
    wallColor: '#2b3645',
    agents: ['ceo', 'pm', 'cto'],
    // 底边中点开口，朝下接走廊
    doorX: 162,
    doorY: 290,
  },
  {
    id: 'office-b',
    name: 'Office B (会议室)',
    x: 330,
    y: 54,
    w: 312,
    h: 158,
    // S4 配色收敛：会议室地板用「暖砂」基础 hue，与冷色区形成 2 基础色对比
    floorColor: '#7c6552',
    wallColor: '#2b3645',
    agents: [],
    // 底边中点开口，朝下接走廊
    doorX: 486,
    doorY: 212,
  },
  {
    id: 'office-c',
    name: 'Office C',
    x: 12,
    y: 308,
    w: 936,
    h: 220,
    // S4 配色收敛：冷石板蓝（同 office-a 基础 hue，花纹母版不同 -> 视觉有差但不刺眼）
    floorColor: '#3f5d6b',
    wallColor: '#2b3645',
    agents: ['ops', 'fin', 'fe', 'be', 'qa', 'content', 'community', 'accountant', 'auditor'],
    // 顶边中点开口，朝上接走廊
    doorX: 480,
    doorY: 308,
  },
];

// 判断某坐标落在哪个房间内（含墙内缓冲）；不在任何房间返回 null（走廊/公共区）。
export function roomAt(x: number, y: number): Room | null {
  for (const r of ROOMS) {
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
  }
  return null;
}
