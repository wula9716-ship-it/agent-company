// Part C：办公室场景 —— 按后端下发的 AgentMotion 渲染像素小人，并做逐帧线性插值移动。
// 铁律：本组件绝不自行产生移动，只消费后端快照里的 motion（x/y/target/activity/facing）。
//
// 提示词 B：在 agent 渲染层之下新增「房间层」+「像素家具层」，消费 org.rooms 数据。
// 现有 agent 渲染、rAF 插值、zIndex 逻辑完全保留，PixelCharacter 不动。
import { useEffect, useRef, useState } from 'react';
import { CompanyNode, AgentRuntimeState, Facing, OfficeLayout, OfficePoints, Room, TaskState, ROLE_LABEL } from './types';
import { PixelCharacter } from './PixelCharacter';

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

// ---- 像素家具：单个 agent 工位（桌 + 屏 + 椅） ----
// 坐标相对工位锚点 (dx,dy)（小人脚底）。家具坐落在脚下方，小人站在工位后。
function Workstation({ dx, dy }: { dx: number; dy: number }) {
  return (
    <g>
      {/* 显示器（工位后方） */}
      <rect className="furniture-screen" x={dx - 24} y={dy - 10} width={22} height={15} rx={1} />
      <rect x={dx - 24} y={dy - 10} width={22} height={3} fill="#3a4a5e" />
      <rect x={dx - 13} y={dy + 5} width={2} height={5} fill="#1a222c" />
      {/* 桌板（木色） */}
      <rect className="furniture-desk" x={dx - 32} y={dy + 9} width={64} height={10} rx={1} />
      <rect x={dx - 32} y={dy + 9} width={64} height={3} fill="#a07d20" />
      {/* 椅子 */}
      <rect className="furniture-chair" x={dx - 6} y={dy + 20} width={12} height={9} rx={1} />
      <rect x={dx - 8} y={dy + 29} width={16} height={3} fill="#332518" />
    </g>
  );
}

// ---- 像素家具：书架（竖向 3 格，彩色书脊） ----
function Bookshelf({ x, y }: { x: number; y: number }) {
  const bookColors = ['#c0563f', '#3f7ec0', '#c0a83f', '#5ec03f', '#a03fc0', '#3fc0a8'];
  return (
    <g>
      <rect className="furniture-book" x={x} y={y} width={44} height={48} rx={1} />
      {[0, 1, 2].map((i) => (
        <g key={i}>
          <rect x={x + 2} y={y + 3 + i * 15} width={40} height={12} fill="#2c2014" />
          {[0, 1, 2, 3, 4, 5].map((j) => (
            <rect
              key={j}
              x={x + 4 + j * 6.4}
              y={y + 5 + i * 15}
              width={5}
              height={9}
              fill={bookColors[(i * 3 + j) % bookColors.length]}
            />
          ))}
        </g>
      ))}
    </g>
  );
}

// ---- 像素家具：盆栽 ----
function Plant({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <ellipse cx={x} cy={y - 5} rx={9} ry={11} fill="#3a7d44" />
      <ellipse cx={x - 3} cy={y - 8} rx={4.5} ry={5.5} fill="#4a9d54" />
      <ellipse cx={x + 3} cy={y - 4} rx={3.5} ry={4.5} fill="#347040" />
      <rect className="furniture-plant" x={x - 6} y={y + 4} width={12} height={9} rx={1} />
    </g>
  );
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
        {/* 背景层：地板 / 走廊 / 协作区 / 老板台 / 房间 / 像素家具 / 工位名牌 */}
        <svg className="office-bg" width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
          <defs>
            <linearGradient id="floorGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10161f" />
              <stop offset="100%" stopColor="#0b0f15" />
            </linearGradient>
            {/* 每房间一块棋盘格地板纹理（基于房间真实 floorColor） */}
            {rooms?.map((r) => (
              <pattern
                key={`floor-${r.id}`}
                id={`floor-${r.id}`}
                width={20}
                height={20}
                patternUnits="userSpaceOnUse"
              >
                <rect width={20} height={20} fill={r.floorColor} />
                <rect width={10} height={10} fill="rgba(0,0,0,0.08)" />
                <rect x={10} y={10} width={10} height={10} fill="rgba(0,0,0,0.08)" />
                <rect x={10} y={0} width={10} height={10} fill="rgba(255,255,255,0.05)" />
                <rect x={0} y={10} width={10} height={10} fill="rgba(255,255,255,0.05)" />
              </pattern>
            ))}
          </defs>

          {/* 全局地板底色（走廊/间隙可见） */}
          <rect x={0} y={0} width={W} height={H} fill="url(#floorGrad)" />

          {/* ===== 房间层（墙体 + 地板纹理 + 标题） ===== */}
          {rooms?.map((r) => (
            <g key={`room-${r.id}`}>
              {/* 地板 */}
              <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={`url(#floor-${r.id})`} />
              {/* 墙体：粗描边模拟 */}
              <rect
                x={r.x}
                y={r.y}
                width={r.w}
                height={r.h}
                fill="none"
                stroke={r.wallColor}
                strokeWidth={4}
                rx={4}
              />
              {/* 内描边高光 */}
              <rect
                x={r.x}
                y={r.y}
                width={r.w}
                height={r.h}
                fill="none"
                stroke="#ffffff"
                strokeOpacity={0.12}
                strokeWidth={1}
                rx={4}
              />
              {/* 门洞：在墙体上开一段口子（提示词 A 运动逻辑重做，小人沿走廊必经此点） */}
              {r.doorX != null && r.doorY != null && (
                <g>
                  {/* 用地板纹理覆盖该段墙体，抠出开口 */}
                  <rect
                    x={r.doorX - 15}
                    y={r.doorY - 3.5}
                    width={30}
                    height={7}
                    fill={`url(#floor-${r.id})`}
                  />
                  {/* 两侧门框柱 */}
                  <rect x={r.doorX - 16.5} y={r.doorY - 5} width={3} height={10} fill={r.wallColor} rx={1} />
                  <rect x={r.doorX + 13.5} y={r.doorY - 5} width={3} height={10} fill={r.wallColor} rx={1} />
                  {/* 门槛高光（走廊侧） */}
                  <rect
                    x={r.doorX - 14}
                    y={r.doorY - 0.5}
                    width={28}
                    height={1}
                    fill="#ffffff"
                    opacity={0.18}
                  />
                </g>
              )}

              {/* 房间标题标签 */}
              <text
                x={r.x + 9}
                y={r.y + 19}
                fontSize={11}
                fill={r.wallColor}
                fontWeight={700}
                className="room-label"
                style={{ textTransform: 'uppercase' }}
              >
                {r.name}
              </text>
            </g>
          ))}

          {/* ===== 像素家具层（工位桌/屏/椅、会议长桌、书架、植物） ===== */}
          {/* 家具 zIndex 介于地板(0) 与 agent（按 y 动态）之间；pointerEvents 关闭避免挡交互 */}
          <g className="furniture-layer" shapeRendering="crispEdges" style={{ pointerEvents: 'none' }}>
            {/* 每个 agent 工位一套家具 */}
            {nodes.map((n) => {
              const desk = layout[n.id] || { deskX: W / 2, deskY: H / 2 };
              return <Workstation key={`ws-${n.id}`} dx={desk.deskX} dy={desk.deskY} />;
            })}

            {/* 会议室长桌 + 6 把椅子（Office B 中央） */}
            {(() => {
              const mt = rooms?.find((r) => r.id === 'office-b');
              if (!mt) return null;
              const cx = mt.x + mt.w / 2;
              const cy = mt.y + mt.h / 2;
              const bx = cx - 70;
              const by = cy - 22;
              const chairXs = [cx - 50, cx, cx + 50];
              return (
                <g key="meeting">
                  <rect className="furniture-desk" x={bx} y={by} width={140} height={44} rx={6} />
                  <rect x={bx} y={by} width={140} height={6} fill="#a07d20" />
                  {/* 上方 3 椅 */}
                  {chairXs.map((cx2, i) => (
                    <rect
                      key={`ct-${i}`}
                      className="furniture-chair"
                      x={cx2 - 7}
                      y={by - 11}
                      width={14}
                      height={9}
                      rx={1}
                    />
                  ))}
                  {/* 下方 3 椅 */}
                  {chairXs.map((cx2, i) => (
                    <rect
                      key={`cb-${i}`}
                      className="furniture-chair"
                      x={cx2 - 7}
                      y={by + 46}
                      width={14}
                      height={9}
                      rx={1}
                    />
                  ))}
                </g>
              );
            })()}

            {/* 书架：office-a 与 office-c 各一座 */}
            <Bookshelf x={250} y={64} />
            <Bookshelf x={892} y={322} />

            {/* 盆栽：点缀各房间角落 */}
            <Plant x={296} y={262} />
            <Plant x={26} y={506} />
            <Plant x={618} y={196} />
          </g>

          {/* ===== 装饰覆盖层（走廊 / 协作区 / 老板台） ===== */}
          {/* 横向走廊（经理排与执行层排之间） */}
          <line x1={0} y1={300} x2={W} y2={300} stroke="#1c2530" strokeWidth={16} strokeDasharray="3 12" />
          {/* 协作区 */}
          <circle cx={points.collabSpot.x} cy={points.collabSpot.y} r={48} fill="#141d29" stroke="#2b323d" strokeWidth={2} />
          <text x={points.collabSpot.x} y={points.collabSpot.y + 66} fill="#8b949e" fontSize={12} textAnchor="middle" fontFamily="monospace">
            协作区
          </text>
          {/* 老板发布台 */}
          <g>
            <rect x={points.bossPoint.x - 74} y={points.bossPoint.y - 20} width={148} height={42} rx={7} fill="#161d27" stroke="#3ba9ff" strokeWidth={2} />
            <text x={points.bossPoint.x} y={points.bossPoint.y + 6} fill="#c9d1d9" fontSize={12} textAnchor="middle" fontFamily="monospace">
              老板发布台
            </text>
          </g>

          {/* ===== 工位名牌（叠加在家具上方） ===== */}
          {nodes.map((n) => {
            const desk = layout[n.id] || { deskX: W / 2, deskY: H / 2 };
            return (
              <text
                key={`name-${n.id}`}
                x={desk.deskX}
                y={desk.deskY + 44}
                fill="#8b949e"
                fontSize={11}
                textAnchor="middle"
                fontFamily="monospace"
              >
                {n.name}
              </text>
            );
          })}
        </svg>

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
            >
              <PixelCharacter
                activity={activity}
                facing={p.facing}
                agentId={n.id}
                size={64}
                noTransition
                talkingWith={m?.talkingWith ? nodeMap[m.talkingWith]?.name : undefined}
                label={n.name}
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
