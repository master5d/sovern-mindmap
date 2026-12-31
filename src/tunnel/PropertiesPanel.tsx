// Правая колонка редактора туннеля: свойства выбранного блока или связи, иначе панель «Сборка».
// Истина — файл туннеля: поля, которых панель не показывает, сохраняются как есть. Запись идёт через
// store.apply (один вызов — одна запись в истории отмены), по blur/change, а не по каждой букве.

import {
  createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode,
} from 'react'
import { useStore } from 'zustand'
import type { Selection, TunnelStore } from './store'
import { removeRelations, setEntry, setRelation, updateBlock } from './model'
import type { BlockDoc, ButtonDoc, RelationDoc } from './types'
import { BuildPanel } from './BuildPanel'
import { buttonLabel, orderLangs, typeLabel } from './palette'
import { TypeIcon } from './icons'

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const LANG_RE = /^[a-z]{2}$/

// Каналы ядра (gtm/vocab.py CHANNELS) — запасной список, если сервер не прислал vocabulary.channels.
const FALLBACK_CHANNELS = ['telegram', 'email', 'whatsapp', 'instagram', 'facebook', 'viber', 'sms']

// Редактор закрыт (утверждённая версия без «Новой версии»): все поля только для чтения.
const LockCtx = createContext(false)
// Store нужен полям, чтобы объявить «текст вписан, но ещё не внесён» (на blur он уходит в doc).
const StoreCtx = createContext<TunnelStore | null>(null)

/** Отметка «в этом поле есть невнесённый текст»: пока она стоит, документ считается изменённым. */
function usePending(): (on: boolean) => void {
  const store = useContext(StoreCtx)
  const id = useId()
  const mark = useCallback((on: boolean) => { store?.getState().markPending(id, on) }, [store, id])
  useEffect(() => () => mark(false), [mark])
  return mark
}

type Params = Record<string, unknown>
type Content = NonNullable<BlockDoc['content']>

// ---- чистые помощники --------------------------------------------------------------------------

function nextButtonId(buttons: ButtonDoc[]): string {
  const used = new Set(buttons.map(b => b.id))
  let n = 1
  while (used.has(`b${n}`)) n += 1
  return `b${n}`
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a as object)
  const kb = Object.keys(b as object)
  if (ka.length !== kb.length) return false
  return ka.every(k => deepEqual((a as Params)[k], (b as Params)[k]))
}

function without<T extends object>(o: T, key: string): T {
  const c = { ...o } as Params
  delete c[key]
  return c as T
}

/** Ключи params, которые поля панели показывают у этого блока сейчас; остальные уходят в «Параметры (JSON)». */
export function shownParamKeys(type: string, params: Params): Set<string> {
  switch (type) {
    case 'delay': {
      const keys = ['kind', 'seconds']
      if (params.kind === 'after_in_window') keys.push('window')
      if (params.kind === 'on_date') keys.push('at')
      return new Set(keys)
    }
    case 'filter':
      return new Set(['field', 'equals', 'gte'])
    case 'action': {
      const keys = ['action']
      if (params.action === 'tag') keys.push('tag')
      if (params.action === 'set_field') keys.push('field', 'value')
      return new Set(keys)
    }
    case 'ask':
      return new Set(['type', 'save'])
    default:
      return new Set()
  }
}

function scalarText(v: unknown): string {
  if (v === undefined) return ''
  return typeof v === 'string' ? v : JSON.stringify(v)
}

/** Было число/булево/null — текст, который так же разбирается, возвращает тот же тип; иначе строка. */
function parseScalar(text: string, prev: unknown): unknown {
  if (prev !== undefined && typeof prev !== 'string') {
    try {
      const v: unknown = JSON.parse(text)
      if (v === null || typeof v === 'number' || typeof v === 'boolean') return v
    } catch { /* остаётся строкой */ }
  }
  return text
}

// ---- поля --------------------------------------------------------------------------------------

function Field({ title, error, children }: { title: string; error?: string | null; children: ReactNode }) {
  return (
    <div className="tp-field">
      <label className="tp-row"><span className="tp-label">{title}</span>{children}</label>
      {error ? <div className="tp-error" role="alert">{error}</div> : null}
    </div>
  )
}

/** Текстовое поле с черновиком: в store уходит на blur. onCommit вернул строку — отказ с подписью. */
function TextField({ label, title, value, onCommit, multiline, type = 'text', rows = 3, placeholder }: {
  label: string; title?: string; value: string; onCommit: (v: string) => string | void
  multiline?: boolean; type?: 'text' | 'number'; rows?: number; placeholder?: string
}) {
  const locked = useContext(LockCtx)
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState<string | null>(null)
  const mark = usePending()
  useEffect(() => { setDraft(value); setError(null); mark(false) }, [value, mark])
  const onInput = (v: string) => { setDraft(v); mark(v !== value) }
  const onBlur = () => {
    mark(false)
    if (draft === value) { setError(null); return }
    setError(onCommit(draft) ?? null)
  }
  return (
    <Field title={title ?? label} error={error}>
      {multiline ? (
        <textarea
          className="tp-input tp-textarea" aria-label={label} rows={rows} value={draft} disabled={locked}
          placeholder={placeholder} onChange={e => onInput(e.target.value)} onBlur={onBlur}
        />
      ) : (
        <input
          className="tp-input" type={type} aria-label={label} value={draft} disabled={locked}
          placeholder={placeholder} min={type === 'number' ? 0 : undefined} step={type === 'number' ? 'any' : undefined}
          onChange={e => onInput(e.target.value)} onBlur={onBlur}
        />
      )}
    </Field>
  )
}

function SelectField({ label, title, value, options, onChange, allowEmpty = true, optionLabel }: {
  label: string; title?: string; value: string; options: string[]; onChange: (v: string) => void
  allowEmpty?: boolean; optionLabel?: (v: string) => string
}) {
  const locked = useContext(LockCtx)
  const opts = value && !options.includes(value) ? [...options, value] : options
  return (
    <Field title={title ?? label}>
      <select
        className="tp-input tp-select" aria-label={label} value={value} disabled={locked}
        onChange={e => onChange(e.target.value)}
      >
        {allowEmpty ? <option value="">—</option> : null}
        {opts.map(o => <option key={o} value={o}>{optionLabel ? optionLabel(o) : o}</option>)}
      </select>
    </Field>
  )
}

function WindowField({ value, onCommit }: { value: unknown; onCommit: (w: [string, string] | null) => void }) {
  const locked = useContext(LockCtx)
  const cur = Array.isArray(value) ? value.map(x => String(x)) : []
  const key = cur.join('|')
  const [from, setFrom] = useState(cur[0] ?? '')
  const [to, setTo] = useState(cur[1] ?? '')
  const [error, setError] = useState<string | null>(null)
  const mark = usePending()
  useEffect(() => { setFrom(cur[0] ?? ''); setTo(cur[1] ?? ''); setError(null); mark(false) }, [key, mark])
  const commit = () => {
    mark(false)
    const a = from.trim()
    const b = to.trim()
    if (a === '' && b === '') {
      setError(null)
      if (Array.isArray(value)) onCommit(null)
      return
    }
    if ((a && !TIME_RE.test(a)) || (b && !TIME_RE.test(b))) { setError('Время — ЧЧ:ММ, например 09:00'); return }
    setError(null)
    if (!a || !b) return // второе время ещё не введено
    if (cur.length === 2 && cur[0] === a && cur[1] === b) return
    onCommit([a, b])
  }
  return (
    <div className="tp-field">
      <span className="tp-label">Окно ЧЧ:ММ</span>
      <div className="tp-pair">
        <input
          className="tp-input" aria-label="Окно: с" value={from} placeholder="09:00" disabled={locked}
          onChange={e => { setFrom(e.target.value); mark(true) }} onBlur={commit}
        />
        <input
          className="tp-input" aria-label="Окно: по" value={to} placeholder="18:00" disabled={locked}
          onChange={e => { setTo(e.target.value); mark(true) }} onBlur={commit}
        />
      </div>
      {error ? <div className="tp-error" role="alert">{error}</div> : null}
    </div>
  )
}

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="tp-sec">
      <div className="tp-sec__head"><h3 className="tp-section">{title}</h3>{action}</div>
      {children}
    </section>
  )
}

// ---- блок --------------------------------------------------------------------------------------

type PutParam = (key: string, value: unknown) => void

function TypeFields({ block, put }: { block: BlockDoc; put: PutParam }) {
  const vocab = useContext(VocabCtx)
  const p = block.params ?? {}
  const text = (key: string, label: string) => (
    <TextField
      label={label} value={scalarText(p[key])}
      onCommit={v => { put(key, v === '' ? undefined : v) }}
    />
  )
  const scalar = (key: string, label: string) => (
    <TextField
      label={label} value={scalarText(p[key])}
      onCommit={v => { put(key, v === '' ? undefined : parseScalar(v, p[key])) }}
    />
  )
  const number = (key: string, label: string, nonNegative: boolean) => (
    <TextField
      label={label} type="number" value={scalarText(p[key])}
      onCommit={v => {
        if (v.trim() === '') { put(key, undefined); return }
        const n = Number(v)
        if (!Number.isFinite(n)) return 'Нужно число'
        if (nonNegative && n < 0) return 'Нужно число ≥ 0'
        put(key, n)
      }}
    />
  )
  switch (block.type) {
    case 'delay':
      return (
        <Section title="Задержка">
          <SelectField
            label="Вид задержки" value={String(p.kind ?? '')} options={vocab.delay_kinds}
            onChange={v => put('kind', v === '' ? undefined : v)}
          />
          {number('seconds', 'Секунды', true)}
          {p.kind === 'after_in_window' ? (
            <WindowField value={p.window} onCommit={w => put('window', w ?? undefined)} />
          ) : null}
          {p.kind === 'on_date' ? text('at', 'Дата (at)') : null}
        </Section>
      )
    case 'filter':
      return (
        <Section title="Фильтр">
          {text('field', 'Поле')}
          {scalar('equals', 'Равно')}
          {number('gte', 'Не меньше', false)}
        </Section>
      )
    case 'action':
      return (
        <Section title="Действие">
          <SelectField
            label="Действие" value={String(p.action ?? '')} options={vocab.actions}
            onChange={v => put('action', v === '' ? undefined : v)}
          />
          {p.action === 'tag' ? text('tag', 'Тег') : null}
          {p.action === 'set_field' ? <>{text('field', 'Поле')}{scalar('value', 'Значение')}</> : null}
        </Section>
      )
    case 'ask':
      return (
        <Section title="Вопрос">
          <SelectField
            label="Тип вопроса" value={String(p.type ?? '')} options={vocab.ask_types}
            onChange={v => put('type', v === '' ? undefined : v)}
          />
          {text('save', 'Сохранить в поле')}
        </Section>
      )
    default:
      return null
  }
}

type Vocab = ReturnType<TunnelStore['getState']>['vocabulary']
const VocabCtx = createContext<Vocab>({
  block_types: [], conditions: [], button_kinds: [], stages: [], delay_kinds: [], actions: [], ask_types: [], channels: [],
})

function ParamsJson({ block, shown, onApply }: {
  block: BlockDoc; shown: Set<string>; onApply: (extra: Params) => void
}) {
  const locked = useContext(LockCtx)
  const extra: Params = {}
  for (const [k, v] of Object.entries(block.params ?? {})) if (!shown.has(k)) extra[k] = v
  const value = JSON.stringify(extra, null, 2)
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState<string | null>(null)
  const mark = usePending()
  useEffect(() => { setDraft(value); setError(null); mark(false) }, [value, mark])
  const onBlur = () => {
    mark(false)
    if (draft === value) { setError(null); return }
    let parsed: unknown
    try {
      parsed = JSON.parse(draft)
    } catch (e) {
      setError(`Невалидный JSON: ${e instanceof Error ? e.message : String(e)}`)
      return
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      setError('Невалидный JSON: нужен объект {…}')
      return
    }
    setError(null)
    if (deepEqual(parsed, extra)) return
    onApply(parsed as Params)
  }
  return (
    <Section title="Параметры (JSON)">
      <textarea
        className="tp-input tp-textarea tp-mono" aria-label="Параметры (JSON)" rows={5} value={draft}
        disabled={locked} spellCheck={false}
        onChange={e => { setDraft(e.target.value); mark(e.target.value !== value) }} onBlur={onBlur}
      />
      {error ? <div className="tp-error" role="alert">{error}</div> : null}
    </Section>
  )
}

interface LangState {
  langs: string[]
  cur: string
  setLang: (l: string) => void
  addExtra: (l: string) => void
}

/** Языки блока: из content плюс только что добавленные без каналов; пустой блок показывает вкладку ru. */
function useLangs(block: BlockDoc): LangState {
  const [extra, setExtra] = useState<string[]>([])
  const [lang, setLang] = useState('')
  const found = Object.values(block.content ?? {}).flatMap(by => Object.keys(by ?? {}))
  const all = orderLangs([...found, ...extra])
  const langs = all.length ? all : ['ru']
  const cur = langs.includes(lang) ? lang : langs[0]
  return { langs, cur, setLang, addExtra: l => setExtra(x => [...x, l]) }
}

const textLabel = (ch: string, i: number): string => (i === 0 ? `Текст: ${ch}` : `Текст: ${ch} (${i + 1})`)

/**
 * Тексты одного канала на одном языке. Элемент списка = одно сообщение: у каждого своя textarea, абзацы
 * (пустая строка) остаются внутри элемента. Пустая ячейка («+ ещё текст») живёт только в панели и попадает
 * в документ, когда в ней появился текст; очистка элемента убирает его из списка.
 *
 * Ячейки адресуются устойчивым ключом из счётчика, а не индексом: ячейка p соответствует элементу p
 * (пока p < items.length), поэтому запись и удаление по ключу не «промахиваются» после сдвига списка.
 */
function ChannelTexts({ ch, lang, items, edit }: {
  ch: string; lang: string; items: string[]; edit: (fn: (b: BlockDoc) => Partial<BlockDoc>) => void
}) {
  const locked = useContext(LockCtx)
  const counter = useRef(0)
  const fresh = (n: number): number[] => Array.from({ length: n }, () => counter.current++)
  const [cells, setCells] = useState<number[]>(() => fresh(Math.max(items.length, 1)))
  // Список вырос снаружи (отмена, правка файла) — недостающие ячейки получают свои ключи.
  const need = Math.max(items.length, 1)
  if (cells.length < need) setCells(c => (c.length < need ? [...c, ...fresh(need - c.length)] : c))

  const setItems = (next: string[]): void => {
    edit(b => ({ content: { ...b.content, [ch]: { ...b.content?.[ch], [lang]: next } } }))
  }
  const commit = (key: number, text: string): void => {
    const p = cells.indexOf(key)
    if (p < 0) return
    const t = text.trim()
    if (p < items.length) {
      if (t === items[p]) return
      if (t === '') {
        setItems(items.filter((_, j) => j !== p))
        setCells(c => c.filter(k => k !== key))
      } else {
        setItems(items.map((x, j) => (j === p ? t : x)))
      }
      return
    }
    if (t === '') return
    // Пустая ячейка стала элементом: переезжает в конец списка элементов. Пока элементов не было, первая
    // пустая ячейка была лишь заглушкой — на её место встала эта, лишняя заглушка уходит.
    const rest = cells.slice(items.length).filter(k => k !== key)
    if (items.length === 0 && rest.length > 0) rest.pop()
    setCells([...cells.slice(0, items.length), key, ...rest])
    setItems([...items, t])
  }
  const remove = (key: number): void => {
    const p = cells.indexOf(key)
    if (p < 0) return
    if (p < items.length) setItems(items.filter((_, j) => j !== p))
    setCells(c => c.filter(k => k !== key))
  }

  return (
    <>
      {cells.map((key, i) => (
        <div key={key} className="tp-text">
          <TextField
            label={textLabel(ch, i)}
            title={i === 0 ? `${ch} · ${lang} (одно сообщение)` : `${ch} · ${lang} · текст ${i + 1}`}
            multiline rows={5} value={items[i] ?? ''}
            onCommit={v => { commit(key, v) }}
          />
          {cells.length > 1 || i < items.length ? (
            <button
              type="button" className="tp-icon-btn" aria-label={i === 0 ? `Удалить текст: ${ch}` : `Удалить текст: ${ch} (${i + 1})`}
              title="Удалить этот текст" disabled={locked}
              // Нажатие не должно уводить фокус из поля: иначе blur сдвинет список раньше клика.
              onMouseDown={e => e.preventDefault()} onClick={() => remove(key)}
            >
              <TypeIcon type="trash" size={14} />
            </button>
          ) : null}
        </div>
      ))}
      <button
        type="button" className="tunnel-btn tunnel-btn--secondary" aria-label={`Добавить текст: ${ch}`}
        disabled={locked} onClick={() => setCells(c => [...c, ...fresh(1)])}
      >
        <TypeIcon type="plus" size={14} />
        ещё текст
      </button>
    </>
  )
}

function ContentSection({ block, edit, ls }: {
  block: BlockDoc; edit: (fn: (b: BlockDoc) => Partial<BlockDoc>) => void; ls: LangState
}) {
  const locked = useContext(LockCtx)
  const content: Content = block.content ?? {}
  const { langs, cur, setLang } = ls
  const [newLang, setNewLang] = useState('')
  const [langError, setLangError] = useState<string | null>(null)

  const channels = Object.keys(content).filter(ch => cur in (content[ch] ?? {}))
  const vocabChannels = useContext(VocabCtx).channels
  const known = vocabChannels && vocabChannels.length ? vocabChannels : FALLBACK_CHANNELS
  const freeChannels = known.filter(ch => !channels.includes(ch))

  const addChannel = (ch: string): void => {
    if (!ch) return
    edit(b => ({ content: { ...b.content, [ch]: { ...b.content?.[ch], [cur]: [] } } }))
  }

  const addLang = (): void => {
    const code = newLang.trim().toLowerCase()
    if (!LANG_RE.test(code)) { setLangError('Код языка — 2 латинские буквы'); return }
    if (langs.includes(code)) { setLangError('Такой язык уже есть'); return }
    setLangError(null)
    if (channels.length) {
      // Новый язык стартует с теми же каналами, что у текущего, с пустыми списками абзацев.
      edit(b => {
        const next: Content = { ...b.content }
        for (const ch of channels) next[ch] = { ...next[ch], [code]: [] }
        return { content: next }
      })
    } else {
      ls.addExtra(code)
    }
    setLang(code)
    setNewLang('')
  }

  return (
    <Section title="Текст по языкам">
      <div className="tp-tabs" role="tablist" aria-label="Язык">
        {langs.map(l => (
          <button
            key={l} type="button" role="tab" aria-selected={l === cur}
            className={`tp-tab${l === cur ? ' tp-tab--on' : ''}`} onClick={() => setLang(l)}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="tp-pair tp-pair--add">
        <input
          className="tp-input" aria-label="Код нового языка" value={newLang} placeholder="код: en" maxLength={8}
          disabled={locked} onChange={e => setNewLang(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addLang() } }}
        />
        <button
          type="button" className="tunnel-btn tunnel-btn--secondary" aria-label="Добавить язык" disabled={locked}
          onClick={addLang}
        >
          + язык
        </button>
      </div>
      {langError ? <div className="tp-error" role="alert">{langError}</div> : null}
      {channels.map(ch => (
        <ChannelTexts key={`${block.id}:${cur}:${ch}`} ch={ch} lang={cur} items={content[ch]?.[cur] ?? []} edit={edit} />
      ))}
      {freeChannels.length ? (
        <SelectField
          label="Добавить канал" title="+ канал" value="" options={freeChannels} onChange={addChannel}
        />
      ) : null}
    </Section>
  )
}

function ButtonsSection({ store, block, lang }: { store: TunnelStore; block: BlockDoc; lang: string }) {
  const locked = useContext(LockCtx)
  const vocab = useContext(VocabCtx)
  const buttons = block.buttons ?? []
  const id = block.id

  const editButtons = (fn: (btns: ButtonDoc[]) => ButtonDoc[]): void => {
    store.getState().apply((d, l) => {
      const cur = d.blocks[id]
      return cur ? { doc: updateBlock(d, id, { buttons: fn(cur.buttons ?? []) }), layout: l } : { doc: d, layout: l }
    })
  }
  const editButton = (bid: string, fn: (b: ButtonDoc) => ButtonDoc): void =>
    editButtons(list => list.map(b => (b.id === bid ? fn(b) : b)))

  const add = (): void => {
    store.getState().apply((d, l) => {
      const cur = d.blocks[id]
      if (!cur) return { doc: d, layout: l }
      const list = cur.buttons ?? []
      const kind = vocab.button_kinds.includes('next') ? 'next' : (vocab.button_kinds[0] ?? 'next')
      const btn: ButtonDoc = { id: nextButtonId(list), kind, label: { [lang]: '' } }
      return { doc: updateBlock(d, id, { buttons: [...list, btn] }), layout: l }
    })
  }

  const remove = (bid: string): void => {
    store.getState().apply((d, l) => {
      const cur = d.blocks[id]
      if (!cur) return { doc: d, layout: l }
      const gone: number[] = []
      d.relations.forEach((r, i) => { if (r.from_block === id && r.from_button === bid) gone.push(i) })
      const d1 = gone.length ? removeRelations(d, gone) : d
      return {
        doc: updateBlock(d1, id, { buttons: (cur.buttons ?? []).filter(b => b.id !== bid) }),
        layout: l,
      }
    })
  }

  return (
    <Section
      title="Кнопки"
      action={(
        <button
          type="button" className="tunnel-btn tunnel-btn--secondary" aria-label="Добавить кнопку" disabled={locked}
          onClick={add}
        >
          <TypeIcon type="plus" size={14} />
          кнопка
        </button>
      )}
    >
      {buttons.length === 0 ? <p className="tp-hint">Кнопок нет</p> : null}
      {buttons.map(b => (
        <div key={b.id} className="tp-card">
          <div className="tp-card__head">
            <span className="tp-card__id">{b.id}</span>
            <button
              type="button" className="tp-icon-btn" aria-label={`Удалить кнопку ${b.id}`}
              title="Удалить кнопку и её связи" disabled={locked} onClick={() => remove(b.id)}
            >
              <TypeIcon type="trash" size={14} />
            </button>
          </div>
          <TextField
            label={`Подпись кнопки ${b.id}`} title={`Подпись (${lang})`} value={b.label?.[lang] ?? ''}
            onCommit={v => {
              editButton(b.id, x => {
                const label = { ...(x.label ?? {}) }
                if (v === '') delete label[lang]
                else label[lang] = v
                return { ...x, label }
              })
            }}
          />
          <SelectField
            label={`Вид кнопки ${b.id}`} title="Вид" value={b.kind} options={vocab.button_kinds} allowEmpty={false}
            onChange={v => editButton(b.id, x => ({ ...x, kind: v }))}
          />
          {b.kind === 'url' ? (
            <TextField
              label={`URL кнопки ${b.id}`} title="URL" value={b.url ?? ''}
              onCommit={v => { editButton(b.id, x => (v === '' ? without(x, 'url') : { ...x, url: v })) }}
            />
          ) : null}
          {b.kind === 'tunnel' ? (
            <TextField
              label={`Туннель кнопки ${b.id}`} title="Туннель" value={b.tunnel ?? ''}
              onCommit={v => { editButton(b.id, x => (v === '' ? without(x, 'tunnel') : { ...x, tunnel: v })) }}
            />
          ) : null}
        </div>
      ))}
    </Section>
  )
}

const EMPTY_BLOCK: BlockDoc = { id: '', type: '' }

function BlockPanel({ store, id }: { store: TunnelStore; id: string }) {
  const block = useStore(store, s => s.doc.blocks[id])
  const entryId = useStore(store, s => s.doc.entry)
  const vocab = useContext(VocabCtx)
  const ls = useLangs(block ?? EMPTY_BLOCK)

  if (!block) return null

  const edit = (fn: (b: BlockDoc) => Partial<BlockDoc>): void => {
    store.getState().apply((d, l) => {
      const cur = d.blocks[id]
      return cur ? { doc: updateBlock(d, id, fn(cur)), layout: l } : { doc: d, layout: l }
    })
  }
  const setParams = (fn: (p: Params) => Params): void => edit(b => ({ params: fn({ ...(b.params ?? {}) }) }))
  const put: PutParam = (key, value) => setParams(p => {
    if (value === undefined) delete p[key]
    else p[key] = value
    return p
  })

  const isEntry = entryId === id || block.entry === true
  const params = block.params ?? {}
  const shown = shownParamKeys(block.type, params)

  const toggleEntry = (checked: boolean): void => {
    store.getState().apply((d, l) => {
      if (checked) return { doc: setEntry(d, id), layout: l }
      let next = d.entry === id ? setEntry(d, '') : d
      if (next.blocks[id]?.entry === true) next = updateBlock(next, id, { entry: false })
      return { doc: next, layout: l }
    })
  }

  return (
    <>
      <Section title="Блок">
        <Field title="ID"><output className="tp-readonly" aria-label="ID блока">{block.id}</output></Field>
        <SelectField
          label="Тип блока" title="Тип" value={block.type} options={vocab.block_types} allowEmpty={false}
          optionLabel={typeLabel} onChange={v => { if (v !== block.type) edit(() => ({ type: v })) }}
        />
        <Field title="Вход туннеля">
          <LockedCheckbox label="Вход туннеля" checked={isEntry} onChange={toggleEntry} />
        </Field>
        <SelectField
          label="Стадия" value={block.stage ?? ''} options={vocab.stages}
          onChange={v => edit(() => ({ stage: v === '' ? null : v }))}
        />
        <TextField
          label="Заметка" multiline rows={3} value={block.note ?? ''}
          onCommit={v => { edit(() => ({ note: v === '' ? null : v })) }}
        />
      </Section>
      <ContentSection block={block} edit={edit} ls={ls} />
      <ButtonsSection store={store} block={block} lang={ls.cur} />
      <TypeFields block={block} put={put} />
      <ParamsJson
        block={block} shown={shown}
        onApply={extra => setParams(p => {
          const next: Params = {}
          for (const k of Object.keys(p)) if (shown.has(k)) next[k] = p[k]
          return { ...next, ...extra }
        })}
      />
    </>
  )
}

function LockedCheckbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  const locked = useContext(LockCtx)
  return (
    <input
      type="checkbox" className="tp-check" aria-label={label} checked={checked} disabled={locked}
      onChange={e => onChange(e.target.checked)}
    />
  )
}

// ---- связь -------------------------------------------------------------------------------------

function RelationPanel({ store, index }: { store: TunnelStore; index: number }) {
  const rel = useStore(store, s => s.doc.relations[index])
  const srcButtons = useStore(store, s => (rel ? s.doc.blocks[rel.from_block]?.buttons : undefined))
  const locked = useContext(LockCtx)
  const vocab = useContext(VocabCtx)
  if (!rel) return null

  const setCondition = (v: string): void => {
    store.getState().apply((d, l) => {
      const r = d.relations[index]
      if (!r || r.condition === v) return { doc: d, layout: l }
      const patch: Partial<RelationDoc> = { condition: v }
      if (v === 'button') {
        const first = d.blocks[r.from_block]?.buttons?.[0]?.id
        if (!r.from_button && first) patch.from_button = first
      } else if (r.from_button) {
        patch.from_button = null
      }
      return { doc: setRelation(d, index, patch), layout: l }
    })
  }
  const remove = (): void => {
    const ok = store.getState().apply((d, l) => ({ doc: removeRelations(d, [index]), layout: l }))
    if (ok) store.getState().select(null)
  }
  const buttonIds = (srcButtons ?? []).map(b => b.id)

  return (
    <Section title="Связь">
      <p className="tp-hint">{`${rel.from_block} → ${rel.to_block ?? rel.to_tunnel ?? '—'}`}</p>
      <SelectField
        label="Условие" value={rel.condition} options={vocab.conditions} allowEmpty={false}
        onChange={setCondition}
      />
      {rel.condition === 'button' ? (
        <SelectField
          label="Кнопка источника" value={rel.from_button ?? ''} options={buttonIds}
          optionLabel={bid => {
            const b = (srcButtons ?? []).find(x => x.id === bid)
            return b ? `${bid} · ${buttonLabel(b)}` : bid
          }}
          onChange={v => {
            store.getState().apply((d, l) => ({ doc: setRelation(d, index, { from_button: v === '' ? null : v }), layout: l }))
          }}
        />
      ) : null}
      <button
        type="button" className="tunnel-btn tunnel-btn--secondary tp-danger" aria-label="Удалить связь"
        disabled={locked} onClick={remove}
      >
        <TypeIcon type="trash" size={14} />
        Удалить связь
      </button>
    </Section>
  )
}

// ---- корень ------------------------------------------------------------------------------------

export function PropertiesPanel({ store, selected }: { store: TunnelStore; selected: NonNullable<Selection> }) {
  const vocabulary = useStore(store, s => s.vocabulary)
  const locked = useStore(store, s => (s.readonly && !s.newVersion) || s.agentLock)
  const reason = useStore(store, s => s.reason)
  return (
    <LockCtx.Provider value={locked}>
      <VocabCtx.Provider value={vocabulary}>
        <StoreCtx.Provider value={store}>
        <div className="tp-panel">
          <div className="tp-head">
            <h2 className="tp-title">{selected.kind === 'block' ? 'Свойства блока' : 'Свойства связи'}</h2>
            <button
              type="button" className="tunnel-btn tunnel-btn--secondary"
              onClick={() => store.getState().select(null)}
            >
              <TypeIcon type="close" size={14} />
              закрыть
            </button>
          </div>
          {locked ? <p className="tp-hint">{`Только чтение${reason ? `: ${reason}` : ''}`}</p> : null}
          {selected.kind === 'block'
            ? <BlockPanel key={selected.id} store={store} id={selected.id} />
            : <RelationPanel key={selected.id} store={store} index={Number(selected.id)} />}
        </div>
        </StoreCtx.Provider>
      </VocabCtx.Provider>
    </LockCtx.Provider>
  )
}

/** Правая колонка: выбран существующий блок или связь — свойства, иначе «Сборка». */
export function SidePanel({ store }: { store: TunnelStore }) {
  const selected = useStore(store, s => s.selected)
  const exists = useStore(store, s => {
    const sel = s.selected
    if (!sel) return false
    return sel.kind === 'block' ? sel.id in s.doc.blocks : !!s.doc.relations[Number(sel.id)]
  })
  const library = useStore(store, s => s.library)
  if (selected && exists) return <PropertiesPanel store={store} selected={selected} />
  // Библиотека: без выбора правая колонка пуста (без «Сборки», находок и истории).
  if (library) return null
  return <BuildPanel store={store} />
}
