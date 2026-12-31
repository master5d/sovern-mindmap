import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { drawGlyph } from '../lab/art'
import { initial, type Item } from '../lab/geometry'
import { HistoryOverlay } from './HistoryOverlay'

vi.mock('../lab/art', () => ({ drawGlyph: vi.fn() }))

it('keeps removal and transfer marks under reduced motion, and cancels growth on exit', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const raf = vi.fn(() => 12)
  const cancel = vi.fn()
  vi.stubGlobal('requestAnimationFrame', raf)
  vi.stubGlobal('cancelAnimationFrame', cancel)
  let reduced = true
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  const calls = {
    setLineDash: vi.fn(),
    quadraticCurveTo: vi.fn(),
    fillText: vi.fn(),
    measureText: () => ({ width: 8 }),
    arc: vi.fn(),
  }
  const ctx = new Proxy(calls, {
    get: (target, key) => Reflect.get(target, key) ?? (() => {}),
  }) as unknown as CanvasRenderingContext2D
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx)
  const host = document.createElement('div')
  const root = createRoot(host)
  const from: Item = {
    id: 'machine:a',
    group: 'machine',
    layer: 0,
    label: 'a',
    source: '',
    x: 0,
    y: 0,
    z: 0,
  }
  const to: Item = { ...from, id: 'machine:b', x: 180 }
  const load: Item = { ...from, id: 'workload:c', layer: 1, z: 90 }
  const gone: Item = { ...from, id: 'machine:d', x: -180, label: 'd' }
  const show = (name: string) =>
    act(() =>
      root.render(
        <HistoryOverlay
          camera={{ ...initial, tilt: 0, yaw: 0 }}
          size={{ w: 800, h: 600 }}
          added={[{ ...from, id: name, y: 80 }]}
          removed={[gone]}
          moves={[{ from, to, load }]}
          selected={gone.id}
        />,
      ),
    )
  try {
    show('machine:e')
    expect(host.querySelector('canvas')?.style.pointerEvents).toBe('none')
    expect(raf).not.toHaveBeenCalled()
    expect(drawGlyph).toHaveBeenCalledOnce()
    expect(calls.fillText).toHaveBeenCalledWith('d', -180, 42)
    expect(calls.setLineDash).toHaveBeenCalledWith([4, 3])
    expect(calls.arc).toHaveBeenCalledWith(0, 80, 26, 0, Math.PI * 2)
    expect(calls.quadraticCurveTo).toHaveBeenCalledOnce()
    const [x, , end] = calls.quadraticCurveTo.mock.calls[0]
    expect(x).toBe(90)
    expect(end).toBeGreaterThan(x)
    expect(end).toBeLessThan(180)
    reduced = false
    show('machine:f')
    expect(raf).toHaveBeenCalledOnce()
  } finally {
    act(() => root.unmount())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
  expect(cancel).toHaveBeenCalledWith(12)
})
