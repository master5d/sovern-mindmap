import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { initial } from '../lab/geometry'
import { Timeline } from './Timeline'

vi.mock('../lab/scene', () => ({ scene: () => ({ render: vi.fn() }) }))
vi.mock('./history', async (load) => ({
  ...(await load<typeof import('./history')>()),
  loadHistory: async () => ({
    origins: [],
    frames: [
      {
        rev: 'r',
        at: 100,
        projects: [],
        machines: ['edge', 'compute'],
        workloads: [{ name: 'demo', host: 'edge' }],
      },
    ],
  }),
}))

it('continues at overview scale after focusing a workload, toggling orbit and resetting', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(async () => {
      root.render(
        <Timeline
          machine="machine:edge"
          carpet={false}
          startingCamera={initial}
          current={[]}
          slots={{}}
          size={{ w: 1100, h: 640 }}
          samples={[]}
          live={false}
          enable={vi.fn()}
          close={vi.fn()}
        />,
      )
    })
    const click = (selector: string) => act(() => container.querySelector<HTMLButtonElement>(selector)!.click())
    const radius = () => Number(container.querySelector('[data-loss] circle')!.getAttribute('r'))
    const overview = radius()
    click('.loss-panel button')
    expect(radius()).toBeGreaterThan(overview)
    click('[title="Вращение"]')
    click('[title="Вращение"]')
    click('[title="Вся история"]')
    expect(radius()).toBe(overview)
    act(() => {
      container.querySelector('canvas')!.dispatchEvent(new WheelEvent('wheel', { deltaY: 1 }))
    })
    expect(radius()).toBeLessThan(overview)
    expect(radius()).toBeGreaterThan(overview * 0.99)
  } finally {
    act(() => root.unmount())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
