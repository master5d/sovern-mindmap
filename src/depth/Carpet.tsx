import { useLayoutEffect, useRef } from 'react'
import type { Camera, Item } from '../lab/geometry'
import { pillarPath } from './ornament'
import { tapestry } from './weave'
import { pillars } from './pillars'
import './carpet.css'

export type Axis = { pillar: number; section: number }
export function Carpet({
  items,
  camera,
  size,
  layer = -1,
  pillar = -1,
  progress = 1,
}: {
  items: Item[]
  camera: Camera
  size: { w: number; h: number }
  layer?: number
  pillar?: number
  progress?: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = ref.current!
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const width = Math.round(size.w * dpr),
      height = Math.round(size.h * dpr)
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    tapestry(canvas.getContext('2d')!, items, camera, size.w, size.h, dpr, layer, pillar, progress)
  }, [items, camera, size, layer, pillar, progress])
  return <canvas aria-hidden="true" ref={ref} className="carpet-art" />
}
export function PillarTabs({ axis, choose }: { axis: Axis | null; choose: (a: Axis) => void }) {
  return (
    <div className="pillar-tabs" role="group" aria-label="Core Pillars">
      {['Intent', 'Principles', 'Roadmap'].map((label, i) => (
        <button
          key={label}
          aria-pressed={axis?.pillar === i}
          onClick={() => choose({ pillar: i, section: -1 })}
        >
          <span aria-hidden="true"><svg width="17" height="17" viewBox="-10 -10 20 20">
            <polygon points={pillarPath(i, 9).join(' ')} stroke="currentColor" strokeWidth="1.35"
              fill="none" strokeDasharray={i === 2 ? '3 1' : undefined} />
          </svg></span>
          {label}
          {i === 2 && <small>Draft</small>}
        </button>
      ))}
    </div>
  )
}
export function NodeBasis({ id, choose }: { id: string; choose: (a: Axis) => void }) {
  const matches = pillars.flatMap((p, pillar) =>
    p.sections.flatMap((s, section) =>
      s.bindings.some((b) => b.id === id) ? [{ pillar, section, title: p.name + ' · ' + s.title }] : [],
    ),
  )
  return (
    <details className="node-basis">
      <summary>Core Pillars · {matches.length}</summary>
      {matches.length ? (
        matches.map(({ title, ...a }) => (
          <button key={title} onClick={() => choose(a)}>
            {title}
          </button>
        ))
      ) : (
        <p>Подтверждённых привязок пока нет.</p>
      )}
    </details>
  )
}
export function PillarPanel({
  axis,
  choose,
  items,
  visit,
}: {
  axis: Axis
  choose: (a: Axis) => void
  items: Item[]
  visit: (n: Item) => void
}) {
  const p = pillars[axis.pillar]
  const current = p.sections[axis.section]
  const bound = current?.bindings.filter((b) => items.some((n) => n.id === b.id))
  return (
    <div className="pillar-panel">
      <small>Core Pillars / {p.status}</small>
      <h3>{p.name}</h3>
      <p>{p.description}</p>
      {p.sections.map((s, i) => (
        <button
          key={s.title}
          aria-pressed={axis.section === i}
          onClick={() => choose({ ...axis, section: axis.section === i ? -1 : i })}
        >
          {s.title}
        </button>
      ))}
      {current && (
        <>
          <p>{current.summary}</p>
          <h4>Привязки · {bound?.length}</h4>
          {bound?.length ? (
            bound.map((b) => {
              const n = items.find((n) => n.id === b.id)!
              return (
                <div key={b.id + b.source}>
                  <button onClick={() => visit(n)}>{n.label} ↗</button>
                  <p>{b.reason}</p>
                  <small>{b.source}</small>
                </div>
              )
            })
          ) : (
            <p>В этом снимке нет подтверждённых привязок.</p>
          )}
        </>
      )}
      <div className="pillar-source">
        <small>{p.source}</small>
        <small>{p.revision}</small>
      </div>
    </div>
  )
}
