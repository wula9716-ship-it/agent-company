// scripts/build-comparison-shot.mjs
// 生成一张「旧版 vs 新版」静态对比页，并用本机 Chrome 无头截图输出 comparison.png，
// 满足 提示词4 §六 交付项 (4) 截图对比。
import { build } from 'esbuild';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const outDir = resolve(root, 'src/company/sprites');
mkdirSync(outDir, { recursive: true });

// 1) 打包生成器
const res = await build({
  entryPoints: [resolve(root, 'src/company/sprites/characterGen.ts')],
  bundle: true, format: 'esm', write: false, platform: 'node', logLevel: 'silent',
});
const code = res.outputFiles[0].text;
const mod = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const { allAgentVisuals, buildCharacterSVG, buildOldCharacterSVG, getAgentVisual } = mod;

const W = 48, H = 72;
function svgWrap(inner, size, animCls = '') {
  const s = size ?? 120;
  const cls = animCls ? ` class="${animCls}"` : '';
  return `<svg${cls} width="${s}" height="${(s * H) / W}" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges" style="overflow:visible">${inner}</svg>`;
}
function charSvg(id, facing, activity, size) {
  const v = getAgentVisual(id);
  const f = facing === 'left' ? 'right' : facing;
  let inner = buildCharacterSVG(v, f, activity);
  if (facing === 'left') inner = `<g transform="translate(${W},0) scale(-1,1)">${inner}</g>`;
  return svgWrap(inner, size);
}

// ---- 面板 1：旧版 vs 新版（取 3 个代表角色） ----
const cmpIds = ['ceo', 'fe', 'qa'];
let panel1 = '';
const OLD = '#ff5277', OLD2 = '#36c2cf', OLD3 = '#ffae34';
const oldColors = { ceo: OLD, fe: OLD2, qa: OLD3 };
for (const id of cmpIds) {
  const oldSvg = svgWrap(buildOldCharacterSVG(oldColors[id]), 120);
  const newSvg = charSvg(id, 'down', 'idle', 120);
  panel1 += `<div class="cmprow">
    <div class="ccell"><div class="oldtint">${oldSvg}</div><div class="flbl">旧版 16×20 色块</div></div>
    <div class="arrow">➜</div>
    <div class="ccell">${newSvg}<div class="flbl">新版 48×72 描边细节</div></div>
    <div class="cname" style="color:${getAgentVisual(id).shirtColor}">${getAgentVisual(id).name} · ${id}</div>
  </div>`;
}

// ---- 面板 2：11 角色新立绘画廊（2 列） ----
const agents = allAgentVisuals();
const gallery = agents.map((ag) => `<div class="gcell">${charSvg(ag.id, 'down', 'idle', 96)}<div class="flbl">${ag.name}</div></div>`).join('');

// ---- 面板 3：放大检查 ----
const zoom = charSvg('ceo', 'down', 'idle', 300);
const panel3 = `<div class="zoomwrap">${zoom}<div class="flbl">新版放大：瞳孔 / 嘴部 / 发丝 / 衣褶阴影（crispEdges 像素颗粒）</div></div>`;

const html = `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"/>
<title>像素小人重做 · 对比截图</title>
<style>
  *{ box-sizing:border-box; animation:none !important; }
  body{ margin:0; background:#0d1014; color:#c9d1d9;
        font-family:'SF Mono','Cascadia Code','Consolas','Courier New',monospace; padding:30px 26px; }
  h1{ font-size:22px; color:#fff; margin:0 0 4px; } h1 span{ color:#3ba9ff; }
  p.sub{ color:#8b949e; font-size:12px; margin:0 0 22px; line-height:1.7; }
  h2{ font-size:15px; color:#3ba9ff; margin:30px 0 14px; border-left:3px solid #3ba9ff; padding-left:10px; }
  .cmprow{ display:flex; align-items:center; gap:18px; background:#161b22; border:1px solid #2b323d;
           border-radius:10px; padding:16px 18px; margin-bottom:14px; }
  .ccell{ display:flex; flex-direction:column; align-items:center; gap:6px;
          background:#0b0f15; border:1px solid #2b323d; border-radius:8px; padding:12px; }
  .arrow{ font-size:24px; color:#3ba9ff; }
  .cname{ font-size:13px; font-weight:bold; margin-left:auto; align-self:center; }
  .flbl{ font-size:10px; color:#8b949e; }
  .oldtint{ filter:saturate(.85); }
  .grid2{ display:grid; grid-template-columns:repeat(6,1fr); gap:12px; }
  .gcell{ display:flex; flex-direction:column; align-items:center; gap:5px;
          background:#0b0f15; border:1px solid #2b323d; border-radius:8px; padding:10px 4px; }
  .zoomwrap{ background:#0b0f15; border:1px solid #2b323d; border-radius:10px; padding:18px;
             display:flex; flex-direction:column; align-items:center; gap:10px; }
</style></head><body>
  <h1>像素小人美术重做 · <span>对比截图</span></h1>
  <p class="sub">旧版（16×20 纯色块拼接）➜ 新版（48×72 程序化 SVG，1px 描边 / 软阴影 / 头身比 1:2.5 / 调色板去纯黑纯白与高饱和）。
  11 角色靠「发型&gt;服装&gt;配饰」区分。本图由 <code>scripts/build-comparison-shot.mjs</code> 生成，几何与 App 内渲染同源。</p>

  <h2>① 旧版 vs 新版（代表角色）</h2>
  ${panel1}

  <h2>② 11 角色新立绘（idle · down）</h2>
  <div class="grid2">${gallery}</div>

  <h2>③ 颗粒度 / 描边放大检查</h2>
  ${panel3}
</body></html>`;

const htmlFile = resolve(outDir, 'comparison.html');
writeFileSync(htmlFile, html, 'utf8');
console.log('wrote', htmlFile, '(', html.length, 'bytes )');
console.log('CHROME_INPUT=' + htmlFile);
