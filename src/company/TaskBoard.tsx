// 任务发布台 v2：发布任务、齿轮设置抽屉、折叠式任务流、作战日志、组织Tab
import { useState, useEffect } from 'react';
import {
  CompanyNode,
  TaskState,
  LogEntry,
  AgentStatus,
  ProviderConfig,
  Room,
  AgentRuntimeState,
  ROLE_LABEL,
} from './types';
import { ModelsResp, StatusResp } from './useCompany';

function fmtTime(ts: number) {
  const d = new Date(ts);
  return d.toLocaleTimeString('zh-CN', { hour12: false });
}

// ---- 内联齿轮 SVG 图标 ----
function GearIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

export function TaskBoard({
  nodes,
  tasks,
  log,
  models,
  status,
  running,
  rooms,
  agents,
  onPost,
  onConfig,
  onChat,
}: {
  nodes: CompanyNode[];
  tasks: TaskState[];
  log: LogEntry[];
  models: ModelsResp;
  status: StatusResp;
  running: boolean;
  rooms?: Room[];
  agents?: Record<string, AgentRuntimeState>;
  onPost: (text: string) => void;
  onConfig: (cfg: {
    modelPolicy?: 'unified' | 'tiered' | 'chat';
    currentModel?: string;
    providerB?: ProviderConfig;
  }) => void;
  onChat: (req: { aId: string; bId: string; topic: string; rounds: number }) => void;
}) {
  // ---- 核心 UI 状态 ----
  const [text, setText] = useState('');
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [tab, setTab] = useState<'org' | 'task'>('task');
  const [showSettings, setShowSettings] = useState(false);

  const nameOf = (id: string) => nodes.find((n) => n.id === id)?.name ?? id;
  const agentById = (id: string) => nodes.find((n) => n.id === id);

  // 活跃判定
  const isActive = (id: string) => {
    const a = agents?.[id];
    if (!a) return false;
    const act = a.motion?.activity ?? a.status;
    return act !== 'idle';
  };

  // ---- 双模型互聊状态 ----
  const [aId, setAId] = useState('pm');
  const [bId, setBId] = useState('ops');
  const [modelB, setModelB] = useState('gpt-4o-mini');
  const [baseURL, setBaseURL] = useState('https://api.openai.com/v1');
  const [apiKey, setApiKey] = useState('');
  const [topic, setTopic] = useState('');
  const [rounds, setRounds] = useState(3);

  // 后端配置到达时同步 ProviderB 默认值
  useEffect(() => {
    if (status?.providerB) {
      if (status.providerB.model) setModelB(status.providerB.model);
      if (status.providerB.baseURL) setBaseURL(status.providerB.baseURL);
      if (status.providerB.apiKey) setApiKey(status.providerB.apiKey);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // ==== Actions ====
  const pushProviderB = () =>
    onConfig({ providerB: { model: modelB, baseURL, apiKey } });

  const startChat = () => {
    if (running) return;
    const t = topic.trim();
    if (!t || aId === bId) return;
    onConfig({ providerB: { model: modelB, baseURL, apiKey } });
    onChat({ aId, bId, topic: t, rounds });
    setTopic('');
  };

  const submit = () => {
    const t = text.trim();
    if (!t || running) return;
    onPost(t);
    setText('');
  };

  const ordered = [...tasks].reverse();

  // ==== 渲染 ====
  return (
    <div className="board">
      {/* ===== Tab 切换栏 + 设置齿轮 ===== */}
      <div className="tb-tabs">
        <button
          type="button"
          className={`tb-tab ${tab === 'org' ? 'active' : ''}`}
          onClick={() => setTab('org')}
        >
          组织
        </button>
        <button
          type="button"
          className={`tb-tab ${tab === 'task' ? 'active' : ''}`}
          onClick={() => setTab('task')}
        >
          任务
        </button>
        <button
          type="button"
          className="tb-settings"
          title="设置"
          onClick={() => setShowSettings(true)}
        >
          <GearIcon />
        </button>
      </div>

      {/* ================================================================
          任务 Tab
         ================================================================ */}
      {tab === 'task' ? (
        <>
          {/* --- 1. 发布台 --- */}
          <div className="panel">
            <textarea
              className="task-input"
              placeholder="例如：帮我做一份竞品分析，并产出推广方案与预算评估"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
              }}
            />
            <button className="btn-publish" disabled={running} onClick={submit}>
              {running ? '⏳ 执行中…' : '下达任务'}
            </button>
            <div className="hint">
              Enter 发送 · Ctrl+Enter 换行
              {status.mock ? ' · 模拟模式（未配置 API Key）' : ''}
            </div>
          </div>

          {/* --- 2. 任务流 --- */}
          <div className="panel grow">
            <div className="panel-title">任务流（{tasks.length}）</div>
            <div className="task-list">
              {ordered.length === 0 && (
                <div className="empty">
                  📋 尚无任务，上方发布第一个试试
                </div>
              )}
              {ordered.map((t) => {
                const agent = agentById(t.agentId);
                const open = openTask === t.id;
                return (
                  <div className="task-item" key={t.id}>
                    <div
                      className="task-item-head"
                      onClick={() => setOpenTask(open ? null : t.id)}
                    >
                      <div
                        className="agent-avatar-sm"
                        style={{ background: agent?.color ?? '#3ba9ff' }}
                      >
                        {(agent?.name ?? '?').slice(0, 1)}
                      </div>
                      <span className="task-agent">{nameOf(t.agentId)}</span>
                      <span className="task-title">{t.title}</span>
                      <span className="task-pct">{t.progress}%</span>
                    </div>
                    <div className="progress-bar">
                      <div
                        className="progress-fill"
                        style={{ width: `${t.progress}%` }}
                      />
                    </div>
                    {open && t.result && (
                      <div className="task-result">{t.result}</div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* --- 3. 作战日志 --- */}
          <div className="panel grow">
            <div className="panel-title">作战日志</div>
            <div className="log-list">
              {log.length === 0 && <div className="empty">等待指令…</div>}
              {log.slice(-100).map((l, i) => (
                <div className={`log-item log-${l.level}`} key={i}>
                  <span className="log-text">{l.text}</span>
                  <span className="log-time">{fmtTime(l.ts)}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        /* =============================================================
           组织 Tab
           ============================================================= */
        <>
          {!rooms || rooms.length === 0 ? (
            <div className="panel grow">
              <div className="panel-title">🏢 办公室</div>
              <div className="empty">暂无房间数据（后端未下发 rooms）</div>
            </div>
          ) : (
            <div className="panel grow">
              <div className="panel-title">🏢 办公室</div>
              {rooms.map((r) => {
                const members = r.agents.filter((id) =>
                  nodes.some((n) => n.id === id),
                );
                const activeCount = members.filter((id) => isActive(id)).length;
                return (
                  <div className="room-card" key={r.id}>
                    <span className="room-name">{r.name}</span>
                    <span className="room-occupancy">
                      {activeCount}/{members.length}
                    </span>
                    <div className="room-members">
                      {members.map((id) => {
                        const n = nodes.find((x) => x.id === id);
                        return (
                          <span key={id} className="room-member">
                            {n?.name}
                          </span>
                        );
                      })}
                    </div>
                    {/* + Move here 按钮暂时隐藏（无实现）*/}
                  </div>
                );
              })}
            </div>
          )}

          {/* 活跃 Agent 列表（保留角色 pill）*/}
          <div className="panel grow">
            <div className="panel-title">活跃 Agents</div>
            {nodes
              .filter((n) => isActive(n.id))
              .map((n) => (
                <div className="agent-list-item" key={n.id}>
                  <div
                    className="agent-avatar"
                    style={{ background: n.color }}
                  >
                    {n.name.slice(0, 1)}
                  </div>
                  <div className="agent-meta">
                    <span className="agent-name">{n.name}</span>
                    <span className={`role-pill role-${n.role}`}>
                      {ROLE_LABEL[n.role]}
                    </span>
                  </div>
                  <button type="button" className="agent-close">
                    ×
                  </button>
                </div>
              ))}
            {(() => {
              const idle = nodes.filter((n) => !isActive(n.id));
              return idle.length ? (
                <div className="agent-idle-hint">
                  还有 {idle.length} 人待命中（点击展开）
                </div>
              ) : null;
            })()}
          </div>
        </>
      )}

      {/* ================================================================
          设置抽屉（从右侧滑入，带遮罩层）
         ================================================================ */}
      {showSettings && (
        <>
          <div className="drawer-mask" onClick={() => setShowSettings(false)} />
          <div className="settings-drawer">
            <div className="drawer-header">
              <span>设置</span>
              <button
                type="button"
                className="drawer-close"
                onClick={() => setShowSettings(false)}
              >
                ×
              </button>
            </div>
            <div className="drawer-body">
              {/* 调度策略 */}
              <div className="drawer-section">
                <div className="drawer-section-title">调度策略</div>
                <select
                  className="cfg-select"
                  value={status.modelPolicy}
                  onChange={(e) =>
                    onConfig({
                      modelPolicy: e.target.value as
                        | 'unified'
                        | 'tiered'
                        | 'chat',
                    })
                  }
                >
                  <option value="unified">统一（全员同模型）</option>
                  <option value="tiered">分层（CEO 强 / 执行层快）</option>
                  <option value="chat">互聊（双模型辩论）</option>
                </select>
              </div>

              {/* 统一模型 */}
              <div className="drawer-section">
                <div className="drawer-section-title">统一模型</div>
                <select
                  className="cfg-select"
                  value={status.currentModel}
                  onChange={(e) => onConfig({ currentModel: e.target.value })}
                >
                  {(models.models.length
                    ? models.models
                    : [
                        {
                          modelId: status.currentModel,
                          name: status.currentModel,
                        },
                      ]
                  ).map((m) => (
                    <option key={m.modelId} value={m.modelId}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* 仅在互聊模式下展开 */}
              {status.modelPolicy === 'chat' && (
                <>
                  <div className="drawer-section">
                    <div className="drawer-section-title">
                      Agent A（ProviderA）
                    </div>
                    <select
                      className="cfg-select"
                      value={aId}
                      onChange={(e) => setAId(e.target.value)}
                    >
                      {nodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.name}（{n.title}）
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="drawer-section">
                    <div className="drawer-section-title">
                      Agent B（ProviderB）
                    </div>
                    <select
                      className="cfg-select"
                      value={bId}
                      onChange={(e) => setBId(e.target.value)}
                    >
                      {nodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.name}（{n.title}）
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="hint">
                    ProviderA 模型：
                    {nodes.find((n) => n.id === aId)?.model ?? '—'}
                    （复用 CodeBuddy agent 默认模型）
                  </div>

                  {/* ProviderB 配置 */}
                  <div className="drawer-section">
                    <div className="drawer-section-title">模型 B</div>
                    <input
                      className="cfg-input"
                      value={modelB}
                      placeholder="gpt-4o-mini"
                      onChange={(e) => setModelB(e.target.value)}
                      onBlur={pushProviderB}
                    />
                  </div>

                  <div className="drawer-section">
                    <div className="drawer-section-title">BaseURL</div>
                    <input
                      className="cfg-input"
                      value={baseURL}
                      placeholder="https://api.openai.com/v1"
                      onChange={(e) => setBaseURL(e.target.value)}
                      onBlur={pushProviderB}
                    />
                  </div>

                  <div className="drawer-section">
                    <div className="drawer-section-title">API Key</div>
                    <input
                      className="cfg-input"
                      type="password"
                      value={apiKey}
                      placeholder="sk-..."
                      onChange={(e) => setApiKey(e.target.value)}
                      onBlur={pushProviderB}
                    />
                  </div>

                  <div className="drawer-section">
                    <div className="drawer-section-title">互聊主题</div>
                    <textarea
                      className="task-input"
                      placeholder="例如：我们该怎么给硬件价格雷达小程序做冷启动？"
                      value={topic}
                      onChange={(e) => setTopic(e.target.value)}
                    />
                  </div>

                  <div className="drawer-section">
                    <div className="drawer-section-title">回合数</div>
                    <input
                      className="cfg-input cfg-num"
                      type="number"
                      min={1}
                      max={10}
                      value={rounds}
                      onChange={(e) =>
                        setRounds(
                          Math.max(
                            1,
                            Math.min(10, Number(e.target.value) || 3),
                          ),
                        )
                      }
                    />
                  </div>

                  <button
                    className="btn-publish"
                    disabled={running}
                    onClick={startChat}
                  >
                    {running ? '⏳ 互聊中…' : '💬 开始互聊'}
                  </button>

                  <div className="hint">
                    ProviderB endpoint / key 经 /api/company/config
                    下发，无 key 时自动走确定性回退。
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
