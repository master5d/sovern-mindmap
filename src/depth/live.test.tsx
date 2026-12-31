import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, it, expect, vi } from 'vitest'
import type { Item } from '../lab/geometry'
import { parseLive, useLive } from './live'
const items = [
  { id: 'machine:u', layer: 0 },
  { id: 'project:p', layer: 2, group: 'product' },
  { id: 'project:q', layer: 2, group: 'personal' },
] as Item[]
const at = 1000
const sample = {
  at,
  sessions: [{ project: 'project:p', machine: 'machine:u', client: 'demo', count: 2, seen: 995 }],
  nodes: [{ machine: 'machine:u', seen: 987, fresh: true }],
}
describe('Live lab', () => {
  it('separates missing, empty, invalid and expired sources', () => {
    expect(parseLive(sample, items, at)).toEqual(sample)
    const late = { ...sample, nodes: [{ ...sample.nodes[0], seen: 911 }] }
    expect(parseLive(late, items, at + 2).nodes?.[0].fresh).toBe(false)
    expect(parseLive({ ...sample, sessions: [] }, items, at).sessions).toEqual([])
    expect(parseLive({ ...sample, nodes: null }, items, at).sessions).toEqual(sample.sessions)
    expect(
      parseLive({ ...sample, sessions: [{ ...sample.sessions[0], project: 'project:q' }] }, items, at),
    ).toEqual({ ...sample, sessions: null })
    expect(parseLive(sample, items, at + 31)).toEqual({ at: 0, sessions: null, nodes: null })
  })
  it('updates simulated samples only in visible enabled views without network access', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(at * 1000)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const root = createRoot(document.createElement('div'))
    let hidden = false
    const visibility = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
    const api = vi.fn()
    vi.stubGlobal('fetch', api)
    const demoItems = ['machine:edge-1','machine:compute-1','machine:desk','project:canvas']
      .map(id=>({id,layer:id.startsWith('machine:')?0:2,group:'product'})) as Item[]
    let data: ReturnType<typeof useLive> = null
    function Test({ on }: { on: boolean }) {
      data = useLive(on, demoItems)
      return null
    }
    try {
      await act(async () => root.render(<Test on={false} />))
      expect(api).not.toHaveBeenCalled()
      await act(async () => root.render(<Test on />))
      expect(data).toMatchObject({ at })
      await act(async () => vi.advanceTimersByTimeAsync(15000).then(() => {}))
      expect(data).toMatchObject({ at:at+15 })
      hidden = true
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'))
        await vi.advanceTimersByTimeAsync(30000)
      })
      expect(api).not.toHaveBeenCalled()
      expect(data).toBeNull()
      hidden = false
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      expect(api).not.toHaveBeenCalled()
      await act(async () => root.render(<Test on={false} />))
      await act(async () => vi.advanceTimersByTimeAsync(30000).then(() => {}))
      expect(data).toBeNull()
      expect(api).not.toHaveBeenCalled()
    } finally {
      act(() => root.unmount())
      visibility.mockRestore()
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })
})
