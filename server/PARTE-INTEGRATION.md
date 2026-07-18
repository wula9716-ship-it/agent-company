# Part E 整合说明 —— 双模型 API 互聊（后端，多模型交流）

> 本部分是「交流」的真实来源：两个不同大模型 API（ProviderA=CodeBuddy SDK / ProviderB=OpenAI 兼容端点）
> 真实多轮互聊；每一回合变成可视化里的「串门」（agent:communicate → 小人走过去聊）。
> 复用 Part C 的 `walkTo / emitMotion` 与 7 个语义事件，**不新造事件名**。

## 一、改动文件

| 文件 | 改动 |
|------|------|
| `server/org.ts` | 新增 `ProviderConfig`（model/baseURL/apiKey）+ `DEFAULT_PROVIDER_B`；`CompanyState.modelPolicy` 扩为 `'unified' \| 'tiered' \| 'chat'`，并加 `providerB?` 字段。 |
| `server/progressBus.ts` | `CompanyState` 初始化写入 `providerB` 默认；`setMeta` 的 patch 类型放开 `providerB`。 |
| `server/agentRuntime.ts` | 多 provider 抽象：ProviderA 复用 `@tencent-ai/agent-sdk`；ProviderB 新增 `fetch → /v1/chat/completions`（baseURL/apiKey 可配）；统一 `sendMessage` 封装；新增 `chatBetween(aId, bId, topic, rounds)`。 |
| `server/orchestrator.ts` | 新增 `dispatchChat(aId, bId, topic, rounds)`：调用 `chatBetween` 的「合适节点」，收尾 `company:done` + `setAllIdle`。 |
| `server/company.ts` | `/api/company/config` 扩展接受 `providerB` 与 `chat` 策略；`/api/company/status` 返回 `providerB`；新增 `POST /api/company/chat`。 |
| `src/company/types.ts` | 前端镜像：`ProviderConfig` + `modelPolicy` 联合加 `'chat'` + `providerB?`。 |
| `src/company/useCompany.ts` | `StatusResp` 加 `providerB`；`setConfig` 接受 `providerB`；`liveStatus` 透传 `providerB`；新增 `startChat`。 |
| `src/company/TaskBoard.tsx` | 新增「💬 双模型互聊」面板（Agent A/B 两个下拉 + ProviderB 的模型/BaseURL/APIKey + 主题 + 回合数 + 开始按钮）；策略下拉加「互聊」选项。 |
| `src/company/CompanyView.tsx` | 透传 `onChat={startChat}` 给 `TaskBoard`。 |

## 二、`agentRuntime.ts` 契约

```ts
// 多 provider 统一封装
type ChatRole = 'system' | 'user' | 'assistant';
interface ChatMsg { role: ChatRole; content: string; }

// ProviderA：复用 @tencent-ai/agent-sdk 的 query()
// ProviderB：OpenAI 兼容 fetch（baseURL/apiKey 来自 bus.state.providerB，不硬编码）
async function sendProviderA(history, node): Promise<string>
async function sendProviderB(history, cfg: ProviderConfig): Promise<string>

// 两路真实多轮互聊
chatBetween(aId, bId, topic, rounds = 3): Promise<ChatTurn[]>
```

- **无 Key / 网络故障**：ProviderA、ProviderB 均回退「基于业务语境的确定性模板输出」（呼应 Part D 防幻觉铁律），绝不卡死、绝不留空。
- **ProviderB 配置来源**：`bus.state.providerB`，由 `/api/company/config` 下发；代码里只有 `DEFAULT_PROVIDER_B` 兜底默认值，**没有把 key/endpoint 写死在常量**。

## 三、`chatBetween` 在 orchestrator 的调用节点（关键）

`chatBetween` 本身不碰路由/UI，它由 `server/orchestrator.ts` 的 **`dispatchChat(aId, bId, topic, rounds)`** 调用——这个函数就是 Part D 集成说明第五节说的「合适节点」：

```ts
// server/orchestrator.ts
export async function dispatchChat(aId, bId, topic, rounds = 3) {
  if (bus.state.running) return;            // 互斥：与正常任务流不并发
  bus.setMeta({ running: true });
  bus.resetAgents();
  bus.addLog('info', `💬 双模型互聊启动：…（ProviderA）↔ …（ProviderB）…`);
  try {
    await chatBetween(aId, bId, topic, rounds);   // ← 唯一调用点
  } catch (e) { bus.addLog('error', `互聊异常：${e?.message || e}`); }
  bus.emitMotionEvent(MOTION_EVENTS.companyDone, 'ceo');
  bus.setAllIdle();                         // 全员回工位 idle
  bus.setMeta({ running: false });
}
```

`chatBetween` 内部**每一轮真实交换前**驱动可视化（复用 Part C helper，不新事件名）：

| 真实动作 | 调用（Part C helper） | 语义事件 |
|----------|----------------------|----------|
| A 走向 B 工位、到达说话 | `bus.walkTo(aId, B.desk, 'talking', { talkingWith:B.id, onArrive, returnTo:{A.desk,'typing'} })` | `emitMotionEvent(agentCommunicate, aId)`（开始 + 到达各一次） |
| B 同步标记为 talking | `bus.emitMotion(bId, { activity:'talking', talkingWith:aId })` | — |
| A 真实调 ProviderA 生成 | `bus.emitMotionEvent(agentWork, aId)` → `sendProviderA(...)` | `agentWork` |
| A 本轮产出完成 | `bus.emitMotionEvent(agentDone, aId)` | `agentDone` |
| B 走向 A 工位、到达说话（对称） | `bus.walkTo(bId, A.desk, 'talking', { talkingWith:aId, … })` | `emitMotionEvent(agentCommunicate, bId)` |
| B 真实调 ProviderB 生成 | `bus.emitMotionEvent(agentWork, bId)` → `sendProviderB(...)` | `agentWork` |
| B 本轮产出完成 | `bus.emitMotionEvent(agentDone, bId)` | `agentDone` |

> 进度 = 已完成回合 / 总回合（真实计数），不伪造 100%；整段对话写入一个「💬 双模型互聊 · A ↔ B」任务（`bus.upsertTask`），前端作战室「任务流」可直接展开看逐轮内容。

## 四、配置与入口

- **ProviderB 配置下发**：前端「双模型互聊」面板的 BaseURL/APIKey/模型 → `onConfig({ providerB })` → `POST /api/company/config`（存入 `bus.state.providerB`，SSE 快照带回前端回填）。
- **触发互聊**：面板「开始互聊」按钮 → `startChat({ aId, bId, topic, rounds })` → `POST /api/company/chat` → `dispatchChat(...)`。
- **策略选择器**：`modelPolicy` 新增 `'chat'`（统一 / 分层 / 互聊三态），复用既有下拉，不推翻配置结构。

## 五、与 Part C / Part D 的衔接

- 完全复用 `progressBus.ts` 的 `walkTo / emitMotion / emitMotionEvent / setAllIdle`，**未新增任何事件名**（仍是 `agent:communicate / agent:work / agent:done / company:done`）。
- 前端 `OfficeScene` 仍只消费 SSE 快照里的 `motion`，本次改动自动让小人「走过去串门聊天」。
- 不碰 `index.ts` / `db.ts`（better-sqlite3 在 Node 24 下 `ERR_DLOPEN_FAILED` 的雷区与此无关，Part E 执行链路也不经 db）。

## 六、自测结论（db-free 冒烟）

`scripts/smoke-chat.ts`（只 import `orchestrator` / `progressBus`，**不 import db**）：

```
▶ 启动双模型互聊冒烟（mock provider，不 import db）…
✅ 互聊任务： 💬 双模型互聊 · 研发经理 ↔ 运营经理
   最终进度： 100%
   agent:communicate 事件： 4 次        （2 轮 × A/B 各 开始+到达）
   对话片段数（第N轮）： 4
🎉 冒烟通过：chatBetween 在 orchestrator.dispatchChat 内按真实回合驱动 motion 并写入任务日志。
```

> 注：冒烟用 mock 确定性回退（无 API Key），验证的是「真实回合 → motion 驱动 + 对话落日志」的链路；真实有 Key 时，ProviderA/ProviderB 各自产出独立内容，互聊即为两路模型的真实多轮辩论。
