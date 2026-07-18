// 进度事件总线：保存全公司实时状态，向所有 SSE 客户端广播快照。
// 单一数据源，前端只接收完整快照并整体替换，避免增量更新出错。
import {
  COMPANY,
  CompanyState,
  AgentRuntimeState,
  TaskState,
  LogEntry,
  AgentStatus,
  LogLevel,
  type AgentMotion,
  type Activity,
  type Facing,
  OFFICE_LAYOUT,
  NODE_MAP,
  type ProviderConfig,
  DEFAULT_PROVIDER_B,
  ROOMS,
  CORRIDOR_Y,
  roomAt,
} from './org.js';

type SSEClient = (snapshot: CompanyState) => void;

// ---- Part C：移动相关辅助 ----
// 行走速度（px/ms）。后端只负责在"到达"时把 activity 切到目标动作，
// 真正逐帧插值由前端完成，因此这里用 setTimeout 模拟行走耗时即可。
const WALK_SPEED = 0.32;

function deskOf(id: string): { deskX: number; deskY: number } {
  return OFFICE_LAYOUT[id] ?? { deskX: 480, deskY: 270 };
}

function makeMotion(id: string): AgentMotion {
  const { deskX, deskY } = deskOf(id);
  return { x: deskX, y: deskY, facing: 'down', activity: 'idle', deskX, deskY };
}

function facingBetween(fx: number, fy: number, tx: number, ty: number): Facing {
  const dx = tx - fx;
  const dy = ty - fy;
  if (Math.abs(dx) > Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'down' : 'up';
}

// ---- 提示词 A（运动逻辑重做）：格子走廊寻路 ----
// 把「起点 → 终点」拆成不穿墙的路径点：
//   起点 → 本房间门口 → 落到走廊 → 沿走廊平移到目标门口 x → 目标房间门口 → 终点
// 若起点/终点同属一房间，或落在走廊/公共区（无房间），则相应省略对应的进出门步骤。
// 返回值不含起点本身，只含之后要依次抵达的路径点。
interface Pt {
  x: number;
  y: number;
}

function pathBetween(fromX: number, fromY: number, toX: number, toY: number): Pt[] {
  const from = roomAt(fromX, fromY);
  const to = roomAt(toX, toY);

  // 同一房间内移动：无需绕门，直达（家具由前端 zIndex 处理遮挡）
  if (from && to && from.id === to.id) return [{ x: toX, y: toY }];

  const pts: Pt[] = [];

  // 1) 离开起点房间：先到本房间门口，再踏入走廊
  if (from) {
    pts.push({ x: from.doorX, y: from.doorY });
    pts.push({ x: from.doorX, y: CORRIDOR_Y });
  } else {
    // 起点已在走廊/公共区：直接对齐到走廊纵坐标
    pts.push({ x: fromX, y: CORRIDOR_Y });
  }

  // 2) 进入目标房间：沿走廊平移到目标门口 x，进门，再走到终点
  if (to) {
    pts.push({ x: to.doorX, y: CORRIDOR_Y });
    pts.push({ x: to.doorX, y: to.doorY });
    pts.push({ x: toX, y: toY });
  } else {
    // 终点在走廊/公共区：沿走廊平移到终点 x，再走到终点
    pts.push({ x: toX, y: CORRIDOR_Y });
    pts.push({ x: toX, y: toY });
  }

  // 去重：相邻重合点（如门口正好在走廊线上）合并，避免 0 距离空段
  const dedup: Pt[] = [];
  let px = fromX;
  let py = fromY;
  for (const p of pts) {
    if (Math.abs(p.x - px) < 0.5 && Math.abs(p.y - py) < 0.5) continue;
    dedup.push(p);
    px = p.x;
    py = p.y;
  }
  return dedup.length ? dedup : [{ x: toX, y: toY }];
}

function initAgents(): Record<string, AgentRuntimeState> {
  const map: Record<string, AgentRuntimeState> = {};
  for (const n of COMPANY) {
    map[n.id] = { id: n.id, status: 'idle', progress: 0, motion: makeMotion(n.id) };
  }
  return map;
}

class ProgressBus {
  state: CompanyState;
  private clients = new Set<SSEClient>();
  // 每个 agent 的"行走到达"定时器，复位 / 重新行走前需清理，避免旧定时器把小人挪错
  private walkTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    this.state = {
      running: false,
      mock: true, // 由 orchestrator 在启动时根据是否有 key 修正
      modelPolicy: 'unified',
      currentModel: 'claude-sonnet-4',
      providerB: DEFAULT_PROVIDER_B, // 双模型互聊：ProviderB（OpenAI 兼容）默认配置
      agents: initAgents(),
      tasks: [],
      log: [],
    };
  }

  // ---- 写操作 ----
  setMeta(
    patch: Partial<
      Pick<CompanyState, 'running' | 'mock' | 'modelPolicy' | 'currentModel' | 'providerB'>
    >,
  ) {
    Object.assign(this.state, patch);
    this.push();
  }

  setAgent(id: string, patch: Partial<AgentRuntimeState>) {
    const cur =
      this.state.agents[id] || { id, status: 'idle', progress: 0, motion: makeMotion(id) };
    this.state.agents[id] = { ...cur, ...patch };
    this.push();
  }

  setAgentStatus(id: string, status: AgentStatus, taskId?: string) {
    const cur =
      this.state.agents[id] || { id, status: 'idle', progress: 0, motion: makeMotion(id) };
    this.state.agents[id] = {
      ...cur,
      status,
      currentTaskId: taskId ?? cur.currentTaskId,
    };
    this.push();
  }

  setAgentProgress(id: string, progress: number) {
    const cur = this.state.agents[id];
    if (!cur) return;
    this.state.agents[id] = { ...cur, progress: Math.max(0, Math.min(100, Math.round(progress))) };
    this.push();
  }

  upsertTask(task: TaskState) {
    const idx = this.state.tasks.findIndex((t) => t.id === task.id);
    if (idx >= 0) this.state.tasks[idx] = task;
    else this.state.tasks.push(task);
    this.push();
  }

  addLog(level: LogLevel, text: string) {
    const entry: LogEntry = { ts: Date.now(), level, text };
    this.state.log.unshift(entry);
    if (this.state.log.length > 200) this.state.log.length = 200;
    this.push();
  }

  resetAgents() {
    // 清理所有挂起的行走定时器，避免上一轮任务的到达回调误触
    this.walkTimers.forEach((t) => clearTimeout(t));
    this.walkTimers.clear();
    this.state.agents = initAgents();
    this.state.tasks = [];
    this.push();
  }

  // ---- Part C：移动与活动事件 ----

  private clearWalkTimer(id: string) {
    const t = this.walkTimers.get(id);
    if (t) {
      clearTimeout(t);
      this.walkTimers.delete(id);
    }
  }

  // 局部更新某 agent 的 motion，复用「完整快照广播」（不增量 diff）
  emitMotion(agentId: string, partial: Partial<AgentMotion>) {
    const cur = this.state.agents[agentId];
    if (!cur) return;
    this.state.agents[agentId] = {
      ...cur,
      motion: { ...cur.motion, ...partial },
    };
    this.push();
  }

  // 语义事件落日志：仅作为"真实事件已发生"的可追溯标记（7 个事件名见 org.ts）
  emitMotionEvent(event: string, agentId: string) {
    const node = NODE_MAP[agentId];
    this.addLog('info', `🚶 ${event} · ${node?.name ?? agentId}`);
  }

  // 让小人从当前位置走向 (x,y)；到达后把 activity 切到 goalActivity。
  // opts.talkingWith：到达时标记正在与谁交流（用于 talking 朝向计算）。
  // opts.returnTo：到达后自动折返到该点（用于"去接活→走回工位"两段式）。
  // opts.onArrive：到达瞬间回调（用于 emit agent:communicate 等真实事件）。
  //
  // 提示词 A（运动逻辑重做）：不再直线穿墙穿桌。walkTo 内部用 pathBetween 把整段行程
  // 拆成「本房间门口 → 走廊 → 目标房间门口 → 终点」多个路径点，逐段串行行走；
  // 中间段一律 walking，仅最后一段抵达时才切到 goalActivity / talkingWith / onArrive / returnTo。
  // 每段都通过 emitMotion 下发新的 target，前端 rAF 会自动跟随并按段实时算朝向（拐弯）。
  walkTo(
    agentId: string,
    x: number,
    y: number,
    goalActivity: Activity = 'idle',
    opts?: {
      talkingWith?: string;
      returnTo?: { x: number; y: number; activity: Activity; talkingWith?: string };
      onArrive?: () => void;
    },
  ) {
    const cur = this.state.agents[agentId];
    if (!cur) return;
    this.clearWalkTimer(agentId);

    const path = pathBetween(cur.motion.x, cur.motion.y, x, y);

    // 逐段推进：i 指向当前要抵达的路径点
    const stepTo = (i: number) => {
      const seg = path[i];
      const isLast = i === path.length - 1;
      const agent = this.state.agents[agentId];
      if (!agent) return;

      const fromX = agent.motion.x;
      const fromY = agent.motion.y;
      const facing = facingBetween(fromX, fromY, seg.x, seg.y);

      // 进入行走态，朝向本段目标点
      this.emitMotion(agentId, { target: { x: seg.x, y: seg.y }, activity: 'walking', facing });

      const dist = Math.hypot(seg.x - fromX, seg.y - fromY);
      // 中间段最短耗时压低（120ms）让拐弯更利落；末段保留原 220ms 下限手感
      const duration = Math.max(isLast ? 220 : 120, dist / WALK_SPEED);

      const timer = setTimeout(() => {
        if (!isLast) {
          // 中间路径点：只落位，继续下一段（保持 walking）
          this.emitMotion(agentId, { x: seg.x, y: seg.y, facing });
          stepTo(i + 1);
          return;
        }

        // 末段抵达：切到目标动作，处理交流朝向 / 回调 / 折返
        const arriveFacing =
          goalActivity === 'talking' && opts?.talkingWith
            ? (() => {
                const o = deskOf(opts.talkingWith!);
                return facingBetween(seg.x, seg.y, o.deskX, o.deskY);
              })()
            : facing;
        this.emitMotion(agentId, {
          x: seg.x,
          y: seg.y,
          target: undefined,
          activity: goalActivity,
          facing: arriveFacing,
          talkingWith: opts?.talkingWith,
        });
        opts?.onArrive?.();
        if (opts?.returnTo) {
          this.walkTo(agentId, opts.returnTo.x, opts.returnTo.y, opts.returnTo.activity, {
            talkingWith: opts.returnTo.talkingWith,
          });
        }
      }, duration);
      this.walkTimers.set(agentId, timer);
    };

    stepTo(0);
  }

  // 全员回到工位、idle（company:done 收工）
  setAllIdle() {
    for (const id of Object.keys(this.state.agents)) {
      const { deskX, deskY } = deskOf(id);
      this.clearWalkTimer(id);
      this.emitMotion(id, {
        x: deskX,
        y: deskY,
        facing: 'down',
        activity: 'idle',
        target: undefined,
        talkingWith: undefined,
      });
    }
  }

  // ---- 订阅 / 广播 ----
  subscribe(cb: SSEClient): () => void {
    this.clients.add(cb);
    cb(this.snapshot()); // 立即推一帧
    return () => {
      this.clients.delete(cb);
    };
  }

  push() {
    const snap = this.snapshot();
    this.clients.forEach((c) => {
      try {
        c(snap);
      } catch {
        /* 忽略单个客户端写入异常 */
      }
    });
  }

  snapshot(): CompanyState {
    return JSON.parse(JSON.stringify(this.state)) as CompanyState;
  }
}

export const bus = new ProgressBus();
