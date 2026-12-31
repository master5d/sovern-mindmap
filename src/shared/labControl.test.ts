import { expect, it, vi } from 'vitest'
import { connectLabControl } from './labControl'

it('acknowledges a repeated delivery without executing zoom twice', async () => {
  vi.useFakeTimers()
  vi.stubEnv('LOCAL_LAB_CONTROL', '1')
  const apply = vi.fn()
  const command = { id: 'a', command: { type: 'zoom', direction: 'in' } }
  const poll = vi.fn().mockImplementation(async () => Response.json(command))
  vi.stubGlobal('fetch', poll)
  const close = connectLabControl(() => ({ view:'iso', marks:true }), apply)
  try {
    await vi.advanceTimersByTimeAsync(175)
    expect(apply).toHaveBeenCalledTimes(1)
    expect(poll).toHaveBeenCalledTimes(3)
    for (const [, options] of poll.mock.calls.slice(1))
      expect(JSON.parse(options.body)).toMatchObject({ resume: true, ack: { id:'a', ok:true } })
  } finally {
    close()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.useRealTimers()
  }
})
