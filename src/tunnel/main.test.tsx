import { describe, it, expect, afterEach, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const loadMock = vi.fn()
const createStoreMock = vi.fn((..._a: unknown[]) => ({ getState: () => ({ load: loadMock }) }))
const createAgentMock = vi.fn()
vi.mock('./store', () => ({ createTunnelStore: (...a: unknown[]) => createStoreMock(...a) }))
vi.mock('./agent', () => ({ createAgentStore: (...a: unknown[]) => createAgentMock(...a) }))
vi.mock('./TunnelEditor', () => ({ TunnelEditor: () => <div data-testid="editor-ok">editor</div> }))

import { EditorBoundary, mount } from './main'

const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length) cleanups.pop()!()
  loadMock.mockReset()
  createStoreMock.mockClear()
  createAgentMock.mockReset()
  vi.restoreAllMocks()
})

function host(): HTMLElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  cleanups.push(() => el.remove())
  return el
}

function Bomb(): never {
  throw new Error('kaboom')
}

describe('EditorBoundary', () => {
  it('shows a visible message in the mount element when a child throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const el = host()
    const root = createRoot(el)
    cleanups.push(() => act(() => root.unmount()))
    await act(async () => { root.render(<EditorBoundary><Bomb /></EditorBoundary>) })
    expect(el.textContent).toContain('редактор упал: kaboom')
    expect(el.textContent).toMatch(/перезагрузите страницу/i)
  })

  it('renders children when nothing throws', async () => {
    const el = host()
    const root = createRoot(el)
    cleanups.push(() => act(() => root.unmount()))
    await act(async () => { root.render(<EditorBoundary><span>fine</span></EditorBoundary>) })
    expect(el.textContent).toBe('fine')
  })
})

describe('mount', () => {
  const dataset = (el: HTMLElement) => {
    el.dataset.slug = 's'; el.dataset.graph = '/g'; el.dataset.draft = '/d'; el.dataset.layout = '/l'
    el.dataset.agent = '/a'; el.dataset.snapshots = '/s'; el.dataset.restore = '/r'; el.dataset.newDraft = '/n'
  }

  it('mount without data-agent shows an error inside the element and does not load', async () => {
    const el = host(); dataset(el)
    delete el.dataset.agent
    await act(async () => { mount(el) })
    expect(el.textContent).toBe('редактор: нет data-agent')
    expect(loadMock).not.toHaveBeenCalled()
  })

  it('mounts the editor inside the boundary', async () => {
    loadMock.mockResolvedValue(undefined)
    const el = host(); dataset(el)
    await act(async () => { mount(el) })
    expect(el.querySelector('[data-testid="editor-ok"]')).toBeTruthy()
  })

  it('shows a visible message when load() rejects', async () => {
    loadMock.mockRejectedValue(new Error('load boom'))
    const el = host(); dataset(el)
    await act(async () => { mount(el); await Promise.resolve() })
    await act(async () => { await Promise.resolve() })
    expect(el.textContent).toContain('редактор упал: load boom')
    expect(el.querySelector('[data-testid="editor-ok"]')).toBeNull()
  })

  it('mounts library mode with only slug and graph', async () => {
    loadMock.mockResolvedValue(true)
    const el = host()
    el.dataset.mode = 'library'
    el.dataset.slug = 'library:0123456789abcdef01234567'
    el.dataset.graph = '/api/library/0123456789abcdef01234567/graph'
    await act(async () => { mount(el) })
    expect(el.querySelector('[data-testid="editor-ok"]')).toBeTruthy()
    expect(loadMock).toHaveBeenCalledTimes(1)
    expect(createAgentMock).not.toHaveBeenCalled()
    expect(createStoreMock).toHaveBeenCalledWith(
      { graph: '/api/library/0123456789abcdef01234567/graph' }, { library: true },
    )
  })

  it('library mode still needs slug and graph, and an unknown mode is refused', async () => {
    const a = host(); a.dataset.mode = 'library'; a.dataset.slug = 's'
    await act(async () => { mount(a) })
    expect(a.textContent).toBe('редактор: нет data-graph')
    const b = host(); b.dataset.mode = 'wat'; b.dataset.slug = 's'; b.dataset.graph = '/g'
    await act(async () => { mount(b) })
    expect(b.textContent).toBe('редактор: неизвестный data-mode: wat')
    expect(loadMock).not.toHaveBeenCalled()
  })
})
