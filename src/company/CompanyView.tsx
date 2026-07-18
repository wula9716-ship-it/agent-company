// 一人公司可视化总装：顶部状态栏 + 视图切换（Workspace / Office / Org）+ 任务发布台。
import { useState } from 'react';
import { useCompany } from './useCompany';
import { AgentTree } from './AgentTree';
import { OfficeScene } from './OfficeScene';
import { TaskBoard } from './TaskBoard';
import { OrgData, CompanyState } from './types';

type Tab = 'workspace' | 'office' | 'org';

const PROVIDER_BADGE: Record<string, string> = {
  codebuddy: '🟢 CodeBuddy',
  gemini: '🟢 Gemini 2.5 Flash',
  groq: '🟢 Groq Llama 70B',
  mock: '🔧 模拟模式',
};

export function CompanyView() {
  const { org, state, models, status, postTask, setConfig, startChat } = useCompany();
  const [tab, setTab] = useState<Tab>('office');

  if (!org) {
    return <div className="loading">⏳ 正在初始化一人公司…</div>;
  }

  const running = state?.running ?? false;

  return (
    <div className="company">
      <header className="topbar">
        <div className="brand">
          <span className="brand-logo">🏢</span>
          <div>
            <div className="brand-title font-pixel">ONE-PERSON CO.</div>
            <div className="brand-sub">一人公司 · AI Agent 作战室</div>
          </div>
        </div>

        <nav className="topbar-tabs">
          <button
            className={`topbar-tab ${tab === 'workspace' ? 'active' : ''}`}
            onClick={() => setTab('workspace')}
          >
            Workspace
          </button>
          <button
            className={`topbar-tab ${tab === 'office' ? 'active' : ''}`}
            onClick={() => setTab('office')}
          >
            Office
          </button>
          <button
            className={`topbar-tab ${tab === 'org' ? 'active' : ''}`}
            onClick={() => setTab('org')}
          >
            Org
          </button>
        </nav>

        <div className="topbar-right">
          <div className="topbar-stats">
            <span className="stat-badge">
              <b>{org.nodes.length}</b> agents
            </span>
            <span className="stat-badge">
              <b>9</b> skills
            </span>
            <span className="stat-badge">
              <b>{state?.tasks?.length ?? 0}</b> tasks
            </span>
          </div>
          <div className="topbar-badges">
            <span className={`badge ${running ? 'badge-run' : 'badge-idle'}`}>
              {running ? '● 全员作战中' : '○ 待命中'}
            </span>
            <span className={`badge ${status.mock ? 'badge-mock' : 'badge-live'}`}>
              {PROVIDER_BADGE[status.providerName ?? 'mock']}
            </span>
          </div>
        </div>
      </header>

      <div className="company-body">
        <section className="stage">
          {tab === 'office' ? (
            <OfficeScene
              nodes={org.nodes}
              agents={state?.agents ?? {}}
              layout={org.officeLayout}
              points={org.officePoints}
              rooms={org.rooms}
              tasks={state?.tasks ?? []}
            />
          ) : tab === 'org' ? (
            <AgentTree nodes={org.nodes} agents={state?.agents ?? {}} tasks={state?.tasks ?? []} />
          ) : (
            <Dashboard org={org} state={state} />
          )}
        </section>
        <aside className="sidebar-right">
          <TaskBoard
            nodes={org.nodes}
            tasks={state?.tasks ?? []}
            log={state?.log ?? []}
            models={models}
            status={status}
            running={running}
            rooms={org.rooms}
            agents={state?.agents ?? {}}
            onPost={postTask}
            onConfig={setConfig}
            onChat={startChat}
          />
        </aside>
      </div>
    </div>
  );
}

// 提示词 E：Workspace 首页仪表盘（首版占位 + 实时统计卡片）
function Dashboard({ org, state }: { org: OrgData; state?: CompanyState | null }) {
  const tasks = state?.tasks ?? [];
  const done = tasks.filter((t) => t.status === 'done').length;
  const active = org.nodes.filter((n) => {
    const act = state?.agents?.[n.id]?.motion?.activity;
    return act && act !== 'idle';
  }).length;
  const cards = [
    { label: 'Agents', value: org.nodes.length, sub: `活跃 ${active}` },
    { label: 'Tasks', value: tasks.length, sub: `已完成 ${done}` },
    { label: 'Skills', value: 9, sub: '能力标签' },
    { label: 'Rooms', value: org.rooms?.length ?? 0, sub: '办公室分区' },
  ];
  return (
    <section className="stage" style={{ padding: 24, overflow: 'auto' }}>
      <h2 style={{ fontSize: 18, fontWeight: 700, color: 'var(--steel-text)' }}>Workspace</h2>
      <p style={{ color: 'var(--steel-muted)', fontSize: 13, marginTop: 6 }}>
        总览仪表盘 · {org.nodes.length} agents · {tasks.length} tasks
      </p>
      <div className="dash-grid">
        {cards.map((c) => (
          <div className="dash-card" key={c.label}>
            <div className="dash-card-value">{c.value}</div>
            <div className="dash-card-label">{c.label}</div>
            <div className="dash-card-sub">{c.sub}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
