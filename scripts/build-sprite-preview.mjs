// scripts/build-sprite-preview.mjs
// 用 esbuild 把 characterGen.ts 打包成自包含 ESM，静态渲染全部角色，
// 产出可双击打开的 src/company/sprites/preview.html（含动画、旧版对比、放大细节检查）。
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
  bundle: true,
  format: 'esm',
  write: false,
  platform: 'node',
  logLevel: 'silent',
});
const code = res.outputFiles[0].text;
const mod = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const { allAgentVisuals, buildCharacterSVG, buildOldCharacterSVG, getAgentVisual } = mod;

const W = 48, H = 72;
function svgWrap(inner, cls, size) {
  const s = size ?? 96;
  return `<svg class="${cls}" width="${s}" height="${(s * H) / W}" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges" style="overflow:visible">${inner}</svg>`;
}
function charSvg(id, facing, activity, size) {
  const v = getAgentVisual(id);
  const f = facing === 'left' ? 'right' : facing;
  let inner = buildCharacterSVG(v, f, activity);
  if (facing === 'left') inner = `<g transform="translate(${W},0) scale(-1,1)">${inner}</g>`;
  const rootCls = activity === 'walking' ? 'pc-walk' : activity === 'idle' || activity === 'thinking' ? 'pc-idle' : '';
  return svgWrap(inner, rootCls, size);
}

const agents = allAgentVisuals();
const facings = ['down', 'up', 'right', 'left'];
const acts = [
  { a: 'idle', t: '待机' },
  { a: 'walking', t: '行走' },
  { a: 'typing', t: '打字' },
  { a: 'talking', t: '说话' },
];

// ---- 区块 A：11 角色总览（4 朝向 idle 立绘 + 记忆点） ----
let secA = '';
for (const ag of agents) {
  const cards = facings.map((f) => `<div class="fcell">${charSvg(ag.id, f, 'idle', 84)}<div class="flbl">${f}</div></div>`).join('');
  secA += `<div class="acard">
    <div class="ahead"><b style="color:${ag.shirtColor}">${ag.name}</b> <span class="aid">${ag.id}</span></div>
    <div class="arow">${cards}</div>
    <div class="amem">🎯 ${ag.memory}</div>
    <div class="ameta">发型:${ag.hairStyle} · 服装:${ag.shirtStyle} · 配饰:${ag.accessory} · 发色:${ag.hairColor}</div>
  </div>`;
}

// ---- 区块 B：动作演示（代表角色：ceo / fe / qa） ----
let secB = '';
for (const id of ['ceo', 'fe', 'qa']) {
  const cells = acts.map((x) => `<div class="fcell">${charSvg(id, 'down', x.a, 96)}<div class="flbl">${x.t}</div></div>`).join('');
  secB += `<div class="acard"><div class="ahead"><b>${getAgentVisual(id).name}</b> 动作循环</div><div class="arow">${cells}</div></div>`;
}

// ---- 区块 C：旧版 vs 新版 对比（ceo） ----
const oldSvg = svgWrap(buildOldCharacterSVG('#ff5277'), '', 84);
const newSvg = charSvg('ceo', 'down', 'idle', 84);
const secC = `<div class="cmp">
  <div class="ccell"><div class="oldtint">${oldSvg}</div><div class="flbl">旧版 16×20（色块拼接）</div></div>
  <div class="arrow">➜</div>
  <div class="ccell">${newSvg}<div class="flbl">新版 48×72（描边+细节）</div></div>
</div>`;

// ---- 区块 D：放大细节检查（ceo 放大到 ~3x，看像素颗粒） ----
const zoom = charSvg('ceo', 'down', 'idle', 260);
const secD = `<div class="zoomwrap">${zoom}<div class="flbl">新版放大 ≈200%~300%：应能看到 眼睛瞳孔 / 嘴部 / 发丝分缕 / 衣褶阴影</div></div>`;

const html = `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>像素小人重做 · 预览 (提示词4)</title>
<style>
  :root{ --bg:#0d1014; --card:#161b22; --line:#2b323d; --txt:#c9d1d9; --mut:#8b949e; --acc:#3ba9ff; }
  *{box-sizing:border-box;}
  body{ margin:0; background:radial-gradient(1200px 600px at 50% -10%, rgba(59,169,255,.08), transparent 60%), var(--bg); color:var(--txt);
        font-family:'SF Mono','Cascadia Code','Consolas','Courier New',monospace; padding:28px; }
  h1{ font-size:20px; color:#fff; } h1 span{ color:var(--acc); }
  h2{ font-size:15px; color:var(--acc); margin:34px 0 14px; border-left:3px solid var(--acc); padding-left:10px; }
  p.note{ color:var(--mut); font-size:12px; line-height:1.7; max-width:920px; }
  .grid{ display:grid; grid-template-columns:repeat(auto-fill,minmax(360px,1fr)); gap:16px; }
  .acard{ background:var(--card); border:1px solid var(--line); border-radius:10px; padding:14px; }
  .ahead{ font-size:14px; margin-bottom:10px; display:flex; align-items:baseline; gap:8px; }
  .aid{ color:var(--mut); font-size:11px; }
  .arow{ display:flex; gap:10px; justify-content:space-between; }
  .fcell{ display:flex; flex-direction:column; align-items:center; gap:4px; background:#0b0f15; border:1px solid var(--line); border-radius:8px; padding:8px 4px; flex:1; }
  .flbl{ font-size:10px; color:var(--mut); }
  .amem{ font-size:11px; color:#ffb000; margin-top:8px; }
  .ameta{ font-size:10px; color:var(--mut); margin-top:4px; }
  .cmp{ display:flex; align-items:center; gap:18px; background:var(--card); border:1px solid var(--line); border-radius:10px; padding:18px; flex-wrap:wrap; }
  .ccell{ display:flex; flex-direction:column; align-items:center; gap:6px; background:#0b0f15; border:1px solid var(--line); border-radius:8px; padding:12px; }
  .arrow{ font-size:26px; color:var(--acc); }
  .oldtint{ filter:saturate(.9); }
  .zoomwrap{ background:#0b0f15; border:1px solid var(--line); border-radius:10px; padding:16px; display:flex; flex-direction:column; align-items:center; gap:8px; }
  /* ===== 动画关键帧（与 src/index.css 的 pc-* 对齐） ===== */
  svg.pc-idle{ animation:pc-breath 2.4s ease-in-out infinite; transform-origin:center bottom; }
  @keyframes pc-breath{ 0%,100%{transform:translateY(0)} 50%{transform:translateY(-1px)} }
  svg.pc-walk{ animation:pc-bob .34s ease-in-out infinite; transform-origin:center bottom; }
  @keyframes pc-bob{ 0%,100%{transform:translateY(0)} 50%{transform:translateY(-2.5px)} }
  .pc-legs .pc-leg-l{ animation:pc-step-l .5s steps(1,end) infinite; }
  .pc-legs .pc-leg-r{ animation:pc-step-r .5s steps(1,end) infinite; }
  @keyframes pc-step-l{ 0%,100%{transform:translateY(0)} 25%{transform:translateY(1.5px)} 50%{transform:translateY(0)} 75%{transform:translateY(-1.5px)} }
  @keyframes pc-step-r{ 0%,100%{transform:translateY(-1.5px)} 25%{transform:translateY(0)} 50%{transform:translateY(1.5px)} 75%{transform:translateY(0)} }
  .pc-arms-type .pc-arm{ animation:pc-type .28s ease-in-out infinite; transform-origin:center top; }
  @keyframes pc-type{ 0%,100%{transform:translateY(0)} 50%{transform:translateY(1.6px)} }
  .pc-arms-walk .pc-arm-l{ animation:pc-sw-l .5s ease-in-out infinite; transform-origin:center top; }
  .pc-arms-walk .pc-arm-r{ animation:pc-sw-r .5s ease-in-out infinite; transform-origin:center top; }
  @keyframes pc-sw-l{ 0%,100%{transform:translateY(-1.5px)} 50%{transform:translateY(1.5px)} }
  @keyframes pc-sw-r{ 0%,100%{transform:translateY(1.5px)} 50%{transform:translateY(-1.5px)} }
  .pc-mouth-talk{ animation:pc-talk .42s ease-in-out infinite; transform-box:fill-box; transform-origin:center center; }
  @keyframes pc-talk{ 0%,100%{transform:scaleY(.45)} 50%{transform:scaleY(1)} }
</style>
</head>
<body>
  <h1>像素小人美术重做 · <span>预览</span></h1>
  <p class="note">对照 <b>提示词4</b> 硬指标：画布 48×72、1px 描边、调色板无纯黑纯白/无高饱和原色、头身比 1:2.5、脚下软阴影、11 角色靠「发型&gt;服装&gt;配饰」区分。
  本页所有立绘均由 <code>src/company/sprites/characterGen.ts</code> 程序化生成，与 App 内渲染使用同一套几何。</p>

  <h2>① 11 角色总览（4 朝向 · 静态立绘）</h2>
  <div class="grid">${secA}</div>

  <h2>② 动作循环演示（idle / walking / typing / talking）</h2>
  <div class="grid">${secB}</div>

  <h2>③ 旧版 vs 新版</h2>
  ${secC}

  <h2>④ 颗粒度 / 描边放大检查</h2>
  ${secD}

  <p class="note" style="margin-top:30px">✅ 验收自检：放大区块④应能看到瞳孔/嘴/发丝/衣褶；区块③新版明显比旧版多细节且带轮廓；区块①中 11 个角色发型与配饰各不相同。</p>
</body>
</html>`;

const outFile = resolve(outDir, 'preview.html');
writeFileSync(outFile, html, 'utf8');
console.log('wrote', outFile, '(', html.length, 'bytes )');
