import { SynapseEdge } from './components/SynapseEdge';
import { NodeCode, TopicEditing, useSemanticCanvas } from './components/SemanticCanvas';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useAgentBoard } from './hooks/useAgentBoard';
import './workspace.css';
import { Boxes, Layers, AudioLines, SlidersHorizontal, MessageCircle } from 'lucide-react';
import type React from 'react';
import { useBoardSync } from './hooks/useBoardSync';
import {
  ReactFlow,
  Controls,
  Background,
  Edge,
  useReactFlow,
  ReactFlowProvider,
  MarkerType,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { RefreshCcw, Save, FolderOpen, History, Grid2X2, Network, CalendarRange, Columns2, Workflow, ListTree, Rows3, Eye, EyeOff, ImageDown, GraduationCap, Code2, FileDown, Presentation, AlignLeft } from 'lucide-react';

import { ThemeSwitcher } from './components/ThemeSwitcher';
import { ReadingToggle } from './components/ReadingToggle';
import { TokenUpload } from './components/TokenUpload';
import { useThemeStore } from './store/useThemeStore';
import { useWorkflowStore, ViewMode } from './store/useWorkflowStore';
import { selectVisibleNodes, selectVisibleEdges, selectLearnOrder, selectVisibleUpToStep, applyMarkVisibility } from './store/useWorkflowStore';
import { markColorVar, isKnownMark } from './utils/evidenceMarks';
import { EvidenceMarkPanel } from './components/EvidenceMarkPanel';
import { SOVERNNode } from './components/nodes/SOVERNNode';
import { LaneNode } from './components/nodes/LaneNode';
import { ShapeNode } from './components/nodes/ShapeNode';
import { ArtifactNode } from './components/nodes/ArtifactNode';
import { NodeSidebar } from './components/NodeSidebar';
import { EditModeBanner } from './components/EditModeBanner';
import { AiPromptBar } from './components/AiPromptBar';
import { LearnControls } from './components/LearnControls';
import { DrawioImportButton } from './components/DrawioImportButton';
import { ShapeLibrary, SHAPE_DND_MIME } from './components/ShapeLibrary';
import { KanbanBoard } from './components/KanbanBoard';
import { MatrixView } from './components/MatrixView';
import { TimelineView } from './components/TimelineView';
import { OutlineView } from './components/OutlineView';
import { usePersistence } from './utils/persistence';
import { initBoardsFlow } from './utils/boardsInit';
import { TabBar } from './components/TabBar';
import { useAutosave } from './hooks/useAutosave';
import { exportCanvasPng, exportDomViewPng } from './utils/exportPng';
import { exportHtml } from './export/exportHtml';
import { exportDrawio } from './drawio/exportDrawio';
import { exportLearnHtml } from './export/exportLearnHtml';
import { useGraphKeyboard } from './hooks/useGraphKeyboard';
import { useArtifactInbox } from './hooks/useArtifactInbox';
import { SHAPE_KINDS, ShapeKind, AppNode } from './types';

const LabView = lazy(() => import('./lab/LabView'));

function withCode(Component:React.ComponentType<any>) {
  return function TopicNode(props:React.ComponentProps<typeof SOVERNNode>) {
    return <><Component {...props}/><NodeCode data={props.data} id={props.id} selected={props.selected}/></>
  }
}
const edgeTypes = { synapse: SynapseEdge };
const nodeTypes = {
  sovern: withCode(SOVERNNode),
  lane: LaneNode,
  shape: withCode(ShapeNode),
  artifact: withCode(ArtifactNode),
};

// Stable no-op so learn mode (read-only) can detach React Flow's change handlers
// without writing to the store or re-creating a closure each render.
const NOOP = () => {};

// A fictional community project shared by the six example views.
const demoNodes: AppNode[] = [
  { id: 'garden', type: 'sovern', position: { x: 450, y: 0 }, data: { label: 'Community garden', layer: 'human', status: 'active', urgency: 8, impact: 10, dates: { start: '2027-03-01', end: '2027-04-30' } } },
  { id: 'plan', type: 'sovern', position: { x: 120, y: 190 }, data: { label: 'Site planning', layer: 'projects', status: 'done', urgency: 9, impact: 9, dates: { start: '2027-03-01', end: '2027-03-08' } } },
  { id: 'plant', type: 'sovern', position: { x: 450, y: 190 }, data: { label: 'Spring planting', layer: 'projects', status: 'active', urgency: 7, impact: 8, dates: { start: '2027-03-09', end: '2027-04-10' } } },
  { id: 'open', type: 'sovern', position: { x: 780, y: 190 }, data: { label: 'Opening day', layer: 'projects', status: 'pending', urgency: 3, impact: 6, dates: { start: '2027-04-20', end: '2027-04-30' } } },
  { id: 'soil', type: 'sovern', position: { x: 120, y: 380 }, data: { label: 'Test soil', layer: 'skills', status: 'done', budget: 100, urgency: 8, impact: 7 } },
  { id: 'seed', type: 'sovern', position: { x: 450, y: 380 }, data: { label: 'Start seedlings', layer: 'skills', status: 'active', budget: 250, urgency: 7, impact: 9 } },
  { id: 'invites', type: 'sovern', position: { x: 780, y: 380 }, data: { label: 'Invite neighbours', layer: 'skills', status: 'pending', budget: 50, urgency: 2, impact: 4 } },
];

const demoEdges: Edge[] = [
  ['garden', 'plan'], ['garden', 'plant'], ['garden', 'open'],
  ['plan', 'soil'], ['plant', 'seed'], ['open', 'invites'],
].map(([source, target]) => ({ id: source + '-' + target, source, target }));

const VIEW_BUTTONS: { mode: ViewMode; Icon: typeof Network; active: string }[] = [
  { mode: 'mindmap', Icon: Network, active: 'bg-blue-600 text-white' }, // nosemgrep
  { mode: 'diagram', Icon: Workflow, active: 'bg-cyan-600 text-white' }, // nosemgrep
  { mode: 'matrix', Icon: Grid2X2, active: 'bg-purple-600 text-white' }, // nosemgrep
  { mode: 'timeline', Icon: CalendarRange, active: 'bg-orange-600 text-white' }, // nosemgrep
  { mode: 'kanban', Icon: Columns2, active: 'bg-emerald-600 text-white' }, // nosemgrep
  { mode: 'outline', Icon: AlignLeft, active: 'bg-slate-600 text-white' }, // nosemgrep
];

function Flow() {
  const {
    nodes, edges, onNodesChange, onEdgesChange, onConnect,
    setNodes, setEdges, recalculate, selectedNodeId,
    viewMode, setViewMode, labOpen, setLabOpen,
    diagramLayout, setDiagramLayout, presentationMode, setPresentationMode,
    learnMode, enterLearnMode, learnStep, addShapeNode,
    markThreshold, markShowRefuted, setMarkThreshold, setMarkShowRefuted,
  } = useWorkflowStore();

  const resolved = useThemeStore((s) => s.resolved);
  const { saveToFile, loadFromFile, loadWorkspace } = usePersistence();
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('view') === 'lab') setLabOpen(true);
  }, [setLabOpen]);

  const { fitView, screenToFlowPosition } = useReactFlow();
  const initialized = useRef(false);

  const [startupFailed, setStartupFailed] = useState(false);
  const boardsReady = useWorkflowStore(s => s.boardsReady);
  const saveState = useAutosave();
  const agent = useAgentBoard();
  const shared = !!import.meta.env.AGENT_BOARD;
  const [manual, setManual] = useState(false);
  const [prompt, setPrompt] = useState(false);
  const [panel, setPanel] = useState<'history' | 'examples' | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<number | undefined>(undefined);
  const notify = (msg: string) => {
    setNotice(msg);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3500);
  };

  const [exporting, setExporting] = useState(false);
  const onExport = async () => {
    if (exporting || labOpen) return;
    setExporting(true);
    try {
      if (viewMode === 'mindmap' || viewMode === 'diagram') {
        // lane-фоны полноширинные — исключаем из bounds, иначе fit-to-content раздувается
        await exportCanvasPng(nodes.filter((n) => n.type !== 'lane'), viewMode);
      } else {
        await exportDomViewPng(viewMode);
      }
      notify('PNG exported');
    } catch (err) {
      notify(`⚠ export failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExporting(false);
    }
  };

  const [exportingHtml, setExportingHtml] = useState(false);
  const onExportHtml = async () => {
    if (exportingHtml) return;
    setExportingHtml(true);
    try {
      await exportHtml(nodes.filter((n) => n.type !== 'lane'), { notify });
    } finally {
      setExportingHtml(false);
    }
  };

  const [exportingDrawio, setExportingDrawio] = useState(false);
  const onExportDrawio = async () => {
    if (exportingDrawio) return;
    setExportingDrawio(true);
    try {
      // lane nodes are decorative backgrounds (no edge ever targets one), so passing all
      // edges is safe — none will dangle against the lane-filtered node set.
      await exportDrawio(nodes.filter((n) => n.type !== 'lane'), edges, { notify });
    } finally {
      setExportingDrawio(false);
    }
  };

  const [exportingLearn, setExportingLearn] = useState(false);
  const onExportLearn = async () => {
    if (exportingLearn) return;
    setExportingLearn(true);
    try {
      await exportLearnHtml(nodes.filter((n) => n.type !== 'lane'), edges, { notify });
    } finally {
      setExportingLearn(false);
    }
  };

  useBoardSync(
    (loaded) => {
      if (initialized.current) return;
      initialized.current = true;
      return (async () => {
        // Existing boards load before polling. First install waits for the bounded initial poll.
        const { boardLoaded } = await initBoardsFlow();
        if (!boardLoaded && !loaded) {
          // ни контента активного борда, ни board.canvas — fallback на example garden
          console.log('[SOVRN] board.canvas недоступен и активный борд пуст — demo-граф');
          setNodes(demoNodes as unknown as Parameters<typeof setNodes>[0]);
          setEdges(demoEdges);
        }
        setTimeout(() => {
          if (!useWorkflowStore.getState().labOpen) fitView({ padding: 0.2 });
        }, 500);
      })().catch(() => setStartupFailed(true));
    },
    // poll подхватил изменения board'а → layout пере-применён → вписать viewport
    () => {
      if (['mindmap', 'diagram'].includes(useWorkflowStore.getState().viewMode)) {
        setTimeout(() => {
          if (!useWorkflowStore.getState().labOpen) fitView({ padding: 0.15, duration: 350 });
        }, 50);
      }
    },
  );

  // Смена layout перемещает ноды в новые canvas-координаты — viewport обязан
  // следовать за ними, иначе вид «пустой» (исходный kanban-баг).
  useEffect(() => {
    if (viewMode !== 'mindmap' && viewMode !== 'diagram') return; // canvas-вью; остальное DOM
    const t = setTimeout(() => {
      if (!useWorkflowStore.getState().labOpen) fitView({ padding: 0.15, duration: 350 });
    }, 50);
    return () => clearTimeout(t);
  }, [viewMode, diagramLayout, fitView]);

  // Learn mode: keep the growing picture framed as each step is revealed.
  useEffect(() => {
    if (!learnMode) return;
    const t = setTimeout(() => fitView({ padding: 0.2, duration: 350 }), 60);
    return () => clearTimeout(t);
  }, [learnMode, learnStep, fitView]);

  const isCanvasView = viewMode === 'mindmap' || viewMode === 'diagram';
  // Learn mode is read-only: the editor's authoring keys (Tab/Enter/F2/Delete/paste)
  // must be gated off so a stray keypress can't mutate the graph or undo history.
  const board = useWorkflowStore(s=>s.activeBoardId)
  const semantic = useSemanticCanvas(boardsReady && viewMode==='mindmap' && !learnMode &&
    !presentationMode && !labOpen,board,agent.filter)
  useGraphKeyboard(boardsReady && isCanvasView && !learnMode && !labOpen && !semantic.modal);
  // Gated inbox poll: ingests onto the Design Review board only; returns the
  // live count of artifacts awaiting a decision for the review-tab badge.
  const pendingCount = useArtifactInbox();
  const displayEdges = !isCanvasView
    ? []
    : viewMode === 'diagram'
      ? edges.map((e) => ({
          ...e,
          type: 'smoothstep' as const,
          animated: false,
          markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
        }))
      : edges;

  const collapsedIds = useWorkflowStore((s) => s.collapsedIds);
  const foldVisibleNodes = selectVisibleNodes({ nodes, edges, collapsedIds });
  const foldVisibleEdges = selectVisibleEdges({ nodes, edges: displayEdges, collapsedIds });
  const visibleNodes = applyMarkVisibility(foldVisibleNodes, markThreshold, markShowRefuted);
  const visibleDisplayEdges = applyMarkVisibility(foldVisibleEdges, markThreshold, markShowRefuted).map((e) => {
    if (e.data?.direction) {
      const arrow={type:MarkerType.ArrowClosed,width:15,height:15,color:'var(--accent)'}
      e={...e,type:'synapse',markerEnd:arrow,markerStart:e.data.direction==='both'?arrow:undefined}
    }
    const mark = e.data?.mark;
    return isKnownMark(mark) ? { ...e, style: { ...e.style, stroke: markColorVar(mark) } } : e;
  });
  const hasAnyMark = nodes.some((n) => isKnownMark(n.data?.mark)) || edges.some((e) => isKnownMark(e.data?.mark));

  // Learn order must ignore lane backgrounds (they have in-degree 0 → would rank as roots and
  // pollute the step sequence). This also matches exportLearnHtml, which passes lane-filtered
  // nodes — keeping the live reveal order and the exported frames/narration in sync.
  const learn = learnMode ? selectLearnOrder({ nodes: nodes.filter((n) => n.type !== 'lane'), edges }) : null;
  const learnVisible = learn ? selectVisibleUpToStep(learn.order, learnStep) : null;
  const currentLearnId = learn ? learn.order[Math.min(learnStep, learn.total) - 1] : null;

  const matches = semantic.matching
  const renderNodes = learnVisible
    ? visibleNodes.map((nd) =>
        learnVisible.has(nd.id)
          ? { ...nd, data: { ...nd.data, __current: nd.id === currentLearnId } }
          : { ...nd, hidden: true },
      )
    : matches ? visibleNodes.map(n=>matches.has(n.id)?n:{...n,hidden:true}) : visibleNodes;
  const renderEdges = learnVisible
    ? visibleDisplayEdges.map((e) =>
        learnVisible.has(e.source) && learnVisible.has(e.target) ? e : { ...e, hidden: true },
      )
    : matches ? visibleDisplayEdges.map(e=>matches.has(e.source) && matches.has(e.target)?e:{...e,hidden:true}) : visibleDisplayEdges;

  // Drag-from-library: drop a shape swatch onto the MindMap canvas → standalone node at the cursor.
  const onCanvasDragOver = (e: React.DragEvent) => {
    if (viewMode !== 'mindmap' || learnMode || presentationMode) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };
  const onCanvasDrop = (e: React.DragEvent) => {
    if (viewMode !== 'mindmap' || learnMode || presentationMode) return;
    e.preventDefault();
    const kind = e.dataTransfer.getData(SHAPE_DND_MIME);
    if (!SHAPE_KINDS.includes(kind as ShapeKind)) return; // ignore foreign drags
    const position = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    addShapeNode(kind as ShapeKind, position);
  };

  const [compact, setCompact] = useState(false);
  useEffect(() => {
    if (import.meta.env.MODE !== 'demo') return;
    const media = window.matchMedia('(max-width: 900px)');
    const update = () => setCompact(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  const chrome = !presentationMode && !learnMode;
  const tools = chrome && (manual || compact);
  const addShapeAtCenter = (kind: ShapeKind) => {
    const center = screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
    addShapeNode(kind, center);
  };

  return (
    <>
    {/* Keep React Flow mounted and measured so its camera survives Lab View. */}
    {!labOpen && !boardsReady && <div className="absolute inset-0 z-50 grid place-items-center bg-canvas text-primary">
      {startupFailed || agent.offline ? <div role="alert">Could not open local boards. <button onClick={()=>window.location.reload()}>Retry</button></div> : 'Opening boards…'}
    </div>}
    <div className={compact ? "compact-board" : chrome ? "workspace" : undefined} inert={labOpen || !boardsReady} style={{ width: '100vw', height: '100vh', backgroundColor: 'var(--bg-canvas)', position: 'relative', visibility: labOpen ? 'hidden' : undefined }}>
      {!compact && chrome && <>
        <header className="map-head">
          <strong><Layers size={24}/> SOVRN</strong>
          {shared ? <span className="agent-label">{agent.offline ? 'Disconnected' : 'Local CLI'}</span> : <TabBar pendingCount={pendingCount} />}
          <select aria-label="View" value={viewMode} onChange={e => setViewMode(e.target.value as ViewMode)}>
            {VIEW_BUTTONS.map(({ mode }) => <option key={mode} value={mode}>{mode}</option>)}
          </select>
          <ThemeSwitcher />
          <button title="Manual controls" aria-pressed={manual} onClick={() => { setManual(!manual); setPrompt(false); setPanel(null); }}>
            <SlidersHorizontal size={16}/> Manual
          </button>
          <button title="Lab View" disabled={exporting} onClick={() => setLabOpen(true)}><Boxes size={16}/> Lab View</button>
        </header>
        <footer className="map-foot">
          {!agent.editing && !shared && <EditModeBanner saveState={saveState} dismissSelection />}
          {agent.editing ? shared ? <>
            <span role={agent.error ? 'alert' : 'status'}>{agent.error || 'Editing · live updates paused'}</span>
            <button onClick={saveToFile}>Save copy</button>
            <button disabled={agent.busy} onClick={agent.save}>Done</button>
          </> : <EditModeBanner saveState={saveState} dismissSelection /> : <>
            <AudioLines size={24}/>
            <span role="status">{shared ? agent.offline ? 'Connection lost · retrying' : agent.events[0] : 'Local workspace · CLI disconnected'}</span>
            {shared && <button aria-expanded={panel === 'history'} onClick={() => setPanel(panel === 'history' ? null : 'history')}><History size={16}/> Activity</button>}
            <button aria-expanded={panel === 'examples'} onClick={() => setPanel(panel === 'examples' ? null : 'examples')}><MessageCircle size={16}/> Voice examples</button>
          </>}
        </footer>
        {panel && !agent.editing && <aside className="map-pop">
          <button style={{float:'right'}} aria-label="Close" onClick={() => setPanel(null)}>×</button>
          {panel === 'history' ? <><b>Session activity</b>{agent.events.map((v,i) => <p key={i}>{v}</p>)}</> :
            <><b>Speak to your agent</b>
              <p>Dictate to your agent with Echo. This page does not listen.</p>
              {!shared && <p>Ask your agent to open a local .canvas file with SOVRN_AGENT_BOARD and the dev server.</p>}
              <p>“Show the timeline.”</p><p>“Focus on the launch plan.”</p><p>“Mark the launch plan as done.”</p></>}
        </aside>}
      </>}
      {tools && prompt && import.meta.env.MODE !== 'demo' && <AiPromptBar notify={notify} />}
      {semantic.controls}
      <TopicEditing.Provider value={semantic.edit}>
      <ReactFlow
        onDoubleClickCapture={semantic.doubleClick}
        onEdgeDoubleClick={semantic.editLink}
        zoomOnDoubleClick={!semantic.edit}
        nodes={renderNodes}
        edgeTypes={edgeTypes}
        edges={renderEdges}
        onNodesChange={learnMode || labOpen ? NOOP : onNodesChange}
        onEdgesChange={learnMode || labOpen ? NOOP : onEdgesChange}
        onConnect={learnMode || labOpen ? NOOP : c => { useWorkflowStore.getState().enterEditMode(); onConnect(c); }}
        onNodeClick={(_, node) => useWorkflowStore.getState().setSelectedNode(node.id)}
        deleteKeyCode={labOpen || shared || semantic.modal || !!matches ? null : 'Backspace'}
        panActivationKeyCode={labOpen ? null : 'Space'}
        onDragOver={onCanvasDragOver}
        onDrop={onCanvasDrop}
        nodeTypes={nodeTypes as any}
        nodesDraggable={viewMode !== 'diagram' && !learnMode}
        elementsSelectable={!learnMode}
        fitView
        minZoom={0.05}
        colorMode={resolved}
      >
        <Background color={resolved === 'dark' ? '#1e293b' : '#cbd5e1'} variant={'dots' as any} gap={20} size={2} />
        {!presentationMode && <Controls className="bg-surface/80 border-edge fill-[var(--text-primary)]" />}
      </ReactFlow>
      </TopicEditing.Provider>

      {/* DOM-вью поверх canvas (полностью перекрывают его); canvas — только mindmap */}
      {viewMode === 'kanban' && <KanbanBoard />}
      {viewMode === 'matrix' && <MatrixView />}
      {viewMode === 'timeline' && <TimelineView />}
      {viewMode === 'outline' && <OutlineView notify={notify} />}

      {compact && chrome && <>
        <div className="board-brand absolute z-20"><div><button onClick={() => setLabOpen(true)}>Lab View</button></div></div>
        <TabBar pendingCount={pendingCount} />
      </>}
      {tools && (
        <div className="board-tools absolute bottom-6 right-6 z-20 bg-surface/90 p-2.5 border border-edge rounded-2xl shadow-2xl flex space-x-3 items-center">
          {compact && <ThemeSwitcher />}
          {import.meta.env.MODE !== 'demo' && <button title="Generate diagram" aria-pressed={prompt} onClick={() => setPrompt(!prompt)}>Generate</button>}
          <ReadingToggle />
          <TokenUpload notify={notify} />
          <div className="board-views flex space-x-1.5 px-2 border-r border-edge">
            {compact && VIEW_BUTTONS.map(({ mode, Icon, active }) => (
              <button
                key={mode}
                onClick={() => setViewMode(mode)}
                title={mode}
                className={`p-2.5 rounded-xl ${viewMode === mode ? active : 'text-secondary hover:bg-hover'}`}
              >
                <Icon size={18} />
              </button>
            ))}
            <button
              onClick={enterLearnMode}
              disabled={!isCanvasView || nodes.length === 0}
              title="Learn mode (step-through)"
              className="p-2.5 rounded-xl text-secondary hover:bg-hover disabled:opacity-30"
            >
              <GraduationCap size={18} />
            </button>
          </div>
          <div className="flex space-x-1.5 px-2 border-r border-edge">
            {!shared && <><button onClick={loadFromFile} title="Load canvas" className="p-2.5 text-secondary hover:text-orange-400"><FolderOpen size={18} /></button>{/* nosemgrep */}
            <button onClick={loadWorkspace} title="Open legacy workspace as a new board" className="p-2.5 text-secondary hover:text-accent"><History size={18} /></button>
            <DrawioImportButton notify={notify} /></>}
            <button onClick={saveToFile} title="Save canvas" className="p-2.5 text-secondary hover:text-accent"><Save size={18} /></button>
            <button onClick={onExport} disabled={exporting} title="Export PNG" className="p-2.5 text-secondary hover:text-accent disabled:opacity-40"><ImageDown size={18} /></button>
            {isCanvasView && (
              <button onClick={onExportHtml} disabled={exportingHtml} title="Export HTML" className="p-2.5 text-secondary hover:text-accent disabled:opacity-40"><Code2 size={18} /></button>
            )}
            {isCanvasView && (
              <button onClick={onExportDrawio} disabled={exportingDrawio} title="Export .drawio" className="p-2.5 text-secondary hover:text-accent disabled:opacity-40"><FileDown size={18} /></button>
            )}
            {isCanvasView && (
              <button onClick={onExportLearn} disabled={exportingLearn} title="Export Learn HTML" className="p-2.5 text-secondary hover:text-accent disabled:opacity-40"><Presentation size={18} /></button>
            )}
          </div>
          <button onClick={recalculate} className="flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-hover text-secondary hover:bg-primary hover:text-canvas transition-all shadow-inner">{/* nosemgrep */}
            <RefreshCcw size={16} />
            <span className="text-[11px] font-black tracking-widest uppercase text-xs">Recalculate</span>
          </button>
        </div>
      )}

      {viewMode === 'diagram' && tools && (
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-20 bg-surface/90 backdrop-blur-md p-2 border border-edge rounded-2xl shadow-2xl flex space-x-1.5">
          <button
            onClick={() => setDiagramLayout('tree')}
            title="Tree layout"
            className={/* nosemgrep */ `p-2.5 rounded-xl ${diagramLayout === 'tree' ? 'bg-accent text-white' : 'text-secondary hover:bg-hover'}`}
          >
            <ListTree size={18} />
          </button>
          <button
            onClick={() => setDiagramLayout('lanes')}
            title="Dependency lanes"
            className={/* nosemgrep */ `p-2.5 rounded-xl ${diagramLayout === 'lanes' ? 'bg-accent text-white' : 'text-secondary hover:bg-hover'}`}
          >
            <Rows3 size={18} />
          </button>
          <button
            onClick={() => setPresentationMode(true)}
            title="Presentation mode"
            className="p-2.5 rounded-xl text-secondary hover:bg-hover"
          >
            <Eye size={18} />
          </button>
        </div>
      )}
      {presentationMode && (
        <button
          onClick={() => setPresentationMode(false)}
          title="Exit presentation"
          className="absolute bottom-6 right-6 z-20 p-3 rounded-xl bg-surface/90 border border-edge text-secondary hover:text-primary shadow-2xl"
        >
          <EyeOff size={18} />
        </button>
      )}

      {viewMode === 'mindmap' && tools && <ShapeLibrary key={compact ? 'compact' : 'wide'} compact={compact} onPick={addShapeAtCenter} />}
      {isCanvasView && hasAnyMark && !presentationMode && !learnMode && (
        <EvidenceMarkPanel
          nodes={nodes}
          edges={edges}
          threshold={markThreshold}
          showRefuted={markShowRefuted}
          onThresholdChange={setMarkThreshold}
          onShowRefutedChange={setMarkShowRefuted}
        />
      )}
      {compact ? (
        <div className="board-sheet">
          <EditModeBanner saveState={saveState} dismissSelection />
          {selectedNodeId && !learnMode && <NodeSidebar />}
        </div>
      ) : selectedNodeId && (manual || agent.editing) && chrome && <NodeSidebar />}
      {learnMode && <LearnControls />}
      {notice && (
        <div className="absolute bottom-24 right-6 z-30 bg-surface border border-edge text-primary text-xs px-4 py-2.5 rounded-xl shadow-2xl">
          {notice}
        </div>
      )}
    </div>
    {labOpen && (
      <div className="fixed inset-0 z-50">
        <Suspense fallback={<button onClick={() => setLabOpen(false)}>← Back to board</button>}>
          <LabView onClose={() => {
            const url = new URL(window.location.href);
            if (url.searchParams.get('view') === 'lab') {
              url.searchParams.delete('view');
              window.history.replaceState(window.history.state, '', url);
            }
            setLabOpen(false);
          }} />
        </Suspense>
      </div>
    )}
    </>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <Flow />
    </ReactFlowProvider>
  );
}
