# SPRITES.md — 像素美术（角色 + 办公室 tileset）署名与规格

> 本文件对应 `提示词4-像素小人美术重做.md`。
> **v5 重大变更**：办公室背景从手搓 16×16 tile 升级为 OpenOPC 预渲染真实像素办公室背景图
> (`office-bg.png`) + 32px tileset (`office-tileset-32.png`)，角色精灵保持 pixel-agents / Metro City 体系不变。

---

## 一、美术来源与署名（务必保留）

- **直接来源**：
  - `pixel-agents-hq/pixel-agents`（https://github.com/pixel-agents-hq/pixel-agents）。
    其"动画像素艺术办公室"可视化即 OpenOPC 的像素办公室所借鉴。
  - `HKUDS/OpenOPC`（https://github.com/HKUDS/OpenOPC）。本次直接从 OpenOPC 的
    `opc/plugins/office_ui/frontend_dist/assets/` 复制了 **`office-bg.png`**（预渲染办公室背景）
    和 **`office-tileset-32.png`**（32px 动态 tileset）到本项目的
    `src/company/sprites/openopc/`。
- **原始素材**：
  - **角色精灵**：基于 **JIK-A-4** 的
    **"Metro City — Free Topdown Character Pack"**（itch.io，免费，**[需署名](https://jik-a-4.itch.io/metro-city-free-topdown-character-pack)**）。
  - **办公室 tileset**（地板/墙/地毯/家具）：同样来自 pixel-agents 项目
    `webview-ui/public/assets/`，底层素材源自 **JIK-A-4 Metro City** 包及同类免费像素素材。
  - **OpenOPC 预渲染办公室背景 / 32px tileset**：来自 OpenOPC 构建产物，OpenOPC 基于 MIT 协议开源。
- **许可**：遵循各创作者要求的署名条款。任何对外发布须保留上述署名。

> 本项目**未对任何精灵/瓷砖/家具 PNG 做重绘或改色**，仅复用原始素材并通过 CSS 渲染。

---

## 二、精灵图规格（与 pixel-agents/core/src/assets/constants.ts 完全一致）

| 项目 | 值 |
|------|----|
| 每张 `char_N.png` 尺寸 | **112 × 96 px** |
| 方向行数 | **3 行**（down / up / right） |
| 每行帧数 | **7 帧** |
| 单帧尺寸 | **16 × 32 px** |
| 行顺序 | `CHARACTER_DIRECTIONS = ['down','up','right']` → 行0=down(正面) / 行1=up(背面) / 行2=right(右侧面) |
| 每行 7 帧语义 | `[走0, 走1, 走2, 打字0, 打字1, 阅读0, 阅读1]` |
| left 方向 | **水平翻转 right 行**（代码层面 scaleX(-1)，不另存精灵） |

**帧循环**（来自 pixel-agents 状态机）：
- 行走循环 = `[0, 1, 2, 1]`（4 步，每步 0.15s）
- 打字循环 = `[3, 4]`（2 步，每步 0.3s）
- 阅读循环 = `[5, 6]`（2 步）
- idle / static = 行走帧索引 **1**

本项目 `talking` 复用打字帧 `[3,4]`（精灵无独立"张嘴"帧，说话用打字姿态 + 对话气泡表达）。

---

## 三、渲染方案：CSS sprite-sheet（非 SVG、非 canvas）

**为什么用 CSS sprite-sheet**：
- 真实美术来自 PNG 精灵表，必须用"切帧"方式渲染，SVG 程序化已不适用；
- 比逐帧 `<img>` 切换更省 DOM，比 canvas 更贴合本项目现有 SVG/HTML 技术栈；
- 动画用 `@keyframes` + `steps(1,end)` 在 GPU 上跑，组件不跑逐帧时钟，OfficeScene 的 60fps rAF 只触发 React 协调、不重算几何。

**渲染机制**（`src/company/PixelCharacter.tsx` + `src/index.css`）：
1. 容器 `.pc-sprite` 设为 `background-image: url(char_N.png)`，`image-rendering: pixelated` 保证放大不糊；
2. `background-size` = 缩放后整表尺寸；`background-position-y` = 固定方向行偏移；
3. `background-position-x` 由 `@keyframes` 通过 `calc(var(--fw) * N)` 精确命中第 N 帧
   （`--fw` 为缩放后单帧宽，由组件按 `size` 注入）；
4. `walking` → `.sprite-walk`（4 帧 [0,1,2,1]）；`typing/talking` → `.sprite-type`（2 帧 [3,4]）；
   `idle/thinking` → `.sprite-idle`（静态帧 1）；
5. `left` 朝向 → 加 `.sprite-left`（对 right 行精灵 `transform: scaleX(-1)` 镜像）。

**尺寸约定**：`size` 为单帧宽度（px），单帧自然 16×32，故显示高 = `size × 2`（顶视角 1:2 惯例）。
- `OfficeScene` 传 `size=40`（角色 40×80），适配 960×540 办公室坐标系；
- `AgentNode` 卡片传 CEO `size=64`、其余 `size=52`。

---

## 四、11 角色 → 6 基础精灵映射

> 真实项目只有 `org.ts` 里的 11 个 agent，而素材只有 6 张基础精灵。
> 映射见 `src/company/sprites/characterSprites.ts` 的 `AGENT_CHAR`，按组织顺序均匀铺开，
> 同屏视觉不撞车太多。未知 agent 用名字 hash 兜底，保证稳定不跳变。

| Agent | 职位 | 基础精灵 | 备注 |
|-------|------|----------|------|
| ceo | 总指挥 | char_0 | 决策者（西装/领带姿态） |
| pm | 研发经理 | char_1 | 技术骨干 |
| ops | 运营经理 | char_2 | 运营 |
| fin | 财务经理 | char_3 | 财务 |
| fe | 前端 | char_4 | 工程 |
| be | 后端 | char_5 | 工程 |
| qa | 测试 | char_0 | 复用 |
| content | 内容 | char_1 | 复用 |
| community | 社群 | char_2 | 复用 |
| accountant | 会计 | char_3 | 复用 |
| auditor | 审计 | char_4 | 复用 |

> 说明：原始 Metro City 包含更多角色/变体，但 pixel-agents 仅发布 6 张基础精灵。
> 若后续要 11 角色全差异化，需从原始包补充精灵并扩展 `characters/` 目录与映射表。

---

## 五、文件结构

```
src/company/sprites/
├── characters/              # 真实角色 PNG 精灵（来自 pixel-agents，未重绘）
│   ├── char_0.png ~ char_5.png   # 各 112×96
├── openopc/                 # OpenOPC 预渲染办公室美术（直接照抄）
│   ├── office-bg.png            # 预渲染办公室背景（640×800）
│   └── office-tileset-32.png    # 32px tileset
├── tiles/                   # 办公室 tileset（来自 pixel-agents）
│   ├── floors/                  # 9 张 16×16 地板灰度 (floor_0..8)
│   ├── walls/                   # 墙 tileset 64×128 (wall_0, 含 autotiling 16+ 片)
│   └── carpets/                 # 3 张 64×64 地毯灰度 (carpet_0..2)
├── furniture/               # 家具 PNG + manifest（来自 pixel-agents）
│   ├── DESK/, PC/, BOOKSHELF/, CUSHIONED_CHAIR/ ...  # 共 38 张 PNG
│   └── 每类含 manifest.json(元数据) + *.png(各朝向/状态变体)
├── characterSprites.ts      # 角色精灵资源模块
├── OpenOpcOfficeBackground.tsx # OpenOPC 预渲染背景渲染组件
├── TileOfficeBackground.tsx  # 旧版 tileset 背景（保留作 fallback）
├── preview.html             # 角色精灵预览
└── SPRITES.md               # 本文档

src/company/
├── PixelCharacter.tsx        # CSS sprite-sheet 角色渲染
├── OfficeScene.tsx           # 主场景，调用 <OpenOpcOfficeBackground /> + <PixelCharacter />
├── AgentNode.tsx             # 卡片内 <PixelCharacter />
src/index.css                 # .openopc-office-bg* + .pc-sprite* + .tile-office-bg* 样式
```

---

## 六、OpenOPC 背景集成说明（v5）

### 6.1 当前做法
- `src/company/OpenOpcOfficeBackground.tsx` 直接引用 `openopc/office-bg.png`。
- `src/company/OfficeScene.tsx` 已替换 `<TileOfficeBackground />` 为 `<OpenOpcOfficeBackground />`。
- 背景图按当前场景的 **960×540** 坐标系做 `object-fit: cover` 填充，因此会裁剪 OpenOPC 原图
  （原图 640×800，宽高比不同）。

### 6.2 已知遗留问题
- **工位坐标未对齐**：`server/org.ts` 的 `OFFICE_LAYOUT` 仍是旧 960×540 布局，
  角色会站在 OpenOPC 背景图上的任意位置，不一定对应图中的桌椅。
- 如需完全对齐，有两种后续方案：
  1. **改场景尺寸**：把 `OfficeScene` 的 `W/H` 从 960×540 改为 **640×800**，
     同步修改 `server/org.ts` 的 `OFFICE_LAYOUT` / `OFFICE_POINTS` / `ROOMS`，
     并把 11 个 agent 映射到 OpenOPC 的 11 个 seat 坐标。
  2. **保持 960×540，重算工位**：按 `object-fit: cover` 的映射比例把 OpenOPC
     原图 seat 坐标换算到 960×540 场景内。

### 6.3 OpenOPC 单办公室 seat 坐标（tile × 32px）
```
会议室：  [8,4] [8,5] [8,6] [11,4] [11,5] [11,6]
主工位：  [3,13] [6,13] [9,13] [3,16] [6,16] [9,16]
次工位：  [14,12] [17,12] [14,14] [17,14]
独立工位：[15,22]
```
共 11 个 seat，与本项目 11 个 agent 数量一致。

---

## 七、如何查看效果

```bash
# 1) 应用内：npm run dev 后切到「办公室」视图，看 OpenOPC 背景 + 11 角色走动/打字/对话
# 2) 静态预览：直接双击打开 src/company/sprites/preview.html
#    （展示 6 张真实精灵 × 3 方向 × idle/walking/typing 动作，无需启动 dev server）
```

`preview.html` 所有立绘均为真实 PNG 精灵，与 App 内渲染使用同一套帧布局与 CSS 动画。

---

## 八、后续可迭代点（非阻塞）

- 素材仅 6 张基础精灵，11 角色未全差异化（见第四节备注）；
- `talking` 复用打字帧，无独立"张嘴"姿态，靠对话气泡补充语义；
- 如需更高保真或全差异化，从 Metro City 原包补充精灵并扩展 `characters/` 与 `AGENT_CHAR` 映射。
