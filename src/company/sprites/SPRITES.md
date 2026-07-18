# SPRITES.md — 像素小人美术重做（提示词4 落地记录）

> 本文件对应 `提示词4-像素小人美术重做.md`。所有美术决策、技术选型、验收对照集中在此，
> 便于后续维护与"为什么这样画"的追溯。

---

## 一、技术选型：方案 A（SVG Sprite，程序化生成）

采用 `提示词4 §五` 推荐的 **方案 A**：用 SVG 在 `48×72` 画布上逐部件绘制，
由 `characterGen.ts` **程序化生成**几何，而非手写 176 帧 SVG 或 PNG 美术资源。

**为什么不用方案 B/C**：
- 方案 B（PNG sprite sheet）需要外部美术资源，且改色需重画，与本项目"纯前端 SVG 技术栈"不一致。
- 方案 C（box-shadow 技法）11 角色 × 4 朝向 × 4 状态 = 176 帧手写，代码量爆炸，不现实。

**程序化生成器的优势**：
- 11 个角色靠「发型 / 服装 / 配饰」参数化区分，批量生产成本为零；
- 改色只需改 `RAW` 矩阵里的 `shirtColor`，全角色联动；
- 与 `OfficeScene` 现有 SVG 栈一致，主题化/暗色模式天然兼容。

---

## 二、硬指标达成对照（提示词4 §七）

| 验收项 | 实现方式 | 状态 |
|--------|----------|------|
| 像素颗粒度 ≤ 3px | `OfficeScene` 中 `size=64`，48 逻辑像素 → ~1.3px/单位（×office 缩放后仍 >1px，放大 200% 约 2.6px） | ✅ |
| 画布 48×72 | `viewBox="0 0 48 72"`，原 16×20 的 10 倍细节 | ✅ |
| 1px 描边轮廓 | 每个部件 `"#2A2A3E"` 外扩 1px 描边（非纯黑） | ✅ |
| 11 角色静态可辨 | 发型 > 服装 > 配饰，见下方矩阵 | ✅ |
| 行走 4 帧切换 | CSS `pc-legs` 升级为 4 相 `steps(1)` 腿循环 | ✅ |
| 脚下软阴影 | `<ellipse cx=24 cy=69.5 rx=11 ry=3 rgba(0,0,0,.28)>` | ✅ |
| 调色板无纯黑纯白/无高饱和 | 统一 `#1A1A2E` 鞋、`#F5F5F5` 替代白；主色 `desaturate(0.18)` | ✅ |
| 对接 motion/activity/facing | `PixelCharacter` 直接消费 props，状态机在 `OfficeScene` | ✅ |
| 头身比 1:2.5 | 头 ~20px / 身 ~50px 逻辑像素 | ✅ |

---

## 三、11 角色视觉差异化矩阵（真实 agent，来源 `server/org.ts`）

> 注：提示词4 §四给出的"威总/柴工/林姐"为**虚构示例**；真实项目只有 `org.ts` 里的
> 11 个 agent。以下矩阵以真实角色为准，差异化原则遵循 spec：「发型 > 服装 > 配饰」。

| Agent | 职位 | 发型 | 发色 | 服装 | 配饰 | 视觉记忆点 |
|-------|------|------|------|------|------|-----------|
| ceo | 总指挥(CEO) | slickBack 背头 | #2A2A2E 黑 | suit 西装 | **红领带** | 唯一穿西装打领带，决策者排面 |
| pm | 研发经理 | short 利落短发 | #3A2A1A 深棕 | shirt 衬衫 | **黑框眼镜** | 眼镜=技术骨干身份 |
| ops | 运营经理 | longHair 长发及肩 | #6B4A2B 栗 | knit 针织 | 无 | 长发+暖橙，运营的温度 |
| fin | 财务经理 | grayShort 花白短发 | #9A9A9A 灰白 | blazer 西装 | 无 | 花白发+灰绿西装，最稳重 |
| fe | 前端 | messy 凌乱短发 | #5A3A1A 棕 | hoodie 卫衣 | 无 | 随性前端既视感 |
| be | 后端 | buzz 寸头 | #2A2A2E 黑 | tshirt T恤 | **工牌** | 极简寸头+胸前工牌 |
| qa | 测试 | bun 丸子头 | #7A4A2A 棕 | tshirt T恤 | **眼镜** | 丸子头+眼镜，守门员 |
| content | 内容 | ponytail 马尾 | #D4A82E 黄 | shirt 衬衫 | 无 | 黄发马尾，明亮标签 |
| community | 社群 | short 短发 | #5A3A1A 棕 | tshirt T恤 | **耳环** | 单侧金耳环，活泼 |
| accountant | 会计 | bob 波波头 | #2A2A2E 黑 | turtleneck 高领 | 无 | 波波头+黑高领，利落 |
| auditor | 审计 | sidePart 侧分 | #2A2A2E 黑 | suit 西装 | 无 | 侧分+西装，克制专业 |

**发型不重复清单**（10 种，仅 short 复用 2 次但靠配饰/发色区分）：
slickBack / short / longHair / grayShort / messy / buzz / bun / ponytail / bob / sidePart。

---

## 四、调色板（提示词4 §二.2 合规）

- 皮肤：`#F5C8A0` / 阴影 `#DBA97E`
- 描边：`#2A2A3E`（深蓝灰，**非纯黑**）
- 鞋：`#1A1A2E`（近黑，**非纯黑**）
- 白替代：`#F5F5F5`（非 `#FFFFFF`）
- 主色：取自 `agent.color`，统一 `desaturate(0.18)` 规避高饱和原色
- 衬衫明暗：`shirtDark = darken(0.3)`，`shirtLight = lighten(0.22)`

---

## 五、文件结构与数据流

```
src/company/sprites/
├── characterGen.ts        # 纯函数生成器（无 React 依赖）
│   ├── getAgentVisual(id) # 取 11 角色外观配置
│   ├── buildCharacterSVG(v, facing, activity) # 返回内层 SVG 标记
│   └── buildOldCharacterSVG(color)            # 旧版 16×20，仅预览对比用
├── {agentId}.svg          # 11 个静态 sprite 文件（ceo/pm/ops/fin/fe/be/qa/content/community/accountant/auditor）
│                          #   各为 192×72 拼图：down | up | right | left 四朝向（left 镜像 right）
├── preview.html           # 自包含预览（双击打开，含动画/旧版对比/放大检查）
├── comparison.html        # 静态对比页（动画冻结，便于截图）
├── comparison.png         # 旧版 vs 新版 截图（提示词4 §六 交付项 #4）
└── SPRITES.md             # 本文档

src/company/PixelCharacter.tsx  # 接入生成器：按 agentId 取配置 → 缓存 SVG → 包裹 <svg>
src/company/OfficeScene.tsx     # 调用 <PixelCharacter agentId={n.id} size={64} />
src/index.css                  # pc-idle / pc-walk / pc-legs(4帧) / pc-arms-* / pc-mouth-talk
scripts/build-sprite-preview.mjs   # 用 esbuild 打包生成器 → 渲染 preview.html
scripts/export-sprite-files.mjs    # 用 esbuild 打包生成器 → 落盘 11 个 {agentId}.svg 拼图文件
scripts/build-comparison-shot.mjs  # 渲染静态对比页 → 调本机 Chrome 无头截图 → comparison.png
```

**渲染流程**：`OfficeScene` 给 `agentId`+`activity`+`facing` → `PixelCharacter` 查
`characterGen.getAgentVisual` → `buildCharacterSVG` 产出内层标记（带 `pc-*` 动画类）
→ 外层 `<svg viewBox="0 0 48 72" shape-rendering="crispEdges">` 包裹，`left` 用
`scale(-1,1)` 镜像 `right` 版本。动画完全由 CSS 类驱动，组件不做逐帧位移。

**性能**：`PixelCharacter` 用 `Map` 缓存 `(agentId,facing,activity)` 的 SVG 字符串，
`OfficeScene` 的 60fps rAF 只触发 React 协调，不重算几何。

---

## 六、如何重新生成预览

```bash
cd agent-company
node scripts/build-sprite-preview.mjs   # 生成 preview.html（动画/对比/放大）
node scripts/export-sprite-files.mjs    # 导出 11 个 {agentId}.svg 静态拼图
node scripts/build-comparison-shot.mjs  # 生成 comparison.html + comparison.png 静态截图
# preview.html 双击打开即可看效果
```

预览包含：① 11 角色 × 4 朝向静态立绘 ② 动作循环(idle/walking/typing/talking)
③ 旧版 vs 新版对比 ④ 放大颗粒度/描边检查。

---

## 七、后续可迭代点（非阻塞）

- 当前 `typing` 手臂为静态几何 + CSS 上下敲击，未做"前伸到键盘"的弯曲姿势；
- 侧面/背面仅做必要差异（脸/发），手臂与躯干复用正面布局；
- 若需更高保真，可用 Aseprite 打草稿后转 SVG（提示词4 §八 建议），替换 `RAW` 矩阵。
