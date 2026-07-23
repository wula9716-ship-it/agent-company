// 运行时地板染色：把灰度 PNG 解出像素 -> colorizePixels 上色 -> 转回 dataURL 当 background-image。
// 之所以放运行时：素材是灰度母版，染什么色完全由房间 floorColor 决定，一套灰模刷全办公室配色。
import { colorizePixels, type ColorValue, type Pixels } from './lib/colorize';

const hex2 = (v: number) => v.toString(16).padStart(2, '0').toUpperCase();

// 解码 PNG -> Pixels（按 URL 缓存，避免重复解码同一张灰度母版）
const pixelsCache = new Map<string, Promise<Pixels>>();
function loadPixels(url: string): Promise<Pixels> {
  const hit = pixelsCache.get(url);
  if (hit) return hit;
  const p = new Promise<Pixels>((resolve, reject) => {
    const img = new Image();
    const done = () => {
      try {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || 16;
        c.height = img.naturalHeight || 16;
        const ctx = c.getContext('2d');
        if (!ctx) return reject(new Error('no 2d ctx'));
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        const px: Pixels = [];
        for (let y = 0; y < c.height; y++) {
          const row: string[] = [];
          for (let x = 0; x < c.width; x++) {
            const i = (y * c.width + x) * 4;
            const a = d[i + 3];
            row.push(a === 0 ? '' : `#${hex2(d[i])}${hex2(d[i + 1])}${hex2(d[i + 2])}${a < 255 ? hex2(a) : ''}`);
          }
          px.push(row);
        }
        resolve(px);
      } catch (e) {
        reject(e);
      }
    };
    img.onload = done;
    img.onerror = () => reject(new Error('img load fail: ' + url));
    img.src = url;
    if (img.complete && img.naturalWidth) done();
  });
  pixelsCache.set(url, p);
  return p;
}

// 染色结果 dataURL 缓存（key 含 URL + 全部影响输出的量）
const tileCache = new Map<string, string>();
export async function colorizeFloorTile(url: string, color: ColorValue): Promise<string> {
  const key = `${url}|${color.h}|${color.s}|${color.b}|${color.c}`;
  const hit = tileCache.get(key);
  if (hit) return hit;
  const src = await loadPixels(url);
  const out = colorizePixels(src, color);
  const h = out.length;
  const w = out.length ? out[0].length : 0;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return url;
  const id = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = out[y][x];
      const i = (y * w + x) * 4;
      if (!px) {
        id.data[i + 3] = 0;
        continue;
      }
      id.data[i] = parseInt(px.slice(1, 3), 16);
      id.data[i + 1] = parseInt(px.slice(3, 5), 16);
      id.data[i + 2] = parseInt(px.slice(5, 7), 16);
      id.data[i + 3] = px.length > 7 ? parseInt(px.slice(7, 9), 16) : 255;
    }
  }
  ctx.putImageData(id, 0, 0);
  const url2 = c.toDataURL('image/png');
  tileCache.set(key, url2);
  return url2;
}

/** #RRGGBB -> ColorValue（colorize 模式：用原图亮度，染成该色相/饱和度） */
export function hexToColorValue(hex: string): ColorValue {
  const m = /^#?([0-9a-f]{6})/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0x808080;
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  // 复用 lib/colorize 的 rgbToHsl 把 RGB 转成 HSL，再映射到 ColorValue。
  // 这里内联一个最小 HSL 转换，避免循环依赖抖动。
  const rf = r / 255, gf = g / 255, bf = b / 255;
  const max = Math.max(rf, gf, bf), min = Math.min(rf, gf, bf);
  const l = (max + min) / 2;
  let h = 0;
  const d = max - min;
  const s = d === 0 ? 0 : l > 0.5 ? d / (2 - max - min) : d / (max + min);
  if (d !== 0) {
    if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
    else if (max === gf) h = ((bf - rf) / d + 2) * 60;
    else h = ((rf - gf) / d + 4) * 60;
  }
  return { h: Math.round(h), s: Math.round(s * 100), b: 0, c: 0, colorize: true };
}
