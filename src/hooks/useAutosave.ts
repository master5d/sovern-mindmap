import { useEffect, useRef, useState } from 'react';
import { useWorkflowStore } from '../store/useWorkflowStore';
import { flushBoard } from '../store/boardWrites';

export type SaveState = 'idle' | 'saving' | 'saved';

/** Debounced autosave of the ACTIVE board's content, active only while editing. */
export function useAutosave() {
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  const isEditing = useWorkflowStore((s) => s.isEditing);
  const activeBoardId = useWorkflowStore((s) => s.activeBoardId);
  const activeKind = useWorkflowStore((s) => s.boards.find((b) => b.id === s.activeBoardId)?.kind);
  const [state, setState] = useState<SaveState>('idle');
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    // No active board yet (startup init still running) → nothing to key the save under.
    // `file` boards mirror /board.canvas: the repo file is the source of truth,
    // in-app edits there are volatile and must never persist to a board key.
    if (!isEditing || !activeBoardId || !activeKind || activeKind === 'file') {
      setState('idle');
      return;
    }
    setState('saving');
    window.clearTimeout(timer.current);
    let current = true;
    timer.current = window.setTimeout(async () => {
      const ok = await flushBoard({
        boards: useWorkflowStore.getState().boards,
        activeBoardId,
        nodes,
        edges,
      });
      if (current) setState(ok ? 'saved' : 'idle');
    }, 800);
    return () => {
      current = false;
      window.clearTimeout(timer.current);
    };
  }, [nodes, edges, isEditing, activeBoardId, activeKind]);

  return {
    state,
    saved: () => {
      window.clearTimeout(timer.current);
      setState('saved');
    },
  };
}
