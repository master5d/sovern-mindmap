// Store агента панели «Сборка»: запуск прогона поверх сохранённого sha, опрос хода, замок холста, откат.
// Прогоны живут в памяти консоли (gui/agent/runner.py): после её перезапуска `GET …/agent` даёт `run: null`,
// а опрос — 404; в обоих случаях замок холста снимается, store не остаётся запертым.

import { createStore } from 'zustand/vanilla'
import {
  ApiFailure, cancelRun, currentRun, pollRun, restoreSnapshot, startAgent, type Urls,
} from './api'
import type { TunnelStore } from './store'
import type { RunEvent, RunView } from './types'

export const POLL_MS = 1000
export const BACKOFF_MS = [2000, 4000, 8000, 15000]
/** Ни одного нового события столько времени — агент считается молчащим, опрос стоп. */
export const IDLE_MS = 330_000

export const SAVE_FIRST_TEXT = 'сначала сохраните черновик — агент работает поверх сохранённого'
export const IDLE_TEXT = 'агент не отвечает больше 5 минут — опрос остановлен; перезагрузите страницу, чтобы проверить снова'

export const ROLLBACK_STALE_TEXT =
  'черновик изменён после прогона — откат отменён, правки после прогона сохранены; нужный снимок можно выбрать в истории'

export type AgentBanner = { kind: 'ok' | 'error' | 'warning'; text: string } | null
export type BuildMode = 'agent' | 'hand'

export interface AgentState {
  /** Последний вид прогона без событий (события копятся в `events`). */
  run: RunView | null
  events: RunEvent[]
  /** Путь фундамента (поле `foundation` ответа `GET …/agent`); null — фундамента нет (если foundationKnown). */
  foundation: string | null
  /** false — сервер ещё не ответил или запрос упал: есть ли фундамент, неизвестно. */
  foundationKnown: boolean
  starting: boolean
  banner: AgentBanner
  /** Прогон кончился и записал в черновик — откат на `snapshot_before` возможен (если черновик не ушёл дальше). */
  canRollback: boolean
  /** Набранная просьба и режим «Сборки»: живут здесь, чтобы клик по блоку (смена правой панели) их не терял. */
  draft: string
  mode: BuildMode
  setDraft: (text: string) => void
  setMode: (mode: BuildMode) => void

  /** На монтировании: идущий прогон — замок и опрос; нет прогона — замок снят. */
  resume: () => Promise<void>
  /** false — отказ (несохранённое не сохранилось, прогон уже идёт, сервер отказал). */
  start: (request: string) => Promise<boolean>
  cancel: () => Promise<void>
  rollback: () => Promise<boolean>
  /** Снять таймеры опроса (размонтирование). resume() запускает опрос снова. */
  dispose: () => void
}

const msg = (e: unknown) => (e instanceof ApiFailure ? e.message : e instanceof Error ? e.message : String(e))
const sec = (ms: number) => `${Math.round(ms / 1000)} с`
const hasWrite = (events: RunEvent[]) => events.some(e => e.kind === 'write')
const stripEvents = (v: RunView): RunView => ({ ...v, events: [] })

/** Кнопку отката показывать: прогон откатываем, черновик всё ещё на sha после прогона и без несохранённого. */
export function rollbackAvailable(a: Pick<AgentState, 'run' | 'canRollback'>, sha: string | null, dirty: boolean) {
  return a.canRollback && !dirty && a.run?.sha_after != null && sha === a.run.sha_after
}

export function createAgentStore(urls: Urls, tunnel: TunnelStore) {
  let timer: ReturnType<typeof setTimeout> | null = null
  // Поколение опроса: ответ, пришедший после dispose/нового прогона, не трогает состояние.
  let gen = 0
  let lastSeq = 0
  let failures = 0
  let lastProgress = 0

  const stopTimer = () => {
    if (timer !== null) { clearTimeout(timer); timer = null }
  }

  const rollbackable = (run: RunView | null, events: RunEvent[]) =>
    run !== null && run.status !== 'running' && run.snapshot_before != null
    && (hasWrite(events) || (run.snapshot_after != null && run.snapshot_after !== run.snapshot_before))

  const store = createStore<AgentState>()((set, get) => {
    const schedule = (ms: number, g: number) => {
      stopTimer()
      timer = setTimeout(() => { timer = null; void poll(g) }, ms)
    }

    const finish = async (g: number) => {
      stopTimer()
      tunnel.getState().setAgentLock(false)
      const loaded = await tunnel.getState().load()
      if (g !== gen) return
      if (loaded) tunnel.getState().requestFit()
      const { run, events } = get()
      set({ canRollback: rollbackable(run, events) })
    }

    const track = (run: RunView, events: RunEvent[], g: number) => {
      lastSeq = run.last_seq ?? events.reduce((m, e) => Math.max(m, e.seq), 0)
      lastProgress = Date.now()
      failures = 0
      if (run.status === 'running') {
        tunnel.getState().setAgentLock(true)
        schedule(POLL_MS, g)
      }
    }

    const poll = async (g: number) => {
      const run = get().run
      if (g !== gen || !run) return
      let v: RunView
      try {
        v = await pollRun(urls, run.run_id, lastSeq)
      } catch (e) {
        if (g !== gen) return
        if (e instanceof ApiFailure && e.status === 404) {
          // Консоль перезапущена: прогона в памяти больше нет.
          gen += 1
          set({ run: { ...run, status: 'failed' }, banner: { kind: 'error', text: `прогон потерян: ${e.message}` } })
          await finish(gen)
          return
        }
        failures += 1
        const wait = BACKOFF_MS[Math.min(failures, BACKOFF_MS.length) - 1]
        set({ banner: { kind: 'error', text: `опрос агента не удался: ${msg(e)} — повтор через ${sec(wait)}` } })
        schedule(wait, g)
        return
      }
      if (g !== gen) return
      const fresh = (v.events ?? []).filter(e => e.seq > lastSeq)
      const events = fresh.length ? [...get().events, ...fresh] : get().events
      const now = Date.now()
      if (fresh.length) lastProgress = now
      lastSeq = Math.max(lastSeq, v.last_seq ?? 0, ...fresh.map(e => e.seq))
      failures = 0
      set({ run: stripEvents(v), events, banner: get().banner?.kind === 'error' ? null : get().banner })

      const writes = fresh.filter(e => e.kind === 'write')
      if (writes.length) {
        const ids = [...new Set(writes.flatMap(e => e.blocks ?? []))]
        tunnel.getState().setHighlight(ids)
        await tunnel.getState().load()
        if (g !== gen) return
      }
      if (v.status !== 'running') {
        await finish(g)
        return
      }
      if (now - lastProgress >= IDLE_MS) {
        stopTimer()
        set({ banner: { kind: 'warning', text: IDLE_TEXT } })
        return
      }
      schedule(POLL_MS, g)
    }

    return {
      run: null,
      events: [],
      foundation: null,
      foundationKnown: false,
      starting: false,
      banner: null,
      canRollback: false,
      draft: '',
      mode: 'agent',
      setDraft: (text) => set({ draft: text }),
      setMode: (mode) => set({ mode }),

      resume: async () => {
        stopTimer()
        const g = ++gen
        let r: Awaited<ReturnType<typeof currentRun>>
        try {
          r = await currentRun(urls)
        } catch (e) {
          if (g !== gen) return
          // Состояние прогона неизвестно — холст не запираем: сервер сам ответит 409 на запись при живом прогоне.
          tunnel.getState().setAgentLock(false)
          // Есть ли фундамент — тоже неизвестно: «фундамента нет» здесь было бы ложью.
          set({ foundationKnown: false, banner: { kind: 'error', text: `состояние агента не получено: ${msg(e)}` } })
          return
        }
        if (g !== gen) return
        const foundation = typeof r.foundation === 'string' && r.foundation ? r.foundation : null
        const v = r.run ?? null
        if (!v) {
          tunnel.getState().setAgentLock(false)
          set({ run: null, events: [], foundation, foundationKnown: true, canRollback: false })
          return
        }
        const events = v.events ?? []
        const run = stripEvents(v)
        set({
          run, events, foundation: foundation ?? v.foundation ?? null, foundationKnown: true,
          canRollback: rollbackable(run, events),
        })
        if (v.status === 'running') track(run, events, g)
        else tunnel.getState().setAgentLock(false)
      },

      start: async (request) => {
        const text = request.trim()
        const s = get()
        if (!text || s.starting || s.run?.status === 'running') return false
        const t0 = tunnel.getState()
        if (t0.readonly && !t0.newVersion) {
          set({ banner: { kind: 'error', text: t0.reason || 'черновик закрыт для правки' } })
          return false
        }
        set({ starting: true, banner: null })
        const unsaved = t0.dirtyDoc || t0.dirtyLayout || t0.pending.length > 0
        if (unsaved) {
          const ok = await tunnel.getState().save()
          const t1 = tunnel.getState()
          if (!ok || t1.dirtyDoc || t1.dirtyLayout || t1.pending.length > 0) {
            set({ starting: false, banner: { kind: 'error', text: SAVE_FIRST_TEXT } })
            return false
          }
        }
        const t = tunnel.getState()
        stopTimer()
        const g = ++gen
        // Замок раньше запроса: между ответом сервера и первым опросом правка холста уже не проходит.
        t.setAgentLock(true)
        let r: Awaited<ReturnType<typeof startAgent>>
        try {
          r = await startAgent(urls, { request: text, base_sha: t.sha ?? '', new_version: t.newVersion })
        } catch (e) {
          if (g === gen) {
            tunnel.getState().setAgentLock(false)
            set({ starting: false, banner: { kind: 'error', text: msg(e) } })
          }
          return false
        }
        if (g !== gen) return false
        const run: RunView = {
          run_id: r.run_id, slug: '', status: r.status ?? 'running', request: text, plan: [], events: [],
          last_seq: 0, summary: null, snapshot_before: t.snapshot, snapshot_after: null, sha_after: null, tokens: null,
          duration_s: 0, pool: '', foundation: get().foundation,
        }
        set({ run, events: [], starting: false, canRollback: false })
        tunnel.getState().setHighlight([])
        lastSeq = 0
        if (run.status === 'running') track(run, [], g)
        else await finish(g)
        return true
      },

      cancel: async () => {
        const run = get().run
        if (!run || run.status !== 'running') return
        try {
          const r = await cancelRun(urls, run.run_id)
          if (!r.cancelled) set({ banner: { kind: 'warning', text: 'прогон уже закончился' } })
          // Итоговый статус (cancelled) придёт следующим опросом; молчащий опрос будим сразу.
          if (timer === null && get().run?.status === 'running') schedule(0, gen)
        } catch (e) {
          set({ banner: { kind: 'error', text: `остановка не удалась: ${msg(e)}` } })
        }
      },

      rollback: async () => {
        const { run, events } = get()
        if (!rollbackable(run, events) || !get().canRollback) return false
        const t = tunnel.getState()
        const dirty = t.dirtyDoc || t.dirtyLayout || t.pending.length > 0
        if (!rollbackAvailable(get(), t.sha, dirty)) {
          set({ canRollback: false, banner: { kind: 'error', text: ROLLBACK_STALE_TEXT } })
          return false
        }
        try {
          const r = await restoreSnapshot(urls, {
            n: run!.snapshot_before!, base_sha: run!.sha_after!, new_version: t.newVersion,
          })
          tunnel.getState().setHighlight([])
          if (await tunnel.getState().load()) tunnel.getState().requestFit()
          set({
            canRollback: false,
            banner: { kind: 'ok', text: `прогон откачен: черновик №${run!.snapshot_before} записан как №${r.snapshot}` },
          })
          return true
        } catch (e) {
          if (e instanceof ApiFailure && e.status === 409) {
            // Сервер: черновик ушёл дальше sha после прогона (другая вкладка, чужая запись).
            set({ canRollback: false, banner: { kind: 'error', text: ROLLBACK_STALE_TEXT } })
            return false
          }
          set({ banner: { kind: 'error', text: `откат не удался: ${msg(e)}` } })
          return false
        }
      },

      dispose: () => {
        gen += 1
        stopTimer()
      },
    }
  })

  return store
}

export type AgentStore = ReturnType<typeof createAgentStore>
