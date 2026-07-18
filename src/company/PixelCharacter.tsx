// 星露谷风像素小人（提示词4 重做版）：由 characterGen 程序化生成 48×72 SVG，
// 动作完全由 props（activity/facing）驱动，动画复用 src/index.css 的 pc-* 帧类。
// 契约见 types.ts：本组件只负责「渲染动作」，不实现任何移动逻辑。
import { Activity, Facing } from './types';
import {
  buildCharacterSVG,
  genericVisual,
  getAgentVisual,
  type AgentVisual,
} from './sprites/characterGen';

// 缓存：同一 (agentId, facing, activity) 的 SVG 内层只生成一次，
// 避免 OfficeScene 每帧 rAF 重算（11 角色 × 60fps 的代价）。
const cache = new Map<string, string>();
function getInner(v: AgentVisual, facing: 'down' | 'up' | 'right', activity: Activity): string {
  const key = `${v.id}:${facing}:${activity}`;
  let s = cache.get(key);
  if (!s) {
    s = buildCharacterSVG(v, facing, activity);
    cache.set(key, s);
  }
  return s;
}

export interface PixelCharacterProps {
  /** agent 唯一 id，用于取差异化外观（11 角色矩阵） */
  agentId?: string;
  activity: Activity;
  facing: Facing;
  /** 办公室坐标；给了就绝对定位（脚底锚点），不给就内联渲染（卡片用法） */
  x?: number;
  y?: number;
  /** 正在交流的对方名字（talking 时显示在气泡里） */
  talkingWith?: string;
  /** 名牌（头顶上方） */
  label?: string;
  /** 衣服主色（仅在没有 agentId 时作兜底） */
  color?: string;
  /** 视觉尺寸（像素，≈逻辑像素在屏幕上的大小；默认 64 → 颗粒度 ~1.3px） */
  size?: number;
  /** OfficeScene 用 rAF 自行逐帧插值，传 true 关闭内置过渡以免双重动画 */
  noTransition?: boolean;
}

const W = 48;
const H = 72;

export function PixelCharacter({
  agentId,
  activity,
  facing,
  x,
  y,
  talkingWith,
  label,
  color = '#5b8def',
  size = 64,
  noTransition = false,
}: PixelCharacterProps) {
  const v = agentId ? getAgentVisual(agentId) : genericVisual(color);

  // thinking 用 idle 姿势 + 显示「?」气泡；其余按实际 activity
  const pose: Activity = activity === 'thinking' ? 'idle' : activity;
  const flipX = facing === 'left';
  const facingForDraw = flipX ? 'right' : facing;

  const walking = activity === 'walking';
  const idle = activity === 'idle' || activity === 'thinking';
  const rootAnim = walking ? 'pc-walk' : idle ? 'pc-idle' : '';

  const inner = getInner(v, facingForDraw, pose);
  const h = (size * H) / W;

  return (
    <div
      className={`pixel-char ${activity === 'talking' ? 'is-talking' : ''}`}
      style={
        x != null && y != null
          ? {
              position: 'absolute',
              left: x,
              top: y,
              transform: 'translate(-50%, -100%)',
              width: size,
              height: h,
              transition: noTransition ? 'none' : 'left 0.12s linear, top 0.12s linear',
              zIndex: Math.round(y),
              pointerEvents: 'none',
            }
          : { position: 'relative', width: size, height: h, display: 'inline-block' }
      }
    >
      {label && <div className="pc-label">{label}</div>}
      {activity === 'talking' && (
        <div className="pc-bubble">{talkingWith ? `↔ ${talkingWith}` : '…'}</div>
      )}
      {activity === 'thinking' && <div className="pc-bubble pc-bubble-think">?</div>}

      <svg
        width={size}
        height={h}
        viewBox={`0 0 ${W} ${H}`}
        shapeRendering="crispEdges"
        className={rootAnim}
        style={{ overflow: 'visible', display: 'block' }}
      >
        <g transform={flipX ? `translate(${W},0) scale(-1,1)` : undefined}>
          {inner}
        </g>
      </svg>
    </div>
  );
}
