// История снимков черновика в панели «Сборка»: новые сверху, «Вернуть» пишет выбранный снимок новым
// черновиком (старые снимки остаются). Здесь же — «Новая версия» для туннеля без черновика.
// Цвета — только переменные --te-* (tunnel.css).

import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { ApiFailure, listSnapshots, newDraft, restoreSnapshot, type Urls } from './api'
import { CONFLICT_TEXT, type TunnelStore } from './store'
import type { SnapshotRow } from './types'

/** Все адреса страницы; без них (страница без data-атрибутов истории) панель истории недоступна. */
export const UrlsContext = createContext<Urls | null>(null)

export const HISTORY_LIMIT_ROWS = 20
export const HISTORY_UNAVAILABLE = 'История недоступна на этой странице'
export const RESTORE_SAVE_FIRST_TEXT = 'сначала сохраните черновик — возврат снимка заменит несохранённые правки'
export const DRAFT_EXISTS_TEXT = 'черновик уже есть — открыт'

const two = (n: number) => String(n).padStart(2, '0')

/** «ЧЧ:ММ ДД.ММ» по местному времени зрителя; ts сервера — UTC ISO. Не разобралось — как пришло. */
export function formatStamp(ts: string): string {
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ts
  return `${two(d.getHours())}:${two(d.getMinutes())} ${two(d.getDate())}.${two(d.getMonth() + 1)}`
}

const msg = (e: unknown) => (e instanceof ApiFailure ? e.message : e instanceof Error ? e.message : String(e))

/**
 * «Новая версия» туннеля без черновика: сервер заводит черновик из версии `version`.
 * 409 — черновик уже появился (в другой вкладке): грузим его и объясняем. Баннер ставится после load(),
 * потому что load() его очищает.
 */
export async function startNewDraft(store: TunnelStore, urls: Urls): Promise<boolean> {
  const { version } = store.getState()
  if (version == null) {
    store.setState({ banner: { kind: 'error', text: 'версия туннеля неизвестна — перезагрузите страницу' } })
    return false
  }
  try {
    await newDraft(urls, version)
  } catch (e) {
    if (e instanceof ApiFailure && e.status === 409) {
      // «Открыт» — только если граф правда перечитан; иначе остаётся ошибка load().
      if (!(await store.getState().load())) return false
      store.setState({ banner: { kind: 'ok', text: DRAFT_EXISTS_TEXT } })
      return true
    }
    store.setState({ banner: { kind: 'error', text: msg(e) } })
    return false
  }
  return store.getState().load()
}

type Listing = { snapshots: SnapshotRow[]; current: number | null }

function rowText(r: SnapshotRow): string {
  const stamp = formatStamp(r.ts)
  if (r.error !== undefined) return `№${r.n} · ${stamp}`
  return `№${r.n} · ${stamp} · блоков ${r.blocks ?? 0}, связей ${r.relations ?? 0}`
}

export function HistoryPanel({ store, urls: urlsProp }: { store: TunnelStore; urls?: Urls | null }) {
  const ctx = useContext(UrlsContext)
  const urls = urlsProp ?? ctx
  const snapshot = useStore(store, s => s.snapshot)
  const agentLock = useStore(store, s => s.agentLock)
  const closed = useStore(store, s => s.readonly && !s.newVersion)
  const [listing, setListing] = useState<Listing | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)
  const snapshotsUrl = urls?.snapshots

  // Список читается при открытии и после каждой записи: новая запись меняет `snapshot` в store.
  useEffect(() => {
    if (!urls) return
    const mine = ++seq.current
    listSnapshots(urls).then(
      r => {
        if (mine !== seq.current) return
        setListing({ snapshots: r.snapshots ?? [], current: r.current ?? null })
        setError(null)
      },
      e => {
        if (mine !== seq.current) return
        setError(msg(e))
      },
    )
    return () => { seq.current += 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- urls значим только адресом списка
  }, [snapshotsUrl, snapshot])

  if (!urls) return <p className="tp-hint">{HISTORY_UNAVAILABLE}</p>

  const restore = async (n: number) => {
    const t0 = store.getState()
    if (busy || t0.agentLock || (t0.readonly && !t0.newVersion)) return
    setBusy(true)
    try {
      // Несохранённое при загрузке пропало бы молча: сначала сохраняем, как перед запуском агента.
      if (t0.dirtyDoc || t0.dirtyLayout || t0.pending.length > 0) {
        const ok = await store.getState().save()
        const t1 = store.getState()
        if (!ok) {
          // Причину (409, сеть, сервер) уже назвал save(); свой текст — только если баннера нет.
          const b = store.getState().banner
          if (!b || b.kind === 'ok') store.setState({ banner: { kind: 'error', text: RESTORE_SAVE_FIRST_TEXT } })
          return
        }
        if (t1.dirtyDoc || t1.dirtyLayout || t1.pending.length > 0) {
          store.setState({ banner: { kind: 'error', text: RESTORE_SAVE_FIRST_TEXT } })
          return
        }
      }
      const t = store.getState()
      const r = await restoreSnapshot(urls, { n, base_sha: t.sha ?? '', new_version: t.newVersion })
      // Сервер уже записал снимок; «= содержимое №N» — только когда холст перечитан, иначе остаётся ошибка load().
      if (await store.getState().load()) {
        store.getState().requestFit()
        store.setState({ banner: { kind: 'ok', text: `черновик №${r.snapshot} = содержимое №${n}` } })
      }
    } catch (e) {
      store.setState({
        banner: e instanceof ApiFailure && e.status === 409
          ? { kind: 'conflict', text: CONFLICT_TEXT }
          : { kind: 'error', text: msg(e) },
      })
    } finally {
      setBusy(false)
    }
  }

  if (error !== null && listing === null) return <p className="tp-history__error" role="status">{error}</p>
  if (listing === null) return <p className="tp-hint">Загрузка истории…</p>
  const all = listing.snapshots
  if (all.length === 0) return <p className="tp-hint">Снимков пока нет</p>

  const shown = showAll ? all : all.slice(0, HISTORY_LIMIT_ROWS)
  const blocked = agentLock || closed || busy
  const why = agentLock ? 'агент работает' : closed ? 'сначала «Новая версия»' : ''
  return (
    <div className="tp-history">
      {error !== null && <p className="tp-history__error" role="status">{error}</p>}
      <ul className="tp-history__list" aria-label="История снимков">
        {shown.map(r => {
          const isCurrent = r.n === listing.current
          return (
            <li key={r.n} className={`tp-history__row${isCurrent ? ' tp-history__row--current' : ''}`} data-n={r.n}>
              <span className="tp-history__text">
                <span className="tp-history__main">
                  {rowText(r)}
                  {r.by === 'agent' && <span className="tp-history__tag">агент</span>}
                  {isCurrent && <span className="tp-history__tag tp-history__tag--current">текущий</span>}
                </span>
                {r.error !== undefined && <span className="tp-history__bad">{r.error}</span>}
              </span>
              {r.error === undefined && !isCurrent && (
                <button
                  type="button" className="tunnel-btn tunnel-btn--secondary tp-history__restore"
                  disabled={blocked} title={why || `Записать содержимое №${r.n} новым черновиком`}
                  onClick={() => { void restore(r.n) }}
                >
                  Вернуть
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {!showAll && all.length > HISTORY_LIMIT_ROWS && (
        <button type="button" className="tunnel-btn tunnel-btn--secondary" onClick={() => setShowAll(true)}>
          {`Показать все (${all.length})`}
        </button>
      )}
    </div>
  )
}
