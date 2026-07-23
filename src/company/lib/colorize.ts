/**
 * 灰度/彩色像素染色工具 —— 通用算法实现,零依赖,可直接粘贴使用。
 *
 * 三种模式(详见 references/colorize-recoloring.md):
 *  - colorizePixels : 灰度 → 单色相(地板/墙)
 *  - adjustPixels   : HSL 位移(彩色家具/角色换肤)
 *  - flatColorPixels: 单色填充(地毯分层)
 *
 * 像素格式:'' = 透明; '#RRGGBB' = 不透明; '#RRGGBBAA' = 半透明。
 * Pixels = string[][]  ([row][col])
 */

export type Pixels = string[][];

export interface ColorValue {
  h: number; // 0-360
  s: number; // 0-100
  b: number; // -100..100 明度偏移
  c: number; // -100..100 对比度
  colorize?: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const clamp255 = (v: number) => clamp(Math.round(v), 0, 255);
const hex2 = (v: number) => v.toString(16).padStart(2, '0');

/** #RRGGBB(AA) → [r,g,b,a(0-255)];非法输入返回全 0 不透明 */
function parseHex(px: string): [number, number, number, number] {
  const r = parseInt(px.slice(1, 3), 16) || 0;
  const g = parseInt(px.slice(3, 5), 16) || 0;
  const b = parseInt(px.slice(5, 7), 16) || 0;
  const a = px.length > 7 ? parseInt(px.slice(7, 9), 16) : 255;
  return [r, g, b, a];
}

/** 亮度/透明度回写为像素串,alpha=255 时省略 */
function toPixel(r: number, g: number, b: number, a: number): string {
  const base = `#${hex2(clamp255(r))}${hex2(clamp255(g))}${hex2(clamp255(b))}`.toUpperCase();
  return a >= 255 ? base : `${base}${hex2(clamp255(a))}`;
}

/** HSL(h:0-360, s:0-1, l:0-1) → [r,g,b] 0-255 */
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = ((h % 360) + 360) % 360 / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** [r,g,b] 0-255 → HSL(h:0-360, s:0-1, l:0-1) */
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rf = r / 255, gf = g / 255, bf = b / 255;
  const max = Math.max(rf, gf, bf), min = Math.min(rf, gf, bf);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
  else if (max === gf) h = ((bf - rf) / d + 2) * 60;
  else h = ((rf - gf) / d + 4) * 60;
  return [h, s, l];
}

/** 对亮度施加 对比度(c) + 明度(b) 调整,返回 [0,1] */
function applyBC(l: number, color: ColorValue): number {
  let out = l;
  if (color.c !== 0) out = 0.5 + (out - 0.5) * ((100 + color.c) / 100);
  if (color.b !== 0) out += color.b / 200;
  return clamp(out, 0, 1);
}

/** 模式一:Colorize —— 灰度亮度 → 用户 h/s 单色相(地板/墙) */
export function colorizePixels(src: Pixels, color: ColorValue): Pixels {
  return src.map((row) =>
    row.map((px) => {
      if (px === '') return '';
      const [r, g, b, a] = parseHex(px);
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const l = applyBC(lum, color);
      const [nr, ng, nb] = hslToRgb(color.h, color.s / 100, l);
      return toPixel(nr, ng, nb, a);
    }),
  );
}

/** 模式二:Adjust —— 保留原配色关系,做 HSL 位移(彩色家具/角色换肤)。
 *  color.h 当作 -180..180 的色相偏移量, color.s 当作饱和度偏移。 */
export function adjustPixels(src: Pixels, color: ColorValue): Pixels {
  return src.map((row) =>
    row.map((px) => {
      if (px === '') return '';
      const [r, g, b, a] = parseHex(px);
      const [oh, os, ol] = rgbToHsl(r, g, b);
      const nh = (((oh + color.h) % 360) + 360) % 360;
      const ns = clamp(os + color.s / 100, 0, 1);
      const nl = applyBC(ol, color);
      const [nr, ng, nb] = hslToRgb(nh, ns, nl);
      return toPixel(nr, ng, nb, a);
    }),
  );
}

/** 模式三:Flat —— 忽略源亮度,所有非透明像素填同一色(保留 alpha)。地毯分层用。 */
export function flatColorPixels(src: Pixels, color: ColorValue): Pixels {
  const l = applyBC(0.5, color);
  const [nr, ng, nb] = hslToRgb(color.h, color.s / 100, l);
  return src.map((row) =>
    row.map((px) => (px === '' ? '' : toPixel(nr, ng, nb, parseHex(px)[3]))),
  );
}

/** 简单缓存包装:key 必须含所有影响输出的量(模式-素材id-h-s-b-c) */
const cache = new Map<string, Pixels>();
export function cachedColorize(
  key: string,
  src: Pixels,
  color: ColorValue,
): Pixels {
  const hit = cache.get(key);
  if (hit) return hit;
  const out = color.colorize ? colorizePixels(src, color) : adjustPixels(src, color);
  cache.set(key, out);
  return out;
}
export function clearColorizeCache(): void {
  cache.clear();
}
