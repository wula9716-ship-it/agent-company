# Part D 整合说明 —— 真实执行引擎（防幻觉核心）

> 本部分是「真实性的源头」：所有 `agent:work / agent:done / task:*` 语义事件都在
> `orchestrator.ts` 的真实节点发出，复用 Part C（`progressBus.ts`）的 `walkTo / emitMotion / setAllIdle` helper。
> Part E 的 `chatBetween` 只需在 orchestrator 合适节点插入并复用同一套 helper 即可。

## 一、改动文件

| 文件 | 改动 |
|------|------|
| `server/agentRuntime.ts` | 全量重写：真实/mock 双模式统一按「真实步骤分片」，新增 `onStep(progress, note)` 回调；mock 产出按业务线的**确定性结构化真实内容**（可运行代码骨架 / 真实 checklist / 记账凭证等），彻底移除「已完成，效果很好」这类空话；进度 = 已完成步数 / 总步数（真实计数，不伪造 100%）。 |
| `server/orchestrator.ts` | 新增 `stepReporter(agentId)`：把每个真实子步骤转成 `agent:work` 事件 + 步骤日志；CEO / 经理 / 执行层三处 `runAgent` 均接入 `onStep`。emit 移动点保持不变。 |
| `server/company.ts` | 未改（路由复用，供 Part E 扩展 `/api/company/config`）。 |

## 二、`agentRuntime.ts` 契约

```ts
runAgent(node, instruction, model, opts?: { onStep?: (progress, note) => void }): Promise<string>
```

- **有 Key**：真调 `@tencent-ai/agent-sdk` 的 `query()`；进度来自**真实 assistant 回合计数**（非字符长度伪造），封顶 95%，`result` 事件才置 100%；模型无有效产出时回退业务线模板（绝不留空）。
- **无 Key（mock）**：按角色走 `stepsFor(node)` 的真实步骤序列，逐步 `delay` 后回调 `onStep`，最终把每步的**真实产出**拼成完整交付物返回。
- 角色化真实产出：`fe`→可运行组件骨架、`be`→接口契约+路由代码、`qa`→测试用例清单、`content/community`→文案+活动方案、`accountant`→记账凭证、`auditor`→合规检查清单、`ceo`→三业务线拆解、`manager`→统筹计划。

## 三、emit 调用点精确位置（`server/orchestrator.ts`）

| 语义事件 / helper | 行号 | 真实触发时机 |
|---|---|---|
| `task:received` + `emitMotion(ceo, thinking)` | 224–225 | 老板发布任务，CEO 在工位开始思考拆解 |
| CEO `onStep` → `agent:work`（保持 thinking） | 233–235 | CEO 每完成一个真实拆解子步骤 |
| `emitMotion(ceo, idle)` | 242 | CEO 拆解完成 |
| `task:delegated` + `walkTo(经理→CEO工位, talking, returnTo=工位 typing)` | 249–250, 257 | 各经理走向 CEO 接活，到达 emit `agent:communicate`，折返自己工位 typing |
| `agent:work`（经理线启动） | 163 | 经理真实开始推进本条线 |
| 经理 `onStep` → `stepReporter` | 166 | 经理每完成一个真实子步骤 → `agent:work` + typing |
| `task:assigned` + `walkTo(执行层→经理工位, talking, returnTo=工位 typing)` | 181–182, 189 | 执行层走向经理接活，到达 emit `agent:communicate`，折返 typing |
| `agent:work`（执行层启动） | 194 | 执行层真实开始调模型干活 |
| 执行层 `onStep` → `stepReporter` | 197 | 执行层每完成一个真实子步骤 → `agent:work` + typing |
| `agent:done` + `walkTo(执行层→工位, idle)` | 202–203 | 执行层真实产出完成，走回工位 idle，progress=100 |
| `agent:done` + `walkTo(经理→工位, idle)` | 210, 212 | 经理条线完成，走回工位 idle |
| `company:done` + `setAllIdle()` | 267–268 | 全公司完成，全员回工位 idle |

> `stepReporter(agentId)` 定义在 59–66 行：内部调用 `bus.emitMotionEvent(agentWork)` + `bus.emitMotion(activity:'typing')` + 步骤日志（`⌨️`）。

## 四、进度真实性保证（防幻觉铁律）

1. 进度只来自真实步数：`Math.round((已完成步数 / 总步数) * 100)`；SDK 模式来自真实回合数。
2. 只有 agent 真实产出完成才 `progress=100`（`agent:done` 处），中途绝不伪造 100%。
3. 移动只因真实事件而生：所有 `walkTo / emitMotion` 均在真实节点由本编排器触发，前端只消费 SSE 快照。
4. mock 产出为确定性可交付内容，无空话；模型故障统一回退业务线模板，绝不卡死、绝不留空。

## 五、与 Part E 的衔接点

- 需要两个 Agent 真正对话时，在 orchestrator 合适节点调用 Part E 的 `chatBetween(a, b, topic, rounds)`；
  其内部每回合前调用 `bus.emitMotion` 发 `agent:communicate`（A 走向 B 工位，`talkingWith=B.id`，双方 `activity='talking'`），回合结束各自 emit `agent:work / agent:done`。
- 复用本文件第三节同一套 helper 与 emit 语义，无需新增事件名。

## 六、自测结论（mock 模式）

对任务「做一个硬件价格雷达小程序的MVP」跑通 `dispatchTask`：
- `fe` 产出真实可运行 `<TaskPanel/>` 组件骨架；`qa` 产出真实测试用例清单。
- 所有 `status='done'` 的 agent 进度均为真实步数算出的 100%。
- 记录到 40 条 `⌨️` 真实步骤日志（每个 agent 4 步 × 参与 agent 数）。
- 收工后 `running=false`，全员 `setAllIdle()` 回工位。
