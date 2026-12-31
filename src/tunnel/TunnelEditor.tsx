
import {
  useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react'
import {
  Background, BackgroundVariant, Controls, MarkerType, ReactFlow, ReactFlowProvider,
  applyEdgeChanges, applyNodeChanges, useNodesInitialized, useReactFlow,
  type Connection, type Edge, type EdgeChange, type NodeChange,
} from '@xyflow/react'
import { useStore } from 'zustand'
import type { TunnelStore } from './store'
import {
  NODE_H, NODE_W, addBlock, connect, effectiveLayout, fallbackPosition, findingsByTarget, freeSpot, inView,
  removeBlocks, removeRelations, type Area,
} from './model'
import type { Finding, Layout } from './types'
import { BlockNode, type BlockFlowNode, type BlockNodeFinding } from './BlockNode'
import {
  COLOR_ERROR, COLOR_WARNING, TYPE_LABELS, buttonLabel, typeLabel,
} from './palette'
import { TypeIcon } from './icons'
import { SidePanel } from './PropertiesPanel'
import { reconcileRelationSelection, resolveFlowSelection, shortcutKey } from './selection'
import type { AgentStore } from './agent'
import type { Urls } from './api'
import { AgentContext, AgentStopButton } from './AgentPanel'
import { UrlsContext, startNewDraft } from './HistoryPanel'
import {
  LIBRARY_FIT, LIBRARY_MIN_ZOOM, initialLibraryViewport, type ViewNode,
} from './libraryView'

export const AGENT_LOCK_TEXT = 'агент работает — холст только чтение'

const NODE_TYPES = { block: BlockNode }
const NEW_BLOCK_HALF: [number, number] = [NODE_W / 2, NODE_H / 2]
// Первая подгонка: один-три блока не должны раздуваться на весь холст.
const FIT_VIEW_OPTIONS = { maxZoom: 1, padding: 0.2 }
const MIN_ZOOM = 0.1
const LIBRARY_VIEW_TIMEOUT_MS = 2000
const EDGE_COLOR = 'var(--te-edge)'
const posOf = (p: [number, number]) => ({ x: p[0], y: p[1] })

type FlowEdge = Edge

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el || typeof el.tagName !== 'string') return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true
}

/**
 * Поле панели свойств пишет в store на blur, а blur синхронный: снять фокус с активного поля значит внести
 * вписанный текст в документ. Зовётся перед save, Ctrl+S, beforeunload и pagehide.
 */
function flushActiveField(): void {
  const el = document.activeElement as HTMLElement | null
  if (el && el !== document.body && isTypingTarget(el) && typeof el.blur === 'function') el.blur()
}

function selectedIds(items: Array<{ id: string; selected?: boolean }>): string[] {
  return items.filter(i => i.selected).map(i => i.id)
}

function pickFinding(errors: Finding[] | undefined, warnings: Finding[] | undefined): BlockNodeFinding | undefined {
  if (errors && errors.length) return { severity: 'error', reason: errors[0].detail }
  if (warnings && warnings.length) return { severity: 'warning', reason: warnings[0].detail }
  return undefined
}

function EditorInner({ store, rightPanel }: { store: TunnelStore; rightPanel?: ReactNode }) {
  const doc = useStore(store, s => s.doc)
  const layout = useStore(store, s => s.layout)
  const findings = useStore(store, s => s.findings)
  const readonly = useStore(store, s => s.readonly)
  const newVersion = useStore(store, s => s.newVersion)
  const approval = useStore(store, s => s.approval)
  const reason = useStore(store, s => s.reason)
  const sha = useStore(store, s => s.sha)
  const snapshot = useStore(store, s => s.snapshot)
  const dirty = useStore(store, s => s.dirtyDoc || s.dirtyLayout || s.pending.length > 0)
  const saving = useStore(store, s => s.saving)
  const banner = useStore(store, s => s.banner)
  const vocabTypes = useStore(store, s => s.vocabulary.block_types)
  const selected = useStore(store, s => s.selected)
  const agentLock = useStore(store, s => s.agentLock)
  const highlight = useStore(store, s => s.highlight)
  const noDraft = useStore(store, s => s.noDraft)
  const library = useStore(store, s => s.library)
  const version = useStore(store, s => s.version)
  const urls = useContext(UrlsContext)
  const agent = useContext(AgentContext)
  const [creating, setCreating] = useState(false)

  // Закрыто правилом черновика (утверждён без «Новой версии») или агентом на время прогона.
  const closed = readonly && !newVersion
  const locked = closed || agentLock || library
  const lit = useMemo(() => new Set(highlight), [highlight])
  const canvasRef = useRef<HTMLDivElement>(null)
  const { screenToFlowPosition, setCenter, getZoom, fitView, setViewport } = useReactFlow()

  const errBy = useMemo(() => findingsByTarget(findings.errors), [findings])
  const warnBy = useMemo(() => findingsByTarget(findings.warnings), [findings])

  const derivedNodes = useMemo<BlockFlowNode[]>(
    () => Object.values(doc.blocks).map((b, i) => {
      const at = layout[b.id]
      return {
        id: b.id,
        type: 'block' as const,
        position: at ? { x: at[0], y: at[1] } : posOf(fallbackPosition(i)),
        data: {
          block: b,
          isEntry: doc.entry === b.id || b.entry === true,
          finding: pickFinding(errBy.blocks[b.id], warnBy.blocks[b.id]),
          ...(lit.has(b.id) ? { agent: true } : {}),
        },
        draggable: !locked,
        connectable: !locked,
      }
    }),
    [doc, layout, errBy, warnBy, locked, lit],
  )

  const derivedEdges = useMemo<FlowEdge[]>(() => {
    const out: FlowEdge[] = []
    doc.relations.forEach((r, i) => {
      if (!r.to_block || !doc.blocks[r.from_block] || !doc.blocks[r.to_block]) return
      const btn = r.from_button
        ? (doc.blocks[r.from_block].buttons ?? []).find(b => b.id === r.from_button)
        : undefined
      const label = r.from_button
        ? `button:${btn ? buttonLabel(btn) : r.from_button}`
        : r.condition
      const f = pickFinding(errBy.relations[i], warnBy.relations[i])
      const color = f ? (f.severity === 'error' ? COLOR_ERROR : COLOR_WARNING) : EDGE_COLOR
      out.push({
        id: `r${i}`,
        source: r.from_block,
        target: r.to_block,
        sourceHandle: r.from_button ? `btn:${r.from_button}` : 'out',
        targetHandle: 'in',
        label,
        labelStyle: { fill: 'var(--te-text-2)', fontSize: 12 },
        labelBgStyle: { fill: 'var(--te-canvas)' },
        markerEnd: { type: MarkerType.ArrowClosed, color },
        style: { stroke: color, ...(f ? { strokeDasharray: '6 4' } : {}) },
        deletable: !locked,
        focusable: true,
      })
    })
    return out
  }, [doc, errBy, warnBy, locked])

  const [nodes, setNodes] = useState<BlockFlowNode[]>(derivedNodes)
  const [edges, setEdges] = useState<FlowEdge[]>(derivedEdges)

  // Единый источник выбора — store.selected: flags `selected` узлов и рёбер выводятся из него при каждой
  // его смене (выбор самого flow сохраняется, пока не противоречит store). Индекс связи — не идентичность,
  // поэтому при смене doc.relations выбор рёбер flow не переносится по id `r<index>`.
  const nodesRef = useRef(nodes)
  nodesRef.current = nodes
  const edgesRef = useRef(edges)
  edgesRef.current = edges
  const relationsRef = useRef(doc.relations)

  useEffect(() => {
    const sel = resolveFlowSelection(selected, selectedIds(nodesRef.current), selectedIds(edgesRef.current))
    setNodes(prev => {
      const byId = new Map(prev.map(n => [n.id, n]))
      return derivedNodes.map(n => {
        const p = byId.get(n.id)
        return {
          ...n,
          selected: sel.nodes.has(n.id),
          ...(p ? { measured: p.measured } : {}),
          ...(p?.dragging ? { position: p.position, dragging: true } : {}),
        }
      })
    })
  }, [derivedNodes, selected])

  useEffect(() => {
    const relationsChanged = relationsRef.current !== doc.relations
    relationsRef.current = doc.relations
    const sel = resolveFlowSelection(
      selected, selectedIds(nodesRef.current), relationsChanged ? [] : selectedIds(edgesRef.current),
    )
    setEdges(derivedEdges.map(e => ({ ...e, selected: sel.edges.has(e.id) })))
  }, [derivedEdges, doc.relations, selected])

  // Связь выбрана по индексу: при смене doc.relations (удаление, undo/redo, removeBlocks) выбор идёт за
  // содержимым связи или снимается — чужая связь с тем же индексом его не наследует.
  useEffect(() => store.subscribe((s, p) => {
    if (s.doc.relations === p.doc.relations || s.selected !== p.selected) return
    const next = reconcileRelationSelection(p.doc.relations, s.doc.relations, s.selected)
    if (next !== s.selected) s.select(next)
  }), [store])

  // Выбранного блока/связи больше нет (отмена, удаление) — выбор сбрасывается.
  useEffect(() => {
    if (!selected) return
    const gone = selected.kind === 'block'
      ? !(selected.id in doc.blocks)
      : !doc.relations[Number(selected.id)]
    if (gone) store.getState().select(null)
  }, [doc, selected, store])

  // Просьба вписать холст (конец прогона агента, откат, «Вернуть»): вписываем, когда узлы нового графа уже
  // в состоянии холста (их ставит эффект выше, следующим рендером), теми же параметрами, что начальная подгонка.
  const fitRequest = useStore(store, s => s.fitRequest)
  const fitSeen = useRef(fitRequest)
  const fitPending = useRef(false)
  useEffect(() => {
    if (fitRequest === fitSeen.current) return
    fitSeen.current = fitRequest
    fitPending.current = true
    // Узлы могли не измениться (граф тот же) — новая ссылка гарантирует, что эффект ниже сработает.
    setNodes(ns => [...ns])
  }, [fitRequest])
  useEffect(() => {
    if (!fitPending.current) return
    fitPending.current = false
    void fitView(FIT_VIEW_OPTIONS)
  }, [nodes, fitView])

  // «Библиотека»: начальный вид ставим сами, когда граф загружен и ВСЕ узлы измерены (встроенный fitView React Flow
  // срабатывает на первой же партии измерений и вписывает недомеренный граф). Полная подгонка — если она
  // читаема (масштаб ≥ 0.5), иначе старт в самом людном окне (вход выигрывает ничью). Один раз за жизнь холста.
  const nodesInitialized = useNodesInitialized()
  const libraryViewDone = useRef(false)
  const [libraryViewReady, setLibraryViewReady] = useState(false)
  const hasBlocks = derivedNodes.length > 0
  // load() выставляет readonly у любого шаблона, в том числе пустого. До этого ещё ждём ответ.
  const libraryLoading = library && !libraryViewReady && banner?.kind !== 'error' && (!readonly || hasBlocks)
  useEffect(() => {
    if (!libraryLoading || !hasBlocks) return
    // Отсчёт от появления графа. Повторные измерения не продлевают ожидание.
    const timer = window.setTimeout(() => {
      libraryViewDone.current = true
      setLibraryViewReady(true)
    }, LIBRARY_VIEW_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [libraryLoading, hasBlocks])

  useEffect(() => {
    if (!libraryLoading || libraryViewDone.current || !nodesInitialized || !nodes.length) return
    const el = canvasRef.current
    if (!el) return
    const applyView = async () => {
      if (libraryViewDone.current || !el.clientWidth || !el.clientHeight) return
      libraryViewDone.current = true
      try {
        const view: ViewNode[] = nodes.map(n => ({
          id: n.id, x: n.position.x, y: n.position.y,
          width: n.measured?.width, height: n.measured?.height, isEntry: n.data.isEntry,
        }))
        const v = initialLibraryViewport(view, { width: el.clientWidth, height: el.clientHeight })
        if ('mode' in v) await fitView(LIBRARY_FIT)
        else await setViewport(v)
      } catch (error) {
        console.warn('Не удалось установить начальный вид библиотеки', error)
      } finally {
        setLibraryViewReady(true)
      }
    }
    if (el.clientWidth && el.clientHeight) {
      void applyView()
      return
    }
    const observer = new ResizeObserver(() => { void applyView() })
    observer.observe(el)
    return () => observer.disconnect()
  }, [libraryLoading, nodesInitialized, nodes, fitView, setViewport])

  const onNodesChange = useCallback((changes: NodeChange<BlockFlowNode>[]) => {
    // Удаление идёт через onDelete → store; узел, который store не убрал, остаётся.
    const kept = changes.filter(c => c.type !== 'remove')
    if (kept.length) setNodes(ns => applyNodeChanges(kept, ns))
  }, [])

  const onEdgesChange = useCallback((changes: EdgeChange<FlowEdge>[]) => {
    const kept = changes.filter(c => c.type !== 'remove')
    if (kept.length) setEdges(es => applyEdgeChanges(kept, es))
  }, [])

  const onConnect = useCallback((c: Connection) => {
    if (!c.source || !c.target) return
    const fromButton = c.sourceHandle?.startsWith('btn:') ? c.sourceHandle.slice(4) : undefined
    store.getState().apply((d, l) => ({ doc: connect(d, c.source, c.target, fromButton), layout: l }))
  }, [store])

  const onDelete = useCallback(({ nodes: dn, edges: de }: { nodes: BlockFlowNode[]; edges: FlowEdge[] }) => {
    const relIdx = de.map(e => Number(e.id.slice(1))).filter(n => Number.isInteger(n))
    const ids = dn.map(n => n.id)
    store.getState().apply((d, l) => {
      // Сначала связи по исходным индексам, потом блоки (removeBlocks сдвигает индексы).
      const d1 = relIdx.length ? removeRelations(d, relIdx) : d
      return ids.length ? removeBlocks(d1, ids, l) : { doc: d1, layout: l }
    })
  }, [store])

  const onNodeDragStop = useCallback((_: unknown, node: BlockFlowNode, dragged: BlockFlowNode[]) => {
    const list = dragged && dragged.length ? dragged : [node]
    const cur = store.getState().layout
    const moved = list.filter(n => {
      const c = cur[n.id]
      return !c || Math.abs(n.position.x - c[0]) >= 0.5 || Math.abs(n.position.y - c[1]) >= 0.5
    })
    if (moved.length === 1) {
      store.getState().move(moved[0].id, Math.round(moved[0].position.x), Math.round(moved[0].position.y))
    } else if (moved.length > 1) {
      // Групповой перенос — один шаг истории.
      store.setState(s => {
        const next: Layout = { ...s.layout }
        for (const n of moved) next[n.id] = [Math.round(n.position.x), Math.round(n.position.y)]
        return { layout: next }
      })
    }
  }, [store])

  const onSelectionChange = useCallback(({ nodes: sn, edges: se }: { nodes: BlockFlowNode[]; edges: FlowEdge[] }) => {
    const s = store.getState()
    let next: typeof s.selected = null
    if (sn.length === 1 && se.length === 0) next = { kind: 'block', id: sn[0].id }
    else if (se.length === 1 && sn.length === 0) next = { kind: 'relation', id: se[0].id.slice(1) }
    if (s.selected?.kind === next?.kind && s.selected?.id === next?.id) return
    s.select(next)
  }, [store])

  const addFromPalette = useCallback((type: string) => {
    const box = canvasRef.current?.getBoundingClientRect()
    const p = screenToFlowPosition({
      x: (box?.left ?? 0) + (box?.width ?? 0) / 2,
      y: (box?.top ?? 0) + (box?.height ?? 0) / 2,
    })
    const at: [number, number] = [Math.round(p.x - NEW_BLOCK_HALF[0]), Math.round(p.y - NEW_BLOCK_HALF[1])]
    // Видимая область = весь холст (палитра и рейка вне него); пустая/нулевая — вид неизвестен, ищем без неё.
    let view: Area | undefined
    if (box && box.width > 0 && box.height > 0) {
      const tl = screenToFlowPosition({ x: box.left, y: box.top })
      const br = screenToFlowPosition({ x: box.right, y: box.bottom })
      const v = { x: Math.round(tl.x), y: Math.round(tl.y), w: Math.round(br.x - tl.x), h: Math.round(br.y - tl.y) }
      if (v.w >= NODE_W && v.h >= NODE_H) view = v
    }
    const sizes: Record<string, { w: number; h: number }> = {}
    for (const n of nodesRef.current) {
      if (n.measured?.width && n.measured?.height) sizes[n.id] = { w: n.measured.width, h: n.measured.height }
    }
    let newId = ''
    const ok = store.getState().apply((d, l) => {
      // Занятое место — по тому, что холст рисует: блоки без записи в layout стоят на запасных позициях.
      const r = addBlock(d, type, freeSpot(effectiveLayout(d, l), at, sizes, view), l)
      newId = r.id
      return { doc: r.doc, layout: r.layout }
    })
    if (!ok || !newId) return
    store.getState().select({ kind: 'block', id: newId })
    // Места в видимой области не нашлось — вид переезжает к новому блоку (сам блок уже в layout, шаг undo один).
    const placed = store.getState().layout[newId]
    if (view && placed && !inView(placed, view)) {
      void setCenter(placed[0] + NODE_W / 2, placed[1] + NODE_H / 2, { zoom: getZoom(), duration: 200 })
    }
  }, [screenToFlowPosition, setCenter, getZoom, store])

  // Клавиатура: undo/redo/save. В полях ввода не действует. Библиотека — только чтение: слушателя нет.
  useEffect(() => {
    if (library) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const k = shortcutKey(e)
      // Ctrl+S — в любом месте, и в поле ввода тоже: иначе браузер открывает «Сохранить страницу как».
      if (k === 's') { e.preventDefault(); flushActiveField(); void store.getState().save(); return }
      // Ctrl+Z/Y в поле ввода — родная отмена самого поля, не отмена документа.
      if (isTypingTarget(e.target)) return
      // Undo/redo ставят doc в обход apply: пока агент пишет, отмена не трогает холст.
      if (store.getState().agentLock) return
      const t = store.temporal.getState()
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); t.undo() }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); t.redo() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [store, library])

  // Уход со страницы: несохранённое пишем с keepalive; предупреждение — пока запись не завершилась.
  useEffect(() => {
    if (library) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      flushActiveField()
      const s = store.getState()
      if (s.saving || s.dirtyDoc || s.dirtyLayout) { e.preventDefault(); e.returnValue = '' }
    }
    const onPageHide = () => {
      flushActiveField()
      const s = store.getState()
      if (s.dirtyDoc || s.dirtyLayout) void s.save({ keepalive: true })
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.removeEventListener('pagehide', onPageHide)
    }
  }, [store, library])

  const paletteTypes = vocabTypes.length ? vocabTypes : Object.keys(TYPE_LABELS)
  // Туннель без черновика (только опубликованные версии): «Новая версия» заводит черновик на сервере.
  const canNewDraft = !library && noDraft && !agentLock && urls != null && version != null
  const canNewVersion = !library && !canNewDraft && closed && !agentLock && (approval === 'approved' || approval === 'waiting')
  // Пустая рейка (заблокировано, показывать нечего) не рисуется — без пустой полосы с рамкой.
  const hasBar = library ? Boolean(reason) || Boolean(banner) : Boolean(sha) || snapshot != null || Boolean(banner) || (closed && Boolean(reason)) || canNewVersion || canNewDraft
    || agentLock || !locked

  return (
    <div className={library ? 'tunnel-editor tunnel-editor--library' : 'tunnel-editor'}>
      {/* Палитра — своя колонка сетки слева от холста, а не слой поверх него: вписывание вида, поиск места под новый
          блок и setCenter видят только свободную область холста. `nokey` — Delete/Backspace с фокусом на кнопке холст не видит. */}
      {!library && <aside className="tunnel-editor__palette tunnel-palette nokey" aria-label="Блоки">
        {paletteTypes.map(t => (
          <button
            key={t} type="button" className="tunnel-btn tunnel-btn--secondary"
            disabled={locked} title={`Добавить блок: ${typeLabel(t)}`} aria-label={`Добавить блок: ${typeLabel(t)}`}
            onClick={() => addFromPalette(t)}
          >
            <TypeIcon type={t} size={18} />
          </button>
        ))}
      </aside>}
      <div className="tunnel-editor__main">
        {/* Рейка сохранения — полоса над холстом (не слой в нём): угол холста не закрыт. */}
        {hasBar && <div className="tunnel-bar nokey">
          {!library && sha && <span className="tunnel-bar__status">{sha.slice(0, 8)}</span>}
          {!library && snapshot != null && <span className="tunnel-bar__status">{`черновик №${snapshot}`}</span>}
          {banner && (
            <span className={`tunnel-bar__banner tunnel-bar__banner--${banner.kind}`} role="status">{banner.text}</span>
          )}
          {agentLock
            ? <span className="tunnel-bar__reason">{AGENT_LOCK_TEXT}</span>
            : closed && reason && <span className="tunnel-bar__reason">{reason}</span>}
          {/* «Стоп» рядом с замком: виден и тогда, когда справа свойства выбранного блока, а не «Сборка». */}
          {agentLock && agent && <AgentStopButton agent={agent} />}
          {canNewDraft && (
            <button
              type="button" className="tunnel-btn tunnel-btn--secondary" disabled={creating}
              onClick={() => {
                setCreating(true)
                void startNewDraft(store, urls!).finally(() => setCreating(false))
              }}
            >
              <TypeIcon type="version" size={14} />
              Новая версия
            </button>
          )}
          {canNewVersion && (
            <button type="button" className="tunnel-btn tunnel-btn--secondary" onClick={() => store.getState().startNewVersion()}>
              <TypeIcon type="version" size={14} />
              Новая версия
            </button>
          )}
          {!locked && !library && (
            <button
              type="button" className="tunnel-btn tunnel-btn--primary"
              disabled={!dirty || saving}
              onClick={() => { flushActiveField(); void store.getState().save() }}
            >
              <TypeIcon type="save" size={14} />
              Сохранить
            </button>
          )}
        </div>}
        <div className="tunnel-editor__canvas" ref={canvasRef}>
          <ReactFlow<BlockFlowNode, FlowEdge>
            inert={libraryLoading}
            aria-hidden={libraryLoading || undefined}
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onDelete={onDelete}
            onNodeDragStop={onNodeDragStop}
            onSelectionChange={onSelectionChange}
            nodesDraggable={!locked}
            nodesConnectable={!locked}
            deleteKeyCode={locked ? null : ['Delete', 'Backspace']}
            fitView={!library}
            fitViewOptions={FIT_VIEW_OPTIONS}
            minZoom={library ? LIBRARY_MIN_ZOOM : MIN_ZOOM}
            proOptions={{ hideAttribution: true }}
            colorMode="dark"
          >
            <Background variant={BackgroundVariant.Dots} gap={20} />
            <Controls position="bottom-left" showInteractive={false} />
          </ReactFlow>
          {libraryLoading && <div className="tunnel-editor__loading" role="status">Подготовка холста…</div>}
        </div>
      </div>
      {/* `nokey` — штатный признак React Flow: клавиши с фокусом в панели (Delete/Backspace на кнопке) холст не видит.
          Наши Ctrl+Z/Y/S живут на document и от этого не зависят. */}
      <aside className="tunnel-editor__right nokey">{rightPanel ?? <SidePanel store={store} />}</aside>
    </div>
  )
}

export function TunnelEditor({ store, agent, urls, rightPanel }: {
  store: TunnelStore; agent?: AgentStore | null; urls?: Urls | null; rightPanel?: ReactNode
}) {
  // Перезагрузка страницы посреди прогона: resume поднимает замок и опрос; размонтирование снимает таймеры.
  useEffect(() => {
    if (!agent) return
    void agent.getState().resume()
    return () => agent.getState().dispose()
  }, [agent])
  return (
    <AgentContext.Provider value={agent ?? null}>
      <UrlsContext.Provider value={urls ?? null}>
        <ReactFlowProvider>
          <EditorInner store={store} rightPanel={rightPanel} />
        </ReactFlowProvider>
      </UrlsContext.Provider>
    </AgentContext.Provider>
  )
}
