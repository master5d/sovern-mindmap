import { describe, it, expect, afterEach } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createTunnelStore } from './store'
import { SidePanel } from './PropertiesPanel'
import type { BlockDoc, Finding, RelationDoc, TunnelDoc } from './types'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const urls = { graph: '/g', draft: '/d', layout: '/l' }

const VOCAB = {
  block_types: ['message', 'ask', 'delay', 'filter', 'action'],
  conditions: ['pass', 'button', 'delay_done', 'filter_yes', 'filter_no'],
  button_kinds: ['url', 'next', 'tunnel', 'offer'],
  stages: ['attract', 'core'],
  delay_kinds: ['after', 'after_in_window', 'on_date'],
  actions: ['tag', 'set_field', 'consent'],
  ask_types: ['text', 'date'],
}

const cleanups: Array<() => void> = []
afterEach(() => { while (cleanups.length) cleanups.pop()!() })

interface Opts {
  blocks?: BlockDoc[]
  relations?: RelationDoc[]
  extra?: Record<string, unknown>
  selected?: { kind: 'block' | 'relation'; id: string } | null
  findings?: { errors?: Finding[]; warnings?: Finding[] }
  locked?: boolean
}

function setup(o: Opts = {}) {
  const blocks: Record<string, BlockDoc> = {}
  for (const b of o.blocks ?? []) blocks[b.id] = b
  const doc: TunnelDoc = { id: 't', entry: '', blocks, relations: o.relations ?? [], ...(o.extra ?? {}) }
  const store = createTunnelStore(urls)
  store.setState({
    doc, layout: {}, vocabulary: VOCAB, selected: o.selected ?? null,
    findings: { ok: true, errors: o.findings?.errors ?? [], warnings: o.findings?.warnings ?? [] },
    readonly: !!o.locked,
  })
  store.temporal.getState().clear()
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  act(() => root.render(<SidePanel store={store} />))
  cleanups.push(() => { act(() => root.unmount()); el.remove() })
  const past = () => store.temporal.getState().pastStates.length
  return { store, el, past }
}

const q = <T extends HTMLElement = HTMLElement>(el: HTMLElement, label: string) =>
  el.querySelector(`[aria-label="${label}"]`) as T | null

function setValue(node: HTMLElement, value: string) {
  const proto = node instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : node instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  act(() => { node.focus() })
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(node, value)
    node.dispatchEvent(new Event(node instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}
const blur = (node: HTMLElement) => act(() => { node.blur() })
const edit = (node: HTMLElement, value: string) => { setValue(node, value); blur(node) }
const click = (node: Element | null) => act(() => { (node as HTMLElement).click() })

const msg = (over: Partial<BlockDoc> = {}): BlockDoc => ({
  id: 'message-1', type: 'message', content: { telegram: { ru: ['Привет'] } }, ...over,
})

describe('PropertiesPanel', () => {
  it('editing message text updates content and is one undo step', () => {
    const { store, el, past } = setup({
      blocks: [msg()], selected: { kind: 'block', id: 'message-1' },
    })
    const ta = q<HTMLTextAreaElement>(el, 'Текст: telegram')!
    expect(ta.value).toBe('Привет')
    // Несколько «нажатий» подряд: пока поле в фокусе, история не растёт.
    setValue(ta, 'П')
    setValue(ta, 'Пр')
    setValue(ta, 'Первый\n\n\n  Второй  \n\n')
    expect(past()).toBe(0)
    blur(ta)
    // Пустая строка внутри текста — абзац одного сообщения, а не граница между элементами списка.
    expect(store.getState().doc.blocks['message-1'].content).toEqual({ telegram: { ru: ['Первый\n\n\n  Второй'] } })
    expect(past()).toBe(1)
    act(() => store.temporal.getState().undo())
    expect(store.getState().doc.blocks['message-1'].content).toEqual({ telegram: { ru: ['Привет'] } })
    // Без правок blur ничего не пишет.
    blur(q<HTMLTextAreaElement>(el, 'Текст: telegram')!)
    expect(past()).toBe(0)
  })

  describe('text list of a channel (one element = one message)', () => {
    const two = (): BlockDoc => msg({
      content: { telegram: { ru: ['Абзац 1\n\nАбзац 2', 'Второе сообщение'] }, email: { ru: ['Письмо'] } },
    })

    it('shows one textarea per element, a paragraph break stays inside its element', () => {
      const { el } = setup({ blocks: [two()], selected: { kind: 'block', id: 'message-1' } })
      expect(q<HTMLTextAreaElement>(el, 'Текст: telegram')!.value).toBe('Абзац 1\n\nАбзац 2')
      expect(q<HTMLTextAreaElement>(el, 'Текст: telegram (2)')!.value).toBe('Второе сообщение')
      expect(q(el, 'Текст: telegram (3)')).toBeNull()
    })

    it('read, edit another element, save: the element with a blank line stays as it came', () => {
      const { store, el } = setup({ blocks: [two()], selected: { kind: 'block', id: 'message-1' } })
      edit(q(el, 'Текст: telegram (2)')!, 'Исправлено')
      expect(store.getState().doc.blocks['message-1'].content).toEqual({
        telegram: { ru: ['Абзац 1\n\nАбзац 2', 'Исправлено'] }, email: { ru: ['Письмо'] },
      })
      // Фокус и уход из поля без правки ничего не пишут.
      const before = store.getState().doc
      blur(q(el, 'Текст: telegram')!)
      expect(store.getState().doc).toBe(before)
    })

    it('a list of two stays two when another field of the block is edited', () => {
      const { store, el } = setup({ blocks: [two()], selected: { kind: 'block', id: 'message-1' } })
      edit(q(el, 'Заметка')!, 'заметка')
      expect(store.getState().doc.blocks['message-1'].content?.telegram?.ru)
        .toEqual(['Абзац 1\n\nАбзац 2', 'Второе сообщение'])
    })

    it('"+ ещё текст" adds an element only once it has text; delete removes one element', () => {
      const { store, el, past } = setup({ blocks: [two()], selected: { kind: 'block', id: 'message-1' } })
      click(q(el, 'Добавить текст: telegram'))
      expect(past()).toBe(0) // пустая ячейка — не правка документа
      edit(q(el, 'Текст: telegram (3)')!, 'Третье')
      expect(store.getState().doc.blocks['message-1'].content?.telegram?.ru)
        .toEqual(['Абзац 1\n\nАбзац 2', 'Второе сообщение', 'Третье'])
      click(q(el, 'Удалить текст: telegram (2)'))
      expect(store.getState().doc.blocks['message-1'].content?.telegram?.ru).toEqual(['Абзац 1\n\nАбзац 2', 'Третье'])
      expect(q<HTMLTextAreaElement>(el, 'Текст: telegram (2)')!.value).toBe('Третье')
    })

    it('clearing an element removes it from the list', () => {
      const { store, el } = setup({ blocks: [two()], selected: { kind: 'block', id: 'message-1' } })
      edit(q(el, 'Текст: telegram')!, '   ')
      expect(store.getState().doc.blocks['message-1'].content?.telegram?.ru).toEqual(['Второе сообщение'])
    })

    it('empty channel: "+ ещё текст", text in the second cell is stored once and shown once', () => {
      const { store, el } = setup({
        blocks: [msg({ content: { telegram: { ru: [] } } })], selected: { kind: 'block', id: 'message-1' },
      })
      click(q(el, 'Добавить текст: telegram'))
      const second = q<HTMLTextAreaElement>(el, 'Текст: telegram (2)')!
      edit(second, 'Привет')
      const ru = () => store.getState().doc.blocks['message-1'].content?.telegram?.ru
      const shown = () => Array.from(el.querySelectorAll('textarea')).filter(t => t.value === 'Привет')
      expect(ru()).toEqual(['Привет'])
      expect(shown()).toHaveLength(1)
      expect(el.querySelectorAll('.tp-text')).toHaveLength(1)
      // Повторный blur ничего не дублирует.
      blur(shown()[0])
      expect(ru()).toEqual(['Привет'])
      expect(shown()).toHaveLength(1)
    })

    it('clear a text and press its trash at once removes only that element', () => {
      const { store, el } = setup({
        blocks: [msg({ content: { telegram: { ru: ['a', 'b', 'c'] } } })], selected: { kind: 'block', id: 'message-1' },
      })
      setValue(q(el, 'Текст: telegram (2)')!, '')
      const trash = q(el, 'Удалить текст: telegram (2)')!
      // Браузер на mousedown уводит фокус из поля (blur → список сжимается), если mousedown не отменён.
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      act(() => { trash.dispatchEvent(down) })
      if (!down.defaultPrevented) act(() => { (document.activeElement as HTMLElement | null)?.blur() })
      click(trash)
      expect(store.getState().doc.blocks['message-1'].content?.telegram?.ru).toEqual(['a', 'c'])
    })

    it('trash button sits beside its textarea (.tp-text is a row)', () => {
      const css = readFileSync(resolve(__dirname, 'tunnel.css'), 'utf8')
      const rule = /\.tp-text\s*\{([^}]*)\}/.exec(css)
      expect(rule).not.toBeNull()
      expect(rule![1]).toMatch(/display:\s*flex/)
      expect(css).toMatch(/\.tp-text\s+\.tp-field\s*\{[^}]*flex:\s*1/)
    })

    it('an empty channel shows one textarea and writes a one-element list', () => {
      const { store, el } = setup({
        blocks: [msg({ content: { telegram: { ru: [] } } })], selected: { kind: 'block', id: 'message-1' },
      })
      edit(q(el, 'Текст: telegram')!, 'Раз\n\nдва')
      expect(store.getState().doc.blocks['message-1'].content?.telegram?.ru).toEqual(['Раз\n\nдва'])
    })
  })

  describe('channel list', () => {
    const options = (el: HTMLElement) =>
      Array.from(q<HTMLSelectElement>(el, 'Добавить канал')!.options).map(o => o.value).filter(Boolean)

    it('comes from vocabulary.channels', () => {
      const { store, el } = setup({ blocks: [msg()], selected: { kind: 'block', id: 'message-1' } })
      act(() => { store.setState({ vocabulary: { ...VOCAB, channels: ['telegram', 'email', 'newchan'] } }) })
      expect(options(el)).toEqual(['email', 'newchan'])
    })

    it('falls back to the built-in list when the server sent none', () => {
      const { el } = setup({ blocks: [msg()], selected: { kind: 'block', id: 'message-1' } })
      expect(options(el)).toEqual(['email', 'whatsapp', 'instagram', 'facebook', 'viber', 'sms'])
    })
  })

  it('delay fields write params.kind/seconds/window', () => {
    const delay: BlockDoc = { id: 'delay-1', type: 'delay', params: { kind: 'after', seconds: 5 } }
    const { store, el } = setup({ blocks: [delay], selected: { kind: 'block', id: 'delay-1' } })
    expect(q(el, 'Окно: с')).toBeNull()
    edit(q(el, 'Вид задержки')!, 'after_in_window')
    edit(q(el, 'Секунды')!, '30')
    edit(q(el, 'Окно: с')!, '09:00')
    // Одно время окна ещё не окно: запись ждёт второго.
    expect(store.getState().doc.blocks['delay-1'].params).toEqual({ kind: 'after_in_window', seconds: 30 })
    edit(q(el, 'Окно: по')!, '18:30')
    expect(store.getState().doc.blocks['delay-1'].params).toEqual({
      kind: 'after_in_window', seconds: 30, window: ['09:00', '18:30'],
    })
    // Невалидное время и отрицательные секунды не пишутся.
    edit(q(el, 'Окно: по')!, '25:99')
    edit(q(el, 'Секунды')!, '-1')
    expect(store.getState().doc.blocks['delay-1'].params).toEqual({
      kind: 'after_in_window', seconds: 30, window: ['09:00', '18:30'],
    })
    edit(q(el, 'Вид задержки')!, 'on_date')
    expect(q(el, 'Окно: с')).toBeNull()
    edit(q(el, 'Дата (at)')!, '2026-12-15')
    expect(store.getState().doc.blocks['delay-1'].params?.at).toBe('2026-12-15')
  })

  it('unknown params survive and are editable as JSON', () => {
    const delay: BlockDoc = {
      id: 'delay-1', type: 'delay', note: 'n', sources: ['keep'],
      params: { kind: 'after', seconds: 5, x_unknown: { a: 1 } },
    }
    const { store, el } = setup({
      blocks: [delay], selected: { kind: 'block', id: 'delay-1' },
      extra: { campaign: { id: 'c' }, sources: [{ code: 's' }] },
    })
    const json = q<HTMLTextAreaElement>(el, 'Параметры (JSON)')!
    // Показываются только ключи, которых нет в полях типа.
    expect(JSON.parse(json.value)).toEqual({ x_unknown: { a: 1 } })
    // Правка поля не трогает неизвестное.
    edit(q(el, 'Секунды')!, '7')
    expect(store.getState().doc.blocks['delay-1'].params).toEqual({ kind: 'after', seconds: 7, x_unknown: { a: 1 } })
    // Правка JSON меняет только неизвестные ключи, поля остаются.
    edit(json, '{"y": 2}')
    expect(store.getState().doc.blocks['delay-1'].params).toEqual({ kind: 'after', seconds: 7, y: 2 })
    const d = store.getState().doc
    expect(d.campaign).toEqual({ id: 'c' })
    expect(d.sources).toEqual([{ code: 's' }])
    expect(d.blocks['delay-1'].sources).toEqual(['keep'])
    expect(d.blocks['delay-1'].note).toBe('n')
  })

  it('invalid JSON shows error and does not apply', () => {
    const delay: BlockDoc = { id: 'delay-1', type: 'delay', params: { kind: 'after', x_unknown: 1 } }
    const { store, el, past } = setup({ blocks: [delay], selected: { kind: 'block', id: 'delay-1' } })
    const before = store.getState().doc
    edit(q(el, 'Параметры (JSON)')!, '{"y": ')
    expect(el.textContent).toMatch(/JSON/)
    expect(el.querySelector('[role="alert"]')).not.toBeNull()
    expect(store.getState().doc).toBe(before)
    expect(past()).toBe(0)
    // Не объект — тоже ошибка.
    edit(q(el, 'Параметры (JSON)')!, '[1]')
    expect(el.querySelector('[role="alert"]')).not.toBeNull()
    expect(store.getState().doc).toBe(before)
    // Валидный JSON — ошибка уходит.
    edit(q(el, 'Параметры (JSON)')!, '{"y": 1}')
    expect(el.querySelector('[role="alert"]')).toBeNull()
    expect(store.getState().doc.blocks['delay-1'].params).toEqual({ kind: 'after', y: 1 })
  })

  it('removing a button removes its relations', () => {
    const b: BlockDoc = msg({
      buttons: [
        { id: 'b1', kind: 'next', label: { ru: 'Да' }, score: 3 },
        { id: 'b2', kind: 'next', label: { ru: 'Нет' } },
      ],
    })
    const other: BlockDoc = { id: 'message-2', type: 'message' }
    const relations: RelationDoc[] = [
      { from_block: 'message-1', from_button: 'b1', to_block: 'message-2', condition: 'button' },
      { from_block: 'message-1', from_button: 'b2', to_block: 'message-2', condition: 'button' },
      { from_block: 'message-2', to_block: 'message-1', condition: 'pass' },
    ]
    const { store, el, past } = setup({ blocks: [b, other], relations, selected: { kind: 'block', id: 'message-1' } })
    click(q(el, 'Удалить кнопку b1'))
    const s = store.getState().doc
    expect(s.blocks['message-1'].buttons).toEqual([{ id: 'b2', kind: 'next', label: { ru: 'Нет' } }])
    expect(s.relations).toEqual([relations[1], relations[2]])
    expect(past()).toBe(1)
    // Новая кнопка: наименьшее свободное b<n>.
    click(el.querySelector('[aria-label="Добавить кнопку"]'))
    const ids = (store.getState().doc.blocks['message-1'].buttons ?? []).map(x => x.id)
    expect(ids).toEqual(['b2', 'b1'])
    click(el.querySelector('[aria-label="Добавить кнопку"]'))
    expect((store.getState().doc.blocks['message-1'].buttons ?? []).map(x => x.id)).toEqual(['b2', 'b1', 'b3'])
  })

  it('entry checkbox sets tunnel entry', () => {
    const { store, el } = setup({
      blocks: [msg(), { id: 'message-2', type: 'message' }], extra: { entry: 'message-2' },
      selected: { kind: 'block', id: 'message-1' },
    })
    const cb = q<HTMLInputElement>(el, 'Вход туннеля')!
    expect(cb.checked).toBe(false)
    click(cb)
    expect(store.getState().doc.entry).toBe('message-1')
    expect(q<HTMLInputElement>(el, 'Вход туннеля')!.checked).toBe(true)
    click(q(el, 'Вход туннеля'))
    expect(store.getState().doc.entry).toBe('')
  })

  it('relation panel changes condition', () => {
    const b: BlockDoc = msg({ buttons: [{ id: 'b1', kind: 'next', label: { ru: 'Да' } }] })
    const relations: RelationDoc[] = [
      { from_block: 'message-1', to_block: 'message-2', condition: 'pass', branch: 'x' },
      { from_block: 'message-2', to_block: 'message-1', condition: 'pass' },
    ]
    const { store, el, past } = setup({
      blocks: [b, { id: 'message-2', type: 'message' }], relations, selected: { kind: 'relation', id: '0' },
    })
    expect(q(el, 'Кнопка источника')).toBeNull()
    edit(q(el, 'Условие')!, 'button')
    let r = store.getState().doc.relations
    expect(r[0]).toEqual({ ...relations[0], condition: 'button', from_button: 'b1' })
    expect(r[1]).toBe(relations[1])
    expect(past()).toBeGreaterThanOrEqual(1)
    expect(q(el, 'Кнопка источника')).not.toBeNull()
    edit(q(el, 'Условие')!, 'delay_done')
    r = store.getState().doc.relations
    expect(r[0].condition).toBe('delay_done')
    expect(r[0].from_button ?? null).toBeNull()
    expect(r[0].branch).toBe('x')
    click(q(el, 'Удалить связь'))
    expect(store.getState().doc.relations).toEqual([relations[1]])
  })

  it('no selection shows build panel with Агент default and findings list', () => {
    const findings: Finding[] = [
      { code: 'no_text', where: 'message-1.content', detail: 'пустой текст' },
      { code: 'dangling', where: 'relations[0]', detail: 'связь в никуда' },
      { code: 'no_entry', where: 'entry', detail: 'нет входа' },
    ]
    const { store, el } = setup({
      blocks: [msg(), { id: 'message-2', type: 'message' }],
      relations: [{ from_block: 'message-1', to_block: 'message-2', condition: 'pass' }],
      findings: { errors: [findings[0], findings[2]], warnings: [findings[1]] },
    })
    const agent = q<HTMLInputElement>(el, 'Агент')!
    const hand = q<HTMLInputElement>(el, 'Руками')!
    expect(agent.checked).toBe(true)
    expect(hand.checked).toBe(false)
    // Без store агента (страница без data-agent) — честная подпись, а не пустое место.
    expect(el.textContent).toContain('Агент недоступен')
    expect(el.textContent).toContain('пустой текст')
    expect(el.textContent).toContain('нет входа')
    click(hand)
    expect(el.textContent).not.toContain('Агент недоступен')
    // Клик по находке выбирает блок / связь.
    click(Array.from(el.querySelectorAll('button')).find(x => /пустой текст/.test(x.textContent ?? ''))!)
    expect(store.getState().selected).toEqual({ kind: 'block', id: 'message-1' })
    expect(q(el, 'Тип блока')).not.toBeNull()
    // «× закрыть» возвращает «Сборку».
    click(Array.from(el.querySelectorAll('button')).find(x => /закрыть/.test(x.textContent ?? ''))!)
    expect(store.getState().selected).toBeNull()
    expect(q(el, 'Агент')).not.toBeNull()
    store.getState().select({ kind: 'relation', id: '0' })
  })

  it('language tabs: add validates code, copies channels with empty paragraphs', () => {
    const b = msg({ content: { telegram: { ru: ['Привет'] }, email: { ru: ['Письмо'] } } })
    const { store, el } = setup({ blocks: [b], selected: { kind: 'block', id: 'message-1' } })
    const input = q<HTMLInputElement>(el, 'Код нового языка')!
    for (const bad of ['e', 'eng', 'е1', '12']) {
      edit(input, bad)
      click(q(el, 'Добавить язык'))
      expect(el.querySelector('[role="alert"]')).not.toBeNull()
    }
    edit(input, 'RU')
    click(q(el, 'Добавить язык'))
    expect(el.textContent).toContain('уже есть')
    expect(store.getState().doc.blocks['message-1'].content).toEqual(b.content)
    edit(input, 'EN')
    click(q(el, 'Добавить язык'))
    expect(store.getState().doc.blocks['message-1'].content).toEqual({
      telegram: { ru: ['Привет'], en: [] }, email: { ru: ['Письмо'], en: [] },
    })
    // Вкладка en открыта: правим её текст.
    edit(q(el, 'Текст: telegram')!, 'Hello')
    expect(store.getState().doc.blocks['message-1'].content?.telegram).toEqual({ ru: ['Привет'], en: ['Hello'] })
  })

  it('locked editor disables fields', () => {
    const { store, el } = setup({
      blocks: [msg()], selected: { kind: 'block', id: 'message-1' }, locked: true,
    })
    expect(q<HTMLTextAreaElement>(el, 'Текст: telegram')!.disabled).toBe(true)
    expect(q<HTMLSelectElement>(el, 'Тип блока')!.disabled).toBe(true)
    const before = store.getState().doc
    edit(q(el, 'Заметка')!, 'x')
    expect(store.getState().doc).toBe(before)
  })
})
