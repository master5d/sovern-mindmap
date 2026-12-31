
import type { GraphPayload, Layout, RunView, SnapshotRow, TunnelDoc } from './types'

/** Адреса холста: их достаточно store туннеля. */
export type TunnelUrls = { graph: string; draft: string; layout: string }
/** Все адреса страницы: холст + агент и история снимков (data-agent, data-snapshots, data-restore, data-new-draft). */
export type Urls = TunnelUrls & { agent: string; snapshots: string; restore: string; newDraft: string }

export type Validate = GraphPayload['validate']

export interface DraftBody {
  base_sha: string
  tunnel: TunnelDoc
  layout: Layout
  new_version: boolean
}

export interface DraftSaved {
  sha: string
  snapshot: number
  validate: Validate
}

export interface WriteOptions {
  /** Запись при уходе со страницы: запрос переживает выгрузку документа. */
  keepalive?: boolean
}

export const REQUEST_TIMEOUT_MS = 15_000

export class ApiFailure extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiFailure'
    this.status = status
  }
}

async function request<T>(url: string, init: RequestInit): Promise<T> {
  const ctrl = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; ctrl.abort() }, REQUEST_TIMEOUT_MS)
  try {
    let res: Response
    try {
      res = await fetch(url, { ...init, credentials: 'same-origin', signal: ctrl.signal })
    } catch (e) {
      if (timedOut) throw new ApiFailure(0, 'сервер не ответил за 15 секунд (таймаут)')
      throw new ApiFailure(0, `нет связи с сервером: ${e instanceof Error ? e.message : String(e)}`)
    }
    let text: string
    try {
      text = await res.text()
    } catch {
      throw new ApiFailure(timedOut ? 0 : res.status, timedOut
        ? 'сервер не ответил за 15 секунд (таймаут)' : 'ответ сервера оборван')
    }
    let data: unknown
    try {
      data = text === '' ? undefined : JSON.parse(text)
    } catch {
      data = undefined
    }
    if (!res.ok) {
      const msg = data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `ошибка сервера: HTTP ${res.status}`
      throw new ApiFailure(res.status, msg)
    }
    if (data === undefined) throw new ApiFailure(res.status, 'ответ сервера не разобран')
    if (data === null || typeof data !== 'object') throw new ApiFailure(res.status, 'ответ сервера без данных')
    return data as T
  } finally {
    clearTimeout(timer)
  }
}

const postJson = (body: unknown, opts?: WriteOptions): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
  ...(opts?.keepalive ? { keepalive: true } : {}),
})

export function loadGraph(urls: TunnelUrls, version?: number): Promise<GraphPayload> {
  const url = version == null
    ? urls.graph
    : `${urls.graph}${urls.graph.includes('?') ? '&' : '?'}version=${encodeURIComponent(String(version))}`
  return request<GraphPayload>(url, { method: 'GET', headers: { Accept: 'application/json' } })
}

export function saveDraft(urls: TunnelUrls, body: DraftBody, opts?: WriteOptions): Promise<DraftSaved> {
  return request<DraftSaved>(urls.draft, postJson(body, opts))
}

export function saveLayout(urls: TunnelUrls, layout: Layout, opts?: WriteOptions): Promise<{ saved: number }> {
  return request<{ saved: number }>(urls.layout, postJson({ layout }, opts))
}

// --- агент (gui/app.py: /api/tunnels/<slug>/agent…) ------------------------------------------------------

export interface StartBody {
  request: string
  base_sha: string
  new_version: boolean
}

const getJson: RequestInit = { method: 'GET', headers: { Accept: 'application/json' } }
const runUrl = (urls: Urls, runId: string) => `${urls.agent}/${encodeURIComponent(runId)}`

/** 202 `{run_id, status}`; 422/404/409/503 — ApiFailure с текстом сервера. */
export function startAgent(urls: Urls, body: StartBody): Promise<{ run_id: string; status: RunView['status'] }> {
  return request(urls.agent, postJson(body))
}

/** Текущий прогон туннеля (после перезапуска консоли — `run: null`) и путь фундамента. */
export function currentRun(urls: Urls): Promise<{ run: RunView | null; foundation?: string | null }> {
  return request(urls.agent, getJson)
}

/** Ход прогона: события с `seq > after`. */
export function pollRun(urls: Urls, runId: string, after: number): Promise<RunView> {
  return request<RunView>(`${runUrl(urls, runId)}?after=${encodeURIComponent(String(after))}`, getJson)
}

/** Остановка идёт через JSON-ветку сервера: без Content-Type и тела `{}` — 415/400. */
export function cancelRun(urls: Urls, runId: string): Promise<{ cancelled: boolean }> {
  return request(`${runUrl(urls, runId)}/cancel`, postJson({}))
}

// --- история снимков (план 4, задача 9) ----------------------------------------------------------------

export function listSnapshots(urls: Urls): Promise<{ snapshots: SnapshotRow[]; current: number | null }> {
  return request(urls.snapshots, getJson)
}

export function restoreSnapshot(
  urls: Urls, body: { n: number; base_sha: string; new_version: boolean },
): Promise<DraftSaved> {
  return request<DraftSaved>(urls.restore, postJson(body))
}

export function newDraft(urls: Urls, fromVersion: number): Promise<{ sha: string; snapshot: number }> {
  return request(urls.newDraft, postJson({ from_version: fromVersion }))
}
