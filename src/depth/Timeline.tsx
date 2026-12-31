import { commitCount, commitEvolution, evolveHistory, type CommitLog } from './evolution'
import { ProjectMark, MarksEnabled } from './ProjectMark'
import { useContext } from 'react'
import type { CarpetPlan } from './spatial'
import { Carpet } from './Carpet'
import { carpetFit, changeTilt } from './weave'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Play, Pause, History, Crosshair, Rotate3d } from 'lucide-react'
import { fit, pan, project, initial, clamp, type Item, type Slots, type Camera } from '../lab/geometry'
import { scene } from '../lab/scene'
import { HistoryOverlay } from './HistoryOverlay'
import { LiveOverlay } from './LiveOverlay'
import { LivePanel } from './LivePanel'
import { loadHistory, structure, type HistoryData } from './history'
import { lossHistory } from './lossHistory'
import { LossPanel, LossOverlay, LossMarks } from './LossReplay'
import type { LiveData } from './live'
import './timeline.css'

interface Props {
  git?: CommitLog
  initialProject?: string
  moment?: number
  commitMoment?: number
  onMoment?: (index: number, total: number) => void
  onCommitMoment?: (index: number, total: number) => void
  machine?: string
  carpet: boolean
  startingCamera: Camera
  current: Item[]
  slots: Slots
  carpetPlan?: CarpetPlan
  size: { w: number; h: number }
  samples: LiveData[]
  live: boolean
  enable: () => void
  close: () => void
}
const date = (at: number) =>
  new Date(at * 1000).toLocaleString('ru-RU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
const empty: Item[] = []
export function Timeline({
  git,
  initialProject,
  moment,
  commitMoment,
  onMoment,
  onCommitMoment,
  machine,
  carpet,
  startingCamera,
  current,
  slots,
  carpetPlan,
  size,
  samples,
  live,
  enable,
  close,
}: Props) {
  const [data, setData] = useState<HistoryData>()
  const [attempt, retry] = useState(0)
  const [error, setError] = useState(false)
  const [sessions, setSessions] = useState(false)
  const [cursor, seek] = useState<number | null>(null)
  const [playing, play] = useState(false)
  const [selected, select] = useState(machine ? '' : initialProject ?? '')
  const [step, setStep] = useState<number | null>(null)
  const [hover, preview] = useState('')
  const [orbit, rotate] = useState(false)
  const [view, setView] = useState<Camera>()
  const [speed, setSpeed] = useState(1)
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderedCamera = useRef(startingCamera)
  const drag = useRef<{ x: number; y: number; c: Camera; rotate: boolean; moved: boolean } | undefined>(
    undefined,
  )
  useEffect(() => {
    let active = true
    setError(false)
    loadHistory()
      .then((d) => {
        if (active) setData(d)
      })
      .catch(() => {
        if (active) setError(true)
      })
    return () => {
      active = false
    }
  }, [attempt])
  const history = useMemo(() => {
    if (!data) return { all: empty, frames: [] }
    if (!machine) return evolveHistory(data, structure(data, current, slots, carpet, carpetPlan), git)
    // Only registry revisions contain placement evidence. No present-day entities or targets.
    return structure(
      { origins: [], frames: data.frames.map((f) => ({ ...f, projects: [] })) },
      [],
      {},
      true,
    )
  }, [data, current, slots, carpet, machine, git, carpetPlan])
  const frames = history.frames
  const losses = useMemo(() => (machine ? lossHistory(frames, machine) : []), [frames, machine])
  const series = sessions ? samples : frames
  const events = frames
    .map((f, i) => ({ i, f }))
    .filter(({ f }) => f.added.length || f.removed.length || f.moves.length)
  const length = series.length
  const index =
    cursor === null
      ? length - 1
      : sessions
        ? Math.max(
            0,
            series.findIndex((s) => s.at >= cursor),
          )
        : clamp(cursor, 0, Math.max(0, length - 1))
  const frame = sessions ? undefined : frames[index]
  const loss = losses[index]
  const sample = sessions ? samples[index] : undefined
  const activeNodes = useMemo(
    () =>
      current.filter(
        (n) =>
          n.layer === 0 || (n.layer === 2 && ['core', 'product', 'spike', 'showcase'].includes(n.group)),
      ),
    [current],
  )
  const base = sessions ? activeNodes : (frame?.items ?? empty)
  const times = !machine && frame && selected.startsWith('project:') && base.some(n => n.id === selected)
    ? git?.[selected] : undefined
  const count = frame ? commitCount(times, frame.at) : 0
  const position = Math.min(step ?? count, count)
  const nodes = useMemo(() => {
    if (!position || position === count) return base
    return base.map(n => n.id === selected ? { ...n, evolution: commitEvolution(position) } : n)
  }, [base, selected, position, count])
  // The selected glyph has its own Git cursor. Registry topology remains frozen.
  const added = useMemo(() => frame?.added.map(n => n.id === selected
    ? nodes.find(item => item.id === n.id) ?? n : n) ?? empty, [nodes, selected, frame])
  useEffect(() => {
    if (sessions || machine || !moment || !Number.isInteger(moment) || moment < 1 || moment > length) return
    play(false)
    seek(moment - 1)
    preview('')
  }, [moment, length, machine, sessions])
  useEffect(() => {
    setStep(null)
  }, [index, selected, sessions])
  useEffect(() => {
    if (!commitMoment || !Number.isInteger(commitMoment) || commitMoment < 1 || commitMoment > count) return
    play(false)
    setStep(commitMoment)
  }, [commitMoment, count])
  useEffect(() => {
    if (!machine && !sessions && length > 0) onMoment?.(index + 1, length)
    else onMoment?.(0, 0)
  }, [index, length, machine, sessions, onMoment])
  useEffect(() => {
    onCommitMoment?.(position, count)
  }, [position, count, onCommitMoment])
  const marks = useContext(MarksEnabled)
  const graph = useMemo(() => scene(nodes, frame?.edges ?? [], false, marks), [nodes, frame, marks])
  const { w, h } = size
  const center = (points: Item[], c: Camera) =>
    pan(fit(points, c, Math.max(160, w - 340), Math.max(140, h - 270)), -Math.min(125, w * 0.24), -26)
  const camera =
    view ??
    (carpet
      ? pan(carpetFit(startingCamera, w - 295, h - 206), -Math.min(125, w * 0.24), -20)
      : center(sessions ? activeNodes : history.all, machine ? startingCamera : initial))
  function focus(n: Item) {
    play(false)
    select(n.id)
    setView(center([n], camera))
  }
  function go(i: number) {
    if (i < 0 || i >= length) return
    play(false)
    seek(sessions ? (series[i]?.at ?? null) : i)
    if (!selected.startsWith('project:') || sessions) select('')
    preview('')
  }
  function mode(next: boolean) {
    setSessions(next)
    play(false)
    seek(null)
    select('')
    setView(undefined)
    preview('')
  }
  useEffect(() => {
    function hidden() {
      if (document.hidden) play(false)
    }
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [])
  useEffect(() => {
    if (!playing) return
    if (index >= length - 1) {
      play(false)
      return
    }
    const id = window.setTimeout(() => {
      seek(sessions ? series[index + 1].at : index + 1)
      if (!selected.startsWith('project:') || sessions) select('')
      preview('')
    }, 1200 / speed)
    return () => window.clearTimeout(id)
  }, [playing, index, length, series, speed, selected, sessions])
  useLayoutEffect(() => {
    const el = canvas.current!
    renderedCamera.current = camera
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    if (el.width !== Math.round(w * dpr)) el.width = Math.round(w * dpr)
    if (el.height !== Math.round(h * dpr)) el.height = Math.round(h * dpr)
    const marks =
      machine && loss?.state === 'known'
        ? new Set([
            machine,
            ...loss.lost.map((n) => n.id),
            ...loss.moved.flatMap((m) => [m.host.id, m.load.id]),
            selected,
            hover,
          ])
        : undefined
    graph.render(
      el.getContext('2d')!,
      camera,
      w,
      h,
      dpr,
      selected,
      hover,
      -1,
      1,
      [],
      false,
      undefined,
      undefined,
      marks,
    )
  }, [graph, camera, w, h, selected, hover, machine, loss])
  useEffect(() => {
    const el = canvas.current!
    el.focus()
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const factor = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? h : 1
      const dx = clamp(e.deltaX * factor, -160, 160),
        dy = clamp(e.deltaY * factor, -160, 160)
      // Reset clears view. Start the next gesture from the last committed fit,
      // even if the listener was installed while a workload was in focus.
      const fallback = renderedCamera.current
      setView((prev) => {
        const c = prev ?? fallback
        if (!e.ctrlKey && (orbit || e.shiftKey || Math.abs(dx) > Math.abs(dy)))
          return {
            ...c,
            yaw: c.yaw + (e.shiftKey ? dx || dy : dx) * 0.004,
            tilt: clamp(c.tilt + (orbit && !e.shiftKey ? dy * 0.003 : 0), 0, 1.52),
          }
        const scale = clamp(c.scale * Math.exp(-dy * 0.0025), 0.08, 9)
        return pan(
          { ...c, scale },
          (e.offsetX - w / 2) * (1 - scale / c.scale),
          (e.offsetY - h / 2) * (1 - scale / c.scale),
        )
      })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [w, h, history, sessions, orbit])
  const entry = series[index]
  const total = frame ? frame.added.length + frame.removed.length + frame.moves.length : 0
  const chosen = nodes.concat(frame?.removed ?? []).find((n) => n.id === selected)
  const pinpoint = position && chosen ? project(chosen, camera) : null
  return (
    <div
      className={machine ? 'timeline loss-timeline' : 'timeline'}
      role="dialog"
      aria-label="Timeline"
      aria-modal="true"
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') close()
        if (e.target !== canvas.current) return
        if (e.key === 'ArrowLeft') go(Math.max(0, index - 1))
        if (e.key === 'ArrowRight') go(Math.min(length - 1, index + 1))
        if (e.key === 'Home') go(0)
        if (e.key === 'End') go(length - 1)
      }}
    >
      {(carpet || (!machine && nodes.length > 0)) && <Carpet items={nodes} camera={camera} size={size} />}
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label="Карта во времени"
        style={{ cursor: hover ? 'pointer' : orbit ? 'move' : 'grab' }}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = {
            c: camera,
            x: e.clientX,
            y: e.clientY,
            rotate: orbit || e.shiftKey || e.button === 2,
            moved: false,
          }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) {
            preview(graph.hit(e.nativeEvent.offsetX - w / 2, e.nativeEvent.offsetY - h / 2)[0]?.id ?? '')
            return
          }
          const x = e.clientX - d.x,
            y = e.clientY - d.y
          if (Math.hypot(x, y) < 4 && !d.moved) return
          d.moved = true
          setView(
            d.rotate
              ? { ...d.c, yaw: d.c.yaw + x * 0.008, tilt: clamp(d.c.tilt + y * 0.007, 0, 1.52) }
              : pan(d.c, x, y),
          )
        }}
        onPointerLeave={() => preview('')}
        onLostPointerCapture={() => {
          drag.current = undefined
        }}
        onPointerUp={(e) => {
          if (drag.current && !drag.current.moved)
            select(graph.hit(e.nativeEvent.offsetX - w / 2, e.nativeEvent.offsetY - h / 2)[0]?.id ?? '')
          drag.current = undefined
        }}
      />
      {machine && loss && frame && (
        <LossOverlay machine={machine} frame={frame} loss={loss} camera={camera} size={size} />
      )}
      {!machine && frame && (
        <HistoryOverlay
          camera={camera}
          size={size}
          selected={selected}
          added={added}
          removed={frame.removed}
          moves={frame.moves}
        />
      )}
      {pinpoint && (
        <svg aria-hidden="true" width={w} height={h}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          <circle cx={w / 2 + pinpoint.x} cy={h / 2 + pinpoint.y}
            r={clamp(camera.scale * 16, 4, 105) + 6} fill="none" stroke="#17766c" strokeWidth="2"
            strokeDasharray="4 5" strokeDashoffset={-position * 2} />
        </svg>
      )}
      {sample && (
        <LiveOverlay
          key={sample.at}
          camera={camera}
          size={size}
          items={nodes}
          layer={-1}
          data={sample}
          selected={selected}
        />
      )}
      <header>
        <strong>
          <History size={16} />
          Timeline
        </strong>
        {machine ? (
          <strong>Без {machine.slice(8)}</strong>
        ) : (
          <>
            <button aria-pressed={!sessions} onClick={() => mode(false)}>
              Структура
            </button>
            <button aria-pressed={sessions} onClick={() => mode(true)}>
              Сессии
            </button>
          </>
        )}
      </header>
      <nav>
        {(carpet || machine) && (
          <button
            title="Сменить проекцию"
            onClick={() => setView(changeTilt(camera, camera.tilt > 0 ? 0 : initial.tilt, chosen))}
          >
            {camera.tilt > 0 ? '2D' : 'ISO'}
          </button>
        )}
        <button onClick={close}>Сейчас ↗</button>
      </nav>
      {!entry ? (
        <div className="lab-loading">
          {sessions ? (
            <>
              {live ? 'Жду первый снимок Live…' : 'Снимков ещё нет.'}
              {!live && <button onClick={enable}>Включить Live</button>}
            </>
          ) : error ? (
            <>
              <span>Не удалось прочитать историю Git.</span>
              <button onClick={() => retry((n) => n + 1)}>Повторить</button>
            </>
          ) : data ? (
            'История недоступна для этого профиля.'
          ) : (
            'Читаю локальную историю Git…'
          )}
        </div>
      ) : (
        <>
          <aside>
            <small>{sessions ? 'Live · текущая вкладка' : 'Demo · ' + frame?.rev}</small>
            <h3>{date(entry.at)}</h3>
            {machine && <small className="loss-mobile">Без {machine.slice(8)}</small>}
            {carpet && <small>Геометрия осей · редакции документов на эту дату не загружены.</small>}
            {machine && loss && frame && (
              <LossPanel
                frames={frames}
                losses={losses}
                index={index}
                focus={focus}
                go={go}
                selected={chosen}
              />
            )}
            {!machine && frame && (
              <>
                <h4>{frame.title}</h4>
                <div className="time-counts">
                  {['Машины', 'Нагрузки', 'Проекты'].map((s, i) => (
                    <span key={s}>
                      {s} <b>{frame.coverage[i] ? nodes.filter((n) => n.layer === i).length : '—'}</b>
                    </span>
                  ))}
                </div>
                {chosen && <strong><ProjectMark id={chosen.id} />{chosen.label}</strong>}
                {marks && frame.coverage[2] && (
                  <p>
                    {git && Object.keys(git).length > 0
                      ? 'Узор растёт по коммитам Git до снимка. Если их нет, учитываются даты наблюдения (UTC).'
                      : 'Узор растёт по числу дат наблюдения проекта (UTC) в истоках Git и реестре.'}
                    {!count && chosen?.observedDays
                      ? ' У выбранного проекта — ' + chosen.observedDays + '.'
                      : ''}
                  </p>
                )}
                {times && position > 0 && (
                  <div data-commit-step={position}>
                    <strong>Git · {position} / {count}</strong>
                    <input type="range" aria-label="Коммит проекта" style={{ width: '100%', accentColor: '#17766c' }}
                      min={1} max={count} value={position} disabled={count === 1}
                      onChange={e => { play(false); setStep(+e.target.value) }} />
                    <small>{date(times[position - 1])}</small>
                    <p>Меняется только узор проекта. Состав лабы остаётся на дату снимка.</p>
                  </div>
                )}
                {frame.notes.map((note) => (
                  <p key={note}>{note}</p>
                ))}
                {frame.moves.map(({ from, to, load }) => (
                  <button
                    key={load.id}
                    onClick={() => {
                      select(load.id)
                      play(false)
                      setView(center([from, to, load], camera))
                    }}
                  >
                    <span><ProjectMark id={load.id} />{load.label}</span>
                    <small>
                      {from.label} → {to.label}
                    </small>
                  </button>
                ))}
                {frame.added.map((n) => (
                  <button key={n.id} onClick={() => focus(n)}>
                    <span>＋ <ProjectMark id={n.id} />{n.label}</span>
                  </button>
                ))}
                {frame.removed.map((n) => (
                  <button key={n.id} onClick={() => focus(n)}>
                    <span>− <ProjectMark id={n.id} />{n.label}</span>
                  </button>
                ))}
                {!total && <p>Состав и размещение без сопоставимых изменений.</p>}
                <button
                  disabled={!events.some((e) => e.i < index)}
                  onClick={() =>
                    go(
                      events
                        .slice()
                        .reverse()
                        .find((e) => e.i < index)!.i,
                    )
                  }
                >
                  ← Предыдущее изменение
                </button>
                <button
                  disabled={!events.some((e) => e.i > index)}
                  onClick={() => go(events.find((e) => e.i > index)!.i)}
                >
                  Следующее изменение →
                </button>
                <small>Дата коммита · синее кольцо означает добавление, пунктир — удаление.</small>
              </>
            )}
            {sample && (
              <>
                {index > 0 && sample.at - samples[index - 1].at > 25 && (
                  <p>Пропуск опроса · {sample.at - samples[index - 1].at} с</p>
                )}
                <LivePanel data={sample} items={nodes} selected={chosen} visit={focus} />
                <p>
                  Снимки за последний час на текущей карте. После выхода из Lab View история сессий
                  очищается.
                </p>
                {!live && <button onClick={enable}>Включить Live</button>}
              </>
            )}
          </aside>
          <footer>
            <button
              title="Вся история"
              onClick={() => {
                setView(undefined)
                select('')
              }}
            >
              <Crosshair size={16} />
            </button>
            <button title="Вращение" aria-pressed={orbit} onClick={() => rotate(!orbit)}>
              <Rotate3d size={16} />
            </button>
            <button title="Предыдущий снимок" disabled={index <= 0} onClick={() => go(index - 1)}>
              <ChevronLeft size={16} />
            </button>
            <button
              title={playing ? 'Пауза' : 'Воспроизвести'}
              disabled={length < 2}
              onClick={() => {
                if (!playing && index === length - 1) {
                  go(0)
                  setView(undefined)
                }
                play(!playing)
              }}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <button
              title="Следующий снимок"
              disabled={index >= length - 1}
              onClick={() => go(index + 1)}
            >
              <ChevronRight size={16} />
            </button>
            <div className="time-range">
              {machine ? (
                <LossMarks losses={losses} frames={frames} go={go} index={index} />
              ) : (
                !sessions && (
                  <div className="time-marks" aria-hidden="true">
                    {events.map(({ i, f }) => (
                      <i
                        key={i}
                        className={f.moves.length ? 'transfer' : f.removed.length ? 'gone' : ''}
                        style={{ left: (100 * i) / Math.max(1, length - 1) + '%' }}
                      />
                    ))}
                  </div>
                )
              )}
              <input
                type="range"
                aria-label="Снимок"
                min={0}
                max={length - 1}
                value={index}
                onChange={(e) => go(+e.target.value)}
              />
              <small>
                <span>{date(series[0].at).split(' г.')[0]}</span>
                <span>
                  {index + 1} / {length}
                </span>
                <span>{date(series[length - 1].at).split(' г.')[0]}</span>
              </small>
            </div>
            <button title="Скорость" onClick={() => setSpeed(speed === 4 ? 1 : speed * 2)}>
              {speed}×
            </button>
          </footer>
        </>
      )}
    </div>
  )
}
