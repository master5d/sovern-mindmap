import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { arrange, initial } from '../lab/geometry'
import { Timeline } from './Timeline'

vi.mock('../lab/scene', () => ({ scene: () => ({ render: vi.fn() }) }))
vi.mock('./Carpet', () => ({ Carpet: () => null }))
vi.mock('./HistoryOverlay', () => ({ HistoryOverlay: () => null }))
vi.mock('./history', async (load) => ({
  ...(await load<typeof import('./history')>()),
  loadHistory: async () => ({
    origins: [],
    frames: [100, 120].map(at => ({
      rev: String(at), at, projects: ['A'], machines: [], workloads: [],
    })),
  }),
}))

it('acknowledges snapshot and commit separately and hides later commits after rewind', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const host = document.createElement('div')
  const root = createRoot(host)
  const { slots, items } = arrange([{
    id: 'project:a', label: 'A', group: 'product', layer: 2, source: 'registry',
  }])
  const onMoment = vi.fn()
  const onCommitMoment = vi.fn()
  const show = (moment?: number, commitMoment?: number) => act(async () => {
    root.render(
      <Timeline carpet={false} startingCamera={initial} current={items} slots={slots}
        size={{ w: 1100, h: 640 }} samples={[]} live={false} close={vi.fn()} enable={vi.fn()}
        initialProject="project:a" git={{ 'project:a': [80, 110, 110, 130] }}
        moment={moment} commitMoment={commitMoment} onMoment={onMoment} onCommitMoment={onCommitMoment} />,
    )
  })
  try {
    await show()
    expect(onMoment).toHaveBeenLastCalledWith(2, 2)
    expect(onCommitMoment).toHaveBeenLastCalledWith(3, 3)
    await show(undefined, 2)
    expect(onMoment).toHaveBeenLastCalledWith(2, 2)
    expect(onCommitMoment).toHaveBeenLastCalledWith(2, 3)
    expect(host.querySelector('[data-commit-step]')?.getAttribute('data-commit-step')).toBe('2')
    await show(1)
    expect(onMoment).toHaveBeenLastCalledWith(1, 2)
    expect(onCommitMoment).toHaveBeenLastCalledWith(1, 1)
    expect(host.querySelector('[aria-label="Коммит проекта"]')?.getAttribute('max')).toBe('1')
    await show(1, 99)
    expect(onCommitMoment).toHaveBeenLastCalledWith(1, 1)
  } finally {
    act(() => root.unmount())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
