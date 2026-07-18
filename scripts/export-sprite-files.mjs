// scripts/export-sprite-files.mjs
// 按 提示词4 §六 交付物①：导出 11 个角色各自的 SVG sprite 文件（命名 = agent id），
// 每个文件为 4 朝向（down/up/right/left）并排的 sprite sheet（48×72 × 4 = 192×72）。
// 几何与 App 内运行时完全一致（同源 characterGen）。
import { build } from 'esbuild';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const outDir = resolve(root, 'src/company/sprites');
mkdirSync(outDir, { recursive: true });

const res = await build({
  entryPoints: [resolve(root, 'src/company/sprites/characterGen.ts')],
  bundle: true, format: 'esm', write: false, platform: 'node', logLevel: 'silent',
});
const mod = await import('data:text/javascript;base64,' + Buffer.from(res.outputFiles[0].text).toString('base64'));
const { allAgentVisuals, buildCharacterSVG, getAgentVisual } = mod;

const FACINGS = ['down', 'up', 'right', 'left'];
let count = 0;
for (const ag of allAgentVisuals()) {
  const cells = FACINGS.map((f, i) => {
    const drawF = f === 'left' ? 'right' : f;
    let inner = buildCharacterSVG(getAgentVisual(ag.id), drawF, 'idle');
    if (f === 'left') inner = `<g transform="translate(48,0) scale(-1,1)">${inner}</g>`;
    return `<g transform="translate(${i * 48},0)">${inner}</g>`;
  });
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="192" height="72" viewBox="0 0 192 72" ` +
    `shape-rendering="crispEdges">\n  <!-- ${ag.name} (${ag.id}) : down / up / right / left -->\n` +
    cells.join('\n  ') + '\n</svg>\n';
  writeFileSync(resolve(outDir, `${ag.id}.svg`), svg, 'utf8');
  count++;
}
console.log(`exported ${count} sprite files -> src/company/sprites/{agentId}.svg`);
