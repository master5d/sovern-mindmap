import { useMemo } from 'react';
import { useWorkflowStore } from '../store/useWorkflowStore';
import { taskNodes, taskRange, type TaskNode as TicketNode } from './taskViews';
import { AREA_COLORS, CATEGORY_EMOJI, STATUS_COLORS, stripEmoji, alpha } from '../utils/feedback';

const DAY = 24 * 60 * 60 * 1000;
const fmtDay = (t: number) =>
  new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function TimelineCard({ node }: { node: TicketNode }) {
  const { setSelectedNode, selectedNodeId } = useWorkflowStore();
  const fb = node.data.feedback as Record<string, any> | undefined;
  const selected = selectedNodeId === node.id;
  return (
    <button
      onClick={() => setSelectedNode(node.id)}
      title={stripEmoji(node.data.label)}
      className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 bg-surface/90 text-left transition-[border-color,box-shadow,translate] hover:border-edge-strong hover:translate-y-[-1px] w-[180px] ${
        selected ? 'border-accent ring-2 ring-accent/20' : 'border-edge-strong/70'
      }`}
      style={{ borderLeftColor: node.data.color || 'var(--border-strong)', borderLeftWidth: 3 }}
    >
      <span className="text-[11px] shrink-0">{CATEGORY_EMOJI[fb?.category] ?? '📌'}</span>
      <span className="text-xs text-primary truncate leading-tight">{stripEmoji(node.data.label)}</span>
      <span
        className="ml-auto shrink-0 w-1.5 h-1.5 rounded-full"
        title={node.data.status}
        style={{ backgroundColor: STATUS_COLORS[node.data.status] || 'var(--status-idle)' }}
      />
    </button>
  );
}

export function TimelineView() {
  const { nodes } = useWorkflowStore();
  const { lanes, undated, first, last } = useMemo(() => {
    const groups = new Map<string, { node: TicketNode; start: number; end: number }[]>();
    const undated: TicketNode[] = [];
    let first = Infinity;
    let last = -Infinity;
    for (const node of taskNodes(nodes)) {
      const range = taskRange(node);
      if (!range) {
        undated.push(node);
        continue;
      }
      first = Math.min(first, range.start);
      last = Math.max(last, range.end);
      const layer = node.data.layer || 'Без слоя';
      const group = groups.get(layer) ?? [];
      group.push({ node, ...range });
      groups.set(layer, group);
    }
    for (const group of groups.values()) group.sort((a, b) => a.start - b.start);
    return { lanes: [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)), undated, first, last };
  }, [nodes]);

  // Include the last day. Limit ticks even when a map spans years.
  const span = last - first + DAY;
  const ticks = lanes.length ? Math.min(7, Math.floor((last - first) / DAY) + 1) : 0;
  return (
    <div data-export-root className="absolute inset-x-0 top-[60px] bottom-16 overflow-auto custom-scrollbar bg-canvas z-10 px-6 py-3">
      {lanes.length > 0 && (
        <div className="min-w-[900px] rounded-xl border border-edge p-3">
          <div className="ml-[190px] h-8 text-[11px] text-secondary sticky top-0 bg-canvas z-10">
            {Array.from({ length: ticks }, (_, i) => {
              const time = first + i * (last - first) / Math.max(1, ticks - 1);
              const pct = 100 * (time - first + DAY / 2) / span;
              return (
                <span key={i} className="absolute top-1.5 whitespace-nowrap -translate-x-1/2"
                  style={{ left: `clamp(44px, ${pct}%, calc(100% - 44px))` }}>{fmtDay(time)}</span>
              );
            })}
          </div>
          {lanes.map(([area, group]) => (
            <section key={area} className="border-t border-edge py-3 space-y-2">
              <h3 className="inline-block text-xs font-bold px-2.5 py-1 rounded-md"
                style={{ color: AREA_COLORS[area] || 'var(--text-secondary)', backgroundColor: alpha(AREA_COLORS[area] || 'var(--text-secondary)', 8) }}>
                {area} · {group.length}
              </h3>
              {group.map(({ node, start, end }) => {
                const dates = start === end ? fmtDay(start) : `${fmtDay(start)} — ${fmtDay(end)}`;
                return (
                  <div key={node.id} className="flex items-center gap-2.5">
                    <TimelineCard node={node} />
                    <div className="relative flex-1 h-7 rounded-md bg-surface">
                      <div className="absolute inset-y-0 rounded-md border-l-2" style={{
                        left: `${100 * (start - first) / span}%`,
                        width: `${100 * (end - start + DAY) / span}%`,
                        backgroundColor: alpha(node.data.color || STATUS_COLORS[node.data.status] || 'var(--accent)', 24),
                        borderColor: node.data.color || STATUS_COLORS[node.data.status] || 'var(--accent)',
                      }} />
                      <span className="absolute top-1.5 text-[11px] text-primary px-2"
                        style={{ left: `min(${100 * (start - first) / span}%, calc(100% - 220px))` }}>{dates}</span>
                    </div>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      )}
      {undated.length > 0 && (
        <section className="py-4">
          <h3 className="text-xs text-secondary font-bold mb-2">Без дат · {undated.length}</h3>
          <div className="flex flex-wrap gap-2">{undated.map(node => <TimelineCard key={node.id} node={node} />)}</div>
        </section>
      )}
      {!lanes.length && !undated.length && <p className="text-sm text-muted">На доске пока нет узлов.</p>}
    </div>
  );
}
