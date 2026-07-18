// 一人公司组织树：CEO -> 经理 -> 执行层，SVG 连线展示上下级，正在干活的链路会点亮流动。
import { useLayoutEffect, useRef, useState } from 'react';
import { CompanyNode, AgentRuntimeState, TaskState } from './types';
import { AgentNode } from './AgentNode';

interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  active: boolean;
  color: string;
}

export function AgentTree({
  nodes,
  agents,
  tasks,
}: {
  nodes: CompanyNode[];
  agents: Record<string, AgentRuntimeState>;
  tasks: TaskState[];
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const elRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [lines, setLines] = useState<Line[]>([]);

  const nodeMap = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const root = nodes.find((n) => !n.parentId);
  const managers = nodes.filter((n) => n.parentId === root?.id);

  const taskOf = (id: string) =>
    tasks.find((t) => t.agentId === id && (t.status === 'working' || t.status === 'thinking' || t.status === 'done'));

  useLayoutEffect(() => {
    const compute = () => {
      const cont = containerRef.current;
      if (!cont) return;
      const cr = cont.getBoundingClientRect();
      const edges: Line[] = [];
      for (const n of nodes) {
        if (!n.parentId) continue;
        const parent = elRefs.current[n.parentId];
        const child = elRefs.current[n.id];
        if (!parent || !child) continue;
        const pr = parent.getBoundingClientRect();
        const cr2 = child.getBoundingClientRect();
        const x1 = pr.left - cr.left + pr.width / 2;
        const y1 = pr.bottom - cr.top;
        const x2 = cr2.left - cr.left + cr2.width / 2;
        const y2 = cr2.top - cr.top;
        const childStatus = agents[n.id]?.status ?? 'idle';
        const active = childStatus === 'working' || childStatus === 'thinking';
        edges.push({ x1, y1, x2, y2, active, color: nodeMap[n.parentId]?.color ?? '#888' });
      }
      setLines(edges);
    };
    compute();
    window.addEventListener('resize', compute);
    return () => window.removeEventListener('resize', compute);
  }, [nodes, agents, tasks]);

  if (!root) return null;

  return (
    <div className="tree" ref={containerRef}>
      <svg className="tree-lines">
        {lines.map((l, i) => (
          <line
            key={i}
            x1={l.x1}
            y1={l.y1}
            x2={l.x2}
            y2={l.y2}
            stroke={l.active ? l.color : 'rgba(140,150,170,0.35)'}
            strokeWidth={l.active ? 3 : 2}
            className={l.active ? 'line-active' : ''}
          />
        ))}
      </svg>

      {/* CEO */}
      <div
        className="node-wrap wrap-ceo"
        ref={(el) => {
          elRefs.current[root.id] = el;
        }}
      >
        <AgentNode node={root} rt={agents[root.id]} task={taskOf(root.id)} />
      </div>

      {/* 经理 + 各自执行层 */}
      <div className="tree-managers">
        {managers.map((m) => {
          const workers = nodes.filter((n) => n.parentId === m.id);
          return (
            <div
              className="tree-col"
              key={m.id}
              ref={(el) => {
                elRefs.current[m.id] = el;
              }}
            >
              <AgentNode node={m} rt={agents[m.id]} task={taskOf(m.id)} />
              <div className="tree-workers">
                {workers.map((w) => (
                  <div
                    className="node-wrap"
                    key={w.id}
                    ref={(el) => {
                      elRefs.current[w.id] = el;
                    }}
                  >
                    <AgentNode node={w} rt={agents[w.id]} task={taskOf(w.id)} />
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
