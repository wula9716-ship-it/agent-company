// 前端镜像类型（与 server/org.ts 保持结构一致，手动同步）
export type AgentStatus = 'idle' | 'thinking' | 'working' | 'done' | 'error';
export type AgentTier = 'ceo' | 'manager' | 'worker';

// 角色分类（与 server/org.ts 的 RoleTag 保持一致，手动镜像）
export type RoleTag =
  | 'decision-maker' | 'engineering' | 'operations'
  | 'finance' | 'quality' | 'writing' | 'community' | 'accounting' | 'tech-leader';

export const ROLE_LABEL: Record<RoleTag, string> = {
  'decision-maker': '决策',
  'engineering': '技术',
  'operations': '运营',
  'finance': '财务',
  'quality': '质管',
  'writing': '内容',
  'community': '社区',
  'accounting': '会计',
  'tech-leader': '技术负责人',
};

// ---- 整合契约 §1：像素小人运动/动作类型（前后端共享约定）----
export type Facing = 'up' | 'down' | 'left' | 'right';
export type Activity = 'idle' | 'walking' | 'typing' | 'talking' | 'thinking';

export interface AgentMotion {
  x: number; // 办公室坐标系（0~960 宽）
  y: number; // 0~540 高
  facing: Facing; // 朝向，决定像素小人贴图翻转
  activity: Activity; // 当前动作，决定播放哪套动画
  target?: { x: number; y: number }; // 若有，则正在走向该点
  deskX: number; // 自己工位锚点（回家坐标）
  deskY: number;
  talkingWith?: string; // 正在交流的对方 agentId（可空）
}

// ---- 整合契约 §2：7 个语义事件名（与 server/org.ts 保持一致）----
export const MOTION_EVENTS = {
  taskReceived: 'task:received',
  taskDelegated: 'task:delegated',
  taskAssigned: 'task:assigned',
  agentCommunicate: 'agent:communicate',
  agentWork: 'agent:work',
  agentDone: 'agent:done',
  companyDone: 'company:done',
} as const;
export type MotionEventName = (typeof MOTION_EVENTS)[keyof typeof MOTION_EVENTS];

// ---- 整合契约 §3：办公室布局坐标（由 /api/company/org 下发，前后端共用）----
export interface OfficeLayout {
  [id: string]: { deskX: number; deskY: number };
}
export interface OfficePoints {
  bossPoint: { x: number; y: number };
  ceoOffice: { x: number; y: number };
  collabSpot: { x: number; y: number };
}
// 房间完整定义（与 server/org.ts 的 Room 完全一致，手动镜像）
// 注意：字段含 x/y/w/h/floorColor/wallColor，正是提示词 B 渲染房间所需的全部数据。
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
  // 提示词 A（运动逻辑重做）：房间开口（门）坐标，与 server/org.ts 镜像。
  // OfficeScene 据此在墙体上画门洞，小人沿走廊进出必经此点。
  doorX?: number;
  doorY?: number;
}


export interface OrgData {
  nodes: CompanyNode[];
  rootId: string;
  officeLayout: OfficeLayout;
  officePoints: OfficePoints;
  rooms?: Room[];   // 多房间分组（提示词 G/A 下发完整 Room，提示词 B 消费）
}

export interface CompanyNode {
  id: string;
  name: string;
  title: string;
  tier: AgentTier;
  role: RoleTag;       // 角色分类（提示词 G 新增，与 server 镜像）
  parentId: string | null;
  color: string;
  model: string;
  skills: string[];
}

export interface AgentRuntimeState {
  id: string;
  status: AgentStatus;
  progress: number;
  currentTaskId?: string;
  lastResult?: string;
  model?: string;
  motion?: AgentMotion; // 办公室坐标与动作（对齐契约 §1；Part C 接入后由 SSE 快照下发）
  toolActive?: boolean; // T4：工具执行中为 true（真实 tool.run 期间），供前端显示「🔧 调工具」次级标签
}

export interface TaskState {
  id: string;
  title: string;
  instruction: string;
  agentId: string;
  parentTaskId: string | null;
  status: AgentStatus;
  progress: number;
  result?: string;
  model?: string;
  createdAt: number;
  updatedAt: number;
}

export type LogLevel = 'info' | 'success' | 'warn' | 'error';

export interface LogEntry {
  ts: number;
  level: LogLevel;
  text: string;
}

// Part E：双模型互聊的 ProviderB 配置（前端镜像）
export interface ProviderConfig {
  model: string;
  baseURL?: string;
  apiKey?: string;
}

export interface CompanyState {
  running: boolean;
  mock: boolean;
  providerName: 'codebuddy' | 'gemini' | 'groq' | 'mock';
  // 调度策略：unified=统一 / tiered=分层 / chat=双模型互聊
  modelPolicy: 'unified' | 'tiered' | 'chat';
  currentModel: string;
  providerB?: ProviderConfig; // 双模型互聊第二路（OpenAI 兼容）
  agents: Record<string, AgentRuntimeState>;
  tasks: TaskState[];
  log: LogEntry[];
}

export const STATUS_LABEL: Record<AgentStatus, string> = {
  idle: '待命',
  thinking: '思考中',
  working: '工作中',
  done: '完成',
  error: '出错',
};

export const STATUS_COLOR: Record<AgentStatus, string> = {
  idle: '#6b7280',
  thinking: '#ffb000',
  working: '#3ba9ff',
  done: '#36d399',
  error: '#ff5277',
};
