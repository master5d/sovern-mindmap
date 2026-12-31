import { ProjectMark, RouteMark } from './ProjectMark'
import { useLayoutEffect, useRef } from 'react'
import { evidencePath } from './evidence'
import { type Explore, type Route, routeKey } from './routes'
import type { Item, Link } from '../lab/geometry'

interface Props {
  highlight: string
  preview: (key: string) => void
  pin: (edge: Link) => void
  open: (edge: Link) => void
  busy: boolean
  status: string
  source: Item
  items: Item[]
  links: Link[]
  explore: Explore | null
  route?: Route
  choose: (o: Explore | null) => void
  visit: (n: Item) => void
}
export function ProjectRoutes({
  highlight,
  preview,
  pin,
  open,
  busy,
  status,
  source,
  items,
  links,
  explore,
  route,
  choose,
  visit,
}: Props) {
  const active = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [explore?.pinned, status])
  const byId = new Map(items.map((n) => [n.id, n]))
  const name = (id: string) => byId.get(id)?.label ?? id
  const mode = explore?.mode
  const trace = mode === 'Trace'
  const target = explore?.target
  const candidates = items
    .filter((n) => n.layer === 2 && n.id !== source.id)
    .sort(
      (a, b) =>
        (route?.distance.get(a.id) ?? Infinity) - (route?.distance.get(b.id) ?? Infinity) ||
        a.label.localeCompare(b.label, 'en'),
    )
  return (
    <div className="project-routes">
      <div role="group" aria-label="Связи проектов" className="route-tabs">
        {(['Dependencies', 'Impact', 'Trace'] as const).map((m) => (
          <button
            key={m}
            aria-pressed={mode === m}
            onClick={() => choose(mode === m ? null : { mode: m })}
          >
            {m}
          </button>
        ))}
      </div>
      {trace && (
        <>
          <label>
            Куда
            <select
              aria-label="Цель маршрута"
              value={target ?? ''}
              onChange={(e) => choose({ mode: 'Trace', target: e.target.value || undefined })}
            >
              <option value="">Выбери проект</option>
              {candidates.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label}
                  {route?.distance.has(n.id) ? ' · ' + route.distance.get(n.id) : ''}
                </option>
              ))}
            </select>
          </label>
          {!target && (
            <p>Выбери второй проект на карте или в списке. Число рядом с именем — длина пути.</p>
          )}
          {target && (
            <button onClick={() => visit(byId.get(target)!)}>Перейти в {name(target)} ↗</button>
          )}
        </>
      )}
      {route && (
        <>
          {!trace && (
            <p>
              {mode === 'Impact'
                ? 'Возможное влияние на потребителей'
                : 'Прямые и косвенные зависимости'}{' '}
              · {route.distance.size - 1}
            </p>
          )}
          {route.edges.length === 0 && (!trace || target) && (
            <p role="status">
              {trace
                ? 'В этом направлении нет подтверждённого пути.'
                : 'В снимке нет подтверждённых связей в этом направлении.'}
            </p>
          )}
          {route.edges.map((edge, i) => {
            const key = routeKey(edge)
            const pinned = key === explore?.pinned
            const consumer = byId.get(edge.from)!
            const dest = mode === 'Impact' ? edge.from : edge.to
            return (
              <div
                key={key}
                ref={pinned ? active : undefined}
                className="route-row"
                data-highlight={key === highlight}
                onMouseEnter={() => preview(key)}
                onMouseLeave={() => preview('')}
              >
                <button aria-pressed={pinned} onClick={() => pin(edge)}>
                  <small>
                    {trace
                      ? i + 1
                      : (route.distance.get(mode === 'Impact' ? edge.to : edge.from) ?? 0) + 1}
                  </small>
                  <span><ProjectMark id={edge.from} size={18} />{name(edge.from)} <RouteMark from={edge.from} to={edge.to} /> → <ProjectMark id={edge.to} size={18} />{name(edge.to)}</span>
                </button>
                {links
                  .filter((e) => e.kind !== 'mention' && routeKey(e) === routeKey(edge))
                  .map((e, j) => {
                    const result = evidencePath(consumer, e)
                    return (
                      <div key={j}>
                        {!pinned || 'reason' in result ? (
                          <small>
                            {e.kind} · {e.source}
                          </small>
                        ) : (
                          <button className="lab-source" disabled={busy} onClick={() => open(e)}>
                            <small>
                              {e.kind} · {e.source}
                            </small>
                            Открыть файл ↗
                          </button>
                        )}
                        {pinned && 'reason' in result && <p>{result.reason}</p>}
                      </div>
                    )
                  })}
                {pinned && (
                  <>
                    {status && <p role="status">{status}</p>}
                    <button onClick={() => visit(byId.get(dest)!)}>К проекту {name(dest)} ↗</button>
                  </>
                )}
              </div>
            )
          })}
          <button onClick={() => choose(null)}>Вернуться к проекту</button>
        </>
      )}
    </div>
  )
}
