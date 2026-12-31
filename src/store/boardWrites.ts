import { create } from 'zustand';
import { saveBoardContent, saveBoardsRegistry, type BoardsRegistry } from '../utils/boardStorage';

type Snapshot = BoardsRegistry & {
  nodes: Parameters<typeof saveBoardContent>[1];
  edges: Parameters<typeof saveBoardContent>[2];
};
type State = { contentError: boolean; registryError: boolean; retryTarget?: string };
export const useWriteStatus = create<State>(() => ({ contentError: false, registryError: false }));

export function unchanged(a: Snapshot, b: Snapshot) {
  return a.activeBoardId === b.activeBoardId && a.nodes === b.nodes && a.edges === b.edges;
}

// The callers must keep the editor open until the snapshot they saved is still current.
export async function flushBoard(snapshot: Snapshot) {
  const { boards, activeBoardId, nodes, edges } = snapshot;
  const board = boards.find((b) => b.id === activeBoardId);
  if (!board || board.kind === 'file') return true;
  try {
    await saveBoardContent(activeBoardId, nodes, edges);
    useWriteStatus.setState({ contentError: false });
    return true;
  } catch {
    useWriteStatus.setState({ contentError: true });
    return false;
  }
}

export async function persistRegistry({ boards, activeBoardId }: BoardsRegistry, retryTarget?: string) {
  try {
    await saveBoardsRegistry({ boards, activeBoardId });
    useWriteStatus.setState({ registryError: false, retryTarget: undefined });
    return true;
  } catch {
    useWriteStatus.setState({ registryError: true, retryTarget });
    return false;
  }
}
