# Part C 整合说明 —— 移动与活动事件系统（已落地）

> 前置约定见 `00-整合契约.md`。本文件是 Part C 的「交付物」之一：明确代码改了哪些、orchestrator 在哪些**真实节点**调用了 `walkTo` / `emitMotion`，以及铁律。

## 一、改了哪些文件

### 后端（2 个文件 + 1 个编排接入）
- `server/org.ts`
  - 新增 `Facing` / `Activity` / `AgentMotion` 类型（契约 §1）。
  - 新增 `MOTION_EVENTS`（7 个语义事件名常量，契约 §2）。
  - 新增 `OFFICE_LAYOUT`（每个 agent 的 `deskX/deskY`）、`OFFICE_POINTS`（`bossPoint` / `ceoOffice` / `collabSpot`）（契约 §3）。
  - `AgentRuntimeState` 增加 `motion: AgentMotion` 字段。
- `server/progressBus.ts`
  - `initAgents()` 按 `OFFICE_LAYOUT` 把 11 个 agent 摆在各自工位，`activity='idle'`。
  - 新增 `emitMotion(agentId, partial)`：局部更新某 agent 的 motion，复用现有「完整快照广播」（不增量 diff）。
  - 新增 `walkTo(agentId, x, y, goalActivity, opts)`：设 `target` + `activity='walking'`，用 `setTimeout` 模拟行走耗时（= 距离 / `WALK_SPEED`），**到达后把 activity 切到目标动作**；支持 `talkingWith`（到达时标记交流对象并计算朝向）、`returnTo`（到达后折返工位）、`onArrive`（到达瞬间回调，用于 emit `agent:communicate`）。
  - 新增 `emitMotionEvent(event, agentId)`：把语义事件落日志（仅作「真实事件已发生」的可追溯标记）。
  - 新增 `setAllIdle()`：全员回工位 idle（`company:done` 收工）。
  - 新增 `walkTimers` 清理：`resetAgents()` 与重新行走前清掉挂起的到达定时器，避免旧回调把小人挪错。
- `server/orchestrator.ts`：在真实编排节点调用上述 helper（见第三节）。
- `server/company.ts`：`/api/company/org` 额外下发 `officeLayout` 与 `officePoints`，供前端绘制办公室。

### 前端
- `src/company/types.ts`：镜像 `Facing` / `Activity` / `AgentMotion` / `MOTION_EVENTS` / `OfficeLayout` / `OfficePoints` / `OrgData`；`AgentRuntimeState` 含 `motion?`。
- `src/company/PixelCharacter.tsx`（AB 已建）：支持 `activity` / `facing` / `x` / `y` / `talkingWith` / `label`；朝向翻转放在内层 `<g>`，避免与走路/呼吸动画的 `transform` 冲突；新增 `noTransition` 供 OfficeScene 关闭内置 CSS transition。
- `src/company/OfficeScene.tsx`（**新增**）：办公室场景渲染 + **逐帧线性插值**。只读后端下发的 `motion`：
  - 每帧把渲染坐标朝 `motion.target`（行走中）或 `motion.x/y`（已到达）移动固定步长 `STEP≈5.3px/帧`（与后端 `WALK_SPEED` 大致同步）。
  - 朝向 `facing` 按实际移动方向实时算；静止时用后端 `facing`。
  - 自适应缩放：固定 `960×540` 坐标系铺满容器。
- `src/company/CompanyView.tsx`：顶栏新增「🏢 办公室 / 🌳 作战室」视图切换，默认办公室场景（Part C 的舞台）。
- `src/company/useCompany.ts`：`org` 状态升级为 `OrgData`，读取 `officeLayout` / `officePoints`。
- `src/index.css`：新增办公室场景、`view-switch`、像素小人动画（`pc-walk` / `pc-idle` / 走路腿交替 / `typing` 手臂敲击 / 对话气泡）样式。

## 二、数据流（契约 §4，已验证）

```
orchestrator 真实节点调用 walkTo/emitMotion
   └─> progressBus 更新 agent.motion（x,y,facing,activity,target,talkingWith）
         └─> SSE 推送完整快照（含 motion，不增量 diff）
               └─> OfficeScene 按 motion 逐帧插值移动到目标点并播放对应动作
```

冒烟测试已确认：SSE 首帧含 `motion`；发起任务后 CEO 立即 `activity:'thinking'`（`task:received`），随后经理 `activity:'walking'` 且 `target:{x:150,y:135}`（走向 CEO 工位，即 `task:delegated`），执行层 `target` 指向各自经理工位（`task:assigned`）。

## 三、orchestrator 真实调用点（walkTo / emitMotion）

所有调用都在 `server/orchestrator.ts` 的**真实逻辑处**，无一在前端编造。

| 语义事件 | 调用位置 | 具体动作 |
|----------|----------|----------|
| `task:received` | `dispatchTask` 开头 | `emitMotion('ceo', { activity: 'thinking' })` —— CEO 在工位思考拆解 |
| `task:delegated` | `dispatchTask`，CEO 拆解完成后对每个经理 | `emitMotionEvent(...)` + `walkTo(经理, ceoOffice, 'talking', { talkingWith:'ceo', onArrive: emit agent:communicate, returnTo: 经理工位+'typing' })` —— 经理走向 CEO 接活，到达标记交流，再折返工位 typing |
| `agent:communicate` | `walkTo` 的 `onArrive` 回调（经理/执行层到达交流对象时） | `emitMotionEvent(...)` 标记真实消息交换 |
| `agent:work` | `runManagerBranch` 经理开始推进、以及每个执行层 `runAgent` 前 | `emitMotionEvent(...)` —— 在工位 typing/thinking，progress 增长（progress 由 `setAgentProgress` 原有逻辑驱动） |
| `task:assigned` | `runManagerBranch`，执行层开工前 | `emitMotionEvent(...)` + `walkTo(执行层, 经理工位, 'talking', { talkingWith:经理, onArrive: emit agent:communicate, returnTo: 执行层工位+'typing' })` —— 执行层走向经理接活→折返工位 |
| `agent:done` | 经理/执行层 `runAgent` 完成后 | `emitMotionEvent(...)` + `walkTo(id, 工位, 'idle')` —— 走回工位 idle |
| `company:done` | `dispatchTask` 末尾 | `emitMotionEvent(...)` + `setAllIdle()` —— 全员回工位 idle，可加庆祝动画 |

> 注：`agent:work` 的进度增长由既有的 `setAgentProgress`（SDK 流式 / mock 定时器）驱动，Part C 只补「动作/移动」语义，不重复造进度逻辑。

## 四、办公室布局坐标（960×540，前后端同一份）

- `bossPoint` (480,46) 老板发布台 · `ceoOffice` (150,135) CEO 工位/接活点 · `collabSpot` (480,285) 协作区
- 工位：`ceo`(150,135) · `pm`(360,215) · `ops`(560,215) · `fin`(760,215) · `fe`(250,380) · `be`(355,380) · `qa`(460,380) · `content`(565,380) · `community`(670,380) · `accountant`(775,380) · `auditor`(880,380)
- 行走走直线（无 A* 寻路），符合契约「轻量」要求。

## 五、铁律（重申）

- **移动只因真实事件而生**：`walkTo` / `emitMotion` 仅由 `orchestrator` 在真实节点调用；前端 `OfficeScene` 绝不自行产生移动，只消费后端下发的 `motion`（含 `target` 由前端插值逼近）。
- **SSE 仍走完整快照替换**，未引入增量 diff（延续防幻觉设计）。

## 六、已知偏差

- 契约 §3 写「12 个 Agent」，实际组织架构为 **11 个**（CEO + 3 经理 + 7 执行层）。`OFFICE_LAYOUT` 按真实 `COMPANY` 数据分配工位，未强行凑 12。
- `agent:communicate` 当前在「经理/执行层到达交流对象」的 `onArrive` 时机触发，覆盖单模型编排里的真实消息交换；双模型互聊（Part E）接入时可直接复用 `walkTo` + `talkingWith` 模式。
