import { useEffect, useMemo, useRef, useState } from 'react'
import { project, clamp, type Camera, type Item, type Link } from '../lab/geometry'
import { projectRoute } from '../lab/scene'
import { pillars } from './pillars'
import { pillarPath } from './ornament'
import { additions, boundProfiles, exampleEvents, parseEvents, projectSignal, routeForSwitch, type Events } from './events'
import './dynamics.css'

export function useEvents(local: boolean, enabled: boolean, nodes: Item[]) {
  const [data, set] = useState<Events>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    if (!enabled) { set(undefined); fail(false); return }
    if (!local) { set(exampleEvents()); return }
    const ids = new Set(nodes.filter(n => n.id.startsWith('project:')).map(n => n.id))
    let stopped = false
    let timer: number
    let controller: AbortController
    async function poll() {
      controller = new AbortController()
      const timeout = window.setTimeout(() => controller.abort(), 30000)
      try {
        const response = await fetch('/api/lab-events', {
          cache: 'no-store', credentials: 'omit', redirect: 'error', headers: { 'X-Lab-View': '1' },
          signal: controller.signal,
        })
        if (!response.ok) throw Error('Events unavailable')
        const next = parseEvents(await response.json(), ids, Date.now() / 1000)
        if (!stopped) { set(next); fail(false) }
      } catch {
        if (!stopped) { set(undefined); fail(true) }
      } finally {
        clearTimeout(timeout)
        if (!stopped) timer = window.setTimeout(poll, 15000)
      }
    }
    void poll()
    return () => { stopped = true; clearTimeout(timer); controller.abort() }
  }, [enabled, local, nodes])
  return { data, failed }
}

interface Props {
  data?: Events
  items: Item[]
  edges: Link[]
  camera: Camera
  size: { w: number; h: number }
  marked?: Set<string>
  dynamics: boolean
  agents: boolean
  marks: boolean
  selected: string
}

const colors = ['#bc2c47', '#244ba2', '#a06b00']
const profiles = pillars.map((_, i) => pillarPath(i, 5).join(' '))
export function Dynamics({ data, items, edges, camera, size, marked, dynamics, agents, marks, selected }: Props) {
  const prior = useRef<Events | undefined>(undefined)
  const [bloom, setBloom] = useState<string[]>([])
  useEffect(() => {
    const last = prior.current
    prior.current = dynamics ? data : undefined
    setBloom(last && data && dynamics && !document.hidden
      ? Object.keys(data.git).filter(id => additions(last.git[id], data.git[id])) : [])
  }, [data, dynamics])
  const nodes = useMemo(() => items.filter(n => n.id.startsWith('project:')).map(n => ({
    n, axes: boundProfiles(n.id, pillars), signal: projectSignal(data, n.id),
    count: agents ? data?.agents?.filter(a => a.project === n.id).length : 0,
  })), [data, items, agents])
  const { w, h } = size
  const r = clamp(camera.scale * 16, 4, 105)
  const [reduced, reduce] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    function change() { reduce(media.matches) }
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  return <svg className="lab-signals" aria-hidden="true" viewBox={[-w/2,-h/2,w,h].join(' ')}>
    {agents && !marked && data?.interactions.map(move => {
      const route = routeForSwitch(move, edges)
      if (!route) return null
      const edge = edges[route.index]
      const a = items.find(n => n.id === edge.from), b = items.find(n => n.id === edge.to)
      if (!a || !b) return null
      const points = projectRoute(a, b, route.index).map(p => project(p, camera))
      if (route.reverse) points.reverse()
      const path = 'M' + points.map(p => p.x + ' ' + p.y).join(' L')
      return <g key={[move.agent,move.from,move.to,move.at].join(':')} data-switch={move.at}>
        <path d={path} stroke="#7351bd" fill="none" strokeDasharray="3 5" />
        {!reduced && <circle r="4" fill="#7351bd" stroke="white" opacity="0">
          <animateMotion dur="2.6s" path={path} />
          <animate attributeName="opacity" dur="2.6s" values="0;1;1;0" />
        </circle>}
      </g>
    })}
    {nodes.map(({n, axes, signal, count}) => {
      if (marked && !marked.has(n.id)) return null
      const { x, y } = project(n, camera)
      if (Math.abs(x) > w / 2 + r + 20 || Math.abs(y) > h / 2 + r + 20) return null
      return <g key={n.id} transform={'translate(' + x + ' ' + y + ')'}
        opacity={selected && selected !== n.id ? .35 : 1}>
        {marks && axes.map(i => {
          const a = -Math.PI / 2 + i * Math.PI * 2 / 3
          return <polygon key={i} data-binding={i} points={profiles[i]}
            transform={'translate(' + (r+3)*Math.cos(a) + ' ' + (r+3)*Math.sin(a) + ')'}
            stroke={colors[i]} strokeWidth="1.25" fill="white" strokeDasharray={i === 2 ? '2 1' : undefined} />
        })}
        {bloom.includes(n.id) && dynamics && <polygon className="git-bloom"
          points={pillarPath(2, r + 8).join(' ')} fill="none" stroke="#17766c" />}
        {dynamics && signal.recent && <circle className="recent-git" r={r+3} stroke="#14816d" fill="none" />}
        {dynamics && data && signal.age === undefined && <circle r={r+1} stroke="#737887" fill="none" strokeDasharray="1 4" />}
        {!!count && <g transform={'translate(' + r*.8 + ' ' + -r*.8 + ')'} data-agent-count={count}>
          <circle r="7" fill="#6842a4" stroke="white" />
          <text y="3" fontSize="9" fill="white" textAnchor="middle">{count}</text>
        </g>}
      </g>
    })}
  </svg>
}

export function EventDetails({ data, id, agents, dynamics }: {
  data?: Events; id: string; agents: boolean; dynamics: boolean
}) {
  if (!data || !id.startsWith('project:') || (!agents && !dynamics)) return null
  const dates = data.git[id]
  const sessions = data.agents?.filter(a => a.project === id)
  return <div className="event-details">
    {dynamics && <div>{dates?.length ? 'Git · ' + dates.length + ' · ' +
      new Date(dates[dates.length - 1] * 1000).toLocaleString('ru') : 'Git · нет данных'}</div>}
    {agents && <div>Агенты · {sessions?.length ?? 'нет данных'}
      {sessions?.map(a => <div key={a.id}>{a.client} · {a.task}</div>)}
      {data.interactions.filter(m => m.from === id || m.to === id).map(m =>
        <div key={[m.agent,m.at,m.from,m.to].join(':')}>Переход · {m.from.slice(8)} → {m.to.slice(8)}</div>)}
    </div>}
  </div>
}
