import { ProjectMark } from './ProjectMark'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Crosshair, Rotate3d } from 'lucide-react'
import { clamp, initial, project, type Item, type Link } from '../lab/geometry'
import { topology, type NetLink } from './network'
import { inventory } from './inventory'
import { DeviceFacts, InventoryPanel } from './InventoryPanel'
import { fabric, fabricScale } from './fabric'
import { fabricGroup } from './fabricGroup'
import { Carpet } from './Carpet'
import type { LiveData } from './live'
import { observe } from './observations'
import { Observability } from './Observability'
import { DiffPanel, includesDiff } from './DiffPanel'
import { TwinPanel, useScenario } from './TwinPanel'
import { Timeline } from './Timeline'
import { networkDiff, verdict } from './networkDiff'
import './network.css'

const evidence = { config: 'Конфигурация', design: 'Архитектура', registry: 'Реестр' }
const cloud = 'external:cloud'
type XY = { x: number; y: number }
// Bend around unrelated nodes so they don't read as intermediate hops.
function wire(a: XY, b: XY, points: Map<string, XY>) {
  if (a === b) return 'M' + (a.x - 12) + ' ' + (a.y - 5) + ' c-42 -48 66 -48 26 0'
  const dx = b.x - a.x,
    dy = b.y - a.y,
    len = Math.max(1, Math.hypot(dx, dy))
  const offsets: { t: number; dist: number }[] = []
  for (const p of points.values()) {
    if (p === a || p === b) continue
    const x = p.x - a.x,
      y = p.y - a.y,
      t = (x * dx + y * dy) / (len * len)
    if (t > 0 && t < 1) offsets.push({ t, dist: (y * dx - x * dy) / len })
  }
  const bend =
    [0, -58, 58, -106, 106, -158, 158].find((v) =>
      offsets.every(({ t, dist }) => Math.abs(dist - 2 * t * (1 - t) * v) > 21),
    ) ?? 0
  const x = (a.x + b.x) / 2 - (dy / len) * bend,
    y = (a.y + b.y) / 2 + (dx / len) * bend
  const k = Math.min(0.45, 16 / Math.max(1, Math.hypot(b.x - x, b.y - y)))
  return (
    'M' +
    a.x +
    ' ' +
    a.y +
    ' Q' +
    x +
    ' ' +
    y +
    ' ' +
    (b.x - k * (b.x - x)) +
    ' ' +
    (b.y - k * (b.y - y))
  )
}
const blank = { x: 0, y: 0, zoom: 1, yaw: 0 }
type Props = {
  live: boolean
  toggleLive: () => void
  activity: LiveData | null
  history: LiveData[]
  items: Item[]
  edges: Link[]
  size: { w: number; h: number }
  flat: boolean
  carpet: boolean
  close: () => void
}
function short(label: string) {
  const name = label
    .split(/[:(]/)[0]
    .trim()
  return name.length > 18 ? name.slice(0, 16) + '…' : name
}
export function NetworkLens({
  items,
  edges,
  size,
  flat,
  carpet,
  close,
  live,
  toggleLive,
  activity,
  history,
}: Props) {
  const [catalog, setCatalog] = useState(false)
  const [diff, setDiff] = useState(false)
  const [twin, setTwin] = useState(false)
  const replaySlots = useRef({})
  const [replay, replayMachine] = useState('')
  const [diffFilter, changeDiff] = useState(0)
  const [radial, setRadial] = useState(false)
  const network = useMemo(() => topology(items, edges), [items, edges])
  const records = useMemo(() => inventory(items, edges), [items, edges])
  const overview = useMemo(
    () =>
      catalog
        ? {
            ...network,
            links: records.links.map(
              (l): NetLink => ({
                ...l,
                kind: 'route',
                evidence: l.kind === 'overlay' ? 'config' : 'registry',
                detail:
                  l.kind === 'overlay'
                    ? 'Логический путь между машинами. Физический маршрут и тип соединения неизвестны.'
                    : 'В источнике указана физическая связь между устройствами.',
              }),
            ),
          }
        : network,
    [network, records, catalog],
  )
  const [view, move] = useState(blank)
  const [iso, setIso] = useState(!flat)
  const prior = useRef({ view: blank, iso: !flat, catalog: false })
  const previousFan = useRef({ view: blank, iso: false })
  const [host, setHost] = useState('')
  const [orbit, rotate] = useState(false)
  const [zone, filter] = useState('')
  const [id, pick] = useState('')
  const [edge, inspect] = useState<NetLink>()
  const [hover, preview] = useState('')
  const panel = useRef<HTMLDivElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const map = useRef<SVGSVGElement>(null)
  const drag = useRef<{
    x: number
    y: number
    start: typeof blank
    rotate: boolean
    moved: boolean
  } | null>(null)
  const small = size.w < 730
  const w = small ? size.w : size.w - 310,
    h = small ? size.h * 0.57 : size.h
  const layout = useMemo(() => {
    const list = items.filter((n) => n.layer !== 2)
    if (network.links.some((l) => l.to === cloud))
      list.push({
        id: cloud,
        label: 'Cloud API',
        group: 'external',
        source: 'Внешние провайдеры · агрегировано',
        layer: 1,
        x: 230,
        y: 230,
        z: 0,
      })
    if (radial) return fabric(list, network.links).filter((n) => !catalog || n.layer === 0)
    if (catalog)
      return list
        .filter((n) => n.layer === 0)
        .map((n, i, all) => {
          if (carpet) return { ...n, x: n.x * 1.75, y: n.y * 1.75, z: 0 }
          const cols = Math.ceil(all.length / 2)
          return { ...n, x: ((i % cols) - (cols - 1) / 2) * 146, y: i < cols ? -94 : 94, z: 0 }
        })
    if (carpet) return list
    return [0, 1].flatMap((layer) => {
      const group = list.filter((n) => n.layer === layer)
      const cols = Math.max(1, Math.ceil(group.length / 2))
      return group.map((n, i) => ({
        ...n,
        x: ((i % cols) - (cols - 1) / 2) * 132,
        y: (layer ? -190 : 70) + Math.floor(i / cols) * 118,
        z: layer ? 70 : -70,
      }))
    })
  }, [items, network, carpet, radial, catalog])
  const fan = useMemo(
    () => (radial && !catalog && host ? fabricGroup(host, layout, overview.links) : undefined),
    [radial, catalog, host, layout, overview],
  )
  const nodes = fan?.nodes ?? layout
  const scenario = useScenario(layout, network.links)
  const simulation = twin ? scenario.result : undefined
  const model = fan ? { ...overview, links: fan.links } : overview
  const selected = nodes.find((n) => n.id === id)
  const area = model.zones.find((z) => z.id === zone)
  const camera = {
    ...initial,
    tilt: iso ? 0.77 : 0,
    yaw: (carpet && !radial ? initial.yaw : 0) + view.yaw,
    scale:
      (radial
        ? fabricScale(nodes, view.yaw, w, h)
        : Math.max(0.19, Math.min((w - 125) / (carpet ? 665 : 675), (h - 170) / (carpet ? 555 : 395)))) *
      view.zoom,
  }
  function switchProjection(next: boolean) {
    const pivot = selected ?? nodes.find((n) => n.id === edge?.from)
    const autoFit = radial && view.zoom === 1 && view.x === 0 && view.y === 0
    if (pivot && !autoFit) {
      const y = project(pivot, camera).y - project(pivot, { ...camera, tilt: next ? 0.77 : 0 }).y
      move((v) => ({ ...v, y: v.y + y }))
    }
    setIso(next)
  }
  const coords = new Map(nodes.map((n) => [n.id, project(n, camera)]))
  const placements = (key: string) => model.links.filter((l) => l.kind === 'placement' && l.from === key)
  const label = (key: string) => nodes.find((n) => n.id === key)?.label ?? key
  const active = hover || id
  const rows = diff ? networkDiff(items, network.links, live, activity) : []
  const narrowed = diff && diffFilter !== 0 && !active && !edge
  const shown = rows.filter((r) => includesDiff(r, diffFilter))
  const subset = new Set(shown.flatMap((r) => [r.node.id, ...r.hosts, r.target]))
  const near = (l: NetLink) =>
    narrowed
      ? subset.has(l.from) && subset.has(l.to)
      : !hover && edge
        ? edge === l || (l.kind === 'placement' && (l.from === edge.from || l.from === edge.to))
        : active
          ? l.from === active || l.to === active
          : !area || area.ids.includes(l.from) || area.ids.includes(l.to)
  const visible = new Set(model.links.filter(near).flatMap((l) => [l.from, l.to]))
  if (simulation) {
    for (const l of simulation.blocked) {
      visible.add(l.from)
      visible.add(l.to)
    }
    for (const links of simulation.alternatives.values())
      for (const l of links) {
        visible.add(l.from)
        visible.add(l.to)
      }
  }
  if (diff && active)
    for (const r of rows) {
      if (r.node.id === active && r.target) visible.add(r.target)
      if (r.target === active || r.readings.some((s) => s.host === active)) visible.add(r.node.id)
    }
  const lit = (key: string) =>
    narrowed
      ? subset.has(key)
      : active === key || visible.has(key) || (!active && !edge && (!area || area.ids.includes(key)))
  function select(node = '', link?: NetLink, region = '') {
    map.current?.focus({ preventScroll: true })
    pick(node)
    inspect(link)
    filter(region)
    preview('')
    panel.current?.scrollTo(0, 0)
  }
  function openFan(key: string) {
    previousFan.current = { view, iso }
    setHost(key)
    move(blank)
    select()
  }
  function overviewMap() {
    if (fan) {
      setHost('')
      move(previousFan.current.view)
      setIso(previousFan.current.iso)
    }
    select()
  }
  useEffect(() => {
    const el = map.current!
    el.focus()
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const dx = e.deltaX,
        dy = e.deltaY
      if (!e.ctrlKey && (orbit || e.shiftKey || Math.abs(dx) > Math.abs(dy))) {
        move((v) => ({ ...v, yaw: v.yaw + (dx || dy) * 0.005 }))
        return
      }
      const box = el.getBoundingClientRect()
      const x = e.clientX - box.left - box.width / 2,
        y = e.clientY - box.top - box.height / 2
      move((v) => {
        const zoom = clamp(v.zoom * Math.exp(-dy * 0.0025), 0.5, 5)
        return { ...v, zoom, x: x + ((v.x - x) * zoom) / v.zoom, y: y + ((v.y - y) * zoom) / v.zoom }
      })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [orbit])
  const routes = model.links.filter((l) => l.kind !== 'placement')
  const device = records.devices.find((d) => d.id === id)
  const hubs = new Set(network.links.filter((l) => l.kind === 'placement').map((l) => l.to))
  const places = model.links.filter((l) => l.kind === 'placement')
  const row = (l: NetLink) => (
    <button key={[l.from, l.to, l.label].join('/')} onClick={() => select('', l)}>
      <i className={'net-line ' + l.kind} />
      <span>
        {l.label}
        <small>
          <ProjectMark id={l.from} />{short(label(l.from))} → <ProjectMark id={l.to} />{l.to === l.from ? 'loopback' : short(label(l.to))}
        </small>
      </span>
    </button>
  )
  const nodeRow = (key: string) => (
    <button key={key} onClick={() => select(key)}>
      {label(key)} ↗
    </button>
  )
  const boxes: { x: number; y: number; r: number }[] = []
  const order = [...nodes].sort(
    (a, b) => Number(b.id === active) - Number(a.id === active) || Number(lit(b.id)) - Number(lit(a.id)),
  )
  return (
    <>
      <div
        inert={!!replay}
        style={replay ? { visibility: 'hidden' } : undefined}
        role="dialog"
        aria-modal="true"
        aria-label="Network Lens"
        className={(radial ? 'network fabric-view' : 'network') + (twin ? ' twin-mode' : '')}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') fan ? overviewMap() : close()
        }}
      >
        <div className="net-map" style={{ width: w, height: h }}>
          {carpet && !radial && !catalog && (
            <div
              className="net-back"
              style={{ transform: 'translate(' + view.x + 'px,' + view.y + 'px)' }}
            >
              <Carpet camera={camera} items={items} size={{ w, h }} />
            </div>
          )}
          <svg
            ref={map}
            width={w}
            height={h}
            tabIndex={0}
            aria-label="Карта размещения и маршрутов"
            style={{ cursor: orbit ? 'move' : 'grab' }}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              const t = e.target as Element
              t.setPointerCapture(e.pointerId)
              drag.current = {
                start: view,
                x: e.clientX,
                y: e.clientY,
                rotate: orbit || e.button === 2 || e.shiftKey,
                moved: false,
              }
            }}
            onPointerMove={(e) => {
              const d = drag.current
              if (!d) return
              const x = e.clientX - d.x,
                y = e.clientY - d.y
              if (Math.hypot(x, y) < 4 && !d.moved) return
              d.moved = true
              move(
                d.rotate
                  ? { ...d.start, yaw: d.start.yaw + x * 0.008 }
                  : { ...d.start, x: d.start.x + x, y: d.start.y + y },
              )
            }}
            onLostPointerCapture={() => {
              drag.current = null
            }}
            onPointerUp={(e) => {
              if (!drag.current || drag.current.moved) return
              const target = (e.target as Element).closest<SVGElement>('[data-key],[data-link]')
              if (target?.dataset.link !== undefined)
                select('', model.links[Number(target.dataset.link)])
              else select(target?.dataset.key)
            }}
          >
            <defs>
              <marker id="net-end" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0 0L6 3L0 6Z" fill="currentColor" />
              </marker>
            </defs>
            <g transform={'translate(' + (w / 2 + view.x) + ' ' + (h / 2 + view.y) + ')'}>
              {model.links.map((l, i) => {
                const a = coords.get(l.from),
                  b = coords.get(l.to)
                if (!a || !b) return null
                const d = wire(a, b, coords)
                const broken =
                  simulation &&
                  (simulation.blocked.has(l) ||
                    (l.kind === 'placement' &&
                      (simulation.down.has(l.to) || simulation.down.has(l.from))))
                const backup = simulation?.alternatives.get(l.from)?.includes(l)
                return (
                  <g
                    key={i}
                    className={
                      'net-wire ' + l.kind + (broken ? ' twin-broken' : backup ? ' twin-backup' : '')
                    }
                    data-link={i}
                    opacity={near(l) || broken || backup ? 1 : 0.09}
                  >
                    <title>{l.label}</title>
                    <path d={d} className="net-hit" />
                    <path d={d} strokeWidth={edge === l ? 3 : 1.65} markerEnd="url(#net-end)" />
                  </g>
                )
              })}
              {order.map((n) => {
                const { x, y } = coords.get(n.id)!
                const text = short(n.label),
                  r = text.length * 3.3 + 6
                const status =
                  live && !diff && !twin ? observe(n.id, network.links, activity).state : null
                const impact = simulation?.down.has(n.id)
                  ? 'down'
                  : simulation?.affected.has(n.id)
                    ? 'affected'
                    : simulation?.uncertain.has(n.id)
                      ? 'unknown'
                      : undefined
                const comparison = rows.find((r) => r.node.id === n.id)
                const role = model.zones.find((z) => z.ids.includes(n.id))?.id ?? 'unknown'
                const dy = [31, -25, 48, -43].find(
                  (offset) =>
                    boxes.every((b) => Math.abs(b.y - y - offset) > 16 || Math.abs(b.x - x) > b.r + r) &&
                    nodes.every((other) => {
                      const p = coords.get(other.id)!
                      return Math.abs(p.x - x) > r + 12 || Math.abs(p.y - y - offset) > 21
                    }),
                )
                if (dy) boxes.push({ x, y: y + dy, r })
                return (
                  <g
                    key={n.id}
                    className={'net-dot net-' + role + (hubs.has(n.id) ? ' net-hub' : '')}
                    data-key={n.id}
                    data-impact={impact}
                    transform={'translate(' + x + ' ' + y + ')'}
                    opacity={lit(n.id) || impact === 'down' || impact === 'affected' ? 1 : 0.15}
                    onPointerEnter={() => preview(n.id)}
                    onPointerLeave={() => preview('')}
                  >
                    <title>
                      {n.label}
                      {comparison ? ' · ' + verdict[comparison.state] : ''}
                    </title>
                    {comparison && (
                      <circle
                        r={16}
                        className={'diff-ring diff-' + comparison.state}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                      />
                    )}
                    {radial && records.devices.find((d) => d.id === n.id)?.note && (
                      <path d="M10 -17h8v8" className="net-annotation" fill="none" strokeWidth="2.5" />
                    )}
                    {radial && hubs.has(n.id) && (
                      <circle r={20} fill="none" stroke="currentColor" opacity=".7" />
                    )}
                    <circle r={active === n.id ? 23 : 18} fill="currentColor" opacity=".13" />
                    <rect
                      x="-11"
                      y="-11"
                      width="22"
                      height="22"
                      rx={n.layer === 0 ? 5 : 11}
                      fill="white"
                      stroke="currentColor"
                      strokeWidth={id === n.id ? 3 : 1.6}
                    />
                    <path
                      d={
                        n.id === cloud
                          ? 'M-6 2h12M-3 -2h6'
                          : n.layer === 0
                            ? 'M-6 -3h12M-6 3h12'
                            : 'M0 -5L5 0L0 5L-5 0Z'
                      }
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    />
                    {impact && (
                      <g className="twin-mark" pointerEvents="none">
                        <circle r="16" stroke="currentColor" strokeWidth="2" fill="none" />
                        {impact === 'down' && (
                          <path d="M-10 -10L10 10M-10 10L10 -10" stroke="currentColor" strokeWidth="3" />
                        )}
                      </g>
                    )}
                    {status && (
                      <g className={'obs-' + status} data-observation={status} pointerEvents="none">
                        <circle cx="-13" cy="-12" r="5.5" className={'obs-mark obs-' + status} />
                        {(status === 'pass' || status === 'fail') && (
                          <path
                            d={status === 'pass' ? 'M-16 -12l2 2 4 -4' : 'M-15 -14l4 4m0 -4l-4 4'}
                            stroke="currentColor"
                            strokeWidth="1.3"
                            fill="none"
                            className="obs-symbol"
                          />
                        )}
                      </g>
                    )}
                    {dy && lit(n.id) && (
                      <text y={dy} textAnchor="middle">
                        {text}
                      </text>
                    )}
                  </g>
                )
              })}
            </g>
          </svg>
          {twin && (
            <div className="twin-flag">
              {scenario.compare ? 'Исходный снимок' : 'Симуляция · ' + scenario.count}
            </div>
          )}
          <header>
            <button onClick={close} title="Вернуться в Lab View">
              <ArrowLeft size={16} />
              Lab View
            </button>
            <strong>Network Lens</strong>
            <button
              aria-pressed={radial}
              title="Радиальная схема размещения"
              onClick={() => {
                if (fan) {
                  setHost('')
                  select()
                }
                if (!radial) prior.current = { view, iso, catalog }
                move(radial && prior.current.catalog === catalog ? prior.current.view : blank)
                setIso(radial ? prior.current.iso : false)
                setRadial(!radial)
              }}
            >
              Fabric
            </button>
          </header>
          <footer>
            <button aria-pressed={!iso} onClick={() => switchProjection(false)}>
              2D
            </button>
            <button aria-pressed={iso} onClick={() => switchProjection(true)}>
              ISO
            </button>
            <button aria-pressed={orbit} onClick={() => rotate(!orbit)}>
              <Rotate3d size={16} />
              Вращение
            </button>
            <button title="Вписать сеть" onClick={() => move(blank)}>
              <Crosshair size={15} />
            </button>
          </footer>
        </div>
        <div className="net-panel" ref={panel}>
          <div className="obs-line">
            <small>NETWORK LENS · {twin ? 'WHAT IF' : live ? '15 С' : 'СНИМОК'}</small>
            {!twin && (
              <button className="obs-toggle" onClick={toggleLive} aria-pressed={live}>
                Live
              </button>
            )}
          </div>
          <div className="inv-toggle">
            {['Схема', 'Inventory', 'Diff', 'What If'].map((title, i) => (
              <button
                key={title}
                aria-pressed={(twin ? 3 : diff ? 2 : catalog ? 1 : 0) === i}
                onClick={() => {
                  select()
                  setHost('')
                  move(blank)
                  setCatalog(i === 1)
                  setDiff(i === 2)
                  setTwin(i === 3)
                  changeDiff(0)
                }}
              >
                {title}
              </button>
            ))}
          </div>
          {radial && !twin && <small className="inv-caption">FABRIC　◎ хост　⌝ есть примечание</small>}
          {!twin && (edge || selected || area || fan) && (
            <button className="net-return" onClick={overviewMap}>
              ← Вся сеть
            </button>
          )}
          {fan && (selected || edge) && (
            <button onClick={() => select()}>← Группа · {short(label(host))}</button>
          )}
          {live && !diff && !twin && (
            <Observability
              data={activity}
              history={history}
              links={network.links}
              focus={selected ? [id] : edge ? [...new Set([edge.from, edge.to])] : fan ? [host] : []}
            />
          )}
          {live && !diff && !twin && edge && (
            <small>
              {edge.kind === 'local'
                ? 'Показана проверка Gateway. Для локального Caption на edge данных нет.'
                : 'Данные конечных узлов. Задержка пути не измерялась.'}
            </small>
          )}
          {twin ? (
            <TwinPanel
              replay={(machine) => {
                returnFocus.current = document.activeElement as HTMLElement
                replayMachine(machine)
              }}
              scenario={scenario}
              nodes={nodes}
              links={network.links}
              selected={selected}
              edge={edge}
              select={select}
              label={label}
            />
          ) : diff ? (
            <DiffPanel
              rows={rows}
              live={live}
              links={network.links}
              filter={diffFilter}
              change={changeDiff}
              select={select}
              edge={edge}
              id={id}
              label={label}
            />
          ) : edge ? (
            <>
              <h3>{edge.label}</h3>
              <strong>{evidence[edge.evidence]}</strong>
              <p>{edge.detail}</p>
              {edge.conflict && <p className="net-note">{edge.conflict}</p>}
              <small>{edge.source}</small>
              <h4>Откуда</h4>
              {nodeRow(edge.from)}
              {edge.kind !== 'placement' && placements(edge.from).map(row)}
              <h4>Куда</h4>
              {edge.kind === 'local' ? <p>Captioning на машине шлюза</p> : nodeRow(edge.to)}
              {edge.kind !== 'local' && placements(edge.to).map(row)}
            </>
          ) : selected ? (
            <>
              <h3>{selected.label}</h3>
              <p>
                {model.zones.find((z) => z.ids.includes(id))?.label} ·{' '}
                {id === cloud ? 'Внешний сервис' : selected.layer ? 'Нагрузка' : 'Машина'}
              </p>
              <small>{selected.source}</small>
              {radial && !catalog && !fan && hubs.has(id) && (
                <button className="fan-action" onClick={() => openFan(id)}>
                  Фокус на группе ↗
                </button>
              )}
              {device &&
                (catalog ? (
                  <DeviceFacts device={device} />
                ) : (
                  <>
                    {device.note && <p className="net-note">{device.note.label}</p>}
                    <button
                      onClick={() => {
                        setCatalog(true)
                        setHost('')
                        move(blank)
                        select(id)
                      }}
                    >
                      Inventory ↗
                    </button>
                  </>
                ))}
              {model.gaps.includes(id) && <p>Размещение не подтверждено.</p>}
              <h4>{fan ? 'Связи в группе' : 'Связи узла'}</h4>
              {model.links.filter((l) => l.from === id || l.to === id).map(row)}
              {!model.links.some((l) => l.from === id || l.to === id) && (
                <p>В снимке нет связей. Состояние узла неизвестно.</p>
              )}
            </>
          ) : area ? (
            <>
              <h3>{area.label}</h3>
              <small>{area.source}</small>
              <h4>Узлы · {area.ids.length}</h4>
              {area.ids.map(nodeRow)}
            </>
          ) : fan ? (
            <>
              <h3>{label(host)}</h3>
              <p>В центре — машина. Вокруг неё расположены нагрузки по реестру.</p>
              <h4>На машине · {fan.local.size}</h4>
              {[...fan.local].map(nodeRow)}
              <h4>Маршруты · {routes.length}</h4>
              {routes.map(row)}
              {!routes.length && <p>В снимке нет прямых маршрутов для этой группы.</p>}
              {!!fan.peers.size && (
                <>
                  <h4>Соседние сервисы</h4>
                  {[...fan.peers].map(nodeRow)}
                </>
              )}
            </>
          ) : catalog ? (
            <InventoryPanel
              devices={records.devices}
              links={records.links}
              label={label}
              visit={(key) => select(key)}
              inspect={(i) => select('', model.links[i])}
            />
          ) : (
            <>
              <h3>Топология лабы</h3>
              <p>
                □ Машины · {nodes.filter((n) => !n.layer).length}　○ Нагрузки ·{' '}
                {nodes.filter((n) => n.layer && n.id !== cloud).length}
              </p>
              <h4>Маршруты · {routes.length}</h4>
              {routes.map(row)}
              {routes.length === 0 && <p>Нет подтверждённых путей.</p>}
              <small>Пунктир · нагрузка → машина</small>
              {radial && (
                <>
                  <h4>Группы по хостам · {hubs.size}</h4>
                  <div className="fan-list">
                    {[...hubs].map((key) => (
                      <button key={key} onClick={() => openFan(key)} title={label(key)}>
                        {short(label(key))} <small>{places.filter((l) => l.to === key).length} ↗</small>
                      </button>
                    ))}
                  </div>
                </>
              )}
              <h4>Логические зоны</h4>
              {model.zones.map((z) => (
                <button key={z.id} onClick={() => select('', undefined, z.id)}>
                  <i className={'net-zone net-' + z.id} />
                  {z.label}
                  <small>{z.ids.length}</small>
                </button>
              ))}
              <p>Цвет показывает группу размещения. Границы подсетей неизвестны.</p>
              <details>
                <summary>Размещение · {places.length}</summary>
                {places.map(row)}
              </details>
              <h4>Без подтверждённой машины · {model.gaps.length}</h4>
              {model.gaps.map(nodeRow)}
              <p>Проекты скрыты. Снимок не связывает вызовы кода с сетевыми маршрутами.</p>
            </>
          )}
        </div>
      </div>
      {replay && (
        <Timeline
          machine={replay}
          carpet={false}
          startingCamera={{ ...initial, tilt: iso ? initial.tilt : 0 }}
          current={items}
          slots={replaySlots.current}
          size={size}
          samples={[]}
          live={false}
          enable={() => {}}
          close={() => {
            replayMachine('')
            requestAnimationFrame(() => returnFocus.current?.focus({ preventScroll: true }))
          }}
        />
      )}
    </>
  )
}
