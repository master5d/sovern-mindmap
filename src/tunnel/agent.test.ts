import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { createTunnelStore } from './store'
import {
  createAgentStore, POLL_MS, BACKOFF_MS, IDLE_MS, ROLLBACK_STALE_TEXT, rollbackAvailable,
} from './agent'
import { addBlock } from './model'
import type { GraphPayload, RunView, TunnelDoc } from './types'

const urls = {
  graph: '/g', draft: '/d', layout: '/l', agent: '/a', snapshots: '/s', restore: '/r', newDraft: '/n',
}

const doc0 = (extra: string[] = []): TunnelDoc => {
  const blocks: TunnelDoc['blocks'] = { 'message-1': { id: 'message-1', type: 'message' } }
  for (const id of extra) blocks[id] = { id, type: 'message' }
  return { id: 't', status: 'draft', entry: 'message-1', blocks, relations: [] }
}

const graph = (over: Partial<GraphPayload> = {}): GraphPayload => ({
  slug: 's', version: 1, sha: 'sha-1', snapshot: 4, approval: 'none', readonly: false, reason: '',
  tunnel: doc0(), layout: { 'message-1': [0, 0] },
  validate: { ok: true, errors: [], warnings: [] },
  vocabulary: { block_types: ['message'], conditions: [], button_kinds: [], stages: [], delay_kinds: [], actions: [], ask_types: [] },
  ...over,
})

const view = (over: Partial<RunView> = {}): RunView => ({
  run_id: 'r1', slug: 's', status: 'running', request: 'собери вход', plan: [], events: [], last_seq: 0,
  summary: null, snapshot_before: 4, snapshot_after: null, sha_after: 'sha-1', tokens: null, duration_s: 0, pool: 'agent',
  foundation: null, ...over,
})

const jsonRes = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

type Call = { method: string; url: string; body: any; headers: any }
type Route = (body: any, url: string) => Response | Promise<Response>

let log: Call[] = []
let routes: Record<string, Route> = {}

const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
  const method = init.method ?? 'GET'
  const body = init.body ? JSON.parse(String(init.body)) : undefined
  log.push({ method, url, body, headers: init.headers })
  const path = url.split('?')[0]
  const r = routes[`${method} ${path}`]
  if (r) return r(body, url)
  if (method === 'GET' && path === '/g') return jsonRes(200, graph())
  return jsonRes(404, { error: `нет маршрута ${method} ${path}` })
})

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.useFakeTimers()
  log = []
  routes = {}
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  while (cleanups.length) cleanups.pop()!()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function setup(r: Record<string, Route> = {}) {
  routes = r
  const tunnel = createTunnelStore(urls)
  await tunnel.getState().load()
  const agent = createAgentStore(urls, tunnel)
  cleanups.push(() => agent.getState().dispose())
  return { tunnel, agent }
}

const of = (method: string, path: string) => log.filter(c => c.method === method && c.url.split('?')[0] === path)
const polls = () => log.filter(c => c.method === 'GET' && c.url.startsWith('/a/r1')).map(c => c.url)
const graphLoads = () => of('GET', '/g').length
const started = () => jsonRes(202, { run_id: 'r1', status: 'running' })

describe('agent store', () => {
  it('start saves dirty canvas first; failed save does not start the run', async () => {
    let saveOk = false
    const { tunnel, agent } = await setup({
      'POST /d': () => saveOk
        ? jsonRes(200, { sha: 'sha-2', snapshot: 5, validate: { ok: true, errors: [], warnings: [] } })
        : jsonRes(500, { error: 'диск полон' }),
      'POST /a': started,
    })
    tunnel.getState().apply((d, l) => addBlock(d, 'message', [10, 10], l))
    expect(tunnel.getState().dirtyDoc).toBe(true)

    expect(await agent.getState().start('собери вход')).toBe(false)
    expect(of('POST', '/d')).toHaveLength(1)
    expect(of('POST', '/a')).toHaveLength(0)
    expect(agent.getState().banner?.text).toContain('сначала сохраните черновик')
    expect(tunnel.getState().agentLock).toBe(false)
    expect(agent.getState().run).toBeNull()

    saveOk = true
    expect(await agent.getState().start('собери вход')).toBe(true)
    const iSave = log.lastIndexOf(of('POST', '/d')[1])
    const iStart = log.indexOf(of('POST', '/a')[0])
    expect(iSave).toBeGreaterThanOrEqual(0)
    expect(iSave).toBeLessThan(iStart)
    expect(of('POST', '/a')[0].body.base_sha).toBe('sha-2') // sha после сохранения
    expect(tunnel.getState().agentLock).toBe(true)
  })

  it('start sends base_sha and new_version from the tunnel store', async () => {
    routes = {}
    const tunnel = createTunnelStore(urls)
    routes['GET /g'] = () => jsonRes(200, graph({ approval: 'approved', readonly: true, reason: 'одобрен' }))
    routes['POST /a'] = started
    await tunnel.getState().load()
    const agent = createAgentStore(urls, tunnel)
    cleanups.push(() => agent.getState().dispose())
    tunnel.getState().startNewVersion()

    expect(await agent.getState().start('  собери вход  ')).toBe(true)
    expect(of('POST', '/d')).toHaveLength(0) // сохранять нечего
    const req = of('POST', '/a')[0]
    expect(req.body).toEqual({ request: 'собери вход', base_sha: 'sha-1', new_version: true })
    expect(req.headers).toMatchObject({ 'Content-Type': 'application/json' })
    expect(tunnel.getState().agentLock).toBe(true)
    expect(agent.getState().run?.status).toBe('running')
    expect(agent.getState().run?.request).toBe('собери вход')
  })

  it('start failure releases the lock and shows the server text', async () => {
    const { tunnel, agent } = await setup({ 'POST /a': () => jsonRes(409, { error: 'черновик изменён' }) })
    expect(await agent.getState().start('собери')).toBe(false)
    expect(tunnel.getState().agentLock).toBe(false)
    expect(agent.getState().banner).toEqual({ kind: 'error', text: 'черновик изменён' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('polls every 1s with after=last_seq and stops when status is not running', async () => {
    let n = 0
    const { tunnel, agent } = await setup({
      'POST /a': started,
      'GET /a/r1': () => {
        n += 1
        if (n === 1) return jsonRes(200, view({ events: [{ seq: 1, kind: 'step', text: 'шаг' }], last_seq: 1 }))
        return jsonRes(200, view({
          status: 'done', events: [{ seq: 2, kind: 'final', text: 'итог' }], last_seq: 2,
          summary: { text: 'черновик не изменён', snapshot: 4 },
        }))
      },
    })
    await agent.getState().start('собери')
    const loadsBefore = graphLoads()
    expect(polls()).toEqual([])
    await vi.advanceTimersByTimeAsync(POLL_MS - 1)
    expect(polls()).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(polls()).toEqual(['/a/r1?after=0'])
    expect(agent.getState().events.map(e => e.text)).toEqual(['шаг'])
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(polls()).toEqual(['/a/r1?after=0', '/a/r1?after=1'])
    expect(agent.getState().events.map(e => e.text)).toEqual(['шаг', 'итог'])
    expect(agent.getState().run?.status).toBe('done')
    expect(agent.getState().run?.summary?.text).toBe('черновик не изменён')
    expect(tunnel.getState().agentLock).toBe(false)
    expect(graphLoads()).toBe(loadsBefore + 1) // конец прогона — граф перечитан
    await vi.advanceTimersByTimeAsync(POLL_MS * 5)
    expect(polls()).toHaveLength(2)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('write event reloads the graph and highlights blocks', async () => {
    let n = 0
    let wrote = false
    const { tunnel, agent } = await setup({
      'POST /a': started,
      'GET /g': () => jsonRes(200, wrote ? graph({ sha: 'sha-3', snapshot: 5, tunnel: doc0(['message-2']) }) : graph()),
      'GET /a/r1': () => {
        n += 1
        if (n === 1) {
          wrote = true
          return jsonRes(200, view({
            events: [{ seq: 1, kind: 'write', text: 'add_blocks: +1', blocks: ['message-2'], snapshot: 5 }], last_seq: 1,
          }))
        }
        return jsonRes(200, view({ status: 'done', last_seq: 1, snapshot_after: 5 }))
      },
    })
    await agent.getState().start('добавь блок')
    const loadsBefore = graphLoads()
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(graphLoads()).toBe(loadsBefore + 1)
    expect(Object.keys(tunnel.getState().doc.blocks)).toContain('message-2')
    expect(tunnel.getState().sha).toBe('sha-3')
    expect(tunnel.getState().highlight).toEqual(['message-2'])
    expect(tunnel.getState().agentLock).toBe(true)
    expect(tunnel.getState().fitRequest).toBe(0) // перезагрузка по ходу записи вид не трогает

    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(tunnel.getState().agentLock).toBe(false)
    expect(tunnel.getState().fitRequest).toBe(1) // конец прогона: холст вписывается в граф
    expect(tunnel.getState().highlight).toEqual(['message-2']) // подсветка остаётся после конца
    tunnel.getState().select({ kind: 'block', id: 'message-1' })
    expect(tunnel.getState().highlight).toEqual([]) // до первого выбора
  })

  it('poll failure backs off 2s, 4s and shows the banner; recovers', async () => {
    let n = 0
    const { tunnel, agent } = await setup({
      'POST /a': started,
      'GET /a/r1': () => {
        n += 1
        if (n <= 2) return jsonRes(502, { error: 'шлюз упал' })
        return jsonRes(200, view({ events: [{ seq: 1, kind: 'step', text: 'шаг' }], last_seq: 1 }))
      },
    })
    expect(BACKOFF_MS).toEqual([2000, 4000, 8000, 15000])
    await agent.getState().start('собери')
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(polls()).toHaveLength(1)
    expect(agent.getState().banner?.kind).toBe('error')
    expect(agent.getState().banner?.text).toContain('шлюз упал')
    expect(agent.getState().banner?.text).toContain('2 с')
    await vi.advanceTimersByTimeAsync(BACKOFF_MS[0] - 1)
    expect(polls()).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(polls()).toHaveLength(2)
    expect(agent.getState().banner?.text).toContain('4 с')
    await vi.advanceTimersByTimeAsync(BACKOFF_MS[1] - 1)
    expect(polls()).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(polls()).toHaveLength(3)
    expect(agent.getState().banner).toBeNull() // связь вернулась
    expect(agent.getState().events.map(e => e.text)).toEqual(['шаг'])
    expect(tunnel.getState().agentLock).toBe(true)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(polls()).toHaveLength(4) // снова обычный шаг
  })

  it('no new events for 330s shows «агент не отвечает» and stops polling', async () => {
    const { agent } = await setup({
      'POST /a': started,
      'GET /a/r1': () => jsonRes(200, view()),
    })
    expect(IDLE_MS).toBe(330_000)
    await agent.getState().start('собери')
    await vi.advanceTimersByTimeAsync(IDLE_MS - POLL_MS)
    expect(agent.getState().banner).toBeNull()
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(agent.getState().banner?.text).toContain('агент не отвечает')
    const count = polls().length
    await vi.advanceTimersByTimeAsync(POLL_MS * 20)
    expect(polls()).toHaveLength(count)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('resume picks up a running run and locks the canvas', async () => {
    let current: unknown = {
      run: view({
        plan: [{ text: 'вход', done: true }],
        events: [{ seq: 1, kind: 'step', text: 'раз' }, { seq: 2, kind: 'tool', text: 'два' }], last_seq: 2,
      }),
      foundation: 'strategies/001-x/foundation.md',
    }
    const { tunnel, agent } = await setup({
      'GET /a': () => jsonRes(200, current),
      'GET /a/r1': () => jsonRes(200, view({ last_seq: 2 })),
    })
    await agent.getState().resume()
    expect(tunnel.getState().agentLock).toBe(true)
    expect(agent.getState().events.map(e => e.seq)).toEqual([1, 2])
    expect(agent.getState().foundation).toBe('strategies/001-x/foundation.md')
    expect(agent.getState().run?.plan).toEqual([{ text: 'вход', done: true }])
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(polls()).toEqual(['/a/r1?after=2'])
    agent.getState().dispose()
    expect(vi.getTimerCount()).toBe(0)

    // Консоль перезапущена: прогонов в памяти нет — замок не остаётся.
    current = { run: null, foundation: null }
    await agent.getState().resume()
    expect(tunnel.getState().agentLock).toBe(false)
    expect(agent.getState().run).toBeNull()
    expect(agent.getState().foundation).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a run lost mid-poll (404 after a console restart) releases the lock', async () => {
    const { tunnel, agent } = await setup({
      'POST /a': started,
      'GET /a/r1': () => jsonRes(404, { error: 'прогона нет' }),
    })
    await agent.getState().start('собери')
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(tunnel.getState().agentLock).toBe(false)
    expect(agent.getState().banner?.text).toContain('прогона нет')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancel posts an empty JSON body to the cancel route', async () => {
    const { agent } = await setup({
      'POST /a': started,
      'POST /a/r1/cancel': () => jsonRes(200, { cancelled: true }),
    })
    await agent.getState().start('собери')
    await agent.getState().cancel()
    const c = of('POST', '/a/r1/cancel')
    expect(c).toHaveLength(1)
    expect(c[0].body).toEqual({})
    expect(c[0].headers).toMatchObject({ 'Content-Type': 'application/json' })
  })

  it('rollback restores snapshot_before and reloads', async () => {
    const { tunnel, agent } = await setup({
      'GET /a': () => jsonRes(200, {
        run: view({
          status: 'done', snapshot_before: 4, snapshot_after: 6, last_seq: 1,
          events: [{ seq: 1, kind: 'write', text: 'add_blocks', blocks: ['message-2'], snapshot: 6 }],
          summary: { text: '+1 блоков, +0 связей в черновике №6', snapshot: 6 },
        }),
        foundation: null,
      }),
      'POST /r': () => jsonRes(200, { sha: 'sha-7', snapshot: 7, validate: { ok: true, errors: [], warnings: [] } }),
    })
    await agent.getState().resume()
    expect(tunnel.getState().agentLock).toBe(false)
    expect(agent.getState().canRollback).toBe(true)
    const loadsBefore = graphLoads()
    expect(await agent.getState().rollback()).toBe(true)
    expect(of('POST', '/r')[0].body).toEqual({ n: 4, base_sha: 'sha-1', new_version: false })
    expect(graphLoads()).toBe(loadsBefore + 1)
    expect(agent.getState().banner?.kind).toBe('ok')
    expect(agent.getState().canRollback).toBe(false)
    expect(tunnel.getState().fitRequest).toBe(1)
  })

  it('a failed reload after the run does not ask the canvas to fit', async () => {
    let fail = false
    const { tunnel, agent } = await setup({
      'POST /a': started,
      'GET /g': () => (fail ? jsonRes(500, { error: 'сервер упал' }) : jsonRes(200, graph())),
      'GET /a/r1': () => { fail = true; return jsonRes(200, view({ status: 'done', last_seq: 1 })) },
    })
    await agent.getState().start('x')
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(tunnel.getState().agentLock).toBe(false)
    expect(tunnel.getState().fitRequest).toBe(0)
  })

  const doneRun = (over: Partial<RunView> = {}) => view({
    status: 'done', snapshot_before: 4, snapshot_after: 6, sha_after: 'sha-6', last_seq: 1,
    events: [{ seq: 1, kind: 'write', text: 'add_blocks', blocks: ['message-2'], snapshot: 6 }],
    summary: { text: '+1 блоков, +0 связей в черновике №6', snapshot: 6 }, ...over,
  })

  it('rollback sends the sha after the run, not the current draft sha', async () => {
    const { agent } = await setup({
      'GET /g': () => jsonRes(200, graph({ sha: 'sha-6', snapshot: 6 })),
      'GET /a': () => jsonRes(200, { run: doneRun(), foundation: null }),
      'POST /r': () => jsonRes(200, { sha: 'sha-7', snapshot: 7, validate: { ok: true, errors: [], warnings: [] } }),
    })
    await agent.getState().resume()
    expect(await agent.getState().rollback()).toBe(true)
    expect(of('POST', '/r')[0].body).toEqual({ n: 4, base_sha: 'sha-6', new_version: false })
  })

  it('rollback after the draft changed past the run is refused without touching the server', async () => {
    // Владелец поправил тексты после прогона: черновик ушёл на sha-9, прогон кончился на sha-6.
    const { agent } = await setup({
      'GET /g': () => jsonRes(200, graph({ sha: 'sha-9', snapshot: 9 })),
      'GET /a': () => jsonRes(200, { run: doneRun(), foundation: null }),
      'POST /r': () => jsonRes(200, { sha: 'sha-10', snapshot: 10, validate: { ok: true, errors: [], warnings: [] } }),
    })
    await agent.getState().resume()
    expect(rollbackAvailable(agent.getState(), 'sha-9', false)).toBe(false)
    expect(rollbackAvailable(agent.getState(), 'sha-6', false)).toBe(true)
    expect(rollbackAvailable(agent.getState(), 'sha-6', true)).toBe(false) // несохранённая правка
    expect(await agent.getState().rollback()).toBe(false)
    expect(of('POST', '/r')).toHaveLength(0)
    expect(agent.getState().banner).toEqual({ kind: 'error', text: ROLLBACK_STALE_TEXT })
  })

  it('rollback 409 from the server says the draft changed after the run', async () => {
    const { tunnel, agent } = await setup({
      'GET /g': () => jsonRes(200, graph({ sha: 'sha-6', snapshot: 6 })),
      'GET /a': () => jsonRes(200, { run: doneRun(), foundation: null }),
      'POST /r': () => jsonRes(409, { error: 'черновик изменился — перечитайте' }),
    })
    await agent.getState().resume()
    expect(await agent.getState().rollback()).toBe(false)
    expect(of('POST', '/r')[0].body.base_sha).toBe('sha-6')
    expect(agent.getState().banner).toEqual({ kind: 'error', text: ROLLBACK_STALE_TEXT })
    expect(ROLLBACK_STALE_TEXT).toContain('черновик изменён после прогона')
    expect(ROLLBACK_STALE_TEXT).toContain('истори')
    expect(agent.getState().canRollback).toBe(false)
    expect(tunnel.getState().sha).toBe('sha-6')
  })

  it('draft request and build mode live in the store', async () => {
    const { agent } = await setup()
    expect(agent.getState().draft).toBe('')
    expect(agent.getState().mode).toBe('agent')
    agent.getState().setDraft('длинная просьба')
    agent.getState().setMode('hand')
    expect(agent.getState().draft).toBe('длинная просьба')
    expect(agent.getState().mode).toBe('hand')
  })

  it('foundation is unknown until the server answers, and stays unknown when the request fails', async () => {
    let fail = true
    const { agent } = await setup({
      'GET /a': () => fail ? jsonRes(502, { error: 'шлюз упал' }) : jsonRes(200, { run: null, foundation: null }),
    })
    expect(agent.getState().foundationKnown).toBe(false)
    await agent.getState().resume()
    expect(agent.getState().foundationKnown).toBe(false)
    fail = false
    await agent.getState().resume()
    expect(agent.getState().foundationKnown).toBe(true)
    expect(agent.getState().foundation).toBeNull()
  })
})
