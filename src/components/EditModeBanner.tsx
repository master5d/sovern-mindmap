import { Check, Pencil } from 'lucide-react';
import { useState } from 'react';
import { useWorkflowStore } from '../store/useWorkflowStore';
import { useWriteStatus, flushBoard, persistRegistry, unchanged } from '../store/boardWrites';
import { usePersistence } from '../utils/persistence';
import type { useAutosave } from '../hooks/useAutosave';

export function EditModeBanner({ saveState, dismissSelection }: { dismissSelection?: boolean; saveState: ReturnType<typeof useAutosave> }) {
  const editing = useWorkflowStore((s) => s.isEditing);
  const live = useWorkflowStore((s) => s.boards.find((b) => b.id === s.activeBoardId)?.kind === 'file');
  const { contentError, registryError, retryTarget } = useWriteStatus();
  const [busy, setBusy] = useState(false);
  const { saveToFile } = usePersistence();
  const error = contentError || registryError;
  if (!editing && !error) return null;
  async function finish(close: boolean) {
    const snapshot = useWorkflowStore.getState();
    setBusy(true);
    try {
      if (
        !close &&
        retryTarget &&
        retryTarget !== snapshot.activeBoardId &&
        snapshot.boards.some((b) => b.id === retryTarget)
      ) {
        await snapshot.switchBoard(retryTarget);
        return;
      }
      if (registryError && !(await persistRegistry(snapshot))) return;
      if (!unchanged(snapshot, useWorkflowStore.getState())) return;
      if ((editing || contentError) && !(await flushBoard(snapshot))) return;
      const current = useWorkflowStore.getState();
      if (!unchanged(snapshot, current) || useWriteStatus.getState().registryError) return;
      if (close) {
        current.exitEditMode();
        if (dismissSelection) current.setSelectedNode(null);
      }
      else if (editing && !live) saveState.saved();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="edit-actions absolute top-24 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center gap-3 bg-surface/95 px-4 py-2 border border-accent rounded-2xl shadow-2xl text-primary text-xs">
      {editing && !error && (
        <span className="flex items-center gap-2 font-bold text-accent">
          <Pencil size={14} />
          {live ? 'Live board · temporary edits' : 'Editing — live updates paused'}
        </span>
      )}
      {error ? (
        <>
          <span role="alert" className="text-danger">
            {registryError ? 'Board list not saved' : 'Changes not saved'}
          </span>
          <button disabled={busy} onClick={() => finish(false)}>
            Retry
          </button>
          <button onClick={saveToFile}>Save copy</button>
        </>
      ) : (
        <span role="status" className="text-muted">
          {saveState.state === 'saving' || busy ? 'Saving…' : saveState.state === 'saved' ? 'Saved ✓' : ''}
        </span>
      )}
      {editing && (
        <button
          disabled={busy}
          onClick={() => finish(true)}
          className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-accent text-white font-bold"
        >
          <Check size={14} /> Done
        </button>
      )}
    </div>
  );
}
