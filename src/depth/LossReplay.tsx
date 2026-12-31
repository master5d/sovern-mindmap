import { project, clamp, type Camera, type Item } from '../lab/geometry'
import type { Moment } from './history'
import type { Loss } from './lossHistory'
import './lossReplay.css'

type Props = { frames: Moment[]; losses: Loss[]; index: number; go: (index: number) => void }
const date = (f: Moment) => new Date(f.at * 1000).toLocaleDateString('ru-RU')
function caption(l: Loss) {
  return l.state === 'known' ? String(l.lost.length) : l.state === 'absent' ? 'Нет машины' : 'Нет данных'
}
export function LossPanel({
  frames,
  losses,
  index,
  go,
  focus,
  selected,
}: Props & { focus: (n: Item) => void; selected?: Item }) {
  const loss = losses[index]
  const events = losses.map((l, i) => ({ l, i })).filter(({ l }) => l.event)
  const last = events.filter((e) => e.i <= index).pop()
  const prev = loss.previous
  const changed = loss.added.length + loss.released.length
  return (
    <div className="loss-panel">
      <div className="loss-count" data-state={loss.state}>
        <small>Потеря нагрузок · модель</small>
        <strong>{caption(loss)}</strong>
      </div>
      {loss.state === 'known' ? (
        <>
          {loss.lost.map((n) => (
            <button key={n.id} onClick={() => focus(n)}>
              {n.label}
            </button>
          ))}
          {prev === null ? (
            <p>Первый сопоставимый снимок.</p>
          ) : (
            <>
              <h4>К снимку {frames[prev].rev.slice(0, 8)}</h4>
              {prev !== index - 1 && <small>Между снимками есть пробел.</small>}
              {loss.added.map((n) => (
                <p key={n.id}>＋ {n.label}</p>
              ))}
              {loss.released.map((n) => {
                const move = loss.moved.find((m) => m.load.id === n.id)
                return (
                  <p key={n.id}>
                    − {n.label}
                    {move
                      ? ' → ' + move.host.label
                      : loss.unknown.some((x) => x.id === n.id)
                        ? ' · размещение неясно'
                        : ' · вне списка потерь'}
                  </p>
                )
              })}
              {!changed && <small>Состав потерь не изменился.</small>}
            </>
          )}
          <details>
            <summary>Неопределённость · {loss.unknown.length}</summary>
            <p>Нет однозначного размещения. В потери не включены.</p>
            {loss.unknown.map((n) => (
              <button key={n.id} onClick={() => focus(n)}>
                {n.label}
              </button>
            ))}
          </details>
        </>
      ) : (
        <p>
          {loss.state === 'missing'
            ? 'Для расчёта нужны оба реестра машин и нагрузок.'
            : 'Выбранной машины нет в этом снимке.'}
        </p>
      )}
      {selected && <small>Выбрано · {selected.label}</small>}
      <h4>Смена состава и границы данных</h4>
      {events.map(({ l, i }) => (
        <button key={i} aria-pressed={last?.i === i} data-revision={frames[i].rev} onClick={() => go(i)}>
          <span>{date(frames[i])}</span>
          <span>{caption(l)}</span>
        </button>
      ))}
      <p>
        Расчёт по host_now на дату коммита. Без современных маршрутов и Live. Это гипотеза об отказе, не
        журнал аварий.
      </p>
    </div>
  )
}
export function LossMarks({ losses, frames, index, go }: Props) {
  const max = Math.max(1, ...losses.map((l) => l.lost.length))
  return (
    <div className="loss-marks">
      {losses.map((l, i) =>
        l.event ? (
          <button
            key={i}
            style={{
              left: (100 * i) / Math.max(1, losses.length - 1) + '%',
              height: 12 + (12 * l.lost.length) / max,
            }}
            aria-pressed={i === index}
            title={date(frames[i]) + ' · ' + caption(l) + ' · ' + frames[i].rev.slice(0, 8)}
            onClick={() => go(i)}
            aria-label={'К изменению ' + frames[i].rev.slice(0, 8)}
          />
        ) : null,
      )}
    </div>
  )
}
export function LossOverlay({
  machine,
  loss,
  frame,
  camera,
  size,
}: {
  machine: string
  loss: Loss
  frame: Moment
  camera: Camera
  size: { w: number; h: number }
}) {
  const host = frame.items.find((n) => n.id === machine)
  if (!host || loss.state !== 'known') return null
  const a = project(host, camera)
  const radius = (n: Item) => clamp(camera.scale * (n.layer === 0 ? 23 : 19), 4, 105) + 5
  return (
    <svg aria-hidden="true" width={size.w} height={size.h} className="loss-map">
      <g
        transform={'translate(' + size.w / 2 + ' ' + size.h / 2 + ')'}
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
      >
        {loss.moved.map(({ load, host }) => {
          const from = project(load, camera),
            to = project(host, camera)
          return (
            <g key={load.id} className="loss-move">
              <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
              <circle cx={from.x} cy={from.y} r={radius(load)} />
              <circle cx={to.x} cy={to.y} r={radius(host)} />
            </g>
          )
        })}
        {loss.lost.map((n) => {
          const b = project(n, camera),
            dx = b.x - a.x,
            dy = b.y - a.y,
            d = Math.hypot(dx, dy)
          return (
            <g key={n.id} data-loss={n.id}>
              {d > radius(n) + radius(host) && (
                <line
                  x1={a.x + (dx * radius(host)) / d}
                  y1={a.y + (dy * radius(host)) / d}
                  x2={b.x - (dx * radius(n)) / d}
                  y2={b.y - (dy * radius(n)) / d}
                  strokeDasharray="4 5"
                />
              )}
              <circle cx={b.x} cy={b.y} r={radius(n)} />
            </g>
          )
        })}
        <circle cx={a.x} cy={a.y} r={radius(host)} />
        <path
          transform={'translate(' + a.x + ' ' + a.y + ')'}
          d="M-8 -8L8 8M-8 8L8 -8"
          strokeWidth="3"
        />
      </g>
    </svg>
  )
}
