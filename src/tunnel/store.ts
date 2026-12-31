
import { createStore } from 'zustand/vanilla'
import { temporal } from 'zundo'
import {
  ApiFailure, loadGraph, saveDraft, saveLayout,
  type TunnelUrls, type Validate, type WriteOptions,
} from './api'
import { normalizeDoc } from './model'
import type { GraphPayload, Layout, TunnelDoc } from './types'

export const HISTORY_LIMIT = 100
export const CONFLICT_TEXT = 'черновик изменён в другом месте — перезагрузите'

export type Selection = { kind: 'block' | 'relation'; id: string } | null
export type Banner = { kind: 'ok' | 'error' | 'conflict'; text: string } | null

export interface TunnelState {
  doc: TunnelDoc
  layout: Layout
  sha: string | null
  snapshot: number | null
  /** Номер показанной версии vN (null — у туннеля ещё нет опубликованных). */
  version: number | null
  /** Черновика нет, показана последняя опубликованная версия: правка начинается с «Новая версия» (POST new-draft). */
  noDraft: boolean
  approval: GraphPayload['approval']
  readonly: boolean
  reason: string
  newVersion: boolean
  findings: Validate
  vocabulary: GraphPayload['vocabulary']
  selected: Selection
  dirtyDoc: boolean
  dirtyLayout: boolean
  /** Поля панели, в которых вписан текст, ещё не ушедший в doc (он уходит на blur): такой документ уже изменён. */
  pending: string[]
  saving: boolean
  banner: Banner
  /** Режим «библиотека»: всегда только чтение, save/move/apply отказывают. */
  library: boolean
  /** Агент пишет в черновик: холст только для чтения (apply/move/save отказывают). */
  agentLock: boolean
  /** Блоки последней записи агента; гаснет на первой правке или выборе. */
  highlight: string[]
  /** Счётчик просьб «вписать холст в граф»: растёт после перезагрузки черновика агентом/откатом/«Вернуть»; холст реагирует приростом. Вне истории. */
  fitRequest: number

  /** true — граф прочитан и состояние заменено; false — сеть/сервер отказали, состояние не тронуто, в banner причина. */
  load: () => Promise<boolean>
  /** false — отказ (readonly без новой версии или agentLock), состояние не тронуто. */
  apply: (fn: (doc: TunnelDoc, layout: Layout) => { doc: TunnelDoc; layout: Layout }) => boolean
  move: (id: string, x: number, y: number) => void
  /** Выбор блока или связи гасит подсветку агента; снятие выбора — нет. */
  select: (sel: Selection) => void
  setAgentLock: (on: boolean) => void
  setHighlight: (ids: string[]) => void
  /** Попросить холст вписаться в граф (как кнопка «вписать»); обычная загрузка и автосохранение вид не трогают. */
  requestFit: () => void
  /** Поле `id` держит невнесённый текст (on) или больше не держит (off). Вне истории отмены. */
  markPending: (id: string, on: boolean) => void
  startNewVersion: () => void
  /** true — запрос ушёл и сервер ответил 200; false — нечего сохранять или отказ. */
  save: (opts?: WriteOptions) => Promise<boolean>
}

type Tracked = Pick<TunnelState, 'doc' | 'layout'>

const emptyDoc = (): TunnelDoc => ({ id: '', blocks: {}, relations: [] })
const emptyVocabulary = (): GraphPayload['vocabulary'] => ({
  block_types: [], conditions: [], button_kinds: [], stages: [], delay_kinds: [], actions: [], ask_types: [], channels: [],
})

const NO_HIGHLIGHT: string[] = []

export interface StoreOptions {
  /** Режим «библиотека»: шаблон корпуса только для чтения; кроме GET графа store не шлёт ничего (адреса записи не нужны). */
  library?: boolean
}

export function createTunnelStore(urls: Pick<TunnelUrls, 'graph'> & Partial<TunnelUrls>, opts: StoreOptions = {}) {
  const library = opts.library === true
  const wurls: TunnelUrls = { draft: '', layout: '', ...urls }
  // Последнее состояние, совпадающее с сервером. Вне истории: по нему считаются флаги dirty.
  let savedDoc: TunnelDoc | null = null
  let savedLayout: Layout | null = null
  let inFlight: Promise<boolean> | null = null

  const store = createStore<TunnelState>()(
    temporal(
      (set, get) => ({
        doc: emptyDoc(),
        layout: {},
        sha: null,
        snapshot: null,
        version: null,
        noDraft: false,
        approval: 'none',
        readonly: false,
        reason: '',
        newVersion: false,
        findings: { ok: true, errors: [], warnings: [] },
        vocabulary: emptyVocabulary(),
        selected: null,
        dirtyDoc: false,
        dirtyLayout: false,
        pending: [],
        saving: false,
        banner: null,
        library,
        agentLock: false,
        highlight: NO_HIGHLIGHT,
        fitRequest: 0,

        load: async () => {
          let p: GraphPayload
          try {
            p = await loadGraph(wurls)
          } catch (e) {
            set({ banner: { kind: 'error', text: e instanceof ApiFailure ? e.message : String(e) } })
            return false
          }
          // Нормализованный документ — и «сохранённое», и рабочее: на загрузке dirty не появляется,
          // а пустые blocks/relations уходят на сервер только вместе с первой настоящей правкой.
          const tunnel = normalizeDoc(p.tunnel)
          const layout = p.layout ?? {}
          savedDoc = tunnel
          savedLayout = layout
          set({
            doc: tunnel,
            layout,
            sha: p.sha ?? null,
            snapshot: p.snapshot ?? null,
            version: p.version ?? null,
            noDraft: !library && p.no_draft === true,
            approval: p.approval ?? 'none',
            readonly: library || p.readonly === true,
            reason: p.reason ?? '',
            newVersion: false,
            findings: { ...p.validate, ok: p.validate?.ok ?? true, errors: p.validate?.errors ?? [], warnings: p.validate?.warnings ?? [] },
            vocabulary: { ...emptyVocabulary(), ...p.vocabulary },
            selected: null,
            dirtyDoc: false,
            dirtyLayout: false,
            banner: null,
          })
          store.temporal.getState().clear()
          return true
        },

        apply: (fn) => {
          const s = get()
          if (s.library || (s.readonly && !s.newVersion) || s.agentLock) return false
          const next = fn(s.doc, s.layout)
          if (next.doc !== s.doc || next.layout !== s.layout) {
            set({ doc: next.doc, layout: next.layout, ...(s.highlight.length ? { highlight: NO_HIGHLIGHT } : {}) })
          }
          return true
        },

        move: (id, x, y) => {
          const { layout, agentLock, highlight, library: lib } = get()
          if (agentLock || lib) return
          const cur = layout[id]
          if (cur && cur[0] === x && cur[1] === y) return
          set({ layout: { ...layout, [id]: [x, y] }, ...(highlight.length ? { highlight: NO_HIGHLIGHT } : {}) })
        },

        select: (selected) => set(selected && get().highlight.length ? { selected, highlight: NO_HIGHLIGHT } : { selected }),

        setAgentLock: (on) => { if (get().agentLock !== on) set({ agentLock: on }) },

        setHighlight: (ids) => set({ highlight: ids.length ? [...ids] : NO_HIGHLIGHT }),

        requestFit: () => set({ fitRequest: get().fitRequest + 1 }),

        markPending: (id, on) => {
          const cur = get().pending
          if (cur.includes(id) === on) return
          set({ pending: on ? [...cur, id] : cur.filter(x => x !== id) })
        },

        startNewVersion: () => { if (!get().library) set({ newVersion: true }) },

        save: (opts) => {
          if (inFlight) return inFlight
          const s0 = get()
          if (s0.library) return Promise.resolve(false)
          // Пока агент пишет, сервер ответит 409 на любую запись холста — запрос не уходит вовсе.
          if (s0.agentLock) return Promise.resolve(false)
          if (!s0.dirtyDoc && !s0.dirtyLayout) return Promise.resolve(false)
          const run = async (): Promise<boolean> => {
            const { doc, layout, sha, newVersion, dirtyDoc } = get()
            // newVersion сам по себе не повод писать: пустая «новая версия» не меняет sha на сервере.
            const sendDraft = dirtyDoc
            set({ saving: true })
            try {
              if (sendDraft) {
                const r = await saveDraft(wurls, {
                  base_sha: sha ?? '', tunnel: doc, layout, new_version: newVersion,
                }, opts)
                savedDoc = doc
                savedLayout = layout
                const cur = get()
                set({
                  sha: r.sha,
                  snapshot: r.snapshot,
                  findings: r.validate,
                  // Утверждение привязано к sha: новая версия началась, только если sha сменился
                  // (неизменённый doc сервер оставляет с тем же sha и статусом).
                  ...(newVersion && r.sha !== sha
                    ? { newVersion: false, readonly: false, approval: 'none' as const, reason: '' }
                    : {}),
                  dirtyDoc: cur.doc !== doc,
                  dirtyLayout: cur.layout !== layout,
                  saving: false,
                  banner: { kind: 'ok', text: `сохранено: черновик №${r.snapshot}` },
                })
              } else {
                await saveLayout(wurls, layout, opts)
                savedLayout = layout
                set({
                  dirtyLayout: get().layout !== layout,
                  saving: false,
                  banner: { kind: 'ok', text: 'раскладка сохранена' },
                })
              }
              return true
            } catch (e) {
              const f = e instanceof ApiFailure ? e : new ApiFailure(0, String(e))
              set({
                saving: false,
                banner: f.status === 409
                  ? { kind: 'conflict', text: CONFLICT_TEXT }
                  : { kind: 'error', text: f.message },
              })
              return false
            }
          }
          inFlight = run().finally(() => { inFlight = null })
          return inFlight
        },
      }),
      {
        partialize: (s): Tracked => ({ doc: s.doc, layout: s.layout }),
        limit: HISTORY_LIMIT,
        // Ссылочное сравнение: banner/saving/selected не должны плодить шаги отмены.
        equality: (a, b) => a.doc === b.doc && a.layout === b.layout,
      },
    ),
  )

  // Dirty-флаги выводятся из ссылок на последнее сохранённое: так undo/redo (zundo ставит
  // doc/layout напрямую) сам возвращает «чисто», когда состояние снова совпало с сервером.
  store.subscribe((s, prev) => {
    if (s.doc === prev.doc && s.layout === prev.layout) return
    if (savedDoc === null || savedLayout === null) return
    const dirtyDoc = s.doc !== savedDoc
    const dirtyLayout = s.layout !== savedLayout
    if (dirtyDoc !== s.dirtyDoc || dirtyLayout !== s.dirtyLayout) store.setState({ dirtyDoc, dirtyLayout })
  })

  return store
}

export type TunnelStore = ReturnType<typeof createTunnelStore>
