// Part C：办公室场景 —— 按后端下发的 AgentMotion 渲染像素小人，并做逐帧线性插值移动。
// 铁律：本组件绝不自行产生移动，只消费后端快照里的 motion（x/y/target/activity/facing）。
//
// v5：背景层已替换为 OpenOPC 预渲染办公室背景图（OpenOpcOfficeBackground）。
// 现有 agent 渲染、rAF 插值、zIndex 逻辑完全保留，PixelCharacter 不动。
// rooms/points 仍保留在 props 中以便后续对齐 OpenOPC 工位坐标时使用。
import { useEffect, useRef, useState } from 'react';
import { CompanyNode, AgentRuntimeState, Facing, OfficeLayout, OfficePoints, Room, TaskState, ROLE_LABEL } from './types';
import { PixelCharacter } from './PixelCharacter';
import { OpenOpcOfficeBackground } from './OpenOpcOfficeBackground';

const W = 960;
const H = 540;
// 每帧插值步长（px）。约等于后端 WALK_SPEED(0.32px/ms) × 60fps ≈ 5.3，
// 让前端"走到"的时机与后端到达回调（切换 activity）大致同步。
const STEP = 5.3;
const EPS = 0.6;

interface RenderPos {
  x: number;
  y: number;
  facing: Facing;
}

export function OfficeScene({
  nodes,
  agents,
  layout,
  points,
  rooms,
  tasks,
}: {
  nodes: CompanyNode[];
  agents: Record<string, AgentRuntimeState>;
  layout: OfficeLayout;
  points: OfficePoints;
  rooms?: Room[];
  tasks?: TaskState[];
}) {
  const nodeMap = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const [, setTick] = useState(0);

  // 渲染位置（插值后的实际坐标）
  const posRef = useRef<Record<string, RenderPos>>({});
  const agentsRef = useRef(agents);
  agentsRef.current = agents;
  const rafRef = useRef(0);

  // F1：点击详情气泡状态
  const [popup, setPopup] = useState<{ id: string; x: number; y: number } | null>(null);
  // S3：hover 态，鼠标移到小人头顶才显名字
  const [hoverId, setHoverId] = useState<string | null>(null);
  // F2：走位轨迹点缓存（每 agent 最多 30 点）
  const pathRef = useRef<Record<string, { x: number; y: number }[]>>({});

  // 初始化渲染位置（首次挂载时对齐后端初始快照）
  if (Object.keys(posRef.current).length === 0) {
    for (const n of nodes) {
      const m = agents[n.id]?.motion;
      const desk = layout[n.id] || { deskX: W / 2, deskY: H / 2 };
      posRef.current[n.id] = {
        x: m?.x ?? desk.deskX,
        y: m?.y ?? desk.deskY,
        facing: m?.facing ?? 'down',
      };
    }
  }

  // 自适应缩放：让固定 960×540 坐标系铺满容器
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      if (w > 0) setScale(w / W);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 逐帧插值：朝 motion.target（行走中）或 motion.x/y（已到达）移动
  useEffect(() => {
    const tick = () => {
      const a = agentsRef.current;
      for (const n of nodes) {
        const m = a[n.id]?.motion;
        if (!m) continue;
        const p = posRef.current[n.id];
        if (!p) {
          posRef.current[n.id] = { x: m.x, y: m.y, facing: m.facing };
          continue;
        }
        const dest = m.target ?? { x: m.x, y: m.y };
        const dx = dest.x - p.x;
        const dy = dest.y - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist > EPS) {
          const step = Math.min(STEP, dist);
          p.x += (dx / dist) * step;
          p.y += (dy / dist) * step;
          // 朝向按实际移动方向实时算
          p.facing = Math.abs(dx) > Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : dy >= 0 ? 'down' : 'up';
        } else {
          p.x = dest.x;
          p.y = dest.y;
          p.facing = m.facing; // 静止时用后端朝向
        }
        // F2：走位轨迹线（限 30 点，walking 才记录；停下即清空，避免残留长线）
        if (m.activity === 'walking') {
          pathRef.current[n.id] = [...(pathRef.current[n.id] ?? []).slice(-29), { x: p.x, y: p.y }];
        } else if (pathRef.current[n.id]) {
          pathRef.current[n.id] = [];
        }
      }
      setTick((t) => (t + 1) % 1_000_000);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [nodes]);

  // F1：点击弹出的详情气泡，3 秒后自动关闭
  useEffect(() => {
    if (!popup) return;
    const t = setTimeout(() => setPopup(null), 3000);
    return () => clearTimeout(t);
  }, [popup]);

  return (
    <div className="office" ref={containerRef}>
      <div
        className="office-inner"
        style={{ transform: `scale(${scale})`, width: W, height: H }}
        onClick={() => setPopup(null)}
      >
        {/* ===== OpenOPC 预渲染办公室背景（直接照抄真实像素美术）===== */}
        <OpenOpcOfficeBackground />

        {/* 轨迹层：家具之上、agent 之下；walking 才显示，点数 ≤ 30（性能） */}
        <svg
          className="trail-layer"
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          style={{ position: 'absolute', top: 0, left: 0, pointerEvents: 'none' }}
        >
          {Object.entries(pathRef.current).map(([id, pts]) => {
            const act = agents[id]?.motion?.activity ?? 'idle';
            if (act !== 'walking' || pts.length < 2) return null;
            const c = nodeMap[id]?.color ?? '#3ba9ff';
            const ptsStr = pts.map((p) => `${p.x},${p.y}`).join(' ');
            return (
              <polyline
                key={id}
                className="trail-poly"
                points={ptsStr}
                fill="none"
                stroke={c}
                strokeWidth={2}
                strokeOpacity={0.35}
                strokeLinecap="round"
              />
            );
          })}
        </svg>

        {/* 小人层：.pc-agent 包裹，可点击弹详情；pointer-events 仅包裹层 auto，不阻挡走动 */}
        {nodes.map((n) => {
          const p = posRef.current[n.id];
          if (!p) return null;
          const m = agents[n.id]?.motion;
          const activity = m?.activity ?? 'idle';
          return (
            <div
              key={`agent-${n.id}`}
              className="pc-agent"
              style={{ left: p.x, top: p.y, zIndex: Math.round(p.y) }}
              onClick={(e) => {
                e.stopPropagation();
                const cp = posRef.current[n.id];
                if (cp) setPopup({ id: n.id, x: cp.x, y: cp.y - 40 });
              }}
              onMouseEnter={() => setHoverId(n.id)}
              onMouseLeave={() => setHoverId((prev) => (prev === n.id ? null : prev))}
            >
              {/* S4：角色脚下椭圆阴影（落在脚底，随 p.x/p.y 走；zIndex 与家具同规则） */}
              <div className="pc-feet-shadow" aria-hidden />
              <PixelCharacter
                activity={activity}
                facing={p.facing}
                agentId={n.id}
                size={40}
                noTransition
                talkingWith={m?.talkingWith ? nodeMap[m.talkingWith]?.name : undefined}
                label={popup?.id === n.id || hoverId === n.id ? n.name : undefined}
              />
            </div>
          );
        })}

        {/* F3：互聊对话气泡 —— 两 agent 互指 talkingWith 时，于中点浮对话气泡 */}
        {(() => {
          const pairs: [string, string][] = [];
          const seen = new Set<string>();
          for (const n of nodes) {
            const tw = agents[n.id]?.motion?.talkingWith;
            if (tw && agents[tw] && nodeMap[tw]) {
              const key = [n.id, tw].sort().join('|');
              if (!seen.has(key)) {
                seen.add(key);
                pairs.push([n.id, tw]);
              }
            }
          }
          return pairs.map(([aId, bId]) => {
            const a = posRef.current[aId];
            const b = posRef.current[bId];
            if (!a || !b) return null;
            const midX = (a.x + b.x) / 2;
            const midY = Math.min(a.y, b.y) - 30;
            const nameA = nodeMap[aId]?.name ?? aId;
            const nameB = nodeMap[bId]?.name ?? bId;
            return (
              <div key={`chat-${aId}-${bId}`} className="pc-chat-bubble" style={{ left: midX, top: midY }}>
                💬 {nameA} ↔ {nameB}
              </div>
            );
          });
        })()}

        {/* F1：点击详情气泡（pointer-events:none，点空白或 3 秒后关闭） */}
        {popup && (() => {
          const n = nodeMap[popup.id];
          if (!n) return null;
          const m = agents[popup.id]?.motion;
          const latest = tasks?.find((t) => t.agentId === popup.id);
          return (
            <div className="pc-popup" style={{ left: popup.x, top: popup.y }}>
              <div className="pc-popup-name">{n.name}</div>
              <span className={`role-pill role-${n.role}`}>{ROLE_LABEL[n.role]}</span>
              <div className="pc-popup-status">
                {m?.activity ?? 'idle'}
                {m?.talkingWith ? ` · ↔ ${nodeMap[m.talkingWith]?.name ?? m.talkingWith}` : ''}
              </div>
              {latest?.result && <div className="pc-popup-work">{latest.result.slice(0, 60)}…</div>}
            </div>
          );
        })()}
      </div>
    </div>
  );
}
