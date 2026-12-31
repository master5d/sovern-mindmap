import { useEffect, useRef, useState } from 'react';
import { useReactFlow } from '@xyflow/react';
import { useWorkflowStore as store, type ViewMode } from '../store/useWorkflowStore';
import { fromJSONCanvas, toJSONCanvas } from '../utils/canvasConverter';
import type { JSONCanvas } from '../types';

type Snapshot = { canvas: JSONCanvas; revision: string };
type Event = { version: string; message: string; mode?: ViewMode; focus?: string; query?: string };
const endpoint = '/api/agent-board';
const currentCanvas = () => {
  const { nodes, edges } = store.getState();
  return toJSONCanvas(nodes.filter(n => n.type !== 'lane'), edges);
};

// Only apply fields changed by the editor. Keep extensions, file nodes,
// original coordinates and metadata that the renderer doesn't understand.
export function mergeEdits(original: JSONCanvas, baseline: JSONCanvas, next: JSONCanvas) {
  function merge<T extends { id: string; metadata?: Record<string, unknown> }>(raw: T[], before: T[], after: T[]) {
    const byId = new Map(raw.map(item => [item.id, item]));
    const rendered = new Map(before.map(item => [item.id, item]));
    return after.map(item => {
      const old = rendered.get(item.id), source = byId.get(item.id);
      if (!source || !old) return item;
      const changed = { ...source };
      for (const key of Object.keys(item) as (keyof T)[]) {
        if (['metadata','width','height'].includes(String(key))) continue;
        if (old[key] !== item[key]) changed[key] = item[key];
      }
      const metadata = { ...source.metadata };
      for (const key of new Set([...Object.keys(old.metadata ?? {}), ...Object.keys(item.metadata ?? {})])) {
        const value = item.metadata?.[key];
        if (JSON.stringify(old.metadata?.[key]) !== JSON.stringify(value)) metadata[key] = value;
      }
      if (Object.keys(metadata).length) changed.metadata = metadata;
      return changed;
    });
  }
  return { ...original, nodes: merge(original.nodes, baseline.nodes, next.nodes),
    edges: merge(original.edges, baseline.edges, next.edges) };
}

export function useAgentBoard() {
  const { fitView } = useReactFlow();
  const base = useRef<(Snapshot & { rendered: JSONCanvas }) | null>(null);
  const [filter,setFilter] = useState<{query:string;version:string}>()
  const [events, setEvents] = useState<string[]>([]);
  const log = (message: string) => setEvents(old => [message, ...old].slice(0, 30));
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const editing = store(s => s.isEditing);
  useEffect(() => {
    if (!import.meta.env.AGENT_BOARD) return;
    let closed = false, version = '';
    let timer: number, focusTimer: number;
    async function poll() {
      try {
        if (store.getState().isEditing) return;
        const prior = base.current;
        const response = await fetch(endpoint, { signal: AbortSignal.timeout(5000), cache: 'no-store' });
        if (!response.ok) throw Error();
        const data: Snapshot & { view: Event | null } = await response.json();
        const s = store.getState();
        if (closed || s.isEditing || prior !== base.current) return;
        setOffline(false);
        const changed = prior?.revision !== data.revision;
        const event = data.view?.version !== version ? data.view : null;
        if (!changed && !event) return;
        if (changed) {
          const graph = fromJSONCanvas(data.canvas);
          store.setState({ ...graph, boardsReady: true, selectedNodeId: null });
          s.recalculate();
          log(prior ? 'Board updated · ' + data.revision.slice(0, 8) : 'Connected to local board');
        }
        s.setViewMode(event?.mode ?? s.viewMode);
        if (changed) base.current = { ...data, rendered: currentCanvas() };
        if (event) {
          version = event.version;
          if (typeof event.query==='string') setFilter({query:event.query,version})
          log(event.message);
        }
        const target = store.getState().nodes.find(n => n.id === data.view?.focus)?.id;
        store.setState({ selectedNodeId: target ?? null, nodes: store.getState().nodes.map(n => ({ ...n, selected: n.id === target })) });
        window.clearTimeout(focusTimer);
        focusTimer = window.setTimeout(() => {
          if (!store.getState().isEditing) void fitView({ nodes: target ? [{ id: target }] : undefined,
            padding: 0.22, maxZoom: 1.1, duration: 250 });
        }, 300);
      } catch { if (!closed) setOffline(true); }
      finally { if (!closed) timer = window.setTimeout(poll, 1200); }
    }
    void poll();
    return () => { closed = true; clearTimeout(timer); clearTimeout(focusTimer); };
  }, [fitView]);

  useEffect(() => {
    if (!editing || !import.meta.env.AGENT_BOARD) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [editing]);

  async function save() {
    if (!base.current || busy) return;
    setBusy(true);
    const rendered = currentCanvas();
    const { canvas, revision, rendered: before } = base.current;
    const merged = mergeEdits(canvas, before, rendered);
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8000), body: JSON.stringify({ revision, canvas: merged }) });
      if (response.status === 409) return setError('Board changed. Save a copy before reloading.');
      if (!response.ok) throw Error();
      base.current = { revision: (await response.json()).revision, canvas: merged, rendered };
      setError('');
      log('Manual changes saved');
      if (JSON.stringify(currentCanvas()) === JSON.stringify(rendered)) {
        store.getState().exitEditMode();
        store.getState().setSelectedNode(null);
      }
    } catch { setError('Save unconfirmed. Check the board and retry.'); }
    finally { setBusy(false); }
  }
  return { filter, events, offline, error, busy, save, editing };
}
