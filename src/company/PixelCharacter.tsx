// 星露谷风像素小人（提示词4 重做版 v3）：直接渲染 OpenOPC / pixel-agents 的
// 真实角色精灵图（char_0~char_5.png），用 CSS sprite-sheet（background-image +
// background-position + image-rendering: pixelated）驱动帧动画，不再手搓 SVG。
//
// 美术来源与署名见 src/company/sprites/SPRITES.md（务必保留，itch.io 要求署名）。
//
// 渲染方案：
//   - 每个 char_N.png 是一张 112×96 的精灵表：3 方向行 × 7 帧/行，每帧 16×32。
//   - 方向行：0=down(正面) / 1=up(背面) / 2=right(右侧面)；left = 水平翻转 right 行。
//   - 帧语义：[走0,走1,走2,打字0,打字1,阅读0,阅读1]；
//       walking → [0,1,2,1]；typing/talking → [3,4]；idle/thinking → 帧 1（静态站姿）。
//   - 动画完全由 CSS 类 + @keyframes steps() 驱动（见 src/index.css 的 .pc-sprite-*），
//     组件不跑逐帧时钟，OfficeScene 的 60fps rAF 只触发 React 协调，不重算几何。
// 契约见 types.ts：本组件只负责「渲染动作」，不实现任何移动逻辑。
import type { CSSProperties } from 'react';
import { Activity, Facing } from './types';
import {
  CHAR_URLS,
  FRAME_W,
  FRAME_H,
  SHEET_W,
  SHEET_H,
  getCharIndex,
} from './sprites/characterSprites';

// 方向 → 精灵表行号（与 pixel-agents/core/src/assets/constants.ts 完全一致）
const DIR_ROW: Record<'down' | 'up' | 'right', number> = { down: 0, up: 1, right: 2 };

export interface PixelCharacterProps {
  /** agent 唯一 id，用于取差异化外观（11 角色 → 6 基础精灵） */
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
  /** 衣服主色（当前精灵图已含配色，此字段保留兼容但不再影响渲染） */
  color?: string;
  /** 视觉宽度（像素）。单帧自然 16 宽，故显示高 = size × 2（1:2 顶视角惯例）。默认 64 */
  size?: number;
  /** OfficeScene 用 rAF 自行逐帧插值，传 true 关闭内置过渡以免双重动画 */
  noTransition?: boolean;
}

export function PixelCharacter({
  agentId,
  activity,
  facing,
  x,
  y,
  talkingWith,
  label,
  color,
  size = 64,
  noTransition = false,
}: PixelCharacterProps) {
  const idx = getCharIndex(agentId);
  const url = CHAR_URLS[idx];

  // 朝向 → 行；left 用 right 行 + 水平翻转
  const isLeft = facing === 'left';
  const dir: 'down' | 'up' | 'right' = isLeft ? 'right' : facing;
  const row = DIR_ROW[dir];

  // 动作 → 动画类 + 静态帧
  const animClass =
    activity === 'walking'
      ? 'sprite-walk'
      : activity === 'typing' || activity === 'talking'
        ? 'sprite-type'
        : 'sprite-idle'; // idle / thinking / 其它：静态站姿

  // 显示缩放：单帧自然 16×32，size 决定单帧宽度
  const S = size / FRAME_W;
  const spriteW = FRAME_W * S; // = size
  const spriteH = FRAME_H * S; // = 2 × size
  const sheetW = SHEET_W * S;
  const sheetH = SHEET_H * S;
  const fw = FRAME_W * S; // 单帧宽（缩放后），供 CSS 计算 background-position-x
  const rowY = -row * FRAME_H * S; // 行偏移（缩放后）

  const spriteStyle: CSSProperties = {
    width: `${spriteW}px`,
    height: `${spriteH}px`,
    backgroundImage: `url("${url}")`,
    backgroundSize: `${sheetW}px ${sheetH}px`,
    backgroundPositionY: `${rowY}px`,
    // 静态 idle 用行走帧 1（x = -fw）；walk/type 由 CSS 动画接管 background-position-x
    backgroundPositionX: animClass === 'sprite-idle' ? 'calc(var(--fw) * -1)' : undefined,

    // 供 @keyframes 通过 calc(var(--fw) * N) 计算各帧 x 偏移
    ['--fw' as string]: `${fw}px`,
  } as CSSProperties;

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
              width: spriteW,
              height: spriteH,
              transition: noTransition ? 'none' : 'left 0.12s linear, top 0.12s linear',
              zIndex: Math.round(y),
              pointerEvents: 'none',
            }
          : { position: 'relative', width: spriteW, height: spriteH, display: 'inline-block' }
      }
    >
      {label && <div className="pc-label">{label}</div>}
      {activity === 'talking' && (
        <div className="pc-bubble">{talkingWith ? `↔ ${talkingWith}` : '…'}</div>
      )}
      {activity === 'thinking' && <div className="pc-bubble pc-bubble-think">?</div>}

      <div className={`pc-sprite-wrap ${activity === 'walking' ? 'is-walking' : ''}`}>
        <div className={`pc-sprite ${animClass} ${isLeft ? 'sprite-left' : ''}`} style={spriteStyle} />
      </div>
    </div>
  );
}
