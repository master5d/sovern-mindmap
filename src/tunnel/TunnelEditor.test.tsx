import { describe, it, expect, afterEach, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { createTunnelStore } from './store'
import { createAgentStore } from './agent'
import { TunnelEditor } from './TunnelEditor'
import { startNewDraft } from './HistoryPanel'
import { mount } from './main'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TYPE_COLORS, COLOR_ERROR, COLOR_WARNING } from './palette'
import { removeRelations } from './model'
import type { GraphPayload, TunnelDoc } from './types'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

class RO { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).ResizeObserver = RO
class DM { m22 = 1; constructor(_?: string) {} }
;(globalThis as any).DOMMatrixReadOnly = DM

const urls = { graph: '/g', draft: '/d', layout: '/l' }

const doc0 = (): TunnelDoc => ({
  id: 't', name: 'T', status: 'draft', version: 1, entry: 'message-1',
  blocks: { 'message-1': { id: 'message-1', type: 'message' } },
  relations: [],
})

const payload = (over: Partial<GraphPayload> = {}): GraphPayload => ({
  slug: 's', version: 1, sha: 'abcdef0123456789', snapshot: 4, approval: 'none', readonly: false, reason: '',
  tunnel: doc0(), layout: { 'message-1': [0, 0] },
  validate: { ok: true, errors: [], warnings: [] },
  vocabulary: {
    block_types: ['message', 'delay'], conditions: [], button_kinds: [], stages: [],
    delay_kinds: [], actions: [], ask_types: [],
  },
  ...over,
})

const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length) cleanups.pop()!()
  vi.unstubAllGlobals()
})

async function setup(p: GraphPayload = payload()) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
    new Response(JSON.stringify(p), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  ))
  const store = createTunnelStore(urls)
  await act(async () => { await store.getState().load() })
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  await act(async () => { root.render(<TunnelEditor store={store} />) })
  cleanups.push(() => { act(() => root.unmount()); el.remove() })
  return { store, el }
}

const button = (el: HTMLElement, re: RegExp) =>
  Array.from(el.querySelectorAll('button')).find(b => re.test(`${b.textContent ?? ''} ${b.getAttribute('aria-label') ?? ''}`)) as HTMLButtonElement | undefined

const selectedNodeIds = (el: HTMLElement) =>
  Array.from(el.querySelectorAll('.react-flow__node.selected')).map(n => n.getAttribute('data-id')).sort()

const key = (target: Element | Document, init: KeyboardEventInit) =>
  act(() => { target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })) })

describe('TunnelEditor', () => {
  async function mountLibrary(graph: GraphPayload) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(graph))))
    const store = createTunnelStore({ graph: urls.graph }, { library: true })
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    cleanups.push(() => { act(() => root.unmount()); el.remove() })
    await act(async () => { root.render(<TunnelEditor store={store} />) })
    expect(el.querySelector('.react-flow[inert]')).toBeTruthy()
    await act(async () => { expect(await store.getState().load()).toBe(true) })
    return el
  }

  it('reveals the actual React Flow transform only after the last library block is measured', async () => {
    const observers = new Map<Element, (entries: { target: Element }[]) => void>()
    vi.stubGlobal('ResizeObserver', class {
      constructor(private report: (entries: { target: Element }[]) => void) {}
      observe(target: Element) { observers.set(target, this.report) }
      unobserve(target: Element) { observers.delete(target) }
      disconnect() {}
    })
    const el = await mountLibrary(payload({
      tunnel: {
        ...doc0(), blocks: { ...doc0().blocks, far: { id: 'far', type: 'message' } },
      },
      layout: { 'message-1': [4000, 1500], far: [30000, 20000] },
    }))

    Object.defineProperties(el.querySelector('.tunnel-editor__canvas')!, {
      clientWidth: { value: 1200 }, clientHeight: { value: 800 },
    })
    const flow = el.querySelector('.react-flow')!
    const visibleTransforms: string[] = []
    const observer = new MutationObserver(() => {
      if (!flow.hasAttribute('inert')) {
        visibleTransforms.push(flow.querySelector<HTMLElement>('.react-flow__viewport')!.style.transform)
      }
    })
    observer.observe(flow, { attributes: true, attributeFilter: ['inert'] })
    cleanups.push(() => observer.disconnect())
    const measure = async (id: string) => {
      const target = flow.querySelector(`.react-flow__node[data-id="${id}"]`)!
      Object.defineProperties(target, { offsetWidth: { value: 240 }, offsetHeight: { value: 80 } })
      await act(async () => { observers.get(target)!([{ target }]) })
    }
    await measure('far')
    expect(flow.hasAttribute('inert')).toBe(true)
    await measure('message-1')
    expect(visibleTransforms).toEqual(['translate(-1872px,-524px) scale(0.6)'])
  })

  it('ends library loading as soon as an empty graph arrives', async () => {
    const el = await mountLibrary(payload({ tunnel: { id: 'empty', blocks: {}, relations: [] }, layout: {} }))
    expect(el.querySelector('.tunnel-editor__loading')).toBeNull()
    expect(el.querySelector('.react-flow')?.hasAttribute('inert')).toBe(false)
  })

  it('palette adds a block and marks dirty', async () => {
    const { store, el } = await setup()
    expect(store.getState().dirtyDoc).toBe(false)
    const add = button(el, /Добавить блок: Задержка/)
    expect(add).toBeTruthy()
    act(() => { add!.click() })
    const s = store.getState()
    expect(Object.keys(s.doc.blocks)).toContain('delay-1')
    expect(s.dirtyDoc).toBe(true)
    expect(Number.isInteger(s.layout['delay-1'][0])).toBe(true)
    expect(Number.isInteger(s.layout['delay-1'][1])).toBe(true)
    expect(button(el, /Сохранить/)!.disabled).toBe(false)
  })

  it('a freshly created tunnel (no blocks/relations keys in the payload) renders a working editor', async () => {
    const { store, el } = await setup(payload({
      tunnel: { id: 'proverka-xolsta', name: 'Проверка холста' } as unknown as TunnelDoc,
      layout: {}, sha: '7ba2abcdef012345', snapshot: 1, version: null,
      validate: { ok: true, errors: [], warnings: [{ code: 'no_menu', where: 'blocks', detail: 'нет блока menu с /stop' }] },
      vocabulary: {
        block_types: ['message', 'delay'], conditions: [], button_kinds: [], stages: [],
        delay_kinds: [], actions: [], ask_types: [],
      },
    }))
    expect(el.querySelector('.tunnel-editor')).toBeTruthy()
    const add = button(el, /Добавить блок: Сообщение/)
    expect(add).toBeTruthy()
    expect(store.getState().dirtyDoc).toBe(false)
    act(() => { add!.click() })
    const s = store.getState()
    expect(Object.keys(s.doc.blocks)).toEqual(['message-1'])
    expect(s.doc.relations).toEqual([])
    expect(s.dirtyDoc).toBe(true)
  })

  it('ctrl+z undoes add, ctrl+shift+z redoes', async () => {
    const { store, el } = await setup()
    act(() => { button(el, /Добавить блок: Задержка/)!.click() })
    expect('delay-1' in store.getState().doc.blocks).toBe(true)
    key(document.body, { key: 'z', ctrlKey: true })
    expect('delay-1' in store.getState().doc.blocks).toBe(false)
    expect(store.getState().dirtyDoc).toBe(false)
    key(document.body, { key: 'Z', ctrlKey: true, shiftKey: true })
    expect('delay-1' in store.getState().doc.blocks).toBe(true)
    key(document.body, { key: 'z', metaKey: true })
    expect('delay-1' in store.getState().doc.blocks).toBe(false)
    key(document.body, { key: 'y', ctrlKey: true })
    expect('delay-1' in store.getState().doc.blocks).toBe(true)
  })

  it('undo/redo are ignored while typing in an input, Ctrl+S is not (it saves and blocks the browser dialog)', async () => {
    const { store, el } = await setup()
    act(() => { button(el, /Добавить блок: Задержка/)!.click() })
    const input = document.createElement('input')
    document.body.appendChild(input)
    cleanups.push(() => input.remove())
    key(input, { key: 'z', ctrlKey: true })
    expect('delay-1' in store.getState().doc.blocks).toBe(true)
    const save = vi.fn().mockResolvedValue(true)
    store.setState({ save })
    const ev = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })
    act(() => { input.dispatchEvent(ev) })
    expect(save).toHaveBeenCalledTimes(1)
    expect(ev.defaultPrevented).toBe(true)
  })

  it('ctrl+s saves and prevents the browser dialog', async () => {
    const { store, el } = await setup()
    act(() => { button(el, /Добавить блок: Задержка/)!.click() })
    const save = vi.fn().mockResolvedValue(true)
    store.setState({ save })
    const ev = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })
    act(() => { document.body.dispatchEvent(ev) })
    expect(save).toHaveBeenCalledTimes(1)
    expect(ev.defaultPrevented).toBe(true)
  })

  it('readonly hides Save, shows Новая версия for approved', async () => {
    const { store, el } = await setup(payload({ readonly: true, approval: 'approved', reason: 'версия утверждена' }))
    expect(button(el, /Сохранить/)).toBeUndefined()
    const nv = button(el, /Новая версия/)
    expect(nv).toBeTruthy()
    expect(el.textContent).toContain('abcdef01')
    expect(el.textContent).toContain('черновик №4')
    act(() => { button(el, /Добавить блок: Задержка/)!.click() })
    expect('delay-1' in store.getState().doc.blocks).toBe(false)
    act(() => { nv!.click() })
    expect(store.getState().newVersion).toBe(true)
    expect(button(el, /Новая версия/)).toBeUndefined()
    expect(button(el, /Сохранить/)).toBeTruthy()
  })

  it('published version shows the reason and no buttons', async () => {
    const { el } = await setup(payload({ readonly: true, approval: 'none', reason: 'опубликованная версия' }))
    expect(button(el, /Сохранить/)).toBeUndefined()
    expect(button(el, /Новая версия/)).toBeUndefined()
    expect(el.textContent).toContain('опубликованная версия')
  })

  it('shows Новая версия for waiting approval and unlocks editing', async () => {
    const { store, el } = await setup(payload({ readonly: true, approval: 'waiting', reason: 'ждёт утверждения' }))
    expect(button(el, /Сохранить/)).toBeUndefined()
    const nv = button(el, /Новая версия/)
    expect(nv).toBeTruthy()
    act(() => { nv!.click() })
    expect(store.getState().newVersion).toBe(true)
    expect(button(el, /Новая версия/)).toBeUndefined()
    expect(button(el, /Сохранить/)).toBeTruthy()
    act(() => { button(el, /Добавить блок: Задержка/)!.click() })
    expect('delay-1' in store.getState().doc.blocks).toBe(true)
  })

  it('shortcuts work on a Russian layout (match by e.code)', async () => {
    const { store, el } = await setup()
    act(() => { button(el, /Добавить блок: Задержка/)!.click() })
    expect('delay-1' in store.getState().doc.blocks).toBe(true)
    key(document.body, { key: 'я', code: 'KeyZ', ctrlKey: true })
    expect('delay-1' in store.getState().doc.blocks).toBe(false)
    key(document.body, { key: 'н', code: 'KeyY', ctrlKey: true })
    expect('delay-1' in store.getState().doc.blocks).toBe(true)
    key(document.body, { key: 'Я', code: 'KeyZ', ctrlKey: true })
    expect('delay-1' in store.getState().doc.blocks).toBe(false)
    key(document.body, { key: 'Я', code: 'KeyZ', ctrlKey: true, shiftKey: true })
    expect('delay-1' in store.getState().doc.blocks).toBe(true)
    const save = vi.fn().mockResolvedValue(true)
    store.setState({ save })
    const ev = new KeyboardEvent('keydown', { key: 'ы', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true })
    act(() => { document.body.dispatchEvent(ev) })
    expect(save).toHaveBeenCalledTimes(1)
    expect(ev.defaultPrevented).toBe(true)
  })

  it('AZERTY-like layout: latin e.key wins over e.code', async () => {
    const { store, el } = await setup()
    act(() => { button(el, /Добавить блок: Задержка/)!.click() })
    key(document.body, { key: 'z', code: 'KeyW', ctrlKey: true })
    expect('delay-1' in store.getState().doc.blocks).toBe(false)
  })

  it('adding a block from the palette leaves exactly the new block selected', async () => {
    const { store, el } = await setup()
    act(() => { store.getState().select({ kind: 'block', id: 'message-1' }) })
    expect(selectedNodeIds(el)).toEqual(['message-1'])
    act(() => { button(el, /Добавить блок: Задержка/)!.click() })
    expect(store.getState().selected).toEqual({ kind: 'block', id: 'delay-1' })
    expect(selectedNodeIds(el)).toEqual(['delay-1'])
  })

  it('a node selected in the flow is not left selected after the palette adds a block', async () => {
    const { store, el } = await setup()
    const node = el.querySelector('.react-flow__node[data-id="message-1"]') as HTMLElement
    expect(node).toBeTruthy()
    await act(async () => { node.click() })
    expect(selectedNodeIds(el)).toEqual(['message-1'])
    expect(store.getState().selected).toEqual({ kind: 'block', id: 'message-1' })
    act(() => { button(el, /Добавить блок: Задержка/)!.click() })
    expect(store.getState().selected).toEqual({ kind: 'block', id: 'delay-1' })
    expect(selectedNodeIds(el)).toEqual(['delay-1'])
  })

  it('right column shows the build panel, then block properties for the selected block', async () => {
    const { store, el } = await setup()
    const right = el.querySelector('.tunnel-editor__right') as HTMLElement
    expect(right.textContent).toContain('Сборка')
    act(() => { store.getState().select({ kind: 'block', id: 'message-1' }) })
    expect(right.querySelector('[aria-label="Тип блока"]')).not.toBeNull()
    expect(right.textContent).not.toContain('Сборка')
    act(() => { store.getState().select(null) })
    expect(right.textContent).toContain('Сборка')
  })

  describe('keys with focus inside the right panel', () => {
    const withPanelButton = async () => {
      const ctx = await setup()
      act(() => { ctx.store.getState().select({ kind: 'block', id: 'message-1' }) })
      const tab = ctx.el.querySelector('.tunnel-editor__right [role="tab"]') as HTMLButtonElement
      expect(tab).toBeTruthy()
      act(() => { tab.focus() })
      expect(document.activeElement).toBe(tab)
      return { ...ctx, tab }
    }

    it('Delete and Backspace on a focused panel button do not delete the selected block', async () => {
      const { store, tab } = await withPanelButton()
      // Удаление React Flow асинхронно (await onBeforeDelete): ждём микротаски, иначе тест зелёный вхолостую.
      await act(async () => { key(tab, { key: 'Delete', code: 'Delete' }) })
      await act(async () => { key(tab, { key: 'Backspace', code: 'Backspace' }) })
      expect('message-1' in store.getState().doc.blocks).toBe(true)
      expect(store.getState().selected).toEqual({ kind: 'block', id: 'message-1' })
    })

    it('Ctrl+Z still works with focus on a panel button', async () => {
      const { store, el } = await withPanelButton()
      act(() => { button(el, /Добавить блок: Задержка/)!.click() })
      // Палитра выбрала новый блок: панель перерисована, берём её кнопку заново.
      const tab = el.querySelector('.tunnel-editor__right [role="tab"]') as HTMLButtonElement
      act(() => { tab.focus() })
      expect('delay-1' in store.getState().doc.blocks).toBe(true)
      key(tab, { key: 'z', ctrlKey: true })
      expect('delay-1' in store.getState().doc.blocks).toBe(false)
      // Отмена сняла выбор и убрала кнопку из DOM: повтор идёт уже с body.
      key(document.body, { key: 'y', ctrlKey: true })
      expect('delay-1' in store.getState().doc.blocks).toBe(true)
    })

    it('Delete with focus on the canvas still deletes the selected block', async () => {
      const { store } = await setup()
      act(() => { store.getState().select({ kind: 'block', id: 'message-1' }) })
      await act(async () => { key(document.body, { key: 'Delete', code: 'Delete' }) })
      expect('message-1' in store.getState().doc.blocks).toBe(false)
    })
  })

  describe('relation selection is not carried over by index', () => {
    const rel = (f: string, t: string) => ({ from_block: f, to_block: t, condition: 'pass' })
    const three = () => payload({
      tunnel: {
        ...doc0(),
        entry: 'a',
        blocks: {
          a: { id: 'a', type: 'message' }, b: { id: 'b', type: 'message' }, c: { id: 'c', type: 'message' },
        },
        relations: [rel('a', 'b'), rel('b', 'c'), rel('a', 'c')],
      },
      layout: { a: [0, 0], b: [300, 0], c: [600, 0] },
    })
    const dropRel = (store: ReturnType<typeof createTunnelStore>, i: number) =>
      act(() => { store.getState().apply((d, l) => ({ doc: removeRelations(d, [i]), layout: l })) })

    it('deleting another relation moves the selection with the relation', async () => {
      const { store } = await setup(three())
      act(() => { store.getState().select({ kind: 'relation', id: '1' }) })   // b -> c
      dropRel(store, 0)
      expect(store.getState().selected).toEqual({ kind: 'relation', id: '0' })
      expect(store.getState().doc.relations[0].from_block).toBe('b')
    })

    it('deleting the selected non-last relation clears the selection (no inheritance)', async () => {
      const { store } = await setup(three())
      act(() => { store.getState().select({ kind: 'relation', id: '1' }) })
      dropRel(store, 1)
      expect(store.getState().selected).toBeNull()
    })

    it('undo does not hand the selection to a different relation', async () => {
      const { store } = await setup(three())
      act(() => { store.getState().select({ kind: 'relation', id: '1' }) })
      dropRel(store, 0)
      act(() => { store.temporal.getState().undo() })
      expect(store.getState().selected).toEqual({ kind: 'relation', id: '1' })
      expect(store.getState().doc.relations[1].from_block).toBe('b')
    })
  })
})

describe('mount', () => {
  it('mount without data attributes shows an error inside the element', () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    cleanups.push(() => el.remove())
    expect(() => mount(el)).not.toThrow()
    expect(el.textContent).toBe('редактор: нет data-slug')
    el.setAttribute('data-slug', 's')
    el.setAttribute('data-graph', '/g')
    el.setAttribute('data-draft', '/d')
    mount(el)
    expect(el.textContent).toBe('редактор: нет data-layout')
  })

  it('mount without data-agent shows an error inside the element', () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    cleanups.push(() => el.remove())
    for (const [k, v] of [['slug', 's'], ['graph', '/g'], ['draft', '/d'], ['layout', '/l']]) el.setAttribute(`data-${k}`, v)
    mount(el)
    expect(el.textContent).toBe('редактор: нет data-agent')
    el.setAttribute('data-agent', '/a')
    el.setAttribute('data-snapshots', '/s')
    el.setAttribute('data-restore', '/r')
    mount(el)
    expect(el.textContent).toBe('редактор: нет data-new-draft')
  })
})

describe('agent on the canvas', () => {
  it('node highlighted by agent has tunnel-node--agent', async () => {
    const { store, el } = await setup()
    expect(el.querySelector('.tunnel-node--agent')).toBeNull()
    act(() => { store.getState().setHighlight(['message-1']) })
    const card = el.querySelector('.react-flow__node[data-id="message-1"] .tunnel-block')
    expect(card?.classList.contains('tunnel-node--agent')).toBe(true)
    const css = readFileSync(join(process.cwd(), 'src/tunnel/tunnel.css'), 'utf-8')
    expect(css).toMatch(/\.tunnel-node--agent\s*\{[^}]*2px solid var\(--te-agent\)/)
    act(() => { store.getState().select({ kind: 'block', id: 'message-1' }) })
    expect(el.querySelector('.tunnel-node--agent')).toBeNull()
  })

  it('agentLock makes the canvas read-only', async () => {
    const { store, el } = await setup()
    act(() => { store.getState().setAgentLock(true) })
    expect(button(el, /Добавить блок: Задержка/)!.disabled).toBe(true)
    expect(button(el, /Сохранить/)).toBeUndefined()
    expect(el.textContent).toContain('агент работает — холст только чтение')
    act(() => { store.getState().setAgentLock(false) })
    expect(button(el, /Добавить блок: Задержка/)!.disabled).toBe(false)
  })

  it('Стоп stays in the rail next to the lock text while a block is selected', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload()), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    })))
    const fullUrls = { ...urls, agent: '/a', snapshots: '/s', restore: '/r', newDraft: '/n' }
    const store = createTunnelStore(fullUrls)
    await act(async () => { await store.getState().load() })
    const agent = createAgentStore(fullUrls, store)
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    await act(async () => { root.render(<TunnelEditor store={store} agent={agent} urls={fullUrls} />) })
    cleanups.push(() => { act(() => root.unmount()); el.remove(); agent.getState().dispose() })

    const cancel = vi.fn().mockResolvedValue(undefined)
    act(() => {
      agent.setState({
        cancel,
        run: {
          run_id: 'r1', slug: 's', status: 'running', request: 'собери', plan: [], events: [], last_seq: 0,
          summary: null, snapshot_before: 4, snapshot_after: null, sha_after: null, tokens: null, duration_s: 0,
          pool: 'agent', foundation: null,
        },
      })
      store.getState().setAgentLock(true)
      store.getState().select({ kind: 'block', id: 'message-1' })
    })
    expect(el.querySelector('[aria-label="Просьба агенту"]')).toBeNull() // справа свойства блока
    const bar = el.querySelector('.tunnel-bar') as HTMLElement
    expect(bar.textContent).toContain('агент работает — холст только чтение')
    const stop = Array.from(bar.querySelectorAll('button')).find(b => /Стоп/.test(b.textContent ?? ''))
    expect(stop).toBeTruthy()
    act(() => { stop!.click() })
    expect(cancel).toHaveBeenCalled()
    act(() => { agent.setState({ run: { ...agent.getState().run!, status: 'done' } }); store.getState().setAgentLock(false) })
    expect(Array.from(el.querySelectorAll('.tunnel-bar button')).some(b => /Стоп/.test(b.textContent ?? ''))).toBe(false)
  })
})

describe('theme', () => {
  it('keeps the hidden library flow measurable and the loading status static', () => {
    const css = readFileSync(join(process.cwd(), 'src/tunnel/tunnel.css'), 'utf-8')
    const hidden = /\.tunnel-editor--library \.react-flow\[inert\]\s*\{([^}]*)\}/.exec(css)?.[1]
    expect(hidden).toMatch(/opacity:\s*0;/)
    expect(hidden).toMatch(/pointer-events:\s*none;/)
    expect(hidden).not.toMatch(/display:\s*none/)
    const loading = /\.tunnel-editor__loading\s*\{([^}]*)\}/.exec(css)?.[1]
    expect(loading).toContain('var(--te-canvas)')
    expect(loading).toContain('var(--te-text-2)')
    expect(loading).not.toMatch(/animation|transition/)
  })

  it('tunnel.css defines every --te-* color with the spec hex', () => {
    const css = readFileSync(join(process.cwd(), 'src/tunnel/tunnel.css'), 'utf-8')
    const spec: Record<string, string> = {
      canvas: '#1F1F22', 'grid-dot': '#3A3A40', card: '#1A1A1D', divider: '#26262B', panel: '#161619',
      text: '#E8E8EA', 'text-2': '#A0A0AA', 'text-3': '#85858F',
      'btn-primary-bg': '#F2F2F3', 'btn-primary-fg': '#111113', 'btn-2-bg': '#1D1D21', 'btn-2-border': '#34343A',
      edge: '#6B6B76', error: '#E5484D', warning: '#F5A524',
      'type-entry': '#E8E8EA', 'type-message': '#5B8CFF', 'type-delay': '#F5A524', 'type-action': '#B57BFF',
      'type-offer': '#2FC08A', 'type-ask': '#38BDF8', 'type-filter': '#E5484D', 'type-deliver': '#14B8A6',
      'type-wait_event': '#C2A36B', 'type-menu': '#F472B6', 'type-split': '#94A3B8',
      agent: '#F2F2F3',
    }
    for (const [name, hex] of Object.entries(spec)) {
      expect(css, `--te-${name}`).toMatch(new RegExp(`--te-${name}:\\s*${hex};`))
    }
    // Каждая переменная, на которую ссылается TS, объявлена в CSS.
    const used = [...Object.values(TYPE_COLORS), COLOR_ERROR, COLOR_WARNING]
      .map(v => /var\((--te-[\w-]+)\)/.exec(v)![1])
    for (const v of used) expect(css).toContain(`${v}:`)
    // Hex-литералы в tunnel.css — только в объявлениях переменных.
    const rest = css.replace(/--te-[\w-]+:\s*#[0-9A-Fa-f]{6};/g, '')
    expect(rest).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/)
  })
})

// Текст в поле панели свойств попадает в store только на blur: «Сохранить», Ctrl+S и уход со страницы
// не должны терять то, что уже вписано, пока поле в фокусе.
describe('text typed into a panel field and not yet committed', () => {
  const doc1 = (): TunnelDoc => ({
    id: 't', name: 'T', status: 'draft', version: 1, entry: 'message-1',
    blocks: { 'message-1': { id: 'message-1', type: 'message', content: { telegram: { ru: ['Привет'] } } } },
    relations: [],
  })

  async function typing() {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      const body = url === '/g'
        ? payload({ tunnel: doc1() })
        : { sha: 'new-sha', snapshot: 5, validate: { ok: true, errors: [], warnings: [] } }
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }))
    const store = createTunnelStore(urls)
    await act(async () => { await store.getState().load() })
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    await act(async () => { root.render(<TunnelEditor store={store} />) })
    cleanups.push(() => { act(() => root.unmount()); el.remove() })
    act(() => { store.getState().select({ kind: 'block', id: 'message-1' }) })
    const ta = el.querySelector('[aria-label="Текст: telegram"]') as HTMLTextAreaElement
    expect(ta).toBeTruthy()
    act(() => { ta.focus() })
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta, 'Новый текст')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(document.activeElement).toBe(ta)
    expect(store.getState().doc.blocks['message-1'].content).toEqual({ telegram: { ru: ['Привет'] } }) // ещё не в store
    const saved = () => calls.filter(c => c.url === '/d').map(c => JSON.parse(String(c.init?.body)))
    return { store, el, ta, calls, saved }
  }

  it('keeps Save enabled while the field is being edited, and clicking it saves the typed text', async () => {
    const { el, saved } = await typing()
    const save = button(el, /Сохранить/)!
    expect(save.disabled).toBe(false)
    await act(async () => { save.click() }) // программный click не снимает фокус с поля
    expect(saved()).toHaveLength(1)
    expect(saved()[0].tunnel.blocks['message-1'].content).toEqual({ telegram: { ru: ['Новый текст'] } })
  })

  it('Ctrl+S inside the field prevents the browser dialog and saves the typed text', async () => {
    const { ta, saved } = await typing()
    const ev = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })
    await act(async () => { ta.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(true)
    expect(saved()).toHaveLength(1)
    expect(saved()[0].tunnel.blocks['message-1'].content).toEqual({ telegram: { ru: ['Новый текст'] } })
  })

  it('Ctrl+Z inside the field stays native (the editor does not undo)', async () => {
    const { ta, store } = await typing()
    const past = store.temporal.getState().pastStates.length
    const ev = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })
    act(() => { ta.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(false)
    expect(store.temporal.getState().pastStates.length).toBe(past)
  })

  it('beforeunload warns about the uncommitted text', async () => {
    const { store } = await typing()
    const ev = new Event('beforeunload', { cancelable: true })
    act(() => { window.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(true)
    expect(store.getState().dirtyDoc).toBe(true) // текст перенесён в документ
  })

  it('pagehide writes the typed text with keepalive', async () => {
    const { saved, calls } = await typing()
    await act(async () => { window.dispatchEvent(new Event('pagehide')) })
    expect(saved()).toHaveLength(1)
    expect(saved()[0].tunnel.blocks['message-1'].content).toEqual({ telegram: { ru: ['Новый текст'] } })
    expect(calls.filter(c => c.url === '/d')[0].init?.keepalive).toBe(true)
  })

  it('editing a field and then leaving it is one undo step, not one per keystroke', async () => {
    const { store, ta } = await typing()
    act(() => { ta.blur() })
    expect(store.temporal.getState().pastStates.length).toBe(1)
  })

  it('closing the panel while a field holds text does not leave Save stuck enabled', async () => {
    const { el, store } = await typing()
    expect(store.getState().pending.length).toBe(1)
    act(() => { store.getState().select(null) })
    expect(store.getState().pending).toEqual([])
    expect(button(el, /Сохранить/)!.disabled).toBe(true)
  })

  it('a field that was typed in and put back to its value does not make the document dirty', async () => {
    const { el, ta, store } = await typing()
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta, 'Привет')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(button(el, /Сохранить/)!.disabled).toBe(true)
    expect(store.getState().dirtyDoc).toBe(false)
  })
})

describe('no_draft: туннель только с опубликованными версиями', () => {
  const fullUrls = { ...urls, agent: '/a', snapshots: '/s', restore: '/r', newDraft: '/n' }
  const noDraftPayload = (over: Partial<GraphPayload> = {}) =>
    payload({ version: 3, readonly: true, approval: 'none', reason: 'опубликованная версия', no_draft: true, ...over })

  async function setupNoDraft(newDraftRes: () => Response, reloadFails = false) {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    let loads = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      if (url === '/g') {
        loads += 1
        // после «Новой версии» сервер отдаёт черновик: no_draft пропадает
        if (loads > 1 && reloadFails) {
          return new Response(JSON.stringify({ error: 'граф не загрузился' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
        }
        const p = loads === 1 ? noDraftPayload() : payload({ version: 3, snapshot: 1, readonly: false })
        return new Response(JSON.stringify(p), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (url === '/n') return newDraftRes()
      if (url === '/s') {
        return new Response(JSON.stringify({ snapshots: [], current: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('{}', { status: 404 })
    }))
    const store = createTunnelStore(fullUrls)
    await act(async () => { await store.getState().load() })
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    await act(async () => { root.render(<TunnelEditor store={store} urls={fullUrls} />) })
    cleanups.push(() => { act(() => root.unmount()); el.remove() })
    return { store, el, calls }
  }

  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

  it('no_draft shows Новая версия that creates the draft and reloads', async () => {
    const { store, el, calls } = await setupNoDraft(() => ok({ sha: 'sha-n', snapshot: 1 }))
    expect(store.getState().noDraft).toBe(true)
    expect(button(el, /Сохранить/)).toBeUndefined()
    const nv = button(el, /Новая версия/)
    expect(nv).toBeTruthy()
    await act(async () => { nv!.click() })
    await act(async () => { await Promise.resolve() })
    const post = calls.filter(c => c.url === '/n')
    expect(post).toHaveLength(1)
    expect(post[0].init?.method).toBe('POST')
    expect(JSON.parse(post[0].init!.body as string)).toEqual({ from_version: 3 })
    expect(calls.filter(c => c.url === '/g')).toHaveLength(2)
    expect(store.getState().noDraft).toBe(false)
    expect(store.getState().readonly).toBe(false)
    expect(button(el, /Новая версия/)).toBeUndefined()
    expect(button(el, /Сохранить/)).toBeTruthy()
  })

  it('no_draft 409 reloads and explains', async () => {
    const { store, el, calls } = await setupNoDraft(() => new Response(JSON.stringify({ error: 'черновик уже есть' }), { status: 409, headers: { 'Content-Type': 'application/json' } }))
    await act(async () => { button(el, /Новая версия/)!.click() })
    await act(async () => { await Promise.resolve() })
    expect(calls.filter(c => c.url === '/g')).toHaveLength(2)
    expect(store.getState().banner).toEqual({ kind: 'ok', text: 'черновик уже есть — открыт' })
    expect(store.getState().noDraft).toBe(false)
    expect(el.textContent).toContain('черновик уже есть — открыт')
  })

  it('409 with a failed reload keeps the reload error and does not claim the draft is open', async () => {
    const { store } = await setupNoDraft(() => new Response(JSON.stringify({ error: 'черновик уже есть' }), { status: 409, headers: { 'Content-Type': 'application/json' } }), true)
    await act(async () => { await startNewDraft(store, fullUrls) })
    expect(store.getState().banner).toEqual({ kind: 'error', text: 'граф не загрузился' })
    expect(store.getState().noDraft).toBe(true)
  })

  it('a failed new-draft keeps the button and shows the server text', async () => {
    const { store, el } = await setupNoDraft(() => new Response(JSON.stringify({ error: 'нет версии' }), { status: 404, headers: { 'Content-Type': 'application/json' } }))
    await act(async () => { button(el, /Новая версия/)!.click() })
    await act(async () => { await Promise.resolve() })
    expect(store.getState().banner).toEqual({ kind: 'error', text: 'нет версии' })
    expect(button(el, /Новая версия/)).toBeTruthy()
  })

  it('the button is closed while the agent runs', async () => {
    const { store, el } = await setupNoDraft(() => ok({ sha: 's', snapshot: 1 }))
    act(() => { store.getState().setAgentLock(true) })
    expect(button(el, /Новая версия/)).toBeUndefined()
  })
})
