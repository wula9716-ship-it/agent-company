// 单个 Agent 卡片：像素小人 + 状态灯 + 分段进度条 + 当前任务。
import { CompanyNode, AgentRuntimeState, TaskState, STATUS_LABEL, STATUS_COLOR, AgentStatus, Activity } from './types';
import { PixelCharacter } from './PixelCharacter';

const SEGMENTS = 20;

// 卡片视图里把运行状态映射为像素小人的动作
const STATUS_TO_ACTIVITY: Record<AgentStatus, Activity> = {
  idle: 'idle',
  thinking: 'thinking',
  working: 'typing',
  done: 'idle',
  error: 'idle',
};

export function AgentNode({
  node,
  rt,
  task,
}: {
  node: CompanyNode;
  rt?: AgentRuntimeState;
  task?: TaskState;
}) {
  const status: AgentStatus = rt?.status ?? 'idle';
  const progress = rt?.progress ?? 0;
  const led = STATUS_COLOR[status];
  const busy = status === 'working' || status === 'thinking';
  // T4：工作中且真实正在调工具（toolActive 由服务端在 tool.run 期间置 true）时显示次级标签
  const toolBusy = status === 'working' && !!rt?.toolActive;

  const filled = Math.round((progress / 100) * SEGMENTS);

  return (
    <div
      className={`agent-card ${busy ? 'is-busy' : ''} tier-${node.tier}`}
      style={{ borderColor: node.color }}
    >
      <div className="agent-head">
        <PixelCharacter
          agentId={node.id}
          activity={STATUS_TO_ACTIVITY[status]}
          facing="down"
          size={node.tier === 'ceo' ? 64 : 52}
        />
        <div className="agent-meta">
          <div className="agent-name-row">
            <span className="agent-name">{node.name}</span>
            <span className="status-led" style={{ background: led, boxShadow: `0 0 8px ${led}` }} />
          </div>
          <div className="agent-title">{node.title}</div>
          <div className="status-pill" style={{ color: led, borderColor: led }}>
            {STATUS_LABEL[status]}
            {toolBusy && (
              <span className="status-sub" title="真实工具执行中">
                🔧 调工具
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 分段进度条（工业指示灯风） */}
      <div className="seg-bar" title={`进度 ${progress}%`}>
        {Array.from({ length: SEGMENTS }).map((_, i) => (
          <span
            key={i}
            className="seg"
            style={{
              background: i < filled ? node.color : 'rgba(255,255,255,0.08)',
              opacity: i < filled ? 1 : 0.5,
            }}
          />
        ))}
      </div>

      {/* 当前任务 / 模型 */}
      <div className="agent-foot">
        <div className="agent-task" title={task?.title}>
          {task ? task.title : '— 待命 —'}
        </div>
        <div className="agent-tags">
          <span className="tag-model">{rt?.model || node.model}</span>
        </div>
      </div>
    </div>
  );
}
