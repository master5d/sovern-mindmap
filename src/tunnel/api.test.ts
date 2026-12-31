import { describe, it, expect, vi, afterEach } from 'vitest'
import { loadGraph, saveDraft, saveLayout, ApiFailure, REQUEST_TIMEOUT_MS } from './api'

const urls = { graph: '/g', draft: '/d', layout: '/l' }

const jsonRes = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('api client', () => {
  it('loadGraph GETs with same-origin credentials and optional version', async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => jsonRes(200, { slug: 's' }))
    vi.stubGlobal('fetch', f)
    await loadGraph(urls)
    await loadGraph(urls, 3)
    expect(f.mock.calls[0][0]).toBe('/g')
    expect(f.mock.calls[1][0]).toBe('/g?version=3')
    expect(f.mock.calls[0][1]!.credentials).toBe('same-origin')
    expect(f.mock.calls[0][1]!.signal).toBeInstanceOf(AbortSignal)
  })

  it('saveDraft POSTs JSON with content-type, and keepalive only on request', async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => jsonRes(200, { sha: 'x', snapshot: 2, validate: { ok: true, errors: [], warnings: [] } }))
    vi.stubGlobal('fetch', f)
    const body = { base_sha: 'a', tunnel: { id: 't', blocks: {}, relations: [] }, layout: {}, new_version: false }
    await saveDraft(urls, body)
    await saveDraft(urls, body, { keepalive: true })
    const [u, init] = f.mock.calls[0]
    expect(u).toBe('/d')
    expect(init!.method).toBe('POST')
    expect((init!.headers as Record<string, string>)['Content-Type']).toBe('application/json')
    expect(JSON.parse(init!.body as string)).toEqual(body)
    expect(init!.keepalive).toBeFalsy()
    expect(f.mock.calls[1][1]!.keepalive).toBe(true)
  })

  it('saveLayout POSTs {layout}', async () => {
    const f = vi.fn().mockResolvedValue(jsonRes(200, { saved: 1 }))
    vi.stubGlobal('fetch', f)
    const r = await saveLayout(urls, { a: [1, 2] })
    expect(r).toEqual({ saved: 1 })
    expect(f.mock.calls[0][0]).toBe('/l')
    expect(JSON.parse(f.mock.calls[0][1]!.body as string)).toEqual({ layout: { a: [1, 2] } })
  })

  it('error body {error} becomes ApiFailure with status and server message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonRes(422, { error: 'плохой id' })))
    const e = await saveLayout(urls, {}).catch(x => x)
    expect(e).toBeInstanceOf(ApiFailure)
    expect(e.status).toBe(422)
    expect(e.message).toBe('плохой id')
  })

  it('non-JSON error body falls back to a status message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 502 })))
    const e = await loadGraph(urls).catch(x => x)
    expect(e).toBeInstanceOf(ApiFailure)
    expect(e.status).toBe(502)
    expect(e.message).toContain('502')
  })

  it('a 200 whose body is null or not an object is an ApiFailure', async () => {
    for (const raw of ['null', '42', '"x"']) {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(raw, { status: 200 })))
      const e = await saveLayout(urls, {}).catch(x => x)
      expect(e).toBeInstanceOf(ApiFailure)
      expect(e.message).toBe('ответ сервера без данных')
    }
  })

  it('network error gives status 0', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const e = await loadGraph(urls).catch(x => x)
    expect(e).toBeInstanceOf(ApiFailure)
    expect(e.status).toBe(0)
  })

  it('timeout after 15s gives status 0', async () => {
    vi.useFakeTimers()
    expect(REQUEST_TIMEOUT_MS).toBe(15_000)
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_res, rej) => {
      init.signal!.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))
    })))
    const p = loadGraph(urls).catch(x => x)
    await vi.advanceTimersByTimeAsync(14_999)
    let settled = false
    void p.then(() => { settled = true })
    await Promise.resolve()
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(2)
    const e = await p
    expect(e).toBeInstanceOf(ApiFailure)
    expect(e.status).toBe(0)
    expect(e.message).toMatch(/таймаут|не ответил/i)
  })
})
