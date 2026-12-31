import { useMemo, useState } from 'react';
import { useWorkflowStore } from '../store/useWorkflowStore';
import { taskNodes, type TaskNode as TicketNode } from './taskViews';
import { AREA_COLORS, CATEGORY_EMOJI, quadrant, stripEmoji, alpha } from '../utils/feedback';

const QUADRANTS = [
  // [колонка (urgency-половина), ряд (impact-половина)] в grid-координатах
  { label: 'Запланировать', sub: 'Высокое влияние · Низкая срочность', color: 'var(--q-schedule)', col: 1, row: 1 },
  { label: 'В первую очередь', sub: 'Высокое влияние · Высокая срочность', color: 'var(--q-dofirst)', col: 2, row: 1 },
  { label: 'Позже', sub: 'Низкое влияние · Низкая срочность', color: 'var(--q-backlog)', col: 1, row: 2 },
  { label: 'Быстрые задачи', sub: 'Низкое влияние · Высокая срочность', color: 'var(--q-quick)', col: 2, row: 2 },
];

const MAX_VISIBLE_PER_CELL = 1;

function Chip({ node }: { node: TicketNode }) {
  const { setSelectedNode, selectedNodeId } = useWorkflowStore();
  const fb = node.data.feedback as Record<string, any> | undefined;
  const area = node.data.layer;
  const selected = selectedNodeId === node.id;
  return (
    <button
      onClick={() => setSelectedNode(node.id)}
      title={`${stripEmoji(node.data.label)} — ${area} · срочность ${node.data.urgency ?? 5} · влияние ${node.data.impact ?? 5}`}
      className={`flex items-center gap-1 max-w-full rounded-md border px-1.5 py-0.5 text-left bg-surface/90 backdrop-blur transition-[border-color,box-shadow,translate] hover:translate-y-[-1px] hover:shadow-lg ${
        selected ? 'border-accent ring-2 ring-accent/20' : 'border-edge-strong/70 hover:border-edge-strong'
      }`}
      style={{ borderLeftColor: node.data.color || 'var(--border-strong)', borderLeftWidth: 3 }}
    >
      <span className="text-[11px] shrink-0">{CATEGORY_EMOJI[fb?.category] ?? '📌'}</span>
      <span className="text-xs text-primary truncate leading-tight">{stripEmoji(node.data.label)}</span>
      <span
        className="ml-auto shrink-0 w-1.5 h-1.5 rounded-full"
        style={{ backgroundColor: AREA_COLORS[area] || 'var(--text-secondary)' }}
      />
    </button>
  );
}

export function MatrixView() {
  const { nodes } = useWorkflowStore();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const tickets = useMemo(
    () => taskNodes(nodes),
    [nodes],
  );

  // ячейки 10×10: cell[urgency][impact] — стек тикетов с одинаковыми координатами
  const cells = useMemo(() => {
    const map = new Map<string, TicketNode[]>();
    tickets.forEach((t) => {
      const key = `${t.data.urgency ?? 5}:${t.data.impact ?? 5}`;
      (map.get(key) ?? map.set(key, []).get(key)!).push(t);
    });
    // внутри ячейки — severity первыми (по цене бездействия)
    const rank: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
    map.forEach((arr) => arr.sort((a, b) => (rank[(a.data.feedback as any)?.severity] ?? 4) - (rank[(b.data.feedback as any)?.severity] ?? 4)));
    return map;
  }, [tickets]);

  return (
    <div data-export-root className="absolute inset-x-0 top-[60px] bottom-16 flex flex-col overflow-auto bg-canvas z-10">
      <div className="relative flex-1 mx-10 mt-3 mb-8 min-w-[1000px] min-h-[620px]">
        {/* квадрантные фоны */}
        <div className="absolute inset-0 grid grid-cols-2 grid-rows-2 gap-px rounded-2xl overflow-hidden border border-edge-strong/60">
          {QUADRANTS.map((q) => (
            <div
              key={q.label}
              className="relative"
              style={{ gridColumn: q.col, gridRow: q.row, backgroundColor: alpha(q.color, 3) }}
            >
              <div className="absolute top-3 left-4">
                <div className="text-[13px] font-black uppercase tracking-[0.25em]" style={{ color: alpha(q.color, 80) }}>{q.label}</div>
                <div className="text-[9px] font-bold uppercase tracking-widest text-muted mt-0.5">{q.sub}</div>
              </div>
            </div>
          ))}
        </div>

        {/* оси */}
        <div className="absolute -bottom-6 inset-x-0 flex justify-between text-[9px] font-black uppercase tracking-[0.3em] text-muted px-2">
          <span>← Низкая срочность</span><span>Высокая срочность →</span>
        </div>
        <div className="absolute -left-7 inset-y-0 flex flex-col justify-between items-center text-[9px] font-black uppercase tracking-[0.3em] text-muted py-2" style={{ writingMode: 'vertical-rl' }}>
          <span className="rotate-180">Высокое влияние →</span><span className="rotate-180">← Низкое влияние</span>
        </div>

        {/* тикеты: позиция в % по urgency/impact, стек внутри ячейки */}
        {[...cells.entries()].map(([key, arr]) => {
          const [u, i] = key.split(':').map(Number);
          const left = (u - 1) * 10;
          const top = i >= 6 ? 10 - i : 5 - i;
          const isOpen = expanded.has(key);
          const visible = isOpen ? arr : arr.slice(0, MAX_VISIBLE_PER_CELL);
          const hidden = arr.length - visible.length;
          const q = quadrant(i, u);
          return (
            <div
              key={key}
              className={`absolute flex flex-col gap-px ${isOpen ? 'z-20 max-h-[30vh] overflow-y-auto custom-scrollbar rounded-xl bg-surface-2/90 p-1.5 border border-edge-strong/60' : ''}`}
              style={{
                left: isOpen ? `min(${left}%, calc(100% - 240px))` : `${left}%`,
                top: `calc(${i >= 6 ? 0 : 50}% + 53px + ${top} * (10% - 11px))`,
                transform: isOpen && i <= 5 ? 'translateY(calc(48px - 100%))' : undefined,
                width: isOpen ? 240 : 'calc(10% - 4px)',
              }}
            >
              {visible.map((t) => <Chip key={t.id} node={t} />)}
              {(hidden > 0 || isOpen) && (
                <button
                  onClick={() => setExpanded((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; })}
                  className="text-xs font-bold px-2 py-0.5 rounded-md self-start hover:brightness-125"
                  style={{ color: q.color, backgroundColor: alpha(q.color, 9) }}
                >
                  {isOpen ? 'свернуть' : `+${hidden} ещё`}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
