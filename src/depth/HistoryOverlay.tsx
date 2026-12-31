import { MarksEnabled } from './ProjectMark'
import { useContext, useLayoutEffect, useRef } from 'react'
import { paintItem } from '../lab/scene'
import { clamp, project, type Camera, type Item } from '../lab/geometry'

interface Props {
  camera: Camera
  size: { w: number; h: number }
  added: Item[]
  removed: Item[]
  moves: { from: Item; to: Item; load: Item }[]
  selected: string
}

const duration = 360
const turn = 2 * Math.PI

export function HistoryOverlay({ camera, size, added, removed, moves, selected }: Props) {
  const marks = useContext(MarksEnabled)
  const canvas = useRef<HTMLCanvasElement>(null)
  const start = useRef(0)
  // Orbiting, sizing or focusing can recreate arrays without changing the event.
  const additions = JSON.stringify(added.map((n) => n.id))
  useLayoutEffect(() => {
    start.current = performance.now()
  }, [additions])

  useLayoutEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')
    if (!ctx) return
    const style = getComputedStyle(el)
    const color = (name: string) => style.getPropertyValue('--lab-history-' + name).trim()
    const blue = color('added')
    const grey = color('removed')
    const orange = color('moved')
    const paper = color('paper')
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const w = Math.round(size.w * dpr)
    const h = Math.round(size.h * dpr)
    if (el.width !== w || el.height !== h) {
      el.width = w
      el.height = h
    }
    ctx.setTransform(dpr, 0, 0, dpr, w / 2, h / 2)
    const radius = (n: Item) => clamp(camera.scale * [23, 19, 16][n.layer], 4, 105)
    const ring = (n: Item, r: number, stroke: string, dashed = false) => {
      const { x, y } = project(n, camera)
      ctx.beginPath()
      ctx.arc(x, y, r, 0, turn)
      ctx.setLineDash(dashed ? [4, 3] : [])
      ctx.strokeStyle = stroke
      ctx.lineWidth = n.id === selected ? 2.5 : 1.55
      ctx.stroke()
      ctx.setLineDash([])
    }
    const transfer = ({ from, to, load }: Props['moves'][number]) => {
      const a = project(from, camera)
      const b = project(to, camera)
      const dx = b.x - a.x
      const dy = b.y - a.y
      const d = Math.hypot(dx, dy)
      const focus = [load.id, from.id, to.id].includes(selected)
      ctx.globalAlpha = selected && !focus ? 0.35 : 1
      ring(load, radius(load) + 3, orange)
      ring(from, radius(from) + 5, orange, true)
      ring(to, radius(to) + 5, orange)
      if (d < 1) return
      // Use opposite bends for reciprocal moves. Terminate at the rim of each host.
      const bend = clamp(d * 0.3, 28, 110)
      const x = a.x + dx / 2 + (dy / d) * bend
      const y = a.y + dy / 2 - (dx / d) * bend
      const rim = (p: { x: number; y: number }, r: number) => {
        const t = Math.min(0.8, r / Math.hypot(x - p.x, y - p.y))
        return { x: p.x + (x - p.x) * t, y: p.y + (y - p.y) * t }
      }
      const tail = rim(a, radius(from) + 5)
      const tip = rim(b, radius(to) + 5)
      ctx.beginPath()
      ctx.moveTo(tail.x, tail.y)
      ctx.quadraticCurveTo(x, y, tip.x, tip.y)
      ctx.strokeStyle = paper
      ctx.lineWidth = 4
      ctx.stroke()
      ctx.strokeStyle = orange
      ctx.lineWidth = focus ? 2.4 : 1.6
      ctx.stroke()
      ctx.save()
      ctx.translate(tip.x, tip.y)
      ctx.rotate(Math.atan2(tip.y - y, tip.x - x))
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(-8, -3.5)
      ctx.lineTo(-8, 3.5)
      ctx.closePath()
      ctx.fillStyle = orange
      ctx.fill()
      ctx.restore()
    }
    let frame = 0
    const motion = added.length && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const draw = (now: number) => {
      ctx.clearRect(-w / (2 * dpr), -h / (2 * dpr), w / dpr, h / dpr)
      const t = motion && !document.hidden ? clamp((now - start.current) / duration, 0, 1) : 1
      const growth = 1 - (1 - t) ** 3
      for (const n of removed) {
        const { x, y } = project(n, camera)
        const r = radius(n)
        ctx.save()
        ctx.translate(x, y)
        ctx.globalAlpha = n.id === selected ? 0.55 : 0.28
        paintItem(ctx, n, r, marks)
        ctx.restore()
        ring(n, r + 3, grey, true)
        if (n.id === selected) {
          ctx.font = '11px Consolas, monospace'
          ctx.textAlign = 'center'
          ctx.fillStyle = grey
          ctx.fillRect(
            x - ctx.measureText(n.label).width / 2 - 5,
            y + r + 7,
            ctx.measureText(n.label).width + 10,
            17,
          )
          ctx.fillStyle = paper
          ctx.fillText(n.label, x, y + r + 19)
        }
      }
      for (const n of added) {
        const r = radius(n)
        if (t < 1) {
          // The complete glyph already exists on the underlying, interactive canvas.
          const { x, y } = project(n, camera)
          ctx.save()
          ctx.translate(x, y)
          ctx.beginPath()
          ctx.arc(0, 0, r + 1, 0, turn)
          ctx.fillStyle = paper
          ctx.fill()
          paintItem(ctx, n, r * growth, marks)
          ctx.restore()
        }
        ring(n, r * growth + 3, blue)
      }
      moves.forEach(transfer)
      ctx.globalAlpha = 1
      if (t < 1) frame = requestAnimationFrame(draw)
    }
    draw(performance.now())
    return () => cancelAnimationFrame(frame)
  }, [camera, size, added, removed, moves, selected, marks])

  return (
    <canvas
      ref={canvas}
      className="lab-history-overlay"
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    />
  )
}
