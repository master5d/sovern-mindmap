import { useLayoutEffect, useRef } from 'react'
import { clamp, project, type Camera, type Item } from '../lab/geometry'
import type { LiveData } from './live'

interface Props {
  items: Item[]
  camera: Camera
  size: { w: number; h: number }
  layer: number
  selected: string
  data: LiveData
}

const duration = 900
const turn = Math.PI * 2

// Group all client types at an endpoint pair. Heartbeats and client changes
// at constant occupancy must not make a project appear newly active.
function counts(rows: LiveData['sessions']) {
  const pairs = new Map<string, { machine: string; project: string; count: number }>()
  for (const { machine, project, count } of rows ?? []) {
    if (!machine) continue
    const key = machine + '→' + project
    pairs.set(key, { machine, project, count: (pairs.get(key)?.count ?? 0) + count })
  }
  return pairs
}

interface Pulse {
  machine: string
  project: string
}

export function LiveOverlay({ items, camera, size, layer, selected, data }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const previous = useRef<LiveData['sessions']>(null)
  const pulse = useRef<{ start: number; paths: Pulse[] }>({ start: 0, paths: [] })
  useLayoutEffect(() => {
    const old = previous.current
    previous.current = data.sessions
    const paths: Pulse[] = []
    if (
      old &&
      data.sessions &&
      !document.hidden &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      const before = counts(old)
      for (const [key, pair] of counts(data.sessions)) {
        if (pair.count > (before.get(key)?.count ?? 0)) paths.push(pair)
      }
    }
    pulse.current = { start: performance.now(), paths }
  }, [data.sessions])

  useLayoutEffect(() => {
    const el = canvas.current!
    const style = getComputedStyle(el)
    const color = (token: string) => style.getPropertyValue('--lab-live-' + token).trim()
    const blue = color('session')
    const green = color('fresh')
    const grey = color('unknown')
    const ctx = el.getContext('2d')
    if (!ctx) return
    const { w, h } = size
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const width = Math.round(w * dpr),
      height = Math.round(h * dpr)
    if (el.width !== width || el.height !== height) {
      el.width = width
      el.height = height
    }
    ctx.setTransform(dpr, 0, 0, dpr, width / 2, height / 2)
    ctx.font = '600 10px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const positions = new Map<string, { x: number; y: number; r: number }>()
    for (const item of items) {
      if (item.layer === 1 || (layer >= 0 && item.layer !== layer)) continue
      const r = clamp(camera.scale * (item.layer === 0 ? 23 : 16), 4, 105)
      positions.set(item.id, { ...project(item, camera), r })
    }
    const filter = selected.startsWith('project:')
    const accepts = (id: string) => !filter || selected === id
    const projects = new Map<string, number>()
    const machines = new Set<string>()
    for (const row of data.sessions ?? []) {
      if (!accepts(row.project)) continue
      projects.set(row.project, (projects.get(row.project) ?? 0) + row.count)
      if (row.machine) machines.add(row.machine)
    }
    const fresh = new Set(data.nodes?.filter((n) => n.fresh).map((n) => n.machine))
    const circle = (x: number, y: number, r: number, fill: string, edge: string, line = 1.2) => {
      ctx.beginPath()
      ctx.arc(x, y, r, 0, turn)
      if (fill) {
        ctx.fillStyle = fill
        ctx.fill()
      }
      ctx.strokeStyle = edge
      ctx.lineWidth = line
      ctx.stroke()
    }
    const { start, paths } = pulse.current
    const active = paths.filter(
      (p) => accepts(p.project) && positions.has(p.machine) && positions.has(p.project),
    )
    let frame = 0
    const draw = (now: number) => {
      ctx.clearRect(-width / (2 * dpr), -height / (2 * dpr), width / dpr, height / dpr)
      const t = clamp((now - start) / duration, 0, 1)
      if (active.length && t < 1 && !document.hidden) {
        for (const path of active) {
          const from = positions.get(path.machine)!,
            to = positions.get(path.project)!
          const x = from.x + t * (to.x - from.x)
          const y = from.y + t * (to.y - from.y) - 32 * Math.sin(t * Math.PI)
          circle(x, y, 7, color('halo'), color('rim'))
          circle(x, y, 3.5, blue, 'white')
        }
        frame = requestAnimationFrame(draw)
      }
      for (const [id, { x, y, r }] of positions) {
        const radius = r + 2
        const offset = radius * Math.SQRT1_2
        if (id.startsWith('machine:')) {
          const linked = filter && machines.has(id)
          if (linked) circle(x, y, radius, color('linked'), blue, 2)
          ctx.globalAlpha = filter && !linked ? 0.3 : 1
          if (fresh.has(id)) circle(x + offset, y - offset, 4, green, 'white', 1.5)
          else circle(x + offset, y - offset, 3.5, 'white', grey)
          ctx.globalAlpha = 1
        }
        const count = projects.get(id)
        if (!count) continue
        circle(x, y, radius, '', blue)
        const dots = Math.min(count, 8)
        for (let i = 0; i < dots; i++) {
          const angle = Math.PI * (1 + (i - (dots - 1) / 2) / 8)
          circle(x + radius * Math.cos(angle), y + radius * Math.sin(angle), 2.7, blue, 'white')
        }
        circle(x + offset, y - offset, count > 9 ? 10 : 8, blue, 'white', 1.5)
        ctx.fillStyle = 'white'
        ctx.fillText(String(count), x + offset, y - offset, 17)
      }
    }
    draw(performance.now())
    return () => cancelAnimationFrame(frame)
  }, [items, camera, size, layer, selected, data])

  return (
    <canvas
      ref={canvas}
      className="lab-live-overlay"
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    />
  )
}
