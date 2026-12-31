import { useWorkflowStore, stripArtifactContent } from '../store/useWorkflowStore';
import { toJSONCanvas, fromJSONCanvas } from './canvasConverter';
import { isTauri, readLegacy } from './boardStorage';
export * from './boardStorage';

export function downloadBoardCopy() {
  const { nodes, edges } = useWorkflowStore.getState();
  const json = JSON.stringify(
    toJSONCanvas(
      nodes.filter((n) => n.type !== 'lane'),
      edges,
    ),
    null,
    2,
  );
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'board-copy.canvas';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export const usePersistence = () => {
  const { nodes, edges, setNodes, setEdges } = useWorkflowStore();

  const saveToFile = async () => {
    if (!isTauri()) {
      downloadBoardCopy();
      return;
    }

    try {
      // Dynamic import to prevent crash in browser during static import phase
      const { save } = await import('@tauri-apps/plugin-dialog');
      const { writeTextFile } = await import('@tauri-apps/plugin-fs');

      const filePath = await save({
        filters: [
          {
            name: 'JSON Canvas',
            extensions: ['canvas'],
          },
        ],
      });

      if (filePath) {
        const canvasData = toJSONCanvas(
          nodes.filter((n) => n.type !== 'lane'),
          edges,
        );
        await writeTextFile(filePath, JSON.stringify(canvasData, null, 2));
      }
    } catch (error) {
      console.error('Failed to save file:', error);
    }
  };

  const loadFromFile = async () => {
    if (!isTauri()) {
      alert('Loading files is only available in the SOVERN Desktop App.');
      return;
    }

    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const { readTextFile } = await import('@tauri-apps/plugin-fs');

      const filePath = await open({
        multiple: false,
        filters: [
          {
            name: 'JSON Canvas',
            extensions: ['canvas'],
          },
        ],
      });

      if (filePath && typeof filePath === 'string') {
        const content = await readTextFile(filePath);
        const canvasData = JSON.parse(content);
        const { nodes: loadedNodes, edges: loadedEdges } = fromJSONCanvas(canvasData);
        setNodes(loadedNodes);
        setEdges(loadedEdges);
      }
    } catch (error) {
      console.error('Failed to load file:', error);
    }
  };

  // Pre-tabs builds and early Done writes used a global key. Recovery must
  // never overwrite the board the user is currently editing.
  const loadWorkspace = async () => {
    try {
      const legacy = await readLegacy();
      if (!legacy) {
        alert('No legacy workspace found.');
        return;
      }
      const data = fromJSONCanvas(JSON.parse(legacy));
      const clean = stripArtifactContent(data.nodes, data.edges);
      const id = await useWorkflowStore.getState().createBoard('Recovered workspace');
      const active = useWorkflowStore.getState();
      if (active.activeBoardId === id) active.addImportedGraph(clean.nodes, clean.edges);
    } catch {
      alert('Could not open the legacy workspace.');
    }
  };
  return { saveToFile, loadFromFile, loadWorkspace };
};
