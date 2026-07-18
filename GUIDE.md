# 一人公司 · AI Agent 作战室

用 CodeBuddy Agent SDK 搭的可视化多 Agent 编排应用：你（老板）发布任务 → CEO 拆解 → 三位经理并行 → 执行层落地。
像素风小人实时显示谁在干活、进度多少，SVG 连线展示上下级指挥关系。可切换不同大模型（统一 / 分层策略）。

## 技术栈
- 前端：React + Vite + TypeScript（像素/工业风，纯 Tailwind/CSS，无重型 UI 库依赖）
- 后端：Express + SSE + `@tencent-ai/agent-sdk`（多 Agent 会话）
- 桌面：Electron 壳（开发用浏览器，发布打桌面包）
- 无 API Key 时自动进入「模拟模式」，整套可视化照样能跑通（方便浏览器开发）

## 目录结构（模块化，互不依赖）
```
server/
  org.ts            # 一人公司组织架构 + 共享类型（后端权威定义）
  progressBus.ts    # 进度事件总线：全公司实时状态 + SSE 广播
  agentRuntime.ts   # 封装 SDK query；无 Key 自动 mock
  orchestrator.ts   # 任务编排：CEO 拆解 → 经理并行 → 执行层
  company.ts        # 路由：组织架构 / SSE 流 / 发布任务 / 模型配置 / 生产静态托管
  index.ts          # 原聊天脚手架，仅追加注册 company 路由
src/company/
  types.ts          # 前端镜像类型
  useCompany.ts     # 数据 Hook：拉组织 + 订阅 SSE + 发布任务 + 配模型
  PixelCharacter.tsx# 可爱像素小人（状态驱动表情/动画）
  AgentNode.tsx     # Agent 卡片：小人 + 状态灯 + 分段进度条
  AgentTree.tsx     # 组织树：连线展示上下级，干活链路点亮流动
  TaskBoard.tsx     # 发布台 + 任务流 + 作战日志 + 模型切换
  CompanyView.tsx   # 总装
electron/
  main.js / preload.js  # 桌面壳
```

## 运行方式
### 1）浏览器开发（默认，无需 Electron）
```bash
npm install
npm run dev          # 同时起后端(3000) + 前端(5173)
# 打开 http://localhost:5173
```
> 未配置 API Key 时右上角显示「🔧 模拟模式」，照样能发布任务看完整动画。

### 2）接入真实大模型
在 `.env` 配置 `CODEBUDDY_API_KEY`（或 `CODEBUDDY_AUTH_TOKEN`），重启 `npm run dev`。
任务会真正调用 CodeBuddy SDK 完成拆解与执行。模型列表来自 `/api/models`。

### 3）Electron 桌面（开发）
```bash
npm run dev                 # 先起前端+后端
npm run electron:dev        # 另开终端，Electron 加载 5173
```
或一键：`npm run desktop:dev`

### 4）Electron 桌面（生产）
```bash
npm run build               # vite 构建到 dist/
npm run desktop             # 后端托管 dist + 启动 Electron（加载 3000）
```
> 首次用 Electron 需先装二进制：删除 `node_modules/electron` 后重新 `npm install`（不要带 `ELECTRON_SKIP_BINARY_DOWNLOAD=1`）。本仓库当前为「跳过二进制下载」安装，浏览器开发无需 Electron。

## 使用流程
1. 右侧「📋 老板任务发布台」输入任务，回车/Ctrl+⌘ 下达。
2. CEO 小人先「思考中」→ 拆解后三位经理变「工作中」→ 各自执行层并行点亮。
3. SVG 连线在「正在干活」的链路上流动发光，像素小人上下蹦跶。
4. 「🧠 大模型接入」可切换 统一 / 分层 策略与具体模型。
5. 「📊 任务流」「📜 作战日志」可回看每个 agent 的产出与过程。

## 工程备注（实测）
- **构建脚本**：`npm run build` 现行为 `tsc -p tsconfig.json && vite build`。
  仅对前端（src）做类型检查并产出 `dist/`，后端 server 由 `tsx server/index.ts` 直接运行（不查类型，更贴合实际运行方式）。
- **已清理死代码**：原聊天模板的 `src/components/*`、`src/pages/*`、`src/hooks/*` 等已被删除——它们与「一人公司」功能无关且带有 SDK 版本漂移的类型错误，会拖垮整包构建。功能完全自包含于 `src/company/*`。
- **已验证接口**：`GET /api/company/org`、`GET /api/models`、`GET /api/company/status`、`GET /api/company/stream`(SSE)、`POST /api/company/task`、`POST /api/company/config` 全部通；发任务后 SSE 实时回传 CEO→经理→执行层全流程，最终 `running:false` 收敛。
- **ESM 修正**：`package.json` 为 `"type":"module"`，server 用 `import.meta.url` 推导 `__dirname`（生产静态托管用）。

## 说明
- 所有实时状态走单一数据源 `progressBus`，前端只接收完整快照整体替换，避免增量更新出错。
- 拆解结构稳健：有 Key 时由 CEO/经理用 LLM 决定子任务；解析失败或模拟模式下回退到按业务线（研发/运营/财务）的模板拆解，保证可视化永远有内容。
