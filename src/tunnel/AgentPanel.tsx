// Панель агента в «Сборке»: ход прогона сверху вниз (просьба, план с галочками, события, итог, откат),
// строка основания (фундамент) и поле просьбы внизу. Цвета — только переменные --te-* (tunnel.css).

import { createContext, useState, type KeyboardEvent } from 'react'
import { useStore } from 'zustand'
import { rollbackAvailable, type AgentStore } from './agent'
import type { TunnelStore } from './store'
import type { RunStatus } from './types'

/** Store агента страницы; null — страница без data-agent (агент недоступен). */
export const AgentContext = createContext<AgentStore | null>(null)

export const NO_FOUNDATION_TEXT = 'Фундамента нет — тексты останутся пустыми'
export const FOUNDATION_UNKNOWN_TEXT = 'Основание неизвестно — ответа агента ещё нет'

const STATUS_TEXT: Record<RunStatus, string> = {
  running: 'агент работает — холст только чтение',
  done: 'прогон закончен',
  failed: 'прогон упал',
  conflict: 'черновик изменён в другом месте — прогон остановлен',
  cancelled: 'прогон остановлен',
  limit: 'прогон упёрся в лимит шагов или времени',
}

/** Галочка плана — SVG, не эмодзи: цвет от currentColor, один вид на всех платформах. */
function PlanCheck({ done }: { done: boolean }) {
  return (
    <svg
      className={`tp-plan__check tp-plan__check--${done ? 'done' : 'todo'}`}
      width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false"
    >
      <rect x="1" y="1" width="12" height="12" rx="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
      {done && <path d="M4 7.2 6.1 9.3 10 4.9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  )
}

/** «Стоп» прогона: в панели и в рейке над холстом (видна, даже когда справа свойства выбранного блока). */
export function AgentStopButton({ agent }: { agent: AgentStore }) {
  const running = useStore(agent, s => s.run?.status === 'running')
  if (!running) return null
  return (
    <button type="button" className="tunnel-btn tunnel-btn--secondary" onClick={() => { void agent.getState().cancel() }}>
      Стоп
    </button>
  )
}

export function AgentPanel({ agent, tunnel }: { agent: AgentStore; tunnel: TunnelStore }) {
  const run = useStore(agent, s => s.run)
  const events = useStore(agent, s => s.events)
  const foundation = useStore(agent, s => s.foundation)
  const foundationKnown = useStore(agent, s => s.foundationKnown)
  const starting = useStore(agent, s => s.starting)
  const banner = useStore(agent, s => s.banner)
  const sha = useStore(tunnel, s => s.sha)
  const dirty = useStore(tunnel, s => s.dirtyDoc || s.dirtyLayout || s.pending.length > 0)
  const canRollback = useStore(agent, s => rollbackAvailable(s, sha, dirty))
  const closed = useStore(tunnel, s => s.readonly && !s.newVersion)
  const reason = useStore(tunnel, s => s.reason)
  // Черновик просьбы — в store агента: клик по блоку размонтирует панель, набранное не теряется.
  const text = useStore(agent, s => s.draft)
  const setText = agent.getState().setDraft
  const [rollingBack, setRollingBack] = useState(false)

  const running = run?.status === 'running'
  const canSend = !closed && !running && !starting && text.trim() !== ''

  const send = async () => {
    if (!canSend) return
    const ok = await agent.getState().start(text)
    if (ok) setText('')
  }

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send() }
  }

  const rollback = async () => {
    setRollingBack(true)
    try { await agent.getState().rollback() } finally { setRollingBack(false) }
  }

  return (
    <div className="tp-agent">
      {run && (
        <div className="tp-agent__run">
          <p className="tp-agent__request">{run.request}</p>
          {run.plan.length > 0 && (
            <ul className="tp-plan" aria-label="План агента">
              {run.plan.map((p, i) => (
                <li key={i} className={`tp-plan__item${p.done ? ' tp-plan__item--done' : ''}`}>
                  <PlanCheck done={p.done} />
                  <span>{p.text}</span>
                </li>
              ))}
            </ul>
          )}
          {events.length > 0 && (
            <ol className="tp-events" aria-label="Ход агента">
              {events.map(e => (
                <li key={e.seq} className={`tp-event tp-event--${e.kind}`}>{e.text}</li>
              ))}
            </ol>
          )}
          <p className={`tp-agent__status${running ? ' tp-agent__status--running' : ''}`} role="status">
            {STATUS_TEXT[run.status] ?? run.status}
          </p>
          {run.summary?.text && <p className="tp-agent__summary">{run.summary.text}</p>}
          {canRollback && (
            <button
              type="button" className="tunnel-btn tunnel-btn--secondary" disabled={rollingBack}
              onClick={() => { void rollback() }}
            >
              Откатить прогон
            </button>
          )}
        </div>
      )}
      {banner && (
        <p className={`tp-agent__banner tp-agent__banner--${banner.kind}`} role="status">{banner.text}</p>
      )}
      <p className="tp-agent__foundation">
        {!foundationKnown ? FOUNDATION_UNKNOWN_TEXT : foundation ? `Основание: ${foundation}` : NO_FOUNDATION_TEXT}
      </p>
      {closed ? (
        <div className="tp-agent__closed">
          {reason && <p className="tp-hint">{reason}</p>}
          <p className="tp-hint">Агенту черновик закрыт: нажмите «Новая версия»</p>
        </div>
      ) : (
        <div className="tp-agent__input">
          <textarea
            className="tp-input tp-textarea" rows={3} aria-label="Просьба агенту"
            placeholder="Что собрать или поправить в туннеле (Ctrl+Enter — отправить)"
            value={text} disabled={running || starting}
            onChange={e => setText(e.target.value)} onKeyDown={onKey}
          />
          <div className="tp-agent__actions">
            <AgentStopButton agent={agent} />
            <button type="button" className="tunnel-btn tunnel-btn--primary" disabled={!canSend} onClick={() => { void send() }}>
              Отправить
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
