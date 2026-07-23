// ============================================================================
// characterSprites.ts —— 真实像素角色精灵（来自 OpenOPC / pixel-agents 项目）
//
// ⚠️ 美术来源（务必保留署名）：
//   本目录下的 char_0.png ~ char_5.png 取自 pixel-agents-hq/pixel-agents
//   （https://github.com/pixel-agents-hq/pixel-agents），其办公室可视化即 OpenOPC
//   的像素办公室所借鉴。原始角色素材基于 JIK-A-4 的
//   "Metro City — Free Topdown Character Pack"（itch.io，免费，需署名）。
//   本文件复用其精灵图与帧布局，未做重绘。
//
// 精灵图规格（与 pixel-agents/core/src/assets/constants.ts 完全一致）：
//   - 每个 char_N.png 尺寸 112 × 96
//   - 3 个方向行 × 7 帧/行，每帧 16 × 32 px
//       行 0 (y 0~31)   = down（正面）
//       行 1 (y 32~63)  = up（背面）
//       行 2 (y 64~95)  = right（右侧面）
//   - 每行 7 帧语义：[走0, 走1, 走2, 打字0, 打字1, 阅读0, 阅读1]
//       · 行走循环 = [0,1,2,1]（4 步）
//       · 打字循环 = [3,4]（2 步）
//       · 阅读循环 = [5,6]（2 步）
//       · idle/static = 行走帧索引 1
//   - left 方向 = 水平翻转 right 行
//
// 渲染方式：CSS sprite-sheet（background-image + background-position + pixelated），
//           比逐帧 <img> 切换更省、比 canvas 更贴合本项目 SVG/HTML 栈。
// ============================================================================

// 真实精灵图（Vite 会将其转为打包后的 URL）
import char0 from './characters/char_0.png';
import char1 from './characters/char_1.png';
import char2 from './characters/char_2.png';
import char3 from './characters/char_3.png';
import char4 from './characters/char_4.png';
import char5 from './characters/char_5.png';

export const CHAR_URLS: string[] = [char0, char1, char2, char3, char4, char5];

// 帧布局常量（与 pixel-agents 对齐）
export const FRAME_W = 16;
export const FRAME_H = 32;
export const FRAMES_PER_ROW = 7;
export const SHEET_W = FRAME_W * FRAMES_PER_ROW; // 112
export const SHEET_H = FRAME_H * 3;              // 96

// 动画时长（秒/帧，与 pixel-agents/constants.ts 一致）
export const WALK_FRAME_DURATION_SEC = 0.15;
export const TYPE_FRAME_DURATION_SEC = 0.3;

type DirKey = 'down' | 'up' | 'right';
const DIR_ROW: Record<DirKey, number> = { down: 0, up: 1, right: 2 };

/**
 * 11 个 agent → 6 个基础精灵的映射。
 * 索引 % 6 均匀铺开：4 位管理者(ceo/pm/ops/fin)各占 0~3 互不相同；
 * 其余执行层复用，保证同屏视觉不撞车太多。
 * 来源：server/org.ts 的 COMPANY 顺序。
 */
const AGENT_CHAR: Record<string, number> = {
  ceo: 0,
  pm: 1,
  ops: 2,
  fin: 3,
  fe: 4,
  be: 5,
  qa: 0,
  content: 1,
  community: 2,
  accountant: 3,
  auditor: 4,
};

export function getCharIndex(agentId?: string): number {
  if (agentId && agentId in AGENT_CHAR) return AGENT_CHAR[agentId];
  // 未知 agent：用名字 hash 兜底，保证稳定不跳变
  let h = 0;
  const s = agentId ?? 'generic';
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % CHAR_URLS.length;
}

/**
 * 计算某一时刻应显示的帧：返回 { url, dirRow, frame }
 * - activity: idle/thinking → 静态（行走帧 1）
 * - walking → 行走循环 [0,1,2,1]
 * - typing/talking → 打字循环 [3,4]（talking 复用打字动作，双手有手势感）
 */
export function resolveFrame(
  agentId: string | undefined,
  facing: 'up' | 'down' | 'left' | 'right',
  activity: 'idle' | 'walking' | 'typing' | 'talking' | 'thinking',
  tSec: number,
): { url: string; dirRow: number; frame: number } {
  const url = CHAR_URLS[getCharIndex(agentId)];
  const dir: DirKey = facing === 'left' ? 'right' : facing;
  const dirRow = DIR_ROW[dir];

  let frame: number;
  if (activity === 'walking') {
    const step = Math.floor(tSec / WALK_FRAME_DURATION_SEC) % 4;
    frame = [0, 1, 2, 1][step];
  } else if (activity === 'typing' || activity === 'talking') {
    frame = 3 + (Math.floor(tSec / TYPE_FRAME_DURATION_SEC) % 2);
  } else {
    frame = 1; // idle / thinking：静态站姿
  }
  return { url, dirRow, frame };
}
