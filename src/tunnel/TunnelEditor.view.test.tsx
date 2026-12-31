// Визуальные дефекты живого экрана (V1–V5): то, что видно в jsdom, и закрепление CSS-правил текстом.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTunnelStore } from './store'
import type { GraphPayload, TunnelDoc } from './types'

let flowProps: any = null
const setCenterSpy = vi.fn()
const fitViewSpy = vi.fn()
const setViewportSpy = vi.fn()
// В jsdom узлы не измеряются (ResizeObserver заглушен): «узлы измерены» для начального вида библиотеки задаёт тест.
let nodesInitializedOverride: boolean | null = null
vi.mock('@xyflow/react', async importOriginal => {
  const m = await importOriginal<typeof import('@xyflow/react')>()
  return {
    ...m,
    useReactFlow: (...a: any[]) => ({
      ...(m.useReactFlow as any)(...a), setCenter: setCenterSpy, fitView: fitViewSpy, setViewport: setViewportSpy,
    }),
    useNodesInitialized: (...a: any[]) => nodesInitializedOverride ?? (m.useNodesInitialized as any)(...a),
    ReactFlow: (props: any) => { flowProps = props; return <m.ReactFlow {...props} /> },
  }
})
import { TunnelEditor } from './TunnelEditor'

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
  setCenterSpy.mockClear()
  fitViewSpy.mockClear()
  setViewportSpy.mockClear()
  nodesInitializedOverride = null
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
const add = (el: HTMLElement, re: RegExp) =>
  (Array.from(el.querySelectorAll('.tunnel-palette button')).find(b => re.test(b.getAttribute('aria-label') ?? '')) as HTMLButtonElement).click()

const css = readFileSync(join(process.cwd(), 'src/tunnel/tunnel.css'), 'utf-8')
const rule = (selector: string): string => {
  const i = css.indexOf(`${selector} {`)
  expect(i, `rule ${selector}`).toBeGreaterThanOrEqual(0)
  return css.slice(i, css.indexOf('}', i))
}

describe('V2 fitView', () => {
  it('caps the initial fit zoom at 1 with ~0.2 padding', async () => {
    flowProps = null
    await setup()
    expect(flowProps.fitView).toBe(true)
    expect(flowProps.fitViewOptions).toEqual(expect.objectContaining({ maxZoom: 1, padding: 0.2 }))
  })
})

describe('M1 fit after a reload requested by the agent or history', () => {
  it('requestFit fits the view with the same options as the corner button; ordinary edits and saves do not', async () => {
    const { store, el } = await setup()
    act(() => add(el, /Добавить блок: Задержка/))
    await act(async () => { await store.getState().load() })
    expect(fitViewSpy).not.toHaveBeenCalled()
    await act(async () => { store.getState().requestFit() })
    await act(async () => { await Promise.resolve() })
    expect(fitViewSpy).toHaveBeenCalledTimes(1)
    expect(fitViewSpy).toHaveBeenCalledWith(expect.objectContaining({ maxZoom: 1, padding: 0.2 }))
    act(() => add(el, /Добавить блок: Сообщение/))
    expect(fitViewSpy).toHaveBeenCalledTimes(1)
  })

  it('load + requestFit in one go fits exactly once, after the new graph is on the canvas', async () => {
    const { store, el } = await setup()
    const bigger = payload({
      tunnel: { ...doc0(), blocks: { ...doc0().blocks, 'message-2': { id: 'message-2', type: 'message' } } },
      layout: { 'message-1': [0, 0], 'message-2': [300, 0] },
    })
    ;(fetch as any).mockResolvedValue(
      new Response(JSON.stringify(bigger), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    await act(async () => {
      await store.getState().load()
      store.getState().requestFit()
    })
    await act(async () => { await Promise.resolve() })
    expect(fitViewSpy).toHaveBeenCalledTimes(1)
    expect(Object.keys(store.getState().doc.blocks)).toEqual(['message-1', 'message-2'])
    expect(el.querySelectorAll('.react-flow__node').length).toBe(2)
  })
})

describe('V3 palette placement', () => {
  const overlap = (a: [number, number], b: [number, number]) =>
    Math.abs(a[0] - b[0]) < 240 && Math.abs(a[1] - b[1]) < 120

  it('blocks added one after another never share a place with existing ones', async () => {
    const { store, el } = await setup()
    act(() => add(el, /Добавить блок: Задержка/))
    act(() => add(el, /Добавить блок: Задержка/))
    act(() => add(el, /Добавить блок: Сообщение/))
    const lay = store.getState().layout
    const ids = Object.keys(lay)
    expect(ids).toHaveLength(4)
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        expect(overlap(lay[ids[i]], lay[ids[j]]), `${ids[i]} vs ${ids[j]}`).toBe(false)
      }
    }
  })

  it('each add is one undo step and the position goes to the layout', async () => {
    const { store, el } = await setup()
    act(() => add(el, /Добавить блок: Задержка/))
    act(() => add(el, /Добавить блок: Задержка/))
    expect(Object.keys(store.getState().layout).sort()).toEqual(['delay-1', 'delay-2', 'message-1'])
    act(() => { store.temporal.getState().undo() })
    expect(Object.keys(store.getState().layout).sort()).toEqual(['delay-1', 'message-1'])
    expect('delay-2' in store.getState().doc.blocks).toBe(false)
    act(() => { store.temporal.getState().undo() })
    expect(Object.keys(store.getState().layout)).toEqual(['message-1'])
  })
})

describe('I1 blocks without a stored position', () => {
  it('a new block does not land on a block that has no layout entry (layout: {})', async () => {
    const two = doc0()
    two.blocks['message-2'] = { id: 'message-2', type: 'message' }
    const { store, el } = await setup(payload({ tunnel: two, layout: {} }))
    act(() => add(el, /Добавить блок: Задержка/))
    const at = store.getState().layout['delay-1']
    // запасные позиции derivedNodes: (0,0) и (300,0)
    for (const p of [[0, 0], [300, 0]]) {
      expect(Math.abs(at[0] - p[0]) < 240 && Math.abs(at[1] - p[1]) < 120, `vs ${p}`).toBe(false)
    }
  })
})

describe('I2 new block lands in the visible area', () => {
  const W = 1000
  const H = 600
  const stubRect = () => {
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      { x: 0, y: 0, left: 0, top: 0, right: W, bottom: H, width: W, height: H, toJSON() {} } as DOMRect)
    cleanups.push(() => spy.mockRestore())
  }
  const inside = (p: [number, number]) => p[0] >= 0 && p[1] >= 0 && p[0] + 240 <= W && p[1] + 120 <= H
  const overlap = (a: [number, number], b: [number, number]) =>
    Math.abs(a[0] - b[0]) < 240 && Math.abs(a[1] - b[1]) < 120

  it('several adds all stay inside the canvas, do not overlap, no view jump, new block selected', async () => {
    stubRect()
    const { store, el } = await setup()
    for (let i = 0; i < 6; i++) act(() => add(el, /Добавить блок: Задержка/))
    const lay = store.getState().layout
    const ids = Object.keys(lay).filter(k => k !== 'message-1')
    expect(ids).toHaveLength(6)
    for (const id of ids) expect(inside(lay[id]), id).toBe(true)
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) expect(overlap(lay[ids[i]], lay[ids[j]])).toBe(false)
    }
    expect(setCenterSpy).not.toHaveBeenCalled()
    expect(store.getState().selected).toEqual({ kind: 'block', id: 'delay-6' })
  })

  it('the visible area is the whole pane: blocks are no longer kept away from its left side', async () => {
    stubRect()
    const { store, el } = await setup()
    for (let i = 0; i < 10; i++) act(() => add(el, /Добавить блок: Задержка/))
    const xs = Object.entries(store.getState().layout).filter(([k]) => k !== 'message-1').map(([, p]) => p[0])
    expect(Math.min(...xs)).toBeLessThan(220)
  })

  it('when the visible area is full the view is centred on the new block; one undo step per add', async () => {
    stubRect()
    const { store, el } = await setup()
    for (let i = 0; i < 20; i++) act(() => add(el, /Добавить блок: Задержка/))
    expect(setCenterSpy).toHaveBeenCalled()
    const last = store.getState().layout['delay-20']
    const call = setCenterSpy.mock.calls[setCenterSpy.mock.calls.length - 1]
    expect(call[0]).toBe(last[0] + 120)
    expect(call[1]).toBe(last[1] + 60)
    act(() => { store.temporal.getState().undo() })
    expect('delay-20' in store.getState().doc.blocks).toBe(false)
    expect('delay-19' in store.getState().doc.blocks).toBe(true)
  })
})

describe('R3 palette is an icon strip', () => {
  it('each button is an icon only: no visible text, full Russian label in title and aria-label', async () => {
    const { el } = await setup()
    const btns = Array.from(el.querySelectorAll('.tunnel-palette button')) as HTMLElement[]
    expect(btns.map(b => b.getAttribute('aria-label'))).toEqual(['Добавить блок: Сообщение', 'Добавить блок: Задержка'])
    expect(btns.map(b => b.getAttribute('title'))).toEqual(['Добавить блок: Сообщение', 'Добавить блок: Задержка'])
    for (const b of btns) {
      expect((b.textContent ?? '').trim()).toBe('')
      expect(b.querySelector('svg.tunnel-icon')).toBeTruthy()
    }
  })

  it('CSS: strip about 48px wide, 36-40px square buttons, visible focus ring, horizontal on narrow screens', () => {
    const w = /(?:^|[\s;])width:\s*(\d+)px/.exec(rule('.tunnel-editor .tunnel-palette'))
    expect(w && Number(w[1])).toBeGreaterThanOrEqual(44)
    expect(w && Number(w[1])).toBeLessThanOrEqual(56)
    const b = rule('.tunnel-editor .tunnel-palette .tunnel-btn')
    const bw = /(?:^|[\s;])width:\s*(\d+)px/.exec(b)
    const bh = /(?:^|[\s;])height:\s*(\d+)px/.exec(b)
    expect(Number(bw?.[1])).toBeGreaterThanOrEqual(36)
    expect(Number(bw?.[1])).toBeLessThanOrEqual(40)
    expect(Number(bh?.[1])).toBe(Number(bw?.[1]))
    expect(css).toMatch(/\.tunnel-btn:focus-visible\s*\{[^}]*outline:\s*2px solid/)
    const media = css.slice(css.indexOf('@media (max-width: 720px)'))
    expect(media).toMatch(/\.tunnel-editor \.tunnel-palette\s*\{[^}]*flex-direction:\s*row/)
  })
})

describe('R3 canvas wiring', () => {
  it('minZoom is 0.1 so a large tunnel can be fitted whole; fit options unchanged', async () => {
    flowProps = null
    await setup()
    expect(flowProps.minZoom).toBe(0.1)
    expect(flowProps.fitViewOptions).toEqual(expect.objectContaining({ maxZoom: 1, padding: 0.2 }))
  })

  it('no dead absolute-positioning rule for .react-flow remains', () => {
    expect(css).not.toMatch(/tunnel-editor__canvas\s*>\s*\.react-flow/)
  })

  it('an empty save bar is not rendered when locked with nothing to show', async () => {
    const { el } = await setup(payload({ readonly: true, approval: 'none', reason: '', sha: null, snapshot: null }))
    expect(el.querySelector('.tunnel-bar')).toBeNull()
  })

  it('the save bar is rendered when there is something to show', async () => {
    const { el } = await setup(payload({ readonly: true, approval: 'none', reason: 'опубликованная версия' }))
    expect(el.querySelector('.tunnel-bar')?.textContent).toContain('опубликованная версия')
  })
})

describe('V4 handles on the card edge', () => {
  it('in/out are direct children of the card root, button handles sit in their row; ids unchanged', async () => {
    const { store, el } = await setup()
    act(() => {
      store.getState().apply((d, l) => ({
        doc: {
          ...d,
          blocks: {
            ...d.blocks,
            'message-1': { ...d.blocks['message-1'], buttons: [{ id: 'b1', kind: 'callback', label: { ru: 'Да' } }] },
          },
        },
        layout: l,
      }))
    })
    const card = el.querySelector('.tunnel-block') as HTMLElement
    const direct = Array.from(card.children).filter(c => c.classList.contains('react-flow__handle'))
    expect(direct.map(h => h.getAttribute('data-handleid')).sort()).toEqual(['in', 'out'])
    for (const h of direct) expect(h.classList.contains('tunnel-handle--edge')).toBe(true)
    expect(card.querySelector('.tunnel-block__head .react-flow__handle')).toBeNull()
    const btn = card.querySelector('.react-flow__handle[data-handleid="btn:b1"]') as HTMLElement
    expect(btn).toBeTruthy()
    expect(btn.closest('li')).toBeTruthy()
    expect(btn.classList.contains('tunnel-handle--edge')).toBe(true)
  })

  it('CSS puts the edge handles on the card border, out of the text box', () => {
    expect(css).toMatch(/\.tunnel-block > \.tunnel-handle--edge[^{]*\{[^}]*top:/)
    expect(rule('.tunnel-editor .tunnel-block__button .tunnel-handle--edge')).toMatch(/right:\s*-13px/)
  })
})

describe('V1 palette and save bar are outside the React Flow pane', () => {
  it('palette is its own column of the editor grid, not inside .react-flow; the pane is a sibling column', async () => {
    const { el } = await setup()
    const editor = el.querySelector('.tunnel-editor') as HTMLElement
    const palette = editor.querySelector('.tunnel-palette') as HTMLElement
    const pane = editor.querySelector('.react-flow') as HTMLElement
    expect(palette).toBeTruthy()
    expect(pane).toBeTruthy()
    expect(pane.contains(palette)).toBe(false)
    expect(palette.closest('.react-flow')).toBeNull()
    expect(palette.parentElement).toBe(editor)
    const main = pane.closest('.tunnel-editor__main') as HTMLElement
    expect(main.parentElement).toBe(editor)
    expect(Array.from(editor.children).indexOf(palette)).toBeLessThan(Array.from(editor.children).indexOf(main))
    expect(palette.querySelectorAll('button')).toHaveLength(2)
  })

  it('save bar is a strip above the pane, not an overlay inside it', async () => {
    const { el } = await setup()
    const bar = el.querySelector('.tunnel-bar') as HTMLElement
    expect(bar).toBeTruthy()
    expect(bar.closest('.react-flow')).toBeNull()
    expect(bar.nextElementSibling?.classList.contains('tunnel-editor__canvas')).toBe(true)
    expect(bar.textContent).toContain('Сохранить')
  })

  it('palette is a narrow vertical column (<= 200px, one button per row) that scrolls inside', () => {
    const r = rule('.tunnel-editor .tunnel-palette')
    expect(r).toMatch(/flex-direction:\s*column/)
    const w = /(?:^|[\s;])width:\s*(\d+)px/.exec(r)
    expect(w && Number(w[1])).toBeLessThanOrEqual(56)
    expect(r).not.toMatch(/flex-wrap:\s*wrap/)
    expect(r).toMatch(/overflow-y:\s*auto/)
    expect(r).toMatch(/background:\s*var\(--te-panel\)/)
    expect(rule('.tunnel-editor')).toMatch(/grid-template-columns:\s*auto minmax\(0,\s*1fr\) auto/)
  })

  it('the save-bar banner wraps inside the strip instead of widening it', () => {
    const b = rule('.tunnel-bar__banner')
    expect(b).toMatch(/min-width:\s*0/)
    expect(b).toMatch(/overflow-wrap:\s*anywhere/)
  })

  it('Delete with focus on a palette button does not delete the selected block', async () => {
    const { store, el } = await setup()
    act(() => { store.getState().select({ kind: 'block', id: 'message-1' }) })
    const palette = el.querySelector('.tunnel-palette') as HTMLElement
    expect(palette.classList.contains('nokey')).toBe(true)
    const btn = palette.querySelector('button') as HTMLButtonElement
    act(() => { btn.focus() })
    expect(document.activeElement).toBe(btn)
    for (const k of ['Delete', 'Backspace']) {
      await act(async () => {
        btn.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k, bubbles: true, cancelable: true }))
      })
    }
    expect('message-1' in store.getState().doc.blocks).toBe(true)
    expect(store.getState().selected).toEqual({ kind: 'block', id: 'message-1' })
  })

  it('locked editor keeps the palette disabled', async () => {
    const { el } = await setup(payload({ readonly: true, approval: 'none', reason: 'опубликованная версия' }))
    const btns = Array.from(el.querySelectorAll('.tunnel-palette button')) as HTMLButtonElement[]
    expect(btns.length).toBeGreaterThan(0)
    for (const b of btns) expect(b.disabled).toBe(true)
  })
})

describe('V5 editor height', () => {
  it('fills the viewport with a ~520px floor; right panel scrolls inside', () => {
    const r = rule('.tunnel-editor')
    expect(r).toMatch(/height:\s*max\(520px,\s*calc\(100vh - var\(--te-offset-top,\s*140px\)\)\)/)
    expect(r).toMatch(/min-height:\s*520px/)
    expect(rule('.tunnel-editor__right')).toMatch(/overflow-y:\s*auto/)
  })
})

// --- режим «библиотека» (план 5, задача 5): шаблон корпуса только для чтения ----------------------------

describe('library mode', () => {
  const LIB_REASON = 'шаблон библиотеки — только чтение'
  const LIB_GRAPH = '/api/library/0123456789abcdef01234567/graph'
  const libPayload = (): GraphPayload => payload({
    slug: 'library:0123456789abcdef01234567', version: 1, sha: null, snapshot: null, approval: 'none',
    readonly: true, reason: LIB_REASON,
    tunnel: {
      ...doc0(),
      blocks: {
        'message-1': { id: 'message-1', type: 'message', note: 'заметка шаблона' },
        'message-2': { id: 'message-2', type: 'message' },
      },
      relations: [{ from_block: 'message-1', condition: 'always', to_block: 'message-2' }],
    },
    layout: { 'message-1': [0, 0] }, // у message-2 координат нет: холст не падает
    no_draft: false,
  })

  async function libSetup() {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(libPayload()), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const store = createTunnelStore({ graph: LIB_GRAPH }, { library: true })
    await act(async () => { await store.getState().load() })
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    await act(async () => { root.render(<TunnelEditor store={store} />) })
    cleanups.push(() => { act(() => root.unmount()); el.remove() })
    return { store, el, fetchMock }
  }

  it('library mode shows reason banner and no save, build or history', async () => {
    const { el, store } = await libSetup()
    expect(el.textContent).toContain(LIB_REASON)
    expect(el.querySelectorAll('.react-flow__node').length).toBe(2)
    expect(el.querySelector('.tunnel-palette')).toBeNull()
    const buttons = Array.from(el.querySelectorAll('button')).map(b => b.textContent ?? '')
    expect(buttons.some(t => /Сохранить/.test(t))).toBe(false)
    expect(buttons.some(t => /Новая версия/.test(t))).toBe(false)
    expect(el.textContent).not.toContain('Сборка')
    expect(el.textContent).not.toContain('История')
    expect(el.textContent).not.toContain('Находки')
    expect(store.getState().readonly).toBe(true)
  })

  it('library mode never calls draft or layout urls', async () => {
    const { el, store, fetchMock } = await libSetup()
    // Ctrl+S, отмена, уход со страницы, правка и перенос — ни одного запроса, кроме GET графа.
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }))
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }))
      window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
      window.dispatchEvent(new Event('pagehide'))
    })
    expect(store.getState().apply((d, l) => ({ doc: { ...d, name: 'x' }, layout: l }))).toBe(false)
    store.getState().move('message-1', 5, 5)
    await act(async () => { await store.getState().save() })
    await act(async () => { await Promise.resolve() })
    expect(store.getState().layout['message-1']).toEqual([0, 0])
    expect(store.getState().dirtyLayout).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(LIB_GRAPH)
    expect((init as RequestInit).method).toBe('GET')
    expect(el.querySelector('.react-flow')).toBeTruthy()
  })

  it('library mode shows the error banner when the graph fails to load (404)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'шаблон не найден' }), { status: 404, headers: { 'Content-Type': 'application/json' } }),
    ))
    const store = createTunnelStore({ graph: LIB_GRAPH }, { library: true })
    await act(async () => { await store.getState().load() })
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    await act(async () => { root.render(<TunnelEditor store={store} />) })
    cleanups.push(() => { act(() => root.unmount()); el.remove() })
    expect(store.getState().reason).toBe('')
    expect(store.getState().banner?.kind).toBe('error')
    expect(el.querySelector('.tunnel-bar')?.textContent).toContain('шаблон не найден')
    expect(el.querySelector('.tunnel-editor__loading')).toBeNull()
    expect(el.querySelector('.react-flow')?.hasAttribute('inert')).toBe(false)
  })

  it('properties panel is read-only in library mode', async () => {
    const { el, store } = await libSetup()
    // Пустой выбор: правая колонка пуста (никакой «Сборки»).
    expect(el.querySelector('.tunnel-editor__right')!.textContent).toBe('')
    await act(async () => { store.getState().select({ kind: 'block', id: 'message-1' }) })
    const right = el.querySelector('.tunnel-editor__right') as HTMLElement
    expect(right.textContent).toContain('Свойства блока')
    expect(right.textContent).toContain(`Только чтение: ${LIB_REASON}`)
    const note = right.querySelector('[aria-label="Заметка"]') as HTMLTextAreaElement
    expect(note.value).toBe('заметка шаблона')
    const fields = () => Array.from(right.querySelectorAll('input, textarea, select')) as HTMLInputElement[]
    expect(fields().length).toBeGreaterThan(0)
    for (const f of fields()) expect(f.disabled, f.getAttribute('aria-label') ?? f.tagName).toBe(true)
    const mutating = Array.from(right.querySelectorAll('button'))
      // «закрыть» и вкладки языков — навигация, не правка.
      .filter(b => !/закрыть/.test(b.textContent ?? '') && b.getAttribute('role') !== 'tab') as HTMLButtonElement[]
    for (const b of mutating) expect(b.disabled, b.textContent ?? '').toBe(true)
    await act(async () => { store.getState().select({ kind: 'relation', id: '0' }) })
    expect(right.textContent).toContain('Свойства связи')
    for (const f of fields()) expect(f.disabled).toBe(true)
  })
})

// --- начальный вид «библиотеки»: полная подгонка или читаемый старт у входного блока ----------------------

describe('library initial view', () => {
  const LIB_GRAPH = '/api/library/0123456789abcdef01234567/graph'
  const block = (id: string) => ({ id, type: 'message' as const })
  const libPayload = (layout: Record<string, [number, number]>): GraphPayload => payload({
    slug: 'library:0123456789abcdef01234567', sha: null, snapshot: null, readonly: true, reason: 'только чтение',
    tunnel: {
      ...doc0(), entry: 'message-2',
      blocks: { 'message-1': block('message-1'), 'message-2': block('message-2'), 'message-3': block('message-3') },
      relations: [],
    },
    layout,
  })
  const HUGE = { 'message-1': [-3000, -2000], 'message-2': [4000, 1500], 'message-3': [30000, 20000] } as Record<string, [number, number]>
  const SMALL = { 'message-1': [0, 0], 'message-2': [300, 0], 'message-3': [600, 0] } as Record<string, [number, number]>

  let sizeStubbed = false
  const stubCanvas = () => {
    sizeStubbed = true
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1200 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 800 })
  }
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    if (!sizeStubbed) return
    sizeStubbed = false
    delete (HTMLElement.prototype as any).clientWidth
    delete (HTMLElement.prototype as any).clientHeight
  })

  function expectLoading(el: HTMLElement, loading: boolean) {
    const flow = el.querySelector('.react-flow')!
    const status = el.querySelector('.tunnel-editor__loading')
    expect(flow.hasAttribute('inert')).toBe(loading)
    expect(flow.getAttribute('aria-hidden')).toBe(loading ? 'true' : null)
    if (loading) {
      expect(status?.getAttribute('role')).toBe('status')
      expect(status?.textContent).toContain('Подготовка холста')
      expect(status?.closest('[inert], [aria-hidden="true"]')).toBeNull()
    } else {
      expect(status).toBeNull()
    }
  }

  async function mountLib(layout: Record<string, [number, number]>, opts: { library: boolean; loadFirst?: boolean }) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify(libPayload(layout)), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    ))
    const store = opts.library ? createTunnelStore({ graph: LIB_GRAPH }, { library: true }) : createTunnelStore(urls)
    if (opts.loadFirst !== false) await act(async () => { await store.getState().load() })
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    await act(async () => { root.render(<TunnelEditor store={store} />) })
    cleanups.push(() => { act(() => root.unmount()); el.remove() })
    return { store, el }
  }

  it('a huge spread graph starts readable: zoom 0.6, entry block centred, no full fit', async () => {
    stubCanvas(); nodesInitializedOverride = true; flowProps = null
    await mountLib(HUGE, { library: true })
    expect(fitViewSpy).not.toHaveBeenCalled()
    expect(setViewportSpy).toHaveBeenCalledTimes(1)
    expect(setViewportSpy.mock.calls[0][0]).toEqual({ x: 600 - (4000 + 120) * 0.6, y: 400 - (1500 + 60) * 0.6, zoom: 0.6 })
    // React Flow сам не вписывает граф до измерения узлов; кнопка «вписать» остаётся, и ей нужен малый minZoom.
    expect(flowProps.fitView).toBe(false)
    expect(flowProps.minZoom).toBeLessThanOrEqual(0.05)
    expect(flowProps.fitViewOptions).toEqual(expect.objectContaining({ maxZoom: 1, padding: 0.2 }))
  })

  it('an outlier entry block: the start view centres on the densest cluster instead', async () => {
    stubCanvas(); nodesInitializedOverride = true
    // Вход (message-2) — одиночка; message-1 и message-3 рядом, окно каждого видит двоих; выигрывает верхний.
    await mountLib({
      'message-2': [0, 0], 'message-1': [20000, 10000], 'message-3': [20500, 10300],
    } as Record<string, [number, number]>, { library: true })
    expect(fitViewSpy).not.toHaveBeenCalled()
    expect(setViewportSpy).toHaveBeenCalledTimes(1)
    expect(setViewportSpy.mock.calls[0][0]).toEqual({ x: 600 - (20000 + 120) * 0.6, y: 400 - (10000 + 60) * 0.6, zoom: 0.6 })
  })

  it('a small graph is fitted as a whole with the usual options', async () => {
    stubCanvas(); nodesInitializedOverride = true
    await mountLib(SMALL, { library: true })
    expect(setViewportSpy).not.toHaveBeenCalled()
    expect(fitViewSpy).toHaveBeenCalledTimes(1)
    expect(fitViewSpy).toHaveBeenCalledWith(expect.objectContaining({ maxZoom: 1, padding: 0.2 }))
  })

  it('waits until the nodes are measured, and applies the view once even when the graph loads after mount', async () => {
    stubCanvas(); nodesInitializedOverride = false
    const { store, el } = await mountLib(HUGE, { library: true, loadFirst: false })
    expectLoading(el, true)
    expect(fitViewSpy).not.toHaveBeenCalled()
    expect(setViewportSpy).not.toHaveBeenCalled()
    // «измерены» при ещё пустом графе: вид не ставится (нечего вписывать)
    nodesInitializedOverride = true
    await act(async () => { await Promise.resolve() })
    expect(setViewportSpy).not.toHaveBeenCalled()
    await act(async () => { await store.getState().load() })
    expect(setViewportSpy).toHaveBeenCalledTimes(1)
    expectLoading(el, false)
    await act(async () => { await store.getState().load() })
    expect(setViewportSpy).toHaveBeenCalledTimes(1)
    expect(fitViewSpy).not.toHaveBeenCalled()
  })

  it.each([
    ['setViewport', HUGE, setViewportSpy],
    ['fitView', SMALL, fitViewSpy],
  ] as const)('keeps nodes mounted and inert through measurement and pending %s', async (_, layout, apply) => {
    stubCanvas(); nodesInitializedOverride = false
    let finish!: (ok: boolean) => void
    apply.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve }))
    const { el, store } = await mountLib(layout, { library: true })
    expectLoading(el, true)
    expect(el.querySelectorAll('.react-flow__node')).toHaveLength(3)
    expect(apply).not.toHaveBeenCalled()
    nodesInitializedOverride = true
    await act(async () => { store.getState().setHighlight(['message-1']) })
    expect(apply).toHaveBeenCalledTimes(1)
    expectLoading(el, true)
    await act(async () => { finish(true) })
    expectLoading(el, false)
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it.each(['unmeasured', 'zero size', 'pending view'])('reveals the canvas after a bounded wait for %s', async reason => {
    vi.useFakeTimers()
    if (reason !== 'zero size') stubCanvas()
    nodesInitializedOverride = reason !== 'unmeasured'
    if (reason === 'pending view') setViewportSpy.mockReturnValueOnce(new Promise(() => {}))
    const { el, store } = await mountLib(HUGE, { library: true })
    expectLoading(el, true)
    await act(async () => { vi.advanceTimersByTime(2000) })
    expectLoading(el, false)
    nodesInitializedOverride = true
    if (reason === 'zero size') stubCanvas()
    await act(async () => { store.getState().setHighlight(['message-1']) })
    expect(setViewportSpy).toHaveBeenCalledTimes(reason === 'pending view' ? 1 : 0)
    expect(fitViewSpy).not.toHaveBeenCalled()
  })

  it('reveals the canvas if positioning fails', async () => {
    stubCanvas(); nodesInitializedOverride = true
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = new Error('viewport unavailable')
    setViewportSpy.mockRejectedValueOnce(error)
    const { el } = await mountLib(HUGE, { library: true })
    expect(warn).toHaveBeenCalledWith(expect.any(String), error)
    expectLoading(el, false)
  })

  it('the normal editor keeps its own fit and min zoom: no library view logic, even for a huge spread', async () => {
    stubCanvas(); nodesInitializedOverride = true; flowProps = null
    const { el } = await mountLib(HUGE, { library: false })
    expectLoading(el, false)
    expect(fitViewSpy).not.toHaveBeenCalled()
    expect(setViewportSpy).not.toHaveBeenCalled()
    expect(flowProps.fitView).toBe(true)
    expect(flowProps.minZoom).toBe(0.1)
  })
})
