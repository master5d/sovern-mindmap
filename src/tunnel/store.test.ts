import { describe, it, expect, vi, afterEach } from 'vitest'
import { createTunnelStore } from './store'
import { ApiFailure } from './api'
import { addBlock, updateBlock } from './model'
import type { GraphPayload, TunnelDoc } from './types'

const urls = { graph: '/g', draft: '/d', layout: '/l' }

const doc0 = (): TunnelDoc => ({
  id: 't', name: 'T', status: 'draft', version: 1, entry: 'message-1',
  blocks: { 'message-1': { id: 'message-1', type: 'message' } },
  relations: [],
})

const payload = (over: Partial<GraphPayload> = {}): GraphPayload => ({
  slug: 's', version: 1, sha: 'sha-1', snapshot: 4, approval: 'none', readonly: false, reason: '',
  tunnel: doc0(), layout: { 'message-1': [0, 0] },
  validate: { ok: true, errors: [], warnings: [{ code: 'w', where: 'message-1', detail: 'd' }] },
  vocabulary: {
    block_types: ['message'], conditions: [], button_kinds: [], stages: [],
    delay_kinds: [], actions: [], ask_types: [],
  },
  ...over,
})

const jsonRes = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const okValidate = { ok: true, errors: [], warnings: [] }

function setup(p: GraphPayload = payload()) {
  const fetchMock = vi.fn()
  fetchMock.mockResolvedValueOnce(jsonRes(200, p))
  vi.stubGlobal('fetch', fetchMock)
  const store = createTunnelStore(urls)
  return { store, fetchMock }
}
const calls = (f: ReturnType<typeof vi.fn>) => f.mock.calls.slice(1) // без первичного load

afterEach(() => { vi.unstubAllGlobals() })

describe('tunnel store', () => {
  it('load fills state, clears history and flags', async () => {
    const { store } = setup()
    await store.getState().load()
    const s = store.getState()
    expect(s.sha).toBe('sha-1')
    expect(s.snapshot).toBe(4)
    expect(s.doc.id).toBe('t')
    expect(s.findings.warnings).toHaveLength(1)
    expect(s.vocabulary.block_types).toEqual(['message'])
    expect(s.dirtyDoc).toBe(false)
    expect(s.dirtyLayout).toBe(false)
    expect(store.temporal.getState().pastStates).toHaveLength(0)
  })

  it('load of a freshly created tunnel (core to_dict omits empty keys) yields a working document', async () => {
    // Живой ответ: tunnel без blocks/relations/entry.
    const fresh = payload({
      tunnel: { id: 'proverka-xolsta', name: 'Проверка холста' } as unknown as TunnelDoc,
      layout: {}, sha: '7ba2', snapshot: 1, version: null,
      validate: { ok: true, errors: [], warnings: [{ code: 'no_menu', where: 'blocks', detail: 'нет блока menu с /stop' }] },
    })
    const { store, fetchMock } = setup(fresh)
    await store.getState().load()
    let s = store.getState()
    expect(s.doc.blocks).toEqual({})
    expect(s.doc.relations).toEqual([])
    expect(s.doc.name).toBe('Проверка холста') // всё, чего холст не правит, едет как пришло
    expect('entry' in s.doc).toBe(false)
    expect(s.dirtyDoc).toBe(false)
    expect(await s.save()).toBe(false) // загрузка сама ничего не пишет
    expect(fetchMock).toHaveBeenCalledTimes(1)

    s.apply((d, l) => addBlock(d, 'message', [1, 2], l))
    s = store.getState()
    expect(Object.keys(s.doc.blocks)).toEqual(['message-1'])
    expect(s.doc.relations).toEqual([])
    expect(s.dirtyDoc).toBe(true)
    fetchMock.mockResolvedValueOnce(jsonRes(200, { sha: 's2', snapshot: 2, validate: okValidate }))
    await s.save()
    const body = JSON.parse(calls(fetchMock)[0][1].body)
    expect(Object.keys(body.tunnel.blocks)).toEqual(['message-1'])
    expect(body.tunnel.relations).toEqual([])
    expect(body.tunnel.name).toBe('Проверка холста')
  })

  it('load tolerates an absent tunnel/layout/validate/vocabulary in the payload', async () => {
    const { store } = setup({ slug: 's', sha: 'x' } as unknown as GraphPayload)
    await store.getState().load()
    const s = store.getState()
    expect(s.doc.blocks).toEqual({})
    expect(s.doc.relations).toEqual([])
    expect(s.layout).toEqual({})
    expect(s.findings).toEqual({ ok: true, errors: [], warnings: [] })
    expect(s.vocabulary.block_types).toEqual([])
    expect(s.dirtyDoc).toBe(false)
  })

  it('load failure sets an error banner with the server text', async () => {
    const f = vi.fn().mockResolvedValue(jsonRes(404, { error: 'нет такого туннеля' }))
    vi.stubGlobal('fetch', f)
    const store = createTunnelStore(urls)
    await store.getState().load()
    expect(store.getState().banner).toEqual({ kind: 'error', text: 'нет такого туннеля' })
  })

  it('save sends base_sha and whole doc', async () => {
    const { store, fetchMock } = setup()
    await store.getState().load()
    store.getState().apply((d, l) => addBlock(d, 'message', [5, 6], l))
    expect(store.getState().dirtyDoc).toBe(true)
    fetchMock.mockResolvedValueOnce(jsonRes(200, { sha: 'sha-2', snapshot: 5, validate: okValidate }))
    await store.getState().save()
    const [url, init] = calls(fetchMock)[0]
    expect(url).toBe('/d')
    const body = JSON.parse(init.body)
    expect(body.base_sha).toBe('sha-1')
    expect(body.new_version).toBe(false)
    expect(Object.keys(body.tunnel.blocks)).toEqual(['message-1', 'message-2'])
    expect(body.layout['message-2']).toEqual([5, 6])
    const s = store.getState()
    expect(s.sha).toBe('sha-2')
    expect(s.snapshot).toBe(5)
    expect(s.findings).toEqual(okValidate)
    expect(s.dirtyDoc).toBe(false)
    expect(s.dirtyLayout).toBe(false)
  })

  it('layout-only change calls layout route, not draft', async () => {
    const { store, fetchMock } = setup()
    await store.getState().load()
    store.getState().move('message-1', 40, 50)
    expect(store.getState().dirtyLayout).toBe(true)
    expect(store.getState().dirtyDoc).toBe(false)
    fetchMock.mockResolvedValueOnce(jsonRes(200, { saved: 1 }))
    await store.getState().save()
    expect(calls(fetchMock)).toHaveLength(1)
    const [url, init] = calls(fetchMock)[0]
    expect(url).toBe('/l')
    expect(JSON.parse(init.body)).toEqual({ layout: { 'message-1': [40, 50] } })
    expect(store.getState().dirtyLayout).toBe(false)
    expect(store.getState().sha).toBe('sha-1')
    expect(store.getState().banner).toEqual({ kind: 'ok', text: 'раскладка сохранена' })
  })

  it('409 shows conflict banner and keeps dirty, no retry', async () => {
    const { store, fetchMock } = setup()
    await store.getState().load()
    store.getState().apply((d, l) => ({ doc: updateBlock(d, 'message-1', { note: 'x' }), layout: l }))
    fetchMock.mockResolvedValueOnce(jsonRes(409, { error: 'sha устарел' }))
    const ok = await store.getState().save()
    expect(ok).toBe(false)
    expect(calls(fetchMock)).toHaveLength(1)
    const s = store.getState()
    expect(s.banner).toEqual({ kind: 'conflict', text: 'черновик изменён в другом месте — перезагрузите' })
    expect(s.dirtyDoc).toBe(true)
    expect(s.sha).toBe('sha-1')
    expect(s.saving).toBe(false)
    expect(s.doc.blocks['message-1'].note).toBe('x')
  })

  it('other errors show server text as error banner and keep dirty', async () => {
    const { store, fetchMock } = setup()
    await store.getState().load()
    store.getState().move('message-1', 1, 1)
    fetchMock.mockResolvedValueOnce(jsonRes(422, { error: 'плохой id блока' }))
    await store.getState().save()
    expect(store.getState().banner).toEqual({ kind: 'error', text: 'плохой id блока' })
    expect(store.getState().dirtyLayout).toBe(true)
  })

  it('network failure (status 0) shows error banner', async () => {
    const { store, fetchMock } = setup()
    await store.getState().load()
    store.getState().move('message-1', 1, 1)
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await store.getState().save()
    expect(store.getState().banner?.kind).toBe('error')
    expect(store.getState().dirtyLayout).toBe(true)
    expect(store.getState().saving).toBe(false)
  })

  it('readonly refuses apply until startNewVersion, then sends new_version', async () => {
    const { store, fetchMock } = setup(payload({ readonly: true, approval: 'approved', reason: 'утверждён' }))
    await store.getState().load()
    const before = store.getState().doc
    const r = store.getState().apply((d, l) => addBlock(d, 'message', [1, 1], l))
    expect(r).toBe(false)
    expect(store.getState().doc).toBe(before)
    expect(store.getState().dirtyDoc).toBe(false)
    expect(store.getState().banner).toBeNull()

    store.getState().startNewVersion()
    expect(store.getState().newVersion).toBe(true)
    expect(store.getState().apply((d, l) => addBlock(d, 'message', [1, 1], l))).toBe(true)
    fetchMock.mockResolvedValueOnce(jsonRes(200, { sha: 'sha-9', snapshot: 9, validate: okValidate }))
    await store.getState().save()
    expect(JSON.parse(calls(fetchMock)[0][1].body).new_version).toBe(true)
    const s = store.getState()
    expect(s.newVersion).toBe(false)
    expect(s.readonly).toBe(false)
  })

  it('startNewVersion without an edit sends nothing and leaves the state as loaded', async () => {
    const { store, fetchMock } = setup(payload({ readonly: true, approval: 'approved', reason: 'утверждён' }))
    await store.getState().load()
    store.getState().startNewVersion()
    const ok = await store.getState().save()
    expect(ok).toBe(false)
    expect(calls(fetchMock)).toHaveLength(0)
    const s = store.getState()
    expect(s.newVersion).toBe(true)
    expect(s.readonly).toBe(true)
    expect(s.approval).toBe('approved')
    expect(s.banner).toBeNull()
  })

  it('layout-only change while newVersion uses the layout route and keeps newVersion', async () => {
    const { store, fetchMock } = setup(payload({ readonly: true, approval: 'approved' }))
    await store.getState().load()
    store.getState().startNewVersion()
    store.getState().move('message-1', 7, 8)
    fetchMock.mockResolvedValueOnce(jsonRes(200, { saved: 1 }))
    await store.getState().save()
    expect(calls(fetchMock)[0][0]).toBe('/l')
    expect(store.getState().newVersion).toBe(true)
    expect(store.getState().readonly).toBe(true)
  })

  it('after a new_version save the next edit is saved with new_version false and the store is editable', async () => {
    const { store, fetchMock } = setup(payload({ readonly: true, approval: 'approved', reason: 'утверждён' }))
    await store.getState().load()
    store.getState().startNewVersion()
    store.getState().apply((d, l) => ({ doc: updateBlock(d, 'message-1', { note: 'a' }), layout: l }))
    fetchMock.mockResolvedValueOnce(jsonRes(200, { sha: 'sha-2', snapshot: 5, validate: okValidate }))
    await store.getState().save()
    expect(JSON.parse(calls(fetchMock)[0][1].body).new_version).toBe(true)
    expect(store.getState().newVersion).toBe(false)
    expect(store.getState().readonly).toBe(false)
    expect(store.getState().approval).toBe('none')

    expect(store.getState().apply((d, l) => ({ doc: updateBlock(d, 'message-1', { note: 'b' }), layout: l }))).toBe(true)
    fetchMock.mockResolvedValueOnce(jsonRes(200, { sha: 'sha-3', snapshot: 6, validate: okValidate }))
    await store.getState().save()
    const second = JSON.parse(calls(fetchMock)[1][1].body)
    expect(second.new_version).toBe(false)
    expect(second.base_sha).toBe('sha-2')
    expect(store.getState().banner).toEqual({ kind: 'ok', text: 'сохранено: черновик №6' })
  })

  it('a failed new_version save keeps newVersion, readonly and approval', async () => {
    const { store, fetchMock } = setup(payload({ readonly: true, approval: 'approved' }))
    await store.getState().load()
    store.getState().startNewVersion()
    store.getState().apply((d, l) => ({ doc: updateBlock(d, 'message-1', { note: 'a' }), layout: l }))
    fetchMock.mockResolvedValueOnce(jsonRes(422, { error: 'плохая модель' }))
    await store.getState().save()
    const s = store.getState()
    expect(s.newVersion).toBe(true)
    expect(s.readonly).toBe(true)
    expect(s.approval).toBe('approved')
    expect(s.dirtyDoc).toBe(true)
  })

  it('a doc edit made while a draft save is in flight stays dirty after the response', async () => {
    const { store, fetchMock } = setup()
    await store.getState().load()
    store.getState().apply((d, l) => ({ doc: updateBlock(d, 'message-1', { note: 'a' }), layout: l }))
    let resolve!: (r: Response) => void
    fetchMock.mockReturnValueOnce(new Promise<Response>(r => { resolve = r }))
    const p = store.getState().save()
    store.getState().apply((d, l) => ({ doc: updateBlock(d, 'message-1', { note: 'b' }), layout: l }))
    resolve(jsonRes(200, { sha: 'sha-2', snapshot: 5, validate: okValidate }))
    await p
    expect(store.getState().dirtyDoc).toBe(true)
    expect(store.getState().doc.blocks['message-1'].note).toBe('b')
  })

  it('undo/redo restore doc and layout', async () => {
    const { store } = setup()
    await store.getState().load()
    const d0 = store.getState().doc
    const l0 = store.getState().layout
    store.getState().apply((d, l) => addBlock(d, 'message', [5, 6], l))
    const d1 = store.getState().doc
    const l1 = store.getState().layout
    expect(d1).not.toBe(d0)
    store.temporal.getState().undo()
    expect(store.getState().doc).toBe(d0)
    expect(store.getState().layout).toBe(l0)
    expect(store.getState().dirtyDoc).toBe(false)
    expect(store.getState().dirtyLayout).toBe(false)
    store.temporal.getState().redo()
    expect(store.getState().doc).toBe(d1)
    expect(store.getState().layout).toBe(l1)
    expect(store.getState().dirtyDoc).toBe(true)
    expect(store.getState().dirtyLayout).toBe(true)
  })

  it('history ignores banner/saving/select and tracks move', async () => {
    const { store } = setup()
    await store.getState().load()
    store.getState().select({ kind: 'block', id: 'message-1' })
    expect(store.temporal.getState().pastStates).toHaveLength(0)
    store.getState().move('message-1', 9, 9)
    expect(store.temporal.getState().pastStates).toHaveLength(1)
    store.temporal.getState().undo()
    expect(store.getState().layout['message-1']).toEqual([0, 0])
    expect(store.getState().dirtyLayout).toBe(false)
  })

  it('history limit is 100', async () => {
    const { store } = setup()
    await store.getState().load()
    for (let i = 0; i < 120; i++) store.getState().move('message-1', i + 1, 0)
    expect(store.temporal.getState().pastStates).toHaveLength(100)
  })

  it('load clears history so undo cannot cross it', async () => {
    const { store, fetchMock } = setup()
    await store.getState().load()
    store.getState().move('message-1', 5, 5)
    fetchMock.mockResolvedValueOnce(jsonRes(200, payload({ sha: 'sha-7' })))
    await store.getState().load()
    expect(store.temporal.getState().pastStates).toHaveLength(0)
    expect(store.temporal.getState().futureStates).toHaveLength(0)
    expect(store.getState().dirtyLayout).toBe(false)
  })

  it('saved banner only after 200', async () => {
    const { store, fetchMock } = setup()
    await store.getState().load()
    store.getState().apply((d, l) => addBlock(d, 'message', [0, 0], l))
    let resolve!: (r: Response) => void
    fetchMock.mockReturnValueOnce(new Promise<Response>(r => { resolve = r }))
    const p = store.getState().save()
    expect(store.getState().saving).toBe(true)
    expect(store.getState().banner).toBeNull()
    resolve(jsonRes(200, { sha: 'sha-2', snapshot: 7, validate: okValidate }))
    await p
    expect(store.getState().banner).toEqual({ kind: 'ok', text: 'сохранено: черновик №7' })
    expect(store.getState().saving).toBe(false)
  })

  it('second save while saving does not send a second request', async () => {
    const { store, fetchMock } = setup()
    await store.getState().load()
    store.getState().move('message-1', 3, 3)
    let resolve!: (r: Response) => void
    fetchMock.mockReturnValueOnce(new Promise<Response>(r => { resolve = r }))
    const p1 = store.getState().save()
    const p2 = store.getState().save()
    resolve(jsonRes(200, { saved: 1 }))
    await Promise.all([p1, p2])
    expect(calls(fetchMock)).toHaveLength(1)
  })

  it('an edit made while saving stays dirty after the response', async () => {
    const { store, fetchMock } = setup()
    await store.getState().load()
    store.getState().move('message-1', 3, 3)
    let resolve!: (r: Response) => void
    fetchMock.mockReturnValueOnce(new Promise<Response>(r => { resolve = r }))
    const p = store.getState().save()
    store.getState().move('message-1', 4, 4)
    resolve(jsonRes(200, { saved: 1 }))
    await p
    expect(store.getState().dirtyLayout).toBe(true)
  })

  it('save with nothing dirty sends nothing', async () => {
    const { store, fetchMock } = setup()
    await store.getState().load()
    const ok = await store.getState().save()
    expect(ok).toBe(false)
    expect(calls(fetchMock)).toHaveLength(0)
  })

  it('passes keepalive through to the request', async () => {
    const { store, fetchMock } = setup()
    await store.getState().load()
    store.getState().move('message-1', 3, 3)
    fetchMock.mockResolvedValueOnce(jsonRes(200, { saved: 1 }))
    await store.getState().save({ keepalive: true })
    expect(calls(fetchMock)[0][1].keepalive).toBe(true)
  })

  it('apply, move and save are refused while agentLock', async () => {
    const { store, fetchMock } = setup()
    await store.getState().load()
    store.getState().move('message-1', 5, 5)
    expect(store.getState().dirtyLayout).toBe(true)
    store.getState().setAgentLock(true)
    expect(store.getState().agentLock).toBe(true)
    const before = store.getState().doc
    expect(store.getState().apply((d, l) => addBlock(d, 'message', [1, 1], l))).toBe(false)
    expect(store.getState().doc).toBe(before)
    store.getState().move('message-1', 9, 9)
    expect(store.getState().layout['message-1']).toEqual([5, 5])
    expect(await store.getState().save()).toBe(false)
    expect(calls(fetchMock)).toHaveLength(0) // без запроса
    store.getState().setAgentLock(false)
    expect(store.getState().apply((d, l) => addBlock(d, 'message', [1, 1], l))).toBe(true)
  })

  it('highlight is cleared by the first edit or selection, not by load', async () => {
    const { store, fetchMock } = setup()
    await store.getState().load()
    store.getState().setHighlight(['message-1'])
    fetchMock.mockResolvedValueOnce(jsonRes(200, payload()))
    await store.getState().load()
    expect(store.getState().highlight).toEqual(['message-1'])
    store.getState().select(null)
    expect(store.getState().highlight).toEqual(['message-1'])
    store.getState().select({ kind: 'block', id: 'message-1' })
    expect(store.getState().highlight).toEqual([])
    store.getState().setHighlight(['message-1'])
    store.getState().move('message-1', 7, 7)
    expect(store.getState().highlight).toEqual([])
    store.getState().setHighlight(['message-1'])
    store.getState().apply((d, l) => ({ doc: updateBlock(d, 'message-1', { note: 'x' }), layout: l }))
    expect(store.getState().highlight).toEqual([])
  })

  it('load takes noDraft and version from the graph payload', async () => {
    const { store } = setup(payload({ no_draft: true, version: 3, readonly: true, approval: 'approved' }))
    await store.getState().load()
    expect(store.getState().noDraft).toBe(true)
    expect(store.getState().version).toBe(3)
  })

  it('noDraft is false when the payload has no such key or the draft exists', async () => {
    const { store } = setup()
    await store.getState().load()
    expect(store.getState().noDraft).toBe(false)
    expect(store.getState().version).toBe(1)
  })

  it('load returns true on success and false when the graph could not be read (banner kept)', async () => {
    const { store, fetchMock } = setup()
    expect(await store.getState().load()).toBe(true)
    fetchMock.mockResolvedValueOnce(jsonRes(500, { error: 'сбой графа' }))
    expect(await store.getState().load()).toBe(false)
    expect(store.getState().banner).toEqual({ kind: 'error', text: 'сбой графа' })
    expect(store.getState().sha).toBe('sha-1')
  })

  it('ApiFailure is exported for the UI', () => {
    expect(new ApiFailure(0, 'x').status).toBe(0)
  })
})

describe('fit request', () => {
  it('requestFit bumps the counter; load, apply and save leave it alone; it is not an undo step', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        slug: 's', version: 1, sha: 'a', snapshot: 1, approval: 'none', readonly: false, reason: '',
        tunnel: { id: 't', blocks: {}, relations: [] }, layout: {},
        validate: { ok: true, errors: [], warnings: [] }, vocabulary: {},
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    ))
    const store = createTunnelStore({ graph: '/g', draft: '/d', layout: '/l' })
    await store.getState().load()
    expect(store.getState().fitRequest).toBe(0)
    store.getState().apply((d, l) => ({ doc: { ...d, name: 'x' }, layout: l }))
    expect(store.getState().fitRequest).toBe(0)
    const steps = store.temporal.getState().pastStates.length
    store.getState().requestFit()
    store.getState().requestFit()
    expect(store.getState().fitRequest).toBe(2)
    expect(store.temporal.getState().pastStates.length).toBe(steps)
    vi.unstubAllGlobals()
  })
})
