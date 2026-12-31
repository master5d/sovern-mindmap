import { loadBoardsRegistry, migrateLegacyWorkspace, loadBoardContent } from './boardStorage';
import { useWorkflowStore, withoutHistory, stripArtifactContent } from '../store/useWorkflowStore';


export async function initBoardsFlow(): Promise<{ boardLoaded: boolean }> {
  const reg = (await loadBoardsRegistry()) ?? (await migrateLegacyWorkspace());
  const content = await loadBoardContent(reg.activeBoardId);
  useWorkflowStore.getState().initBoards(reg);
  if (!content) return { boardLoaded: false };
  // Artifacts live ONLY on the review board — sweep any that leaked into a
  // user board before the inbox was board-gated (in-memory strip before render;
  // the corrected content persists via the normal autosave, not here).
  const active = reg.boards.find((b) => b.id === reg.activeBoardId);
  const clean =
    active?.kind === 'review' ? content : stripArtifactContent(content.nodes, content.edges);
  withoutHistory(() => {
    useWorkflowStore.getState().setNodes(clean.nodes);
    useWorkflowStore.getState().setEdges(clean.edges);
  });
  return { boardLoaded: true };
}
