import { resetFacet, sliceFacts, type Facet } from '../depth/semantics'
import { KnowledgePanel, KnowledgeOverlay, useKnowledge } from '../depth/KnowledgePanel'
import { projectFacts } from '../depth/knowledge'
import { SourcePreview } from '../depth/SourcePreview'
import type { LabDepth, LabLens } from '../shared/labControl'
import { ProjectMark, RouteMark, MarksEnabled } from '../depth/ProjectMark'
import { connectLabControl, type LabCommand, type LabControlState } from '../shared/labControl'
import { NetworkLens } from '../depth/NetworkLens'
import { Carpet, PillarPanel, PillarTabs, NodeBasis, type Axis } from '../depth/Carpet'
import { decodePlan, placeCarpet, storePlan } from '../depth/spatial'
import { anchors, carpetFit, changeTilt } from '../depth/weave'
import { pillars } from '../depth/pillars'
import { Timeline } from '../depth/Timeline'
import { appendSample } from '../depth/history'
import type { LiveData } from '../depth/live'
import { useLive } from '../depth/live'
import { LivePanel, liveTotal } from '../depth/LivePanel'
import { LiveOverlay } from '../depth/LiveOverlay'
import { ProjectRoutes } from '../depth/ProjectRoutes'
import { evidencePath } from '../depth/evidence'
import { routeKey, routes, type Explore, type Route } from '../depth/routes'
import { EyeOff, Eye, Orbit, Pause } from 'lucide-react'
import { errorMessage, fileGraph, loadPython, type Lens } from '../depth/python'
import { Breadcrumbs, DepthPanel } from '../depth/Panel'
import { basename, category, dirname, expand, fetchTree, codeRoot, type Branch } from '../depth/tree'
import { Dynamics, EventDetails, useEvents } from '../depth/Dynamics'
import { projectSignal } from '../depth/events'
import { commitEvolution } from '../depth/evolution'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { demo } from '../depth/demo'
import {
  ArrowLeft,
  Box,
  ChevronLeft,
  Crosshair,
  Info,
  Minus,
  Plus,
  Search,
  X,
  Play,
  Rotate3d,
} from 'lucide-react'
import {
  arrange,
  clamp,
  fit,
  initial,
  iso,
  layers,
  pan,
  type Camera,
  type Item,
  type Snapshot,
  type Link,
} from './geometry'
import { scene } from './scene'
import './lab.css'

const localLab = import.meta.env.DEV && import.meta.env.LOCAL_LAB === '1'
const storageKey = localLab ? 'mindmapping.lab.slots.1' : 'mindmapping.lab.demo.slots.1'
const carpetKey = storageKey + '.carpet'
function useCarpetPlan(base: Item[]) {
  const [initial] = useState(() => {
    try {
      const raw = localStorage.getItem(carpetKey)
      return { raw, prior: decodePlan(raw), failed: false }
    } catch {
      return { raw: null, prior: undefined, failed: true }
    }
  })
  const raw = useRef(initial.raw)
  const [failed, setFailed] = useState(initial.failed)
  const [layout, setLayout] = useState(() => placeCarpet(base, initial.prior))
  useEffect(() => {
    if (initial.failed) return
    try {
      raw.current = storePlan(localStorage, carpetKey, raw.current, layout.plan)
    } catch { setFailed(true) }
    function changed(event: StorageEvent) {
      if ((event.key === carpetKey || event.key === null) && event.newValue !== raw.current)
        setFailed(true)
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [layout, initial])
  function compact() {
    if (failed) throw Error('Carpet storage unavailable or stale')
    const next = placeCarpet(base)
    next.plan.revision = layout.plan.revision + 1
    try {
      raw.current = storePlan(localStorage, carpetKey, raw.current, next.plan)
    } catch (error) {
      setFailed(true)
      throw error
    }
    setLayout(next)
  }
  return { ...layout, failed, compact }
}

function layout(snapshot: Snapshot) {
  let previous: Record<string, number> = {}
  {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || '{}')
      if (stored && typeof stored === 'object' && !Array.isArray(stored)) previous = stored
    } catch {
      /* ephemeral layout */
    }
  }
  return arrange(snapshot.nodes, previous)
}
const ReturnStudy = lazy(() => import('./ReturnStudy'))

export default function LabView({ onClose }: { onClose: () => void }) {
  const [study, setStudy] = useState(() => new URLSearchParams(location.search).get('study') === 'marks')
  if (study) return <Suspense fallback={null}>
    <ReturnStudy close={() => {
      const url = new URL(location.href)
      url.searchParams.delete('study')
      window.history.replaceState(window.history.state, '', url)
      setStudy(false)
    }} />
  </Suspense>
  return <MapView onClose={onClose} />
}

function MapView({ onClose }: { onClose: () => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot | undefined>(() => localLab ? undefined : demo())
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!localLab) return
    const controller = new AbortController()
    let active = true
    const timeout = window.setTimeout(() => controller.abort(), 60000)
    fetch('/api/lab-snapshot', {
      cache: 'no-store', headers: { 'X-Lab-View': '1' }, signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error('Snapshot unavailable')
      const data = await response.json()
      if (!Array.isArray(data?.nodes) || !Array.isArray(data.edges) || !Array.isArray(data.notes))
        throw new Error('Invalid snapshot')
      if (active) setSnapshot(data)
    }).catch(() => {
      if (active) setFailed(true)
    }).finally(() => window.clearTimeout(timeout))
    return () => {
      active = false
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [attempt])
  return (
    <section className="lab" aria-label="Lab View">
      {snapshot ? <Atlas snapshot={snapshot} onClose={onClose} /> : (
        <div className="lab-loading">
          {failed ? <>
            Local snapshot unavailable
            <button onClick={() => { setFailed(false); retry(n => n + 1) }}>Retry</button>
          </> : 'Loading local snapshot…'}
          <button onClick={onClose}>Back to board</button>
        </div>
      )}
    </section>
  )
}

type Frame = {
  axis: Axis | null
  exploration: Explore | null
  camera: Camera
  id: string
  layer: number
  branch: Branch | null
}

function Atlas({ snapshot, onClose }: { snapshot: Snapshot; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { items: base, slots } = useMemo(() => layout(snapshot), [snapshot])
  const { items: carpetItems, plan, failed: layoutFailed, compact } = useCarpetPlan(base)
  const [carpet, setCarpet] = useState(false)
  const [axis, setAxis] = useState<Axis | null>(null)
  const [anchorHover, setAnchorHover] = useState(false)
  const items = carpet ? carpetItems : base
  const [lens,setLens] = useState<LabLens>('off')
  const [scope,setScope] = useState<string>()
  const [evidence,pickFact] = useState<string|null>(null)
  const [level,setLevel] = useState<LabDepth>('context')
  const inspecting = lens !== 'off'
  const axisMarked = useMemo(() => {
    if (!axis) return
    const sections = pillars[axis.pillar].sections
    return new Set(
      (axis.section < 0 ? sections : sections.slice(axis.section, axis.section + 1)).flatMap((s) =>
        s.bindings.map((b) => b.id),
      ),
    )
  }, [axis])
  const [showMarks, setShowMarks] = useState(true)
  const [live, setLive] = useState(false)
  const activity = useLive(live, base)
  const [network, showNetwork] = useState(false)
  const [timeline, showTimeline] = useState(false)
  const [dynamics, setDynamics] = useState(true)
  const [agents, setAgents] = useState(true)
  const { data: events, failed: eventsFailed } = useEvents(localLab, dynamics || agents || timeline || lens === 'week', base)
  const graph = useMemo(() => {
    const points = !events || !dynamics ? items : items.map(n => {
      const commits = events.git[n.id]
      return commits?.length ? { ...n, evolution: commitEvolution(commits.length),
        freshness: projectSignal(events, n.id).opacity } : n
    })
    return scene(points, snapshot.edges, false, showMarks)
  }, [items, snapshot, showMarks, dynamics, events])
  const [frame, setFrame] = useState([0, 0])
  const [revision, setRevision] = useState([0, 0])
  const [moment, seekMoment] = useState<number>()
  const [commit, seekCommit] = useState<number>()
  const onMoment = useCallback((index: number, total: number) => {
    setFrame([index, total])
    seekMoment(undefined)
  }, [])
  const onCommit = useCallback((index: number, total: number) => {
    setRevision([index, total])
    seekCommit(undefined)
  }, [])
  useEffect(() => {
    if (!timeline) { onMoment(0, 0); onCommit(0, 0) }
  }, [timeline, onMoment, onCommit])
  const [samples, setSamples] = useState<LiveData[]>([])
  const lastSample = useRef(0)
  useEffect(() => {
    if (!activity || (activity.at && activity.at === lastSample.current)) return
    lastSample.current = activity.at
    setSamples((prev) => appendSample(prev, activity, activity.at || Math.floor(Date.now() / 1000)))
  }, [activity])
  useEffect(() => {
    if (!samples.length) return
    const timer = window.setTimeout(
      () => setSamples((prev) => prev.filter((s) => s.at > Date.now() / 1000 - 3600)),
      Math.max(0, (samples[0].at + 3600) * 1000 - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [samples])
  const [branch, setBranch] = useState<Branch | null>(null)
  const [pythonError, setPythonError] = useState('')
  const [attempt, refresh] = useState(0)
  const [loading, setLoading] = useState('')
  const [failure, setFailure] = useState('')
  const request = useRef(0)
  const [camera, setCamera] = useState(initial)
  const [layer, setLayer] = useState(-1)
  const [id, select] = useState('')
  const [minimal, setMinimal] = useState(false)
  const [spin, setSpin] = useState(false)
  const [exploration, setExploration] = useState<Explore | null>(null)
  const route = useMemo(
    () => (exploration && !branch && id ? routes(snapshot.edges, id, exploration) : undefined),
    [exploration, branch, id, snapshot],
  )
  const [hover, setNodeHover] = useState('')
  const [edgeHover, preview] = useState('')
  const [junction, setJunction] = useState<Link[]>([])
  const [status, setStatus] = useState('')
  const highlight = edgeHover || exploration?.pinned || ''
  function setHover(value: string) {
    setAnchorHover(false)
    setNodeHover(value)
    preview('')
  }
  const edgeByKey = useMemo(
    () =>
      new Map(
        snapshot.edges
          .filter(
            (e) => e.kind !== 'mention' && e.from.startsWith('project:') && e.to.startsWith('project:'),
          )
          .map((e) => [routeKey(e), e]),
      ),
    [snapshot],
  )
  function edgeHits(x: number, y: number) {
    if (axis || branch || (exploration?.mode === 'Trace' && !exploration.target)) return []
    return graph.hitEdges(x, y).flatMap((key) => edgeByKey.get(key) ?? [])
  }
  function edgeName(e: Link) {
    return [e.from, e.to].map((key) => items.find((n) => n.id === key)?.label ?? key).join(' → ')
  }
  const [unfold, setUnfold] = useState<Branch | null>(null)
  const [group, setGroup] = useState('')
  const [list, setList] = useState<Item[]>([])
  const [query, search] = useState('')
  const [info, setInfo] = useState(false)
  const [orbit, setOrbit] = useState(false)
  const [progress, setProgress] = useState(1)
  const [size, resize] = useState({ w: 1, h: 1 })
  const stack = useRef<Frame[]>([])
  const savedMap = useRef<{ frame: Frame; stack: Frame[] } | null>(null)
  const animation = useRef(0)
  const lastClick = useRef({ time: -Infinity, x: 0, y: 0, id: '' })
  const drag = useRef<{ x: number; y: number; c: Camera; rotate: boolean; moved: boolean } | null>(null)
  const detail = useMemo(() => {
    if (!branch) return null
    const view = expand(unfold ?? branch, unfold ? '' : id)
    return scene(view.items, view.edges, true, showMarks, branch.tree.project.id)
  }, [branch, id, unfold, showMarks])
  const chart = detail ?? graph
  const tree = branch?.tree
  useEffect(() => {
    setPythonError('')
    if (!tree || tree.root !== 'core' || !tree.files.has(id) || !id.endsWith('.py')) return
    let active = true
    loadPython()
      .then((index) => {
        if (!active) return
        const python = fileGraph(index, tree, id)
        setBranch((prev) =>
          prev && prev.tree === tree && prev.python?.version !== python.version
            ? { ...prev, python }
            : prev,
        )
      })
      .catch((error) => {
        if (!active) return
        setPythonError(errorMessage(error))
        setBranch((prev) => (prev ? { ...prev, python: undefined } : prev))
      })
    return () => {
      active = false
    }
  }, [tree, id, attempt])

  // Loading a new index may add neighbours. Returning through history must
  // preserve the user's camera, even if a version check is still in flight.
  const lastView = useRef<{ branch: Branch | null; id: string }>({ branch: null, id: '' })
  useLayoutEffect(() => {
    const prior = lastView.current
    lastView.current = { branch, id }
    if (
      branch?.python &&
      prior.id === id &&
      prior.branch?.tree === branch.tree &&
      prior.branch.python?.version !== branch.python.version
    ) {
      animate(branchCamera(branch, id, camera))
    }
  }, [branch, id])
  function updateLens(lens: Lens) {
    if (!branch?.python) return
    const next = { ...branch, lens }
    setBranch(next)
    animate(branchCamera(next, id, camera))
    canvas.current?.focus()
  }
  const selected = items.find((n) => n.id === id)
  const knowledge = useKnowledge(localLab, inspecting && lens !== 'impact' && lens !== 'week')
  const [facet,setFacet] = useState<Facet>(resetFacet)
  const rawFacts = useMemo(() => projectFacts(lens,scope,knowledge,snapshot.edges,eventsFailed ? null : events ?? undefined),
    [lens,scope,knowledge,snapshot,eventsFailed,events])
  const projection = useMemo(()=>sliceFacts(rawFacts,facet),[rawFacts,facet])
  function filterFacts(next:Facet) {
    pickFact(null)
    setFacet(next)
  }
  const marked = inspecting ? projection.ids : axisMarked
  const links = snapshot.edges.filter((e) => e.from === id || e.to === id)
  const visible = (level: number) => items.filter((n) => level < 0 || n.layer === level)
  const overview = (level: number, c: Camera) =>
    carpet
      ? carpetFit(c, size.w - 36, size.h - 174)
      : fit(visible(level), c, size.w - 64, size.h - (size.w <= 540 ? 190 : 100))

  useEffect(() => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(slots))
      } catch {
        /* storage disabled */
      }
    return () => cancelAnimationFrame(animation.current)
  }, [slots])
  useLayoutEffect(() => {
    const el = canvas.current!
    let previousWidth = 0,
      previousHeight = 0
    const observer = new ResizeObserver(() => {
      const w = el.clientWidth,
        h = el.clientHeight
      if (w && h) {
        resize({ w, h })
        // A resize followed by its inverse must not shrink the map behind a lens.
        const ratio = previousWidth ? Math.min(w, h) / Math.min(previousWidth, previousHeight) : 1
        setCamera((c) =>
          c === initial
            ? fit(items, c, w - 64, h - (w <= 540 ? 190 : 100))
            : { ...c, scale: clamp(c.scale * ratio, 0.08, 9) },
        )
        previousWidth = w
        previousHeight = h
      }
    })
    observer.observe(el)
    el.focus()
    return () => observer.disconnect()
  }, [items])
  useLayoutEffect(() => {
    const el = canvas.current!,
      dpr = Math.min(window.devicePixelRatio || 1, 2)
    const w = Math.round(size.w * dpr),
      h = Math.round(size.h * dpr)
    if (el.width !== w || el.height !== h) {
      el.width = w
      el.height = h
    }
    graph.render(
      el.getContext('2d')!,
      camera,
      size.w,
      size.h,
      dpr,
      branch ? '' : id,
      branch ? '' : hover,
      layer,
      branch ? 1 : progress,
      id ? [...stack.current.map((f) => f.id), id] : [],
      Boolean(branch),
      exploration?.mode === 'Trace' && !exploration.target ? undefined : route?.focus,
      branch ? undefined : highlight,
      marked,
      facet.dimension !== 'off',
    )
    detail?.render(
      el.getContext('2d')!,
      camera,
      size.w,
      size.h,
      dpr,
      unfold ? '' : id,
      hover,
      -1,
      progress,
    )
  }, [
    camera,
    graph,
    id,
    hover,
    layer,
    size,
    progress,
    detail,
    branch,
    route,
    exploration,
    highlight,
    marked,
    facet.dimension,
    unfold,
  ])

  useEffect(() => {
    if (!spin) return
    let frame = 0,
      last = performance.now()
    const tick = (now: number) => {
      const step = Math.min(64, now - last) * 0.000095
      last = now
      if (!document.hidden) setCamera((c) => ({ ...c, yaw: c.yaw + step }))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [spin])

  function toggleMinimal() {
    setMinimal((v) => !v)
    setHover('')
    canvas.current?.focus()
  }
  function toggleSpin() {
    if (!spin) {
      cancelAnimationFrame(animation.current)
      setUnfold(null)
      setProgress(1)
      setHover('')
    }
    setSpin((v) => !v)
    canvas.current?.focus()
  }
  function stop() {
    setUnfold(null)
    setSpin(false)
    cancelAnimationFrame(animation.current)
    setProgress(1)
  }
  function animate(target: Camera, build = false, grow = false, stages: Branch[] = []) {
    stop()
    setHover('')
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setCamera(target)
      return
    }
    if (grow) setProgress(0)
    if (stages.length) setUnfold(stages[0])
    const start = performance.now()
    const tick = (now: number) => {
      const t = clamp((now - start) / (build ? 2600 : stages.length ? 920 : 520), 0, 1)
      const mix = (a: number, b: number) => a + (b - a) * t * t * (3 - 2 * t)
      if (stages.length) {
        const phase = t * (stages.length + 1.6)
        const index = Math.min(stages.length, Math.floor(phase))
        setUnfold(stages[index] ?? null)
        setProgress(Math.min(1, phase - index))
      } else if (grow) setProgress(Math.min(1, t * 1.2))
      if (build) setProgress(t)
      else
        setCamera({
          ...target,
          yaw: mix(camera.yaw, target.yaw),
          tilt: mix(camera.tilt, target.tilt),
          scale: mix(camera.scale, target.scale),
          center: {
            x: mix(camera.center.x, target.center.x),
            y: mix(camera.center.y, target.center.y),
            z: mix(camera.center.z, target.center.z),
          },
        })
      if (t < 1) animation.current = requestAnimationFrame(tick)
    }
    animation.current = requestAnimationFrame(tick)
  }
  function clear() {
    setFacet(resetFacet)
    setLens('off')
    setScope(undefined)
    pickFact(null)
    setLevel('context')
    setJunction([])
    setStatus('')
    request.current++
    setLoading('')
    setFailure('')
    setGroup('')
    setList([])
    search('')
    setInfo(false)
    setHover('')
  }
  function changeLayout() {
    stop()
    clear()
    // Keep the selected file on the same branch when changing projection.
    if (branch || selected?.layer === 2) {
      const nextItems = carpet ? base : carpetItems
      const c = carpet ? initial : { ...initial, tilt: 0 }
      const project = nextItems.find(n => n.id === (branch?.tree.project.id ?? id))
      if (project) {
        const previous = carpet ? savedMap.current : null
        savedMap.current = null
        stack.current = previous ? [...previous.stack, previous.frame] : []
        if (branch) {
          const next = { ...branch, anchor: project, tree: { ...branch.tree, project } }
          setBranch(next)
          setCamera(branchCamera(next, id, c))
        } else setCamera({ ...c, center: project, scale: 3.3 })
        setCarpet(!carpet)
        canvas.current?.focus()
        return
      }
    }
    if (!carpet) {
      savedMap.current = {
        frame: { camera, id, axis, branch, exploration, layer },
        stack: stack.current,
      }
      stack.current = []
      setBranch(null)
      setExploration(null)
      setAxis(null)
      select('')
      setLayer(-1)
      setCamera(carpetFit({ ...initial, tilt: 0 }, size.w - 36, size.h - 174))
    } else if (savedMap.current) {
      const { frame: f, stack: frames } = savedMap.current
      stack.current = frames
      setCamera(f.camera)
      select(f.id)
      setLayer(f.layer)
      setAxis(f.axis)
      setBranch(f.branch)
      setExploration(f.exploration)
      savedMap.current = null
    }
    setCarpet(!carpet)
    canvas.current?.focus()
  }
  function chooseAxis(next: Axis) {
    if (!axis) remember()
    clear()
    setAxis(next)
    select('')
    setLayer(-1)
    setExploration(null)
    if (!axis)
      animate(pan(carpetFit(camera, size.w - 300, size.h - 174), -Math.min(125, size.w * 0.24), 0))
    canvas.current?.focus()
  }
  function axisAt(x: number, y: number) {
    if (!carpet || branch) return
    return anchors(camera, layer).find((a) => Math.hypot(a.x - x, a.y - y) <= 14)
  }
  function remember() {
    stack.current = [...stack.current.slice(-29), { camera, id, layer, branch, exploration, axis }]
  }
  function home(level = -1) {
    setAxis(null)
    setExploration(null)
    setBranch(null)
    clear()
    select('')
    setLayer(level)
    stack.current = []
    animate(overview(level, carpet ? { ...initial, yaw: camera.yaw, tilt: camera.tilt } : initial))
  }
  function back() {
    if (inspecting) { clear(); return }
    clear()
    const prev = stack.current.pop()
    if (prev) {
      setAxis(prev.axis)
      setBranch(prev.branch)
      setExploration(prev.exploration)
      select(prev.id)
      setLayer(prev.layer)
      animate(prev.camera)
    } else if (id) {
      select('')
      setExploration(null)
    } else home()
  }
  function focus(n: Item, zoom = true, keepFile = false) {
    if (branch && keepFile) {
      remember()
      setBranch(null)
    } else if (branch) {
      const root = stack.current.findIndex((f) => f.branch)
      stack.current = stack.current.slice(0, Math.max(0, root))
      setBranch(null)
    }
    if (!branch && (id !== n.id || exploration)) remember()
    setAxis(null)
    setExploration(null)
    clear()
    select(n.id)
    if (layer >= 0 && layer !== n.layer) setLayer(-1)
    const target = { ...camera, center: n, scale: zoom ? Math.max(3.3, camera.scale) : camera.scale }
    animate(size.w < 800 ? pan(target, -115, 0) : target)
    canvas.current?.focus()
  }
  function routeCamera(path: Route, options: Explore, c: Camera) {
    const pinned = options.pinned && edgeByKey.get(options.pinned)
    const ids = new Set(
      pinned ? [pinned.from, pinned.to] : [id, ...path.edges.flatMap((e) => [e.from, e.to])],
    )
    if (!pinned && options.target) ids.add(options.target)
    const picking = options.mode === 'Trace' && !options.target
    const nodes = items.filter((n) => (picking ? n.layer === 2 : ids.has(n.id)))
    const view = fit(nodes, c, Math.max(130, size.w - 310), Math.max(140, size.h - 240))
    return pan(view, -Math.min(125, size.w * 0.32), 18)
  }
  function chooseRoute(next: Explore | null) {
    if (!selected) return
    if (!next) {
      if (exploration) back()
      return
    }
    if (!exploration) remember()
    clear()
    setExploration(next)
    animate(routeCamera(routes(snapshot.edges, id, next), next, camera), false, true)
    canvas.current?.focus()
  }
  function pin(edge: Link) {
    const key = routeKey(edge)
    if (exploration && route?.focus.has(key)) {
      chooseRoute({ ...exploration, pinned: exploration.pinned === key ? undefined : key })
      return
    }
    remember()
    clear()
    setAxis(null)
    const next: Explore = { mode: 'Trace', target: edge.to, pinned: key }
    select(edge.from)
    setExploration(next)
    animate(routeCamera(routes(snapshot.edges, edge.from, next), next, camera))
    canvas.current?.focus()
  }
  async function openEvidence(edge: Link) {
    const project = items.find((n) => n.id === edge.from)
    if (!project) return
    const result = evidencePath(project, edge)
    if ('reason' in result) {
      setStatus(result.reason)
      return
    }
    stop()
    const ticket = ++request.current
    setLoading('evidence')
    setFailure('')
    setStatus('')
    try {
      const tree = await fetchTree(project)
      if (ticket !== request.current) return
      if (!tree.files.has(result.path)) {
        setStatus('Файл отсутствует в текущем индексе Git.')
        return
      }
      let next: Branch = { tree, dir: tree.root, anchor: project }
      const stages: Branch[] = []
      for (const folder of dirname(result.path).split('/').slice(1)) {
        const dir = next.dir + '/' + folder
        const anchor = expand(next, '').items.find((n) => n.id === dir)
        if (!anchor) throw new Error('Missing directory')
        stages.push(next)
        next = { tree, dir, anchor }
      }
      enter(
        { ...next, evidence: { ...result, relation: edgeName(edge) } },
        result.path,
        stages.slice(-3),
      )
    } catch {
      if (ticket === request.current) setStatus('Не удалось открыть дерево Git. Повтори попытку.')
    } finally {
      if (ticket === request.current) setLoading('')
    }
  }
  function pick(n: Item, zoom = true) {
    if (exploration?.mode === 'Trace' && !branch && n.layer === 2 && n.id !== id)
      chooseRoute({ mode: 'Trace', target: n.id })
    else focus(n, zoom)
  }
  function branchCamera(next: Branch, file: string, c: Camera) {
    const { items: nodes, edges } = expand(next, file)
    const focusIds = new Set([file, ...edges.flatMap((e) => [e.from, e.to])])
    const shown = file ? nodes.filter((n) => focusIds.has(n.id)) : nodes
    const view = fit(shown, c, Math.max(150, size.w - 310), Math.max(150, size.h - 192))
    return pan(view, -Math.min(125, size.w * 0.32), 20)
  }

  function enter(next: Branch, file = '', stages: Branch[] = []) {
    remember()
    clear()
    setBranch(next)
    setExploration(null)
    select(file)
    canvas.current?.focus()
    animate(branchCamera(next, file, camera), false, !file || !!next.evidence, stages)
  }

  async function reveal(project: Item) {
    const ticket = ++request.current
    setStatus('')
    setLoading(project.id)
    setFailure('')
    try {
      const tree = await fetchTree(project)
      if (ticket !== request.current) return
      enter({ tree, dir: tree.root, anchor: project })
    } catch {
      if (ticket === request.current) {
        setFailure(project.id)
        setLoading('')
      }
    }
  }

  function openPath(path: string) {
    if (!branch) return
    const { tree } = branch
    const isDir = tree.children.has(path)
    const dir = isDir ? path : dirname(path)
    if ((dir === branch.dir && isDir && !id) || path === id) {
      clear()
      return
    }
    const anchor =
      dir === branch.dir
        ? branch.anchor
        : (expand(branch, id).items.find((n) => n.id === dir) ?? tree.project)
    enter({ tree, dir, anchor }, isDir ? '' : path)
  }

  function up(path: string) {
    if (!branch) return
    if (path === branch.dir && !id) {
      clear()
      return
    }
    const frames = stack.current
    for (let i = frames.length - 1; i >= 0; i--) {
      const f = frames[i]
      if (path ? f.branch?.dir === path && !f.id : !f.branch) {
        stack.current = frames.slice(0, i + 1)
        back()
        return
      }
    }
    if (path) openPath(path)
    else focus(branch.tree.project)
  }

  function showGroup(name: string) {
    remember()
    setAxis(null)
    setExploration(null)
    clear()
    select('')
    setGroup(name)
    const members = items.filter((n) => n.group === name)
    setList(members)
    const view = fit(members, camera, size.w - 310, size.h - 150)
    animate(pan(view, -125, 0))
  }
  function changeAngle(flat: boolean) {
    if (carpet) {
      const pivot = branch
        ? (expand(branch, id).items.find((n) => n.id === id) ?? branch.anchor)
        : selected
      animate(changeTilt(camera, flat ? 0 : iso.tilt, pivot))
      return
    }
    const c = { ...camera, ...(flat ? { yaw: 0, tilt: 0 } : iso) }
    if (route && exploration) {
      animate(routeCamera(route, exploration, c))
      return
    }
    if (branch) {
      animate(branchCamera(branch, id, c))
      return
    }
    animate(
      selected
        ? size.w < 800
          ? pan({ ...c, center: selected }, -115, 0)
          : { ...c, center: selected }
        : overview(layer, c),
    )
  }
  function zoom(factor: number, x = 0, y = 0) {
    stop()
    setHover('')
    if (!minimal && !exploration && !inspecting) {
      const next = camera.scale * factor
      if (branch?.tree.files.has(id) && ((next >= 5) !== (camera.scale >= 5)))
        setLevel(next >= 5 ? 'code' : 'files')
      if (!branch && selected?.layer === 2 && ((next >= 4) !== (camera.scale >= 4)))
        setLevel(next >= 4 ? 'architecture' : 'context')
    }
    // Crossing the threshold unfolds only the selected project or the
    // directory under the pointer. Trackpad inertia cannot open an unselected repo.
    if (!minimal && !inspecting && !exploration && factor > 1 && camera.scale < 5 && camera.scale * factor >= 5) {
      const hit = chart.hit(x, y)[0]
      if (branch && hit && hit.id !== branch.dir && branch.tree.children.has(hit.id)) {
        openPath(hit.id)
        return
      }
      if (
        !branch &&
        selected &&
        (!hit || hit.id === id) &&
        codeRoot(selected) &&
        snapshot.timestamp &&
        !loading
      ) {
        reveal(selected)
        return
      }
    }
    setCamera((c) => {
      const scale = clamp(c.scale * factor, 0.08, 9)
      return pan({ ...c, scale }, x * (1 - scale / c.scale), y * (1 - scale / c.scale))
    })
  }
  const zoomHandler = useRef(zoom)
  useLayoutEffect(() => {
    zoomHandler.current = zoom
  })
  useEffect(() => {
    const el = canvas.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      // Precision touchpads send a two-axis wheel stream. Pinch is Ctrl+wheel.
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size.h : 1
      const dx = clamp(e.deltaX * unit, -160, 160)
      const dy = clamp(e.deltaY * unit, -160, 160)
      if (e.ctrlKey || (!orbit && !e.shiftKey && Math.abs(dy) >= Math.abs(dx))) {
        zoomHandler.current(Math.exp(-dy * 0.0025), e.offsetX - size.w / 2, e.offsetY - size.h / 2)
        return
      }
      stop()
      setHover('')
      rotateBy(e.shiftKey ? (dx || dy) * 0.0025 : dx * 0.004, orbit && !e.shiftKey ? dy * 0.003 : 0)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [size, orbit])

  function rotateBy(yaw: number, tilt: number) {
    setCamera((c) => ({ ...c, yaw: c.yaw + yaw, tilt: clamp(c.tilt + tilt, 0, 1.52) }))
  }

  const matches =
    branch && query.trim()
      ? branch.tree.paths
          .filter((path) => path.toLowerCase().includes(query.trim().toLowerCase()))
          .sort(
            (a, b) =>
              Number(basename(b).toLowerCase() === query.trim().toLowerCase()) -
              Number(basename(a).toLowerCase() === query.trim().toLowerCase()),
          )
          .slice(0, 60)
      : []
  const results = query.trim()
    ? items.filter((n) => (n.label + ' ' + n.group).toLowerCase().includes(query.trim().toLowerCase()))
    : list
  const owner = branch?.tree.project ?? (selected?.id.startsWith('project:') ? selected : undefined)
  const peers = useMemo(() => {
    const dependencies = new Set<string>(), consumers = new Set<string>()
    if (owner) {
      for (const { from, to, kind } of snapshot.edges) {
        if (kind === 'mention' || from === to || !from.startsWith('project:') || !to.startsWith('project:')) continue
        if (from === owner.id) dependencies.add(to)
        if (to === owner.id) consumers.add(from)
      }
    }
    return { dependencies: [...dependencies], consumers: [...consumers] }
  }, [owner, snapshot])
  const depth = branch ? (level === 'code' && branch.tree.files.has(id) ? 'code' : 'files') : level
  function inspect(next:LabLens, project?:string) {
    if (next === 'off') { if (inspecting) clear(); return }
    if (branch || timeline || network || (project && !items.some(n=>n.id===project && n.layer===2)))
      throw Error('Open the project map first')
    stop()
    clear()
    setMinimal(false)
    setAxis(null)
    setLayer(-1)
    setExploration(null)
    setLens(next)
    setScope(project)
  }
  async function goDepth(next:LabDepth) {
    if (!owner) throw Error('Select a project first')
    if (next === 'code') {
      if (!branch?.tree.files.has(id)) throw Error('Select a file first')
      setLevel('code')
    } else if (next === 'files') {
      if (branch) { setLevel('files'); return }
      if (!codeRoot(owner)) throw Error('No project index')
      const ticket = ++request.current
      const tree = await fetchTree(owner)
      if (request.current !== ticket || !canvas.current) throw Error('Navigation changed')
      enter({tree,dir:tree.root,anchor:owner})
    } else {
      if (branch || inspecting || exploration) focus(owner,true,true)
      setLevel(next)
    }
  }
  const state: LabControlState = {
    depth, lens, lensProject:scope ?? null, evidence,
    ...facet, counts:projection.counts,
    coverage:projection.coverage, matches:[...projection.ids].slice(0,100),
    records:projection.records.slice(0,100).map(r=>r.id),
    ...peers,
    dynamics, agents, timeline, scale: camera.scale,
    carpetRevision: plan.revision, carpetSaved: !layoutFailed,
    pillar: axis ? (axis.pillar + 1) as 1 | 2 | 3 : null,
    moment: timeline && frame[0] || null, moments: timeline ? frame[1] : 0,
    commit: timeline && revision[0] || null, commits: timeline ? revision[1] : 0,
    view: carpet ? 'carpet' : 'iso', marks: showMarks,
    project: owner?.id ?? null, focus: branch ? null : id || null,
    path: branch ? id || branch.dir : null,
  }
  async function applyCommand(command: LabCommand) {
    if (command.type === 'marks') return setShowMarks(command.enabled)
    if (command.type === 'dynamics') return setDynamics(command.enabled)
    if (command.type === 'agents') return setAgents(command.enabled)
    if (command.type === 'timeline' && !network && snapshot.timestamp) {
      stop()
      setHover('')
      showTimeline(command.enabled)
      return
    }
    if (command.type === 'moment' && timeline && command.moment <= frame[1]) {
      if (command.moment !== frame[0]) seekMoment(command.moment)
      return
    }
    if (command.type === 'commit' && timeline && command.commit <= revision[1]) {
      if (command.commit !== revision[0]) seekCommit(command.commit)
      return
    }
    if (timeline || network) {
      if (command.type !== 'back') throw Error('Close the active lens first')
      showNetwork(false)
      showTimeline(false)
      return
    }
    if (command.type === 'metacode') {
      if (!inspecting && command.dimension !== 'off') throw Error('Choose a lens first')
      return filterFacts({dimension:command.dimension,value:command.value ?? null})
    }
    if (command.type === 'lens') return inspect(command.lens,command.project)
    if (command.type === 'depth') return goDepth(command.depth)
    if (command.type === 'evidence') {
      if (!projection.records.some(r=>r.id===command.record)) throw Error('Unknown record')
      pickFact(command.record)
      return
    }
    if (command.type === 'compact') {
      if (branch || !carpet) throw Error('Open the carpet overview first')
      compact()
      savedMap.current = null
      home()
      return
    }
    if (command.type === 'back') return back()
    if (command.type === 'view') {
      if ((command.view === 'carpet') !== carpet) changeLayout()
      return
    }
    if (command.type === 'pillar') {
      if (command.pillar === null) { if (axis) home(); return }
      stop()
      clear()
      setMinimal(false)
      setCarpet(true)
      setBranch(null)
      setExploration(null)
      setLayer(-1)
      select('')
      setCamera(pan(carpetFit({ ...initial, tilt: 0 }, size.w - 300, size.h - 174), -Math.min(125, size.w * .24), 0))
      setAxis({ pillar: command.pillar - 1, section: -1 })
      return
    }
    if (command.type === 'zoom') {
      stop()
      setCamera(c => ({ ...c, scale: clamp(c.scale * (command.direction === 'in' ? 1.25 : .8), .08, 9) }))
      return
    }
    if (command.type !== 'focus' && command.type !== 'open' && command.type !== 'follow') throw Error('Unavailable command')
    const key = command.type === 'focus' ? command.id : command.project
    const target = items.find(n => n.id === key)
    if (!target) throw Error('Unknown node')
    if (command.type === 'focus') return focus(target, true, true)
    if (command.type === 'follow') {
      if (target.layer !== 2 || !(peers.dependencies.includes(key) || peers.consumers.includes(key)))
        throw Error('No direct project link')
      return focus(target, true, true)
    }
    if (!codeRoot(target)) throw Error('No project index')
    const ticket = ++request.current
    const tree = await fetchTree(target)
    if (request.current !== ticket || !canvas.current) throw Error('Navigation changed')
    const path = command.path ?? tree.root
    const folder = tree.children.has(path)
    if (!folder && !tree.files.has(path)) throw Error('Unknown path')
    setAxis(null)
    setLayer(-1)
    enter({ tree, dir: folder ? path : dirname(path), anchor: target }, folder ? '' : path)
  }
  const controls = useRef({ state, applyCommand })
  useLayoutEffect(() => { controls.current = { state, applyCommand } })
  useEffect(() => connectLabControl(
    () => controls.current.state, command => controls.current.applyCommand(command),
  ), [])

  const rows = (nodes: Item[]) =>
    nodes.map((n) => (
      <button key={n.id} onClick={() => (branch && !query ? openPath(n.id) : pick(n))}>
        <span><ProjectMark id={branch && !query ? branch.tree.project.id : n.id} size={17} />{n.label}</span>
        <small>{branch && !query ? category(branch.tree, n.id) : layers[n.layer]}</small>
      </button>
    ))
  return (
    <MarksEnabled.Provider value={showMarks}>
      <div
        inert={timeline || network}
        style={timeline || network ? { visibility: 'hidden' } : undefined}
        className={minimal ? 'lab-stage lab-minimal' : 'lab-stage'}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape' && minimal) {
            toggleMinimal()
            return
          }
          if (e.key === 'Escape') {
            if (!group && (query || list.length || junction.length || info)) clear()
            else back()
            canvas.current?.focus()
          }
          if (e.target !== canvas.current) return
          if (e.code === 'KeyM' && !e.ctrlKey && !e.altKey && !e.metaKey) toggleMinimal()
          if (e.key.startsWith('Arrow')) {
            e.preventDefault()
            stop()
            setHover('')
            rotateBy(
              e.key === 'ArrowLeft' ? -0.1 : e.key === 'ArrowRight' ? 0.1 : 0,
              e.key === 'ArrowUp' ? -0.1 : e.key === 'ArrowDown' ? 0.1 : 0,
            )
          }
          if (e.key === 'Home') home()
          if (e.key === ' ') {
            e.preventDefault()
            changeAngle(camera.tilt > 0.01)
          }
          if (e.key === '+' || e.key === '=') zoom(1.3)
          if (e.key === '-') zoom(1 / 1.3)
        }}
      >
        {!branch && (
          <Carpet
            items={items}
            camera={camera}
            size={size}
            layer={layer}
            pillar={axis?.pillar}
            progress={progress}
          />
        )}
        <canvas
          ref={canvas}
          tabIndex={0}
          aria-label="Карта лабы. Стрелки поворачивают камеру. Пробел меняет ракурс."
          style={{ cursor: hover || edgeHover || anchorHover ? 'pointer' : orbit ? 'move' : 'grab' }}
          onContextMenu={(e) => e.preventDefault()}
          onLostPointerCapture={() => {
            drag.current = null
          }}
          onPointerDown={(e) => {
            stop()
            clear()
            e.currentTarget.focus()
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = {
              x: e.clientX,
              y: e.clientY,
              c: camera,
              rotate: e.shiftKey || orbit || e.button === 2,
              moved: false,
            }
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d) {
              if (minimal || spin) return
              const x = e.nativeEvent.offsetX - size.w / 2,
                y = e.nativeEvent.offsetY - size.h / 2
              const anchor = axisAt(x, y)
              setAnchorHover(!!anchor)
              if (anchor) {
                preview('')
                setNodeHover('')
                return
              }
              const node = chart.hit(x, y)[0]
              setNodeHover(node?.id ?? '')
              const edge = !node && edgeHits(x, y)[0]
              preview(edge ? routeKey(edge) : '')
              return
            }
            // A modifier may change after capture. Rebase on the last point
            // so switching from pan to orbit never jumps back to the drag start.
            const rotate = orbit || e.shiftKey || (e.buttons & 2) !== 0
            if (d.rotate !== rotate && d.moved) {
              d.x = e.clientX
              d.y = e.clientY
              d.c = camera
            }
            d.rotate = rotate
            const dx = e.clientX - d.x,
              dy = e.clientY - d.y
            if (!d.moved && Math.hypot(dx, dy) < 4) return
            d.moved = true
            setCamera(
              d.rotate
                ? { ...d.c, yaw: d.c.yaw + dx * 0.008, tilt: clamp(d.c.tilt + dy * 0.007, 0, 1.52) }
                : pan(d.c, dx, dy),
            )
          }}
          onPointerCancel={() => {
            drag.current = null
          }}
          onPointerLeave={() => setHover('')}
          onPointerUp={(e) => {
            const d = drag.current
            drag.current = null
            if (!d || d.moved) return
            const hits = chart.hit(
              e.nativeEvent.offsetX - size.w / 2,
              e.nativeEvent.offsetY - size.h / 2,
            )
            const last = lastClick.current
            const repeated =
              e.timeStamp - last.time < 360 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 5
            if (minimal) {
              toggleMinimal()
              return
            }
            if (branch) {
              if (hits.length > 1) setList(hits)
              else if (hits[0]) openPath(hits[0].id)
              else if (id) back()
              return
            }
            const anchor = axisAt(e.nativeEvent.offsetX - size.w / 2, e.nativeEvent.offsetY - size.h / 2)
            if (anchor) {
              chooseAxis({ pillar: anchor.index, section: -1 })
              return
            }
            if (axis && !hits.length) {
              back()
              return
            }
            if (!hits.length) {
              const edges = edgeHits(
                e.nativeEvent.offsetX - size.w / 2,
                e.nativeEvent.offsetY - size.h / 2,
              )
              if (edges.length > 1) {
                setJunction(edges)
                return
              }
              if (edges.length) {
                pin(edges[0])
                return
              }
            }
            if (repeated && selected && selected.id === last.id) focus(selected)
            else if (hits.length > 1) setList(hits)
            else if (hits[0])
              pick(
                hits[0],
                hits[0].id === lastClick.current.id && e.timeStamp - lastClick.current.time < 360,
              )
            else if (!exploration) select('')
            lastClick.current = { time: e.timeStamp, x: e.clientX, y: e.clientY, id: hits[0]?.id ?? '' }
          }}
        />
        {!timeline && !network && !branch && progress === 1 && (layer < 0 || layer === 2) && (
          <Dynamics data={events} items={items} edges={snapshot.edges} camera={camera} size={size}
            marked={marked} selected={id} dynamics={dynamics} agents={agents} marks={showMarks} />
        )}
        {inspecting && !timeline && !network && !branch && progress === 1 &&
          <KnowledgeOverlay projection={projection} facet={facet} evidence={evidence} items={items} camera={camera} size={size} />}
        {activity && !branch && progress === 1 && (
          <LiveOverlay
            items={items}
            camera={camera}
            size={size}
            layer={layer}
            selected={id}
            data={activity}
          />
        )}
        {edgeHover && !minimal && edgeByKey.has(edgeHover) && (
          <div className="edge-caption">
            <RouteMark from={edgeByKey.get(edgeHover)!.from} to={edgeByKey.get(edgeHover)!.to} />
            {edgeName(edgeByKey.get(edgeHover)!)}
          </div>
        )}
        <header>
          <button onClick={onClose} title="К доске">
            <ArrowLeft size={17} />
          </button>
          <strong>
            <Box size={19} /> Lab View · {localLab ? 'Local' : 'Demo'}
          </strong>
          {snapshot.timestamp ? (
            <button
              className="live-toggle"
              title="Live · сессии и отчёты машин"
              aria-pressed={live}
              onClick={() => setLive((v) => !v)}
            >
              <i /> {localLab ? 'Live' : 'Demo Live'}{live ? ' · ' + liveTotal(activity) : ''}
            </button>
          ) : (
            <b>DEMO</b>
          )}
          <label>
            <Search size={15} />
            <input
              placeholder="Найти узел"
              aria-label="Найти узел"
              value={query}
              onChange={(e) => {
                clear()
                search(e.target.value)
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                if (matches[0]) openPath(matches[0])
                else if (results[0]) pick(results[0])
              }}
            />
          </label>
          {!branch && !timeline && !network && <button title="Проекции знаний" aria-pressed={inspecting}
            onClick={()=>inspect(inspecting ? 'off' : 'context',owner?.id)}>◈</button>}
          <button
            onClick={() => {
              clear()
              setInfo(!info)
            }}
            title="Источники и управление"
          >
            <Info size={16} />
            {items.length} узлов
            {layoutFailed && <span className="signals-warning" title="Места не сохранены или изменены в другой вкладке">!</span>}
            {(eventsFailed || (agents && events?.agents === null) || (dynamics && events && !Object.keys(events.git).length))
              && <span className="signals-warning" title="Источник событий недоступен">!</span>}
          </button>
        </header>
        <nav>
          {['Все', ...layers].map((name, i) => (
            <button key={name} aria-pressed={layer === i - 1} onClick={() => home(i - 1)}>
              {name}
            </button>
          ))}
        </nav>
        {carpet && !branch && !minimal && <PillarTabs axis={axis} choose={chooseAxis} />}
        {branch && <Breadcrumbs branch={branch} selected={id} open={openPath} up={up} />}
        {(query || list.length > 0 || junction.length > 0 || info || selected || branch || axis || inspecting) && (
          <aside key={branch ? branch.dir + id + Boolean(query) : id}>
            <button
              className="lab-x"
              title="Закрыть"
              onClick={() => {
                if (!group && (query || list.length || junction.length || info)) clear()
                else back()
              }}
            >
              <X size={16} />
            </button>
            {inspecting && !query ? (
              <KnowledgePanel key={[lens,scope,facet.dimension,facet.value].join()} facet={facet} filter={filterFacts} lens={lens} scope={scope} projection={projection}
                local={localLab} evidence={evidence} pick={pickFact} change={inspect}
                visit={key=>{const n=items.find(n=>n.id===key); if(n) focus(n)}}
                open={r=>{if(r.edge) {clear(); void openEvidence(r.edge)}}} />
            ) : junction.length && !query ? (
              <>
                <h3>Выбери связь</h3>
                {junction.map((e) => (
                  <button
                    key={routeKey(e)}
                    onMouseEnter={() => preview(routeKey(e))}
                    onMouseLeave={() => preview('')}
                    onClick={() => pin(e)}
                  >
                    {edgeName(e)}
                  </button>
                ))}
              </>
            ) : query || list.length ? (
              <>
                <h3>{query ? 'Поиск' : group || 'Выбери узел'}</h3>
                {matches.map((path) => (
                  <button key={path} onClick={() => openPath(path)}>
                    {basename(path)}
                    <small>{path}</small>
                  </button>
                ))}
                {results.length ? rows(results) : !matches.length && 'Нет совпадений'}
              </>
            ) : axis && !info ? (
              <PillarPanel axis={axis} choose={chooseAxis} items={items} visit={focus} />
            ) : branch && !info ? (
              <>
              {branch.tree.files.has(id) && <div className="knowledge-tabs">
                <button data-depth="files" aria-pressed={depth==='files'} onClick={()=>setLevel('files')}>Файл</button>
                <button data-depth="code" aria-pressed={depth==='code'} onClick={()=>setLevel('code')}>Код</button>
              </div>}
              {depth==='code' && <SourcePreview local={localLab} project={branch.tree.project.id} path={id}
                line={branch.evidence?.path===id ? branch.evidence.line : 1} />}
              <DepthPanel
                branch={branch}
                selected={id}
                open={openPath}
                up={up}
                update={updateLens}
                error={pythonError}
                retry={() => {
                  setPythonError('')
                  setBranch({ ...branch, python: undefined })
                  refresh((n) => n + 1)
                }}
              />
              </>
            ) : info ? (
              <>
                <h3>Данные карты</h3>
                <div className="event-details" data-carpet-revision={plan.revision}>
                  {layoutFailed ? 'Места ковра не сохранены или изменены в другой вкладке. Открой карту заново.' :
                    'Ковёр · места закреплены в этом браузере. В резерве после удаления — ' +
                    (Object.keys(plan.seats).length - base.length) + '.'}
                </div>
                <button aria-pressed={dynamics} onClick={() => setDynamics(v => !v)}>
                  Динамика Git · {dynamics ? 'вкл' : 'выкл'}
                </button>
                <button aria-pressed={agents} onClick={() => setAgents(v => !v)}>
                  Агенты · {agents ? 'вкл' : 'выкл'}
                </button>
                {(dynamics || agents) && <div className="event-details">
                  {eventsFailed ? 'Источник событий недоступен' : !events ? 'Загрузка событий…' :
                    <>{localLab ? 'Локальные данные' : 'Синтетические события'}
                      {dynamics && <div>Git · {Object.keys(events.git).length} из {base.filter(n => n.id.startsWith('project:')).length} проектов.
                        Пульс — коммит за сутки. После суток знак бледнеет до 30-го дня. Пунктир — нет данных.</div>}
                      {agents && <div>Агенты · {events.agents?.length ?? 'нет данных'}.
                        Фиолетовый след — смена проекта сессией по существующей связи.</div>}
                      {agents && Array.from(new Set(events.agents?.map(a => a.project))).map(key => {
                        const node = items.find(n => n.id === key)
                        return node && <button key={key} onClick={() => focus(node)}>{node.label} · {events.agents?.filter(a => a.project === key).length}</button>
                      })}
                    </>}
                </div>}
                <p>Малые цветные знаки у проектов — документированные привязки к Core Pillars.</p>
                <button aria-pressed={showMarks} onClick={() => setShowMarks(v => !v)}>
                  Знаки проектов · {showMarks ? 'вкл' : 'выкл'}
                </button>
                <p>Внешний контур и розетка обозначают проект. Имя и путь уточняют объект.</p>
                {live && <LivePanel data={activity} items={items} visit={focus} />}
                {layers.map((name, i) => (
                  <p key={name}>
                    {name} · {visible(i).length}
                  </p>
                ))}
                <p>
                  Реестр · {snapshot.totalProjects} · пропущено{' '}
                  {snapshot.totalProjects - visible(2).length}
                </p>
                {[...new Set(visible(2).map((n) => n.group))].map((g) => (
                  <button
                    key={g}
                    onClick={() => {
                      setBranch(null)
                      setLayer(2)
                      showGroup(g)
                    }}
                  >
                    {g} · {visible(2).filter((n) => n.group === g).length}
                  </button>
                ))}
                {snapshot.notes.map((s, i) => (
                  <p key={i}>{s}</p>
                ))}
                <p>
                  Уголки объединяют группы. Линии между узлами показывают связи. Короткие штрихи с
                  крестиком — часть орнамента.
                </p>
                <p>
                  Два пальца влево и вправо поворачивают карту, вверх и вниз меняют масштаб. Включи
                  «Вращение», чтобы менять наклон двумя пальцами или перетаскиванием. Масштаб меняется
                  щипком и кнопками − и +. Стрелки над холстом вращают карту. Пробел меняет ракурс. Home
                  возвращает обзор. Нажми стрелку между проектами, затем «Открыть файл» у источника.
                  Приблизь выбранный проект, чтобы открыть дерево кода. M скрывает панели, Esc возвращает
                  их.
                </p>
              </>
            ) : (
              selected && (
                <>
                  <small>
                    {layers[selected.layer]} / {selected.group}
                  </small>
                  <h3><ProjectMark id={selected.id} size={28} />{selected.label}</h3>
                  <p>{selected.source}</p>
                  {owner && !exploration && <>
                    <div className="knowledge-tabs">
                      <button data-depth="context" onClick={()=>inspect('context',owner.id)}>Контекст</button>
                      <button data-depth="architecture" aria-pressed={depth==='architecture'}
                        onClick={()=>setLevel(depth==='architecture'?'context':'architecture')}>Архитектура</button>
                      {codeRoot(owner) && <button data-depth="files" onClick={()=>reveal(owner)}>Файлы</button>}
                    </div>
                    {depth==='architecture' && <section data-architecture="">
                      <small>Зависимости · {peers.dependencies.length} / Потребители · {peers.consumers.length}</small>
                      {[...peers.dependencies,...peers.consumers].map((key,i)=>{
                        const target=items.find(n=>n.id===key)
                        return target && <button key={i} onClick={()=>focus(target)}>
                          {i<peers.dependencies.length?'→':'←'} {target.label}
                        </button>
                      })}
                    </section>}
                  </>}
                  <EventDetails data={events} id={id} agents={agents} dynamics={dynamics} />
                  {carpet && <NodeBasis id={id} choose={chooseAxis} />}
                  {live && <LivePanel data={activity} items={items} selected={selected} visit={focus} />}
                  {selected.layer === 2 && (
                    <ProjectRoutes
                      source={selected}
                      items={items}
                      links={snapshot.edges}
                      explore={exploration}
                      route={route}
                      choose={chooseRoute}
                      visit={focus}
                      pin={pin}
                      highlight={highlight}
                      preview={preview}
                      open={openEvidence}
                      busy={!!loading}
                      status={loading === 'evidence' ? 'Читаю Git…' : status}
                    />
                  )}
                  {codeRoot(selected) && snapshot.timestamp && (
                    <>
                      <button
                        className="lab-reveal"
                        disabled={!!loading}
                        onClick={() => reveal(selected)}
                      >
                        {loading === id ? 'Читаю Git…' : 'Раскрыть'} <span>{codeRoot(selected)} ↗</span>
                      </button>
                      {failure === id && (
                        <p role="alert">
                          Дерево кода недоступно. Проверь локальный checkout и наличие файлов в индексе
                          Git.
                        </p>
                      )}
                    </>
                  )}
                  <button onClick={() => focus(selected)}>
                    Приблизить <Crosshair size={15} />
                  </button>
                  <button
                    onClick={() => {
                      showGroup(selected.group)
                    }}
                  >
                    Группа · {selected.group}
                  </button>
                  {!exploration && (
                    <>
                      <h4>Связи · {links.length}</h4>
                      {!links.length && <p>В снимке нет подтверждённых связей.</p>}
                      {links.map((link, i) => {
                        const other = items.find(
                          (n) => n.id === (id === link.from ? link.to : link.from),
                        )
                        return (
                          other && (
                            <button
                              key={i}
                              onMouseEnter={() => {
                                if (edgeByKey.has(routeKey(link))) preview(routeKey(link))
                              }}
                              onMouseLeave={() => preview('')}
                              data-highlight={routeKey(link) === highlight}
                              onClick={() => (edgeByKey.has(routeKey(link)) ? pin(link) : focus(other))}
                            >
                              {id === link.from ? '→' : '←'} {other.label}
                              <small>
                                {link.kind} · {link.source}
                              </small>
                            </button>
                          )
                        )
                      })}
                      {rows(items.filter((n) => n.parent === id))}
                    </>
                  )}
                </>
              )
            )}
            {snapshot.timestamp && !branch && (
              <small>Снимок · {new Date(Number(snapshot.timestamp)).toLocaleString('ru')}</small>
            )}
          </aside>
        )}
        <footer>
          <button title="Живой ковёр" aria-pressed={carpet} onClick={changeLayout}>
            Ковёр
          </button>
          <button title="Назад" onClick={back}>
            <ChevronLeft size={16} />
          </button>
          <button title="Вся лаба" onClick={() => home()}>
            <Crosshair size={16} />
          </button>
          <button title="Уменьшить" onClick={() => zoom(0.8)}>
            <Minus size={15} />
          </button>
          <button title="Увеличить" onClick={() => zoom(1.25)}>
            <Plus size={15} />
          </button>
          <button aria-pressed={camera.tilt === 0} onClick={() => changeAngle(true)}>
            2D
          </button>
          <button aria-pressed={camera.tilt > 0} onClick={() => changeAngle(false)}>
            ISO
          </button>
          <button
            aria-pressed={orbit}
            title="Вращать двумя пальцами или перетаскиванием без Shift"
            onClick={() => {
              setOrbit(!orbit)
              canvas.current?.focus()
            }}
          >
            <Rotate3d size={17} /> Вращение
          </button>
          <button onClick={() => animate(camera, true)}>
            <Play size={13} />
            Сборка
          </button>
          {snapshot.timestamp && (
            <button
              onClick={() => {
                stop()
                setHover('')
                showNetwork(true)
              }}
            >
              Network Lens
            </button>
          )}
          {snapshot.timestamp && (
            <button
              title="История лабы"
              onClick={() => {
                stop()
                setHover('')
                showTimeline(true)
              }}
            >
              Timeline
            </button>
          )}
          <button title="Автовращение" aria-pressed={spin} onClick={toggleSpin}>
            {spin ? <Pause size={16} /> : <Orbit size={16} />}
          </button>
          <button title="Скрыть панели (M)" onClick={toggleMinimal}>
            <EyeOff size={16} />
          </button>
        </footer>
        {minimal && (
          <button className="lab-restore" title="Показать панели (Esc)" onClick={toggleMinimal}>
            <Eye size={16} />
          </button>
        )}
      </div>
      {network && (
        <NetworkLens
          live={live}
          toggleLive={() => setLive((value) => !value)}
          activity={activity}
          history={samples}
          items={items}
          edges={snapshot.edges}
          size={size}
          carpet={carpet}
          flat={camera.tilt === 0}
          close={() => {
            showNetwork(false)
            requestAnimationFrame(() => canvas.current?.focus())
          }}
        />
      )}
      {timeline && (
        <Timeline
          git={events?.git} initialProject={owner?.id}
          moment={moment} onMoment={onMoment} commitMoment={commit} onCommitMoment={onCommit}
          current={items}
          carpet={carpet}
          startingCamera={camera}
          slots={slots} carpetPlan={plan}
          size={size}
          samples={samples}
          live={live}
          enable={() => setLive(true)}
          close={() => {
            showTimeline(false)
            requestAnimationFrame(() => canvas.current?.focus())
          }}
        />
      )}
    </MarksEnabled.Provider>
  )
}
