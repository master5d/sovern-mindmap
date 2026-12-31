import { describe, it, expect, afterEach, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTunnelStore, CONFLICT_TEXT } from './store'
import { HistoryPanel, UrlsContext, formatStamp, HISTORY_LIMIT_ROWS } from './HistoryPanel'
import { BuildPanel } from './BuildPanel'
import type { GraphPayload, SnapshotRow, TunnelDoc } from './types'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const urls = {
  graph: '/g', draft: '/d', layout: '/l', agent: '/a', snapshots: '/s', restore: '/r', newDraft: '/n',
}

const doc0 = (): TunnelDoc => ({
  id: 't', entry: 'message-1', blocks: { 'message-1': { id: 'message-1', type: 'message' } }, relations: [],
})

const payload = (over: Partial<GraphPayload> = {}): GraphPayload => ({
  slug: 's', version: 1, sha: 'sha-1', snapshot: 6, approval: 'none', readonly: false, reason: '',
  tunnel: doc0(), layout: { 'message-1': [0, 0] },
  validate: { ok: true, errors: [], warnings: [] },
  vocabulary: {
    block_types: ['message'], conditions: [], button_kinds: [], stages: [], delay_kinds: [], actions: [], ask_types: [],
  },
  ...over,
})

const TS6 = '2026-11-16T14:03:22+00:00'
const rows = (): SnapshotRow[] => [
  { n: 6, ts: TS6, blocks: 3, relations: 2, by: 'agent' },
  { n: 5, ts: '2026-11-16T13:00:00+00:00', blocks: 2, relations: 1 },
  { n: 4, ts: '2026-11-16T12:00:00+00:00', error: 'JSONDecodeError: битый файл' },
  { n: 3, ts: '2026-11-16T11:00:00+00:00', blocks: 1, relations: 0 },
]

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

type Call = { url: string; init?: RequestInit }
const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length) cleanups.pop()!()
  vi.unstubAllGlobals()
})

async function setup(o: {
  snapshots?: SnapshotRow[]; current?: number | null; graph?: GraphPayload
  restore?: () => Response; withBuild?: boolean; noUrls?: boolean
  /** Ответ на n-й (с 1) запрос графа; по умолчанию — payload. */
  graphAt?: (n: number) => Response; draft?: () => Response
} = {}) {
  const calls: Call[] = []
  let graphCalls = 0
  let snaps = { snapshots: o.snapshots ?? rows(), current: o.current === undefined ? 6 : o.current }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    if (url === '/g') {
      graphCalls += 1
      return o.graphAt ? o.graphAt(graphCalls) : json(200, o.graph ?? payload())
    }
    if (url === '/d' && o.draft) return o.draft()
    if (url === '/s') return json(200, snaps)
    if (url === '/r') {
      return o.restore ? o.restore() : json(200, { sha: 'sha-2', snapshot: 7, validate: { ok: true, errors: [], warnings: [] } })
    }
    return json(404, { error: 'нет маршрута' })
  }))
  const tunnel = createTunnelStore(urls)
  await act(async () => { await tunnel.getState().load() })
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  const panel = o.withBuild ? <BuildPanel store={tunnel} /> : <HistoryPanel store={tunnel} />
  await act(async () => {
    root.render(o.noUrls ? panel : <UrlsContext.Provider value={urls}>{panel}</UrlsContext.Provider>)
  })
  cleanups.push(() => { act(() => root.unmount()); el.remove() })
  return { tunnel, el, calls, setSnaps: (s: typeof snaps) => { snaps = s } }
}

const items = (el: HTMLElement) => Array.from(el.querySelectorAll('li.tp-history__row')) as HTMLElement[]
const restoreBtn = (li: HTMLElement) =>
  Array.from(li.querySelectorAll('button')).find(b => /Вернуть/.test(b.textContent ?? '')) as HTMLButtonElement | undefined
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })

describe('HistoryPanel', () => {
  it('lists snapshots newest first and marks agent rows', async () => {
    const { el, calls } = await setup()
    expect(calls.some(c => c.url === '/s')).toBe(true)
    const li = items(el)
    expect(li.map(x => x.getAttribute('data-n'))).toEqual(['6', '5', '4', '3'])
    expect(li[0].textContent).toContain('№6')
    expect(li[0].textContent).toContain(formatStamp(TS6))
    expect(li[0].textContent).toContain('блоков 3, связей 2')
    expect(li[0].textContent).toContain('агент')
    expect(li[1].textContent).not.toContain('агент')
  })

  it('an unreadable snapshot shows its error and has no restore button', async () => {
    const { el } = await setup()
    const bad = items(el).find(x => x.getAttribute('data-n') === '4')!
    expect(bad.textContent).toContain('JSONDecodeError: битый файл')
    expect(restoreBtn(bad)).toBeUndefined()
  })

  it('current snapshot has no restore button', async () => {
    const { el } = await setup()
    const li = items(el)
    expect(restoreBtn(li[0])).toBeUndefined()
    expect(restoreBtn(li[1])).toBeTruthy()
    expect(restoreBtn(li[3])).toBeTruthy()
  })

  it('restore sends n, base_sha, new_version and reloads', async () => {
    const { el, calls, tunnel } = await setup()
    const graphBefore = calls.filter(c => c.url === '/g').length
    await act(async () => { restoreBtn(items(el)[1])!.click() })
    await flush()
    const post = calls.filter(c => c.url === '/r')
    expect(post).toHaveLength(1)
    expect(post[0].init?.method).toBe('POST')
    expect(JSON.parse(post[0].init!.body as string)).toEqual({ n: 5, base_sha: 'sha-1', new_version: false })
    expect(calls.filter(c => c.url === '/g').length).toBe(graphBefore + 1)
    expect(tunnel.getState().banner).toEqual({ kind: 'ok', text: 'черновик №7 = содержимое №5' })
    expect(tunnel.getState().fitRequest).toBe(1) // после «Вернуть» холст вписывается в граф
  })

  it('restore of an approved version sends new_version true after Новая версия', async () => {
    const { el, calls, tunnel } = await setup({ graph: payload({ readonly: true, approval: 'approved', reason: 'утверждено' }) })
    expect(restoreBtn(items(el)[1])!.disabled).toBe(true)
    act(() => { tunnel.getState().startNewVersion() })
    expect(restoreBtn(items(el)[1])!.disabled).toBe(false)
    await act(async () => { restoreBtn(items(el)[1])!.click() })
    await flush()
    expect(JSON.parse(calls.filter(c => c.url === '/r')[0].init!.body as string))
      .toEqual({ n: 5, base_sha: 'sha-1', new_version: true })
  })

  it('restore disabled while agent runs', async () => {
    const { el, tunnel, calls } = await setup()
    act(() => { tunnel.getState().setAgentLock(true) })
    const btn = restoreBtn(items(el)[1])!
    expect(btn.disabled).toBe(true)
    await act(async () => { btn.click() })
    expect(calls.some(c => c.url === '/r')).toBe(false)
  })

  it('restore 409 shows the conflict banner and sends no second request', async () => {
    const { el, tunnel, calls } = await setup({ restore: () => json(409, { error: 'sha устарел' }) })
    await act(async () => { restoreBtn(items(el)[1])!.click() })
    await flush()
    expect(tunnel.getState().banner?.kind).toBe('conflict')
    expect(tunnel.getState().banner?.text).toMatch(/перезагрузите/)
    expect(calls.filter(c => c.url === '/r')).toHaveLength(1)
  })

  it('other restore errors show the server text', async () => {
    const { el, tunnel } = await setup({ restore: () => json(404, { error: 'снимка нет' }) })
    await act(async () => { restoreBtn(items(el)[1])!.click() })
    await flush()
    expect(tunnel.getState().banner).toEqual({ kind: 'error', text: 'снимка нет' })
  })

  it('unsaved edits are saved before restore; a failed save stops it', async () => {
    const { el, tunnel, calls } = await setup()
    act(() => { tunnel.setState({ dirtyLayout: true, layout: { 'message-1': [5, 5] } }) })
    await act(async () => { restoreBtn(items(el)[1])!.click() })
    await flush()
    // /l отвечает 404 — сохранение не удалось, откат не уходит
    expect(calls.some(c => c.url === '/l')).toBe(true)
    expect(calls.some(c => c.url === '/r')).toBe(false)
    // баннер — настоящая причина от save(), а не текст про агента
    expect(tunnel.getState().banner).toEqual({ kind: 'error', text: 'нет маршрута' })
    expect(tunnel.getState().banner?.text).not.toMatch(/агент/)
  })

  it('a 409 on save-before-restore keeps the conflict banner and sends no restore', async () => {
    const { el, tunnel, calls } = await setup({ draft: () => json(409, { error: 'sha устарел' }) })
    act(() => { tunnel.getState().apply((d, l) => ({ doc: { ...d, name: 'X' }, layout: l })) })
    await act(async () => { restoreBtn(items(el)[1])!.click() })
    await flush()
    expect(calls.some(c => c.url === '/r')).toBe(false)
    expect(tunnel.getState().banner).toEqual({ kind: 'conflict', text: CONFLICT_TEXT })
  })

  it('restore with a failed reload keeps the reload error, not the ok banner', async () => {
    const { el, tunnel } = await setup({ graphAt: n => (n === 1 ? json(200, payload()) : json(500, { error: 'граф не загрузился' })) })
    await act(async () => { restoreBtn(items(el)[1])!.click() })
    await flush()
    expect(tunnel.getState().banner).toEqual({ kind: 'error', text: 'граф не загрузился' })
    expect(tunnel.getState().sha).toBe('sha-1')
  })

  it('shows 20 rows and «показать все» for the rest', async () => {
    const many: SnapshotRow[] = Array.from({ length: 25 }, (_, i) => ({
      n: 25 - i, ts: TS6, blocks: 1, relations: 0,
    }))
    const { el } = await setup({ snapshots: many, current: 25 })
    expect(HISTORY_LIMIT_ROWS).toBe(20)
    expect(items(el)).toHaveLength(20)
    const more = Array.from(el.querySelectorAll('button')).find(b => /показать все/i.test(b.textContent ?? ''))!
    expect(more).toBeTruthy()
    act(() => { more.click() })
    expect(items(el)).toHaveLength(25)
    expect(Array.from(el.querySelectorAll('button')).some(b => /показать все/i.test(b.textContent ?? ''))).toBe(false)
  })

  it('reloads the list when the snapshot in the store changes', async () => {
    const { tunnel, calls, el, setSnaps } = await setup()
    const before = calls.filter(c => c.url === '/s').length
    setSnaps({ snapshots: [{ n: 7, ts: TS6, blocks: 1, relations: 0 }, ...rows()], current: 7 })
    await act(async () => { tunnel.setState({ snapshot: 7 }) })
    await flush()
    expect(calls.filter(c => c.url === '/s').length).toBe(before + 1)
    expect(items(el)[0].getAttribute('data-n')).toBe('7')
  })

  it('a failed list shows its error, not an empty history', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(500, { error: 'сбой истории' })))
    const tunnel = createTunnelStore(urls)
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    await act(async () => {
      root.render(<UrlsContext.Provider value={urls}><HistoryPanel store={tunnel} /></UrlsContext.Provider>)
    })
    cleanups.push(() => { act(() => root.unmount()); el.remove() })
    expect(el.textContent).toContain('сбой истории')
    expect(items(el)).toHaveLength(0)
  })

  it('without urls the panel says history is unavailable and sends nothing', async () => {
    const { el, calls } = await setup({ noUrls: true })
    expect(el.textContent).toMatch(/История недоступна/)
    expect(calls.some(c => c.url === '/s')).toBe(false)
  })

  it('BuildPanel shows the history section under findings in both modes', async () => {
    const { el } = await setup({ withBuild: true })
    const titles = () => Array.from(el.querySelectorAll('h3.tp-section')).map(h => h.textContent)
    expect(titles()).toEqual(['Находки', 'История'])
    const hand = el.querySelector('input[aria-label="Руками"]') as HTMLInputElement
    await act(async () => { hand.click() })
    expect(titles()).toEqual(['Находки', 'История'])
    expect(items(el).length).toBe(4)
  })

  it('stylesheet defines the history classes with --te-* colors only', () => {
    const css = readFileSync(join(__dirname, 'tunnel.css'), 'utf8')
    expect(css).toMatch(/\.tp-history__row/)
    const block = css.split('\n').filter(l => /tp-history/.test(l)).join('\n')
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
  })
})
