// ============================================================================
// characterGen.ts —— 星露谷风像素小人「程序化」生成器（纯函数，无 React 依赖）
//
// v2 —— 提示词4 视角修正版：所有部件从平面方块人改为真正的
//      **Top-down Oblique / 3/4 斜俯视视角**（OpenOPC / Stardew Valley 标准）
//      核心特征：头顶可见椭圆冠、肩膀横向展开有宽度、身体有厚度、
//               腿部从躯干下方伸出呈短圆柱状、面部在斜面上。
//
// 设计目标（对照 提示词4 硬指标）：
//   1. 画布 48 × 72 逻辑像素（原 16×20 的 10 倍细节量）
//   2. 每个逻辑像素在屏幕上 ≤3px（OfficeScene size 默认 64 → ~1.33px）
//   3. 1px 深色描边（轮廓 + 部件交界），不再是色块
//   4. 调色板无纯黑纯白、无高饱和原色（统一降饱和 + 近黑 #1A1A2E）
//   5. 头部能画出 眼睛/嘴/眉；头发有分缕；衣服有衣褶阴影
//   6. 11 个 agent 靠「发型 > 服装 > 配饰」结构化区分，静态截图一眼可辨
//   7. ⭐ 视角必须是 3/4 斜俯视（头顶+肩宽+身体厚度），不是正面方块人
//
// 对外 API：
//   getAgentVisual(id)              -> AgentVisual（11 个真实角色的外观配置）
//   buildCharacterSVG(v,facing,act) -> 内层 SVG 标记字符串（阴影 + 各部件 <g>）
//   buildOldCharacterSVG(color)     -> 旧版 16×20 风格（仅用于 preview 对比）
//
// facing 只画 down / up / right 三向；left 由 PixelCharacter 用 scale(-1,1) 镜像 right。
// 动画由 CSS 类驱动（pc-idle / pc-walk / pc-legs / pc-arms-* / pc-mouth-talk），
// 本模块只负责「某一姿势的一帧」静态几何，不生产位移。
// ============================================================================

export type Facing = 'down' | 'up' | 'left' | 'right';
export type Activity = 'idle' | 'walking' | 'typing' | 'talking' | 'thinking';

// ---- 发型 / 服装 / 配饰 枚举 ----
export type HairStyle =
  | 'slickBack'   // 背头（ceo）
  | 'short'       // 利落短发（pm）
  | 'longHair'    // 长发及肩（ops）
  | 'messy'       // 凌乱短发（fe）
  | 'buzz'        // 寸头（be）
  | 'bun'         // 丸子头（qa）
  | 'ponytail'    // 马尾（content）
  | 'bob'         // 波波头（accountant）
  | 'sidePart'    // 侧分短发（auditor）
  | 'grayShort';  // 花白短发（fin）

export type ShirtStyle =
  | 'suit'        // 西装（ceo / auditor）
  | 'blazer'      // 西装外套敞开（fin）
  | 'hoodie'      // 连帽卫衣（fe）
  | 'tshirt'      // T 恤（be / qa / community）
  | 'knit'        // 针织衫（ops）
  | 'plaid'       // 格子衫（预留）
  | 'turtleneck'  // 高领（accountant）
  | 'shirt';      // 衬衫（pm / content）

export type Accessory =
  | 'tie'         // 领带（ceo）
  | 'glasses'     // 黑框眼镜（pm / qa）
  | 'badge'       // 工牌（be）
  | 'earring'     // 耳环（community）
  | 'none';

export interface AgentVisual {
  id: string;
  name: string;
  skin: string;
  skinShadow: string;
  hairStyle: HairStyle;
  hairColor: string;
  hairShade: string;       // 头发深一档（用于头发与皮肤交界，替代描边色）
  shirtColor: string;      // 主色（来自 agent.color，已降饱和）
  shirtStyle: ShirtStyle;
  pantsColor: string;
  shoeColor: string;
  accessory: Accessory;
  memory: string;          // 一句话视觉记忆点
}

// ============================================================================
// 颜色工具：hex <-> rgb / 明暗 / 降饱和
// ============================================================================
function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const m = hex.replace('#', '');
  const n = parseInt(m.length === 3 ? m.split('').map((c) => c + c).join('') : m, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
function darken(hex: string, amt: number): string {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHex(r * (1 - amt), g * (1 - amt), b * (1 - amt));
}
function lighten(hex: string, amt: number): string {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHex(r + (255 - r) * amt, g + (255 - g) * amt, b + (255 - b) * amt);
}
function desaturate(hex: string, amt: number): string {
  const { r, g, b } = hexToRgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const gray = rgbToHex(l, l, l);
  const mix = (a: number, bN: number) => a + (bN - a) * amt;
  return rgbToHex(
    mix(r, hexToRgb(gray).r),
    mix(g, hexToRgb(gray).g),
    mix(b, hexToRgb(gray).b),
  );
}

// ============================================================================
// 全局常量（调色板合规：无 #000 / #FFF）
// ============================================================================
const OUT = '#2A2A3E';        // 角色外轮廓描边（深蓝灰，非纯黑）
const SHOE = '#1A1A2E';       // 鞋（近黑非纯黑）
const SKIN = '#F5C8A0';       // 皮肤基准
const SKIN_SH = '#DBA97E';    // 皮肤阴影
const WHITE = '#F5F5F5';      // 替代纯白
const MOUTH = '#8a5a44';      // 闭合嘴
const MOUTH_OPEN = '#5a2f26'; // 张嘴
const BLUSH = '#f6a5b5';      // 腮红
const PANTS = '#3A3A5E';      // 统一深色裤

// ============================================================================
// 11 个真实 agent 的视觉差异化矩阵（来源：server/org.ts 的 COMPANY）
// 关键：发型尽量不重复，配饰制造职业身份感，颜色仅作辅助。
// ============================================================================
const RAW: Omit<AgentVisual, 'skin' | 'skinShadow' | 'shoeColor'>[] = [
  {
    id: 'ceo', name: '总指挥',
    hairStyle: 'slickBack', hairColor: '#2A2A3E', hairShade: '#15151f',
    shirtColor: '#ff5277', shirtStyle: 'suit', pantsColor: '#2B2B40',
    accessory: 'tie', memory: '唯一穿西装打红领带 + 背头，决策者的排面',
  },
  {
    id: 'pm', name: '研发经理',
    hairStyle: 'short', hairColor: '#3A2A1A', hairShade: '#241a10',
    shirtColor: '#3ba9ff', shirtStyle: 'shirt', pantsColor: '#2F3A4A',
    accessory: 'glasses', memory: '黑框眼镜 + 利落短发，技术骨干既视感',
  },
  {
    id: 'ops', name: '运营经理',
    hairStyle: 'longHair', hairColor: '#6B4A2B', hairShade: '#4a3019',
    shirtColor: '#ffb000', shirtStyle: 'knit', pantsColor: '#4A3A2A',
    accessory: 'none', memory: '长发及肩 + 暖橙针织，运营的温度',
  },
  {
    id: 'fin', name: '财务经理',
    hairStyle: 'grayShort', hairColor: '#9A9A9A', hairShade: '#6f6f6f',
    shirtColor: '#36d399', shirtStyle: 'blazer', pantsColor: '#2B3A33',
    accessory: 'none', memory: '花白短发 + 灰绿西装，最稳重年长感',
  },
  {
    id: 'fe', name: '前端',
    hairStyle: 'messy', hairColor: '#5A3A1A', hairShade: '#3a2610',
    shirtColor: '#7c9cff', shirtStyle: 'hoodie', pantsColor: '#2F3A4A',
    accessory: 'none', memory: '凌乱短发 + 连帽卫衣，前端の随性',
  },
  {
    id: 'be', name: '后端',
    hairStyle: 'buzz', hairColor: '#2A2A2E', hairShade: '#15151f',
    shirtColor: '#5ad1c9', shirtStyle: 'tshirt', pantsColor: '#2B3A3A',
    accessory: 'badge', memory: '寸头 + 胸前工牌，后端工程师的极简',
  },
  {
    id: 'qa', name: '测试',
    hairStyle: 'bun', hairColor: '#7A4A2A', hairShade: '#523019',
    shirtColor: '#b89bff', shirtStyle: 'tshirt', pantsColor: '#3A2F4A',
    accessory: 'glasses', memory: '丸子头 + 眼镜，细致严谨的守门员',
  },
  {
    id: 'content', name: '内容',
    hairStyle: 'ponytail', hairColor: '#D4A82E', hairShade: '#9c7a1f',
    shirtColor: '#ffd166', shirtStyle: 'shirt', pantsColor: '#4A3A2A',
    accessory: 'none', memory: '黄发马尾，内容策划的明亮标签',
  },
  {
    id: 'community', name: '社群',
    hairStyle: 'short', hairColor: '#5A3A2A', hairShade: '#3a2610',
    shirtColor: '#ff9f6e', shirtStyle: 'tshirt', pantsColor: '#4A3326',
    accessory: 'earring', memory: '短发 + 单侧金耳环，社群的活泼',
  },
  {
    id: 'accountant', name: '会计',
    hairStyle: 'bob', hairColor: '#2A2A2E', hairShade: '#15151f',
    shirtColor: '#7ee0a8', shirtStyle: 'turtleneck', pantsColor: '#2B3A33',
    accessory: 'none', memory: '波波头 + 黑色高领，会计的利落',
  },
  {
    id: 'auditor', name: '审计',
    hairStyle: 'sidePart', hairColor: '#2A2A2E', hairShade: '#15151f',
    shirtColor: '#4fc08d', shirtStyle: 'suit', pantsColor: '#2B3A33',
    accessory: 'none', memory: '侧分短发 + 西装，审计的克制专业',
  },
];

function buildVisual(r: Omit<AgentVisual, 'skin' | 'skinShadow' | 'shoeColor'>): AgentVisual {
  return {
    ...r,
    skin: SKIN,
    skinShadow: SKIN_SH,
    shoeColor: SHOE,
    shirtColor: desaturate(r.shirtColor, 0.18),
  };
}

const VISUALS: Record<string, AgentVisual> = Object.fromEntries(
  RAW.map((r) => [r.id, buildVisual(r)]),
);

export function getAgentVisual(id: string): AgentVisual {
  return VISUALS[id] ?? buildVisual(RAW[0]);
}

export function genericVisual(color: string): AgentVisual {
  return buildVisual({
    id: 'generic',
    name: 'Agent',
    hairStyle: 'short',
    hairColor: '#3A2A1A',
    hairShade: '#241a10',
    shirtColor: color || '#5b8def',
    shirtStyle: 'tshirt',
    pantsColor: '#2F3A4A',
    accessory: 'none',
    memory: '通用外观',
  });
}

export function allAgentVisuals(): AgentVisual[] {
  return RAW.map((r) => VISUALS[r.id]);
}

// ============================================================================
// 底层绘制原语
// ============================================================================
type RectOpts = { cls?: string; opacity?: number; rx?: number };
/** 绘制一个实心矩形 */
function R(x: number, y: number, w: number, h: number, fill: string, o: RectOpts = {}): string {
  const cls = o.cls ? ` class="${o.cls}"` : '';
  const op = o.opacity != null ? ` opacity="${o.opacity}"` : '';
  const rx = o.rx != null ? ` rx="${o.rx}"` : '';
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${cls}${op}${rx}/>`;
}
/** 绘制椭圆（用于头顶冠等曲线形状） */
function E(cx: number, cy: number, rx: number, ry: number, fill: string, o: RectOpts = {}): string {
  const cls = o.cls ? ` class="${o.cls}"` : '';
  const op = o.opacity != null ? ` opacity="${o.opacity}"` : '';
  return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}"${cls}${op}/>`;
}
/** 带 1px 描边的部件：先画 OUT 底（外扩 1px），再画填充 */
function part(x: number, y: number, w: number, h: number, fill: string, outColor: string, cls?: string): string {
  return R(x - 1, y - 1, w + 2, h + 2, outColor, { cls }) + R(x, y, w, h, fill, { cls });
}
function G(cls: string, inner: string): string {
  return `<g class="${cls}">${inner}</g>`;
}

// 派生色
function shirtDark(v: AgentVisual): string { return darken(v.shirtColor, 0.3); }
function shirtLight(v: AgentVisual): string { return lighten(v.shirtColor, 0.22); }

// ============================================================================
// 阴影（脚下椭圆软阴影）
// ============================================================================
function shadow(): string {
  return `<ellipse cx="24" cy="69.5" rx="12" ry="3" fill="rgba(0,0,0,0.28)"/>`;
}

// ============================================================================
// 腿 / 鞋（3/4 斜俯视：两条腿从躯干下方伸出，像短圆柱，
//           walking 时整组由 CSS .pc-legs 驱动做 4 帧循环）
// down: 左腿稍后(x偏左)，右腿稍前(x偏右)
// up: 同样两腿可见（从背后看也是两根柱子）
// right: 右腿在前(更靠右)，左腿在后(被部分遮挡)
// ============================================================================
function legs(v: AgentVisual, facing: 'down' | 'up' | 'right'): string {
  const PAN = v.pantsColor;
  const PANSH = darken(PAN, 0.3);
  const inner: string[] = [];

  /** 单条腿：裤管 + 鞋，带描边。x=腿中心偏移 */
  const oneLeg = (cls: string, legX: number) => {
    let s = '';
    // 裤管描边底 + 填充（斜俯视下腿稍宽以体现厚度：8×18）
    s += R(legX - 1, 47, 10, 19, OUT);
    s += R(legX, 48, 8, 15, PAN);
    // 裤管细节：胯部深色 + 膝部褶皱
    s += R(legX, 48, 8, 2, PANSH);
    s += R(legX, 58, 8, 1, PANSH);
    // 鞋：描边 + 鞋面 + 鞋口线
    s += R(legX - 1, 62, 10, 7, OUT);
    s += R(legX, 63, 8, 5, v.shoeColor);
    s += R(legX, 63, 8, 1, darken(v.shoeColor, 0.25));
    return G(cls, s);
  };

  if (facing === 'right') {
    // 右朝向：右腿在前(更靠右+略低=透视靠前)，左腿在后
    inner.push(oneLeg('pc-leg-l', 17)); // 左后腿
    inner.push(oneLeg('pc-leg-r', 27)); // 右前腿
  } else {
    // down/up：左腿稍后，右腿稍前（对称于中心线 x≈24）
    inner.push(oneLeg('pc-leg-l', 16)); // 左腿（稍后）
    inner.push(oneLeg('pc-leg-r', 26)); // 右腿（稍前）
  }
  return G('pc-legs', inner.join(''));
}

// ============================================================================
// 躯干 / 上衣（3/4 斜俯视核心：肩宽 >> 躯干宽度，体现体积感）
//   down: 宽肩展开 + 正面躯干 + 衣领/翻领细节
//   up:   宽肩背面 + 后背躯干
//   right: 右肩突出 + 侧面躯干（右厚左薄）
// ============================================================================
function torso(v: AgentVisual, facing: 'down' | 'up' | 'right', activity: Activity): string {
  const SC = v.shirtColor;
  const SD = shirtDark(v);
  const SL = shirtLight(v);
  let s = '';

  if (facing === 'right') {
    // ===== 右侧面斜俯视：右肩突出，躯干向右侧倾斜 =====
    // 躯干主体（比正面窄，因为看到的是侧面+部分正面）
    s += R(21, 26, 16, 23, OUT);          // 躯干描边
    s += R(22, 27, 14, 21, SC);            // 躯干填充
    // 右肩（前方，更宽更显眼）
    s += R(32, 24, 10, 7, OUT);
    s += R(33, 25, 8, 5, SL);             // 右肩受光面
    // 左肩（后方，较窄，暗）
    s += R(18, 25, 6, 5, OUT);
    s += R(19, 26, 4, 3, SD);             // 左肩背光
    // 侧面明暗条
    s += R(22, 27, 3, 21, SL);            // 前沿受光
    s += R(33, 27, 3, 21, SD);            // 后沿背光
    // 衣褶
    s += R(26, 34, 2, 10, SD, { opacity: 0.6 });
    // 领口（侧面只看到一个边缘）
    if (v.shirtStyle === 'turtleneck') {
      s += R(24, 24, 8, 5, SD);
    } else if (v.shirtStyle === 'suit' || v.shirtStyle === 'blazer') {
      s += R(27, 26, 4, 10, SD);         // 侧翻领
    } else {
      s += R(26, 27, 6, 2, SD);
    }
  } else if (facing === 'up') {
    // ===== 背面斜俯视：双肩背面 + 后背躯干 =====
    // 肩膀（从背后看仍然很宽）
    s += R(8, 24, 12, 7, OUT);            // 左肩背面
    s += R(9, 25, 10, 5, SD);             // 左肩填充（暗）
    s += R(28, 24, 12, 7, OUT);           // 右肩背面
    s += R(29, 25, 10, 5, SD);            // 右肩填充（暗）
    // 后背躯干
    s += R(16, 27, 16, 22, OUT);
    s += R(17, 28, 14, 20, SD);           // 整体偏暗（背光）
    // 中央脊柱高光线
    s += R(23, 28, 2, 20, lighten(SD, 0.15));
    // 后背衣褶
    s += R(19, 35, 2, 10, darken(SD, 0.15), { opacity: 0.6 });
    s += R(27, 35, 2, 10, darken(SD, 0.15), { opacity: 0.6 });
    // 下摆
    s += R(17, 46, 14, 3, SD);
  } else {
    // ===== 正面斜俯视（down）：⭐ 最关键的方向 =====
    // 双肩横向大幅展开 — 这是"非方块人"的第一视觉信号
    // 左肩帽
    s += R(7, 24, 12, 7, OUT);
    s += R(8, 25, 10, 5, SL);             // 左肩受光
    // 右肩帽
    s += R(29, 24, 12, 7, OUT);
    s += R(30, 25, 10, 5, SL);            // 右肩受光
    // 主躯干（肩之间，比肩窄 → 形成倒梯形轮廓）
    s += R(16, 26, 16, 23, OUT);
    s += R(17, 27, 14, 21, SC);
    // 圆柱明暗：中央高光 + 两侧微暗（模拟圆筒躯干的受光）
    s += R(17, 27, 4, 21, SL);             // 左侧受光过渡
    s += R(27, 27, 4, 21, SD);             // 右侧背光过渡
    s += R(22, 27, 4, 21, lighten(SL, 0.08)); // 中央高光带

    // ---- 领口 / 上衣风格细节 ----
    const collarY = 27;
    if (v.shirtStyle === 'turtleneck') {
      // 高领：围住脖子底部
      s += R(20, 24, 8, 5, SD);
      s += R(21, 24, 6, 2, darken(SD, 0.2));
    } else if (v.shirtStyle === 'hoodie') {
      // 卫衣：宽帽檐 + 抽绳 + 口袋
      s += R(15, 25, 18, 4, SD);          // 帽檐
      s += R(23, 29, 1, 8, WHITE, { opacity: 0.75 }); // 抽绳左
      s += R(26, 29, 1, 8, WHITE, { opacity: 0.75 }); // 抽绳右
      s += R(19, 39, 10, 6, SD);           // 袋鼠口袋
    } else if (v.shirtStyle === 'suit' || v.shirtStyle === 'blazer') {
      // 西装 V 领 + 翻领
      s += R(21, collarY, 6, 2, SD);       // 领座
      s += R(17, 28, 5, 12, SD);           // 左翻领（向外展开）
      s += R(26, 28, 5, 12, SD);           // 右翻领
      s += R(22, 28, 4, 12, v.shirtStyle === 'blazer' ? SL : SD); // 门襟
      // 西装驳头（翻领尖端）
      s += R(18, 37, 3, 3, SD);
      s += R(27, 37, 3, 3, SD);
    } else if (v.shirtStyle === 'knit') {
      // 针织横纹
      [30, 34, 38, 42].forEach((yy) => { s += R(17, yy, 14, 1, SD); });
      s += R(21, collarY, 6, 2, SD);
    } else if (v.shirtStyle === 'plaid') {
      [22, 28, 34, 40].forEach((yy) => { s += R(17, yy, 14, 1, SD, { opacity: 0.7 }); });
      [19, 24, 29].forEach((xx) => { s += R(xx, 27, 1, 21, SD, { opacity: 0.7 }); });
    } else {
      // shirt / tshirt 圆领
      s += R(20, collarY, 8, 2, SD);
    }

    // 衣褶阴影（≥2 处，验收项）
    s += R(18, 33, 2, 12, SD, { opacity: 0.55 });
    s += R(28, 35, 2, 10, SD, { opacity: 0.55 });

    // ---- 配饰：领带 / 工牌（画在躯干层） ----
    if (v.accessory === 'tie') {
      const TIE = '#8B2C2C';
      s += R(21, 26, 6, 5, OUT);          // 领结底
      s += R(22, 27, 4, 3, TIE);
      s += R(22, 30, 4, 16, OUT);          // 领带身底
      s += R(23, 31, 2, 14, TIE);          // 领带身
      s += R(23, 38, 2, 8, darken(TIE, 0.2)); // 领带阴影
    }
    if (v.accessory === 'badge') {
      s += R(29, 27, 1, 9, OUT);           // 挂绳
      s += R(30, 30, 6, 6, OUT);           // 工牌底
      s += R(31, 31, 4, 4, '#c9c9d6');     // 工牌面
    }
  }
  return s;
}

// ============================================================================
// 手臂（3/4 斜俯视：手臂从肩部下垂，在躯干两侧。
//           idle 微摆 / walking 摆动 / typing 敲击，由 CSS 类驱动）
// ============================================================================
function arms(v: AgentVisual, facing: 'down' | 'up' | 'right', activity: Activity): string {
  const SC = v.shirtColor;
  const SD = shirtDark(v);

  if (facing === 'right') {
    // 右侧面：右臂在前（长且完整），左臂在后（短，被遮挡大半）
    const back = G('pc-arm-l',
      // 左后臂（大部分被躯干挡住，只露出一截）
      R(18, 28, 5, 14, OUT) + R(19, 29, 3, 12, SD) +
      R(18, 41, 5, 6, OUT) + R(19, 42, 3, 4, v.skin)
    );
    const front = G('pc-arm-r',
      // 右前臂（完整，从右肩垂下）
      R(33, 26, 7, 17, OUT) + R(34, 27, 5, 15, SC) +
      R(33, 42, 7, 6, OUT) + R(34, 43, 5, 4, v.skin)
    );
    return G(activity === 'typing' ? 'pc-arms-type' : activity === 'walking' ? 'pc-arms-walk' : 'pc-arms-idle', back + front);
  }

  if (facing === 'up') {
    // 背面：双臂从背后两侧垂下
    const L = G('pc-arm-l',
      R(7, 27, 7, 16, OUT) + R(8, 28, 5, 14, SD) +
      R(7, 42, 7, 6, OUT) + R(8, 43, 5, 4, v.skinShadow)
    );
    const Rr = G('pc-arm-r',
      R(34, 27, 7, 16, OUT) + R(35, 28, 5, 14, SD) +
      R(34, 42, 7, 6, OUT) + R(35, 43, 5, 4, v.skinShadow)
    );
    const cls = activity === 'typing' ? 'pc-arms-type' : activity === 'walking' ? 'pc-arms-walk' : 'pc-arms-idle';
    return G(cls, L + Rr);
  }

  // 正面(down)：双臂在宽肩外侧下垂
  // 左臂（从左肩帽下垂）
  const L = G('pc-arm-l',
    R(6, 27, 7, 17, OUT) + R(7, 28, 5, 15, SC) +
    R(6, 43, 7, 6, OUT) + R(7, 44, 5, 4, v.skin)
  );
  // 右臂（从右肩帽下垂）
  const Rr = G('pc-arm-r',
    R(35, 27, 7, 17, OUT) + R(36, 28, 5, 15, SC) +
    R(35, 43, 7, 6, OUT) + R(36, 44, 5, 4, v.skin)
  );
  const cls = activity === 'typing' ? 'pc-arms-type' : activity === 'walking' ? 'pc-arms-walk' : 'pc-arms-idle';
  return G(cls, L + Rr);
}

// ============================================================================
// 脖子（连接头部和躯干，斜俯视下较短且偏后）
// ============================================================================
function neck(v: AgentVisual): string {
  // 脖子衔接头部(y≈18)和肩膀(y=24)，斜俯视下紧凑
  return R(19, 18, 10, 6, OUT) + R(20, 19, 8, 4, v.skin) + R(20, 23, 8, 1, v.skinShadow);
}

// ============================================================================
// 头 + 脸（⭐ 核心：3/4 斜俯视视角 —— 脸极小，头顶占主导）
//
// down:  头顶椭圆冠占视觉主导（像个圆顶），脸在下方只露出很窄一条。
//        五官极度简化：只有 1×2 像素的双眼暗示 + 嘴线。无眉/鼻/腮红/耳。
//        ⚠️ 不是"头顶帽 + 正面大脸"，是真正从斜上方俯视。
// up:    后脑勺下半截 + 后颈（头发覆盖大部分）
// right: 侧脸极小，只有单眼 + 嘴，头发后脑勺占大部
// ============================================================================
function head(v: AgentVisual, facing: 'down' | 'up' | 'right', activity: Activity): string {
  if (facing === 'up') {
    // 背面：几乎全被头发覆盖，只有很小一块后颈皮肤
    return R(20, 17, 8, 4, OUT) + R(21, 18, 6, 2, v.skinShadow);
  }

  if (facing === 'right') {
    // ===== 右侧面斜俯视：脸部极小，后脑勺+头发占主导 =====
    let s = '';
    s += R(18, 6, 14, 15, OUT);            // 头部外轮廓
    s += R(19, 7, 12, 13, v.skin);         // 皮肤基底
    // 面部（极小区域，在右侧下方）
    s += R(27, 13, 5, 4, OUT);             // 脸框
    s += R(28, 14, 3, 2, v.skin);          // 脸皮肤
    // 右眼（1×2 像素暗示）
    s += R(28, 14, 1, 2, OUT);
    // 嘴
    if (activity === 'talking') {
      s += `<rect class="pc-mouth-talk" x="28" y="17" width="3" height="2" fill="${MOUTH_OPEN}"/>`;
    } else {
      s += R(28, 17, 3, 1, MOUTH);
    }
    // 下颌阴影
    s += R(19, 17, 12, 2, v.skinShadow, { opacity: 0.4 });
    return s;
  }

  // ===== 正面斜俯视（down）⭐ 脸极小，头顶主导 =====
  let s = '';

  // 头顶椭圆冠（皮肤色，占比大头部的 60-70%，从斜上方看是主要可见部分）
  s += E(24, 5, 13, 4.5, OUT);
  s += E(24, 5, 12, 4, v.skin);

  // 面部区域（极小！在头顶冠下方，只有 10px 宽 × 7px 高 —— 含描边）
  s += R(19, 10, 10, 7, OUT);
  s += R(20, 11, 8, 5, v.skin);
  // 下颌阴影
  s += R(20, 15, 8, 2, v.skinShadow, { opacity: 0.55 });

  // 五官：极度简化（只有像素暗示，不是完整脸！）
  // 双眼：各 1×2 像素（像星露谷小人那样小到几乎看不见）
  s += R(22, 12, 1, 2, OUT);
  s += R(25, 12, 1, 2, OUT);
  // 嘴
  if (activity === 'talking') {
    s += `<rect class="pc-mouth-talk" x="22" y="15" width="4" height="2" fill="${MOUTH_OPEN}"/>`;
  } else {
    s += R(22, 15, 4, 1, MOUTH);
  }

  return s;
}

// ============================================================================
// 头发（⭐ 第二核心：必须盖住头顶形成"冠状"，并垂落到两侧/后面。
//           这是区分发型的主要视觉载体。
//           斜俯视下头发有三层：顶层冠发 + 前额刘海 + 侧/后披发）
// ============================================================================
function hair(v: AgentVisual, facing: 'down' | 'up' | 'right'): string {
  const HC = v.hairColor;
  const HS = v.hairShade;
  const HL = lighten(HC, 0.12); // 发顶高光
  const o = (x: number, y: number, w: number, h: number) => R(x, y, w, h, HS);
  const f = (x: number, y: number, w: number, h: number) => R(x, y, w, h, HC);

  if (facing === 'up') {
    // ===== 背面：整个后脑勺都是头发 =====
    let s = '';
    // 后脑勺主体（大椭圆 + 矩形组合）
    s += E(24, 9, 14, 10, HS);
    s += R(14, 6, 20, 18, HC);             // 后脑勺发体
    s += R(15, 6, 18, 4, HL);             // 顶光（从斜上方看背面顶部也受光）
    // 发尾分缕（后脑勺底部散开的几撮）
    s += R(15, 22, 3, 3, HS); s += R(23, 22, 3, 3, HS); s += R(30, 22, 3, 3, HS);
    // 发型附加物（马尾/丸子/长发都在背后显示）
    if (v.hairStyle === 'ponytail') {
      s += R(10, 10, 5, 14, HS) + R(11, 11, 3, 12, HC); // 左后马尾束
    }
    if (v.hairStyle === 'bun') {
      s += R(21, 1, 6, 7, HS) + R(22, 2, 4, 5, HC);      // 发髻（头顶后上方）
    }
    if (v.hairStyle === 'longHair') {
      s += R(11, 18, 4, 10, HS) + R(33, 18, 4, 10, HS);   // 长发垂后背
      s += R(12, 19, 3, 9, HC) + R(34, 19, 3, 9, HC);
    }
    return s;
  }

  if (facing === 'right') {
    // ===== 右侧面：后脑勺在左(头发)，脸朝右(前) =====
    let s = '';
    // 后脑勺发体（左侧大部）
    s += R(16, 5, 9, 19, HS);
    s += R(16, 6, 8, 17, HC);
    s += R(16, 6, 8, 4, HL);              // 后脑勺顶光
    // 头顶冠（右侧延伸到头上方）
    s += R(22, 4, 12, 5, HS);
    s += R(23, 5, 10, 4, HC);
    // 刘海（右侧前额，不遮眼太多）
    s += R(27, 9, 5, 4, HS);
    // 发型附加（脑后/侧后）
    if (v.hairStyle === 'ponytail') s += R(12, 9, 5, 14, HS) + R(13, 10, 3, 12, HC);
    if (v.hairStyle === 'bun') s += R(14, 1, 7, 7, HS) + R(15, 2, 5, 5, HC);
    if (v.hairStyle === 'longHair') s += R(13, 17, 4, 11, HS) + R(32, 15, 4, 10, HS);
    return s;
  }

  // ===== 正面斜俯视（down）⭐ 头发占头部可见区域的 70-80% =====
  let s = '';

  // 【第一层】头顶大冠发（覆盖整个头顶区域，这是视觉主导）
  s += E(24, 3, 14, 6, HS);               // 冠底描边（比旧版更大更厚）
  s += E(24, 3, 13, 5.5, HC);             // 冠发体
  s += E(24, 2.5, 10, 3.5, HL);           // 冠顶高光（最亮线）

  // 【第二层】两侧垂发（包裹太阳穴→耳朵位置，让脸只从中间露出窄条）
  s += R(14, 5, 6, 13, HS);               // 左垂发底
  s += R(15, 6, 4, 11, HC);               // 左垂发体
  s += R(28, 5, 6, 13, HS);               // 右垂发底
  s += R(29, 6, 4, 11, HC);               // 右垂发体

  // 【第三层】前额覆盖（刘海 → 额头上方，让脸只从中间露出 ~6px 宽）
  s += R(16, 9, 16, 3, HS);               // 前额发底
  s += R(17, 10, 14, 2, HC);              // 前额发体

  switch (v.hairStyle) {
    case 'slickBack': {
      // 背头：油光大背，冠光滑 + 两侧贴头皮
      s += f(14, 7, 20, 5); s += o(14, 11, 20, 2); // 冠下延展
      s += f(14, 9, 3, 9); s += f(31, 9, 3, 9);   // 两侧贴额
      s += R(23, 5, 2, 4, HS);               // 中路发缝
      break;
    }
    case 'short':
    case 'grayShort': {
      // 短发/花白短发：整齐冠 + 两侧短垂
      s += f(14, 6, 20, 6); s += o(14, 11, 20, 2);
      s += f(14, 10, 3, 9); s += f(31, 10, 3, 9);
      if (v.hairStyle === 'grayShort') {
        s += R(20, 7, 8, 1, WHITE, { opacity: 0.28 }); // 花白发丝高光
      }
      break;
    }
    case 'longHair': {
      // 长发：蓬松冠 + 两侧长发垂肩
      s += f(13, 5, 22, 6); s += o(13, 10, 22, 2);
      s += f(12, 10, 4, 14); s += f(32, 10, 4, 14); // 长发垂两侧过肩
      s += f(16, 6, 16, 4);                  // 前额额外蓬松
      break;
    }
    case 'messy': {
      // 凌乱短发：几撮乱翘的冠
      s += f(14, 4, 6, 5); s += f(21, 3, 6, 5); s += f(27, 4, 7, 5);
      s += o(14, 9, 20, 2);
      s += f(14, 9, 3, 8); s += f(31, 9, 3, 8);
      break;
    }
    case 'buzz': {
      // 寸头：极短的均匀冠，紧贴头皮
      s += f(16, 7, 16, 3); s += o(16, 10, 16, 1);
      // 加一层细碎纹理表现寸头颗粒感
      s += R(18, 7, 2, 2, HL); s += R(24, 7, 2, 2, HL); s += R(28, 7, 2, 2, HL);
      break;
    }
    case 'bun': {
      // 丸子头：正常冠 + 头顶丸子
      s += f(14, 6, 20, 6); s += o(14, 11, 20, 2);
      s += f(14, 10, 3, 8); s += f(31, 10, 3, 8);
      s += R(20, 1, 8, 7, HS) + R(21, 2, 6, 5, HC); // 丸子（头顶后上方）
      break;
    }
    case 'ponytail': {
      // 马尾：正常冠 + 右后侧马尾束
      s += f(14, 6, 20, 6); s += o(14, 11, 20, 2);
      s += f(14, 10, 3, 8); s += f(31, 10, 3, 8);
      s += R(32, 7, 5, 16, HS) + R(33, 8, 3, 14, HC); // 右后马尾
      break;
    }
    case 'bob': {
      // 波波头：圆润齐肩冠
      s += f(13, 5, 22, 6); s += o(13, 10, 22, 2);
      s += f(12, 10, 4, 11); s += f(32, 10, 4, 11); // 波波齐肩
      s += f(15, 6, 18, 4);
      break;
    }
    case 'sidePart': {
      // 侧分短发：冠 + 左侧分缝线
      s += f(14, 6, 20, 6); s += o(14, 11, 20, 2);
      s += f(14, 10, 3, 8); s += f(31, 10, 3, 8);
      s += R(14, 6, 11, 2, HS);              // 左侧分缝线
      break;
    }
  }
  return s;
}

// ============================================================================
// 配饰：眼镜 / 耳环（画在脸与头发之后，确保可见）
// ============================================================================
function accessoryOverlay(v: AgentVisual, facing: 'down' | 'up' | 'right'): string {
  if (facing === 'up') return '';
  let s = '';
  if (v.accessory === 'glasses') {
    if (facing === 'right') {
      // 侧面眼镜（单镜框可见）
      s += R(27, 12, 7, 5, OUT, { opacity: 0.92 });
      s += R(28, 13, 5, 3, '#cfe8ff', { opacity: 0.32 });
    } else {
      // 正面眼镜（双镜框，在面部斜面上）
      s += R(17, 12, 7, 5, OUT, { opacity: 0.92 });
      s += R(18, 13, 5, 3, '#cfe8ff', { opacity: 0.32 });
      s += R(25, 12, 7, 5, OUT, { opacity: 0.92 });
      s += R(26, 13, 5, 3, '#cfe8ff', { opacity: 0.32 });
      s += R(23, 14, 2, 1, OUT);         // 鼻梁
    }
  }
  if (v.accessory === 'earring') {
    // 耳环在耳朵位置附近
    if (facing === 'right') s += R(35, 17, 1, 2, '#FFD700'); // 右耳耳环
    else s += R(13, 17, 1, 2, '#FFD700');                 // 左耳耳环
  }
  return s;
}

// ============================================================================
// 主入口：组装一帧完整角色（不含外层 <svg>，由 PixelCharacter 包裹）
// 绘制顺序（z-index 从底到顶）：
//   1. 阴影（最底层）
//   2. 腿（后腿→前腿）
//   3. 躯干
//   4. 手臂（后臂→前臂）
//   5. 脖子
//   6. 头/脸
//   7. 头发（覆盖头顶+两侧）
//   8. 配饰（眼镜/耳环，最顶层）
// ============================================================================
export function buildCharacterSVG(
  v: AgentVisual,
  facing: 'down' | 'up' | 'right',
  activity: Activity,
): string {
  const act: Activity = activity === 'thinking' ? 'idle' : activity;
  const parts: string[] = [];
  parts.push(shadow());
  parts.push(legs(v, facing));
  parts.push(torso(v, facing, act));
  parts.push(arms(v, facing, act));
  parts.push(neck(v));
  parts.push(head(v, facing, act));
  parts.push(hair(v, facing));
  parts.push(accessoryOverlay(v, facing));
  return parts.join('');
}

// ============================================================================
// 旧版（16×20 色块風）— 仅用于 preview 对比，证明「重做前有多丑」
// ============================================================================
export function buildOldCharacterSVG(color: string): string {
  const c = desaturate(color, 0.1);
  const cd = darken(c, 0.3);
  let s = `<ellipse cx="8" cy="19" rx="4.2" ry="1.1" fill="rgba(0,0,0,0.28)"/>`;
  s += R(5.4, 15.5, 2, 3, '#3A3A5E'); s += R(8.6, 15.5, 2, 3, '#3A3A5E');
  s += R(5.2, 18, 2.3, 1.3, '#1A1A2E'); s += R(8.5, 18, 2.3, 1.3, '#1A1A2E');
  s += R(4.6, 11, 6.8, 5, c); s += R(7.4, 11, 1.2, 5, cd, { opacity: 0.5 });
  s += R(3, 11.4, 1.8, 3.4, cd); s += R(11.2, 11.4, 1.8, 3.4, cd);
  s += R(7, 10, 2, 1.4, '#DBA97E');
  s += R(4.4, 4, 7.2, 7, '#F5C8A0');
  s += R(4, 3.2, 8, 2.6, '#6b4a2b');
  s += R(5.5, 7, 1.4, 1.6, '#33241a'); s += R(9.1, 7, 1.4, 1.6, '#33241a');
  s += R(6.4, 9.6, 3.2, 0.9, '#8a5a44');
  return s;
}
