import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { initial, type Item } from '../lab/geometry'
import { LiveOverlay } from './LiveOverlay'
import type { LiveData } from './live'

it('paints occupancy, but only animates increases between consecutive valid samples', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const request = vi.fn(() => 1)
  vi.stubGlobal('requestAnimationFrame', request)
  let reduced = false
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  const text = vi.fn()
  const ctx = new Proxy({} as CanvasRenderingContext2D, {
    get: (_, k) => (k === 'fillText' ? text : () => {}),
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx)
  const host = document.createElement('div')
  const root = createRoot(host)
  const machine = 'machine:a',
    project = 'project:b'
  const base = { label: '', group: '', source: '', x: 0, y: 0, z: 0 }
  const items: Item[] = [
    { ...base, id: machine, layer: 0 },
    { ...base, id: project, layer: 2, x: 100 },
  ]
  const row = { machine, project, client: 'demo', count: 1, seen: 100 }
  const show = (sessions: LiveData['sessions'], selected = '', layer = -1) => {
    act(() =>
      root.render(
        <LiveOverlay
          items={items}
          size={{ w: 800, h: 600 }}
          camera={initial}
          selected={selected}
          layer={layer}
          data={{ at: 100, sessions, nodes: null }}
        />,
      ),
    )
  }
  try {
    show([row, { ...row, machine: null }])
    expect(host.querySelector('canvas')?.style.pointerEvents).toBe('none')
    expect(text.mock.calls[0][0]).toBe('2')
    show([{ ...row, seen: 101, client: 'other' }])
    show(null)
    show([{ ...row, count: 3 }])
    show([row])
    expect(request).not.toHaveBeenCalled()
    show([{ ...row, count: 2 }])
    expect(request).toHaveBeenCalledOnce()
    text.mockClear()
    show([{ ...row, count: 3 }], 'project:other')
    show([{ ...row, count: 4 }], '', 0)
    expect(text).not.toHaveBeenCalled()
    reduced = true
    show([{ ...row, count: 5 }])
    expect(text.mock.calls[0][0]).toBe('5')
    expect(request).toHaveBeenCalledOnce()
  } finally {
    act(() => root.unmount())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
