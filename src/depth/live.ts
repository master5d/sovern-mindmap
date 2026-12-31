import { useEffect, useState } from 'react'
import type { Item } from '../lab/geometry'

export interface Session {
  project: string
  machine: string | null
  client: string
  count: number
  seen: number
}
export interface Report {
  machine: string
  seen: number
  fresh: boolean
  cpu?: number
  ram?: number
  disk?: number
  checks?: ServiceCheck[]
}
export interface ServiceCheck {
  key: 'gateway' | 'monitor' | 'renderer' | 'caption'
  up: boolean
  ms?: number
}
export interface Transport {
  sampledAt?: number
  direct: number
  relay: number
  unknown: number
  rx?: number
  tx?: number
}
export interface LiveData {
  at: number
  sessions: Session[] | null
  nodes: Report[] | null
  transport?: Transport
}
function cleanReport(n: Report) {
  const out: Report = { machine: n.machine, seen: n.seen, fresh: n.fresh }
  for (const key of ['cpu', 'ram', 'disk'] as const) {
    const v = n[key]
    if (typeof v === 'number' && v >= 0 && v <= 100) out[key] = v
  }
  if (Array.isArray(n.checks)) {
    const allowed =
      n.machine === 'machine:edge-1'
        ? ['gateway', 'monitor']
        : n.machine === 'machine:compute-1'
          ? ['renderer', 'caption']
          : []
    out.checks = n.checks
      .filter(
        (c) =>
          c &&
          allowed.includes(c.key) &&
          typeof c.up === 'boolean' &&
          n.checks!.filter((x) => x?.key === c.key).length === 1,
      )
      .map(({ key, up, ms }) =>
        typeof ms === 'number' && ms >= 0 && ms <= 60000 ? { key, up, ms } : { key, up },
      )
  }
  return out
}
const unavailable: LiveData = { at: 0, sessions: null, nodes: null }
export function parseLive(value: unknown, items: Item[], now = Math.floor(Date.now() / 1000)): LiveData {
  const raw = value as LiveData
  if (!Number.isSafeInteger(raw?.at) || now - raw.at > 30 || raw.at > now + 5) return { ...unavailable }
  const machines = new Set(items.filter((n) => n.layer === 0).map((n) => n.id))
  const projects = new Set(
    items
      .filter((n) => n.layer === 2 && ['core', 'product', 'spike', 'showcase'].includes(n.group))
      .map((n) => n.id),
  )
  const validTime = (t: number) => Number.isSafeInteger(t) && t > 0 && t <= raw.at + 5
  const sessions =
    Array.isArray(raw.sessions) &&
    raw.sessions.every(
      (s) =>
        s &&
        projects.has(s.project) &&
        (s.machine === null || machines.has(s.machine)) &&
        validTime(s.seen) &&
        Number.isSafeInteger(s.count) &&
        s.count > 0 &&
        typeof s.client === 'string' &&
        /^[a-z0-9_-]{1,32}$/i.test(s.client),
    )
      ? raw.sessions
      : null
  const nodes =
    Array.isArray(raw.nodes) &&
    raw.nodes.every(
      (n) => n && machines.has(n.machine) && validTime(n.seen) && typeof n.fresh === 'boolean',
    )
      ? raw.nodes.map(cleanReport)
      : null
  const sample: LiveData = { at: raw.at, sessions, nodes }
  const t = raw.transport
  const valid = (v: number | undefined): v is number =>
    typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
  if (t && machines.has('machine:desk') && valid(t.direct) && valid(t.relay) && valid(t.unknown)) {
    sample.transport = { direct: t.direct, relay: t.relay, unknown: t.unknown }
    if (valid(t.sampledAt) && Math.abs(t.sampledAt - raw.at * 1000) < 10000)
      sample.transport.sampledAt = t.sampledAt
    if (valid(t.rx) && valid(t.tx)) Object.assign(sample.transport, { rx: t.rx, tx: t.tx })
  }
  return expireReports(sample, now)
}

// Apply the collector's 90 s limit even if the bus sample arrives later.
function expireReports(sample: LiveData, now: number): LiveData {
  if (!sample.nodes?.some((n) => n.fresh && n.seen + 90 <= now)) return sample
  return {
    ...sample,
    nodes: sample.nodes.map((n) => (n.fresh && n.seen + 90 <= now ? { ...n, fresh: false } : n)),
  }
}
async function readLive(signal:AbortSignal): Promise<LiveData> {
  signal.throwIfAborted()
  const at=Math.floor(Date.now()/1000)
  return {
    at,
    sessions:[{project:'project:canvas',machine:'machine:desk',client:'demo',count:2,seen:at}],
    nodes:[
      {machine:'machine:edge-1',seen:at,fresh:true,cpu:20+at%13,ram:42,disk:25, checks:[{key:'gateway',up:true,ms:7},{key:'monitor',up:true,ms:21}]},
      {machine:'machine:compute-1',seen:at,fresh:true,cpu:39+at%17,ram:53,disk:48, checks:[{key:'renderer',up:true,ms:12},{key:'caption',up:false}]},
    ],
    transport:{direct:2,relay:1,unknown:0},
  }
}
export function useLive(enabled: boolean, items: Item[]) {
  const [data, setData] = useState<LiveData | null>(null)
  useEffect(() => {
    setData(null)
    if (!enabled) return
    let timer: number | undefined
    let active: AbortController | undefined
    const poll = async () => {
      if (document.hidden || active) return
      const controller = new AbortController()
      active = controller
      const timeout = window.setTimeout(() => controller.abort(), 10000)
      try {
        const sample = await readLive(controller.signal)
        if (active === controller) setData(parseLive(sample, items))
      } catch {
        if (active === controller) setData({ ...unavailable })
      } finally {
        window.clearTimeout(timeout)
        if (active === controller) active = undefined
      }
    }
    const stop = () => {
      window.clearInterval(timer)
      active?.abort()
      active = undefined
    }
    const visibility = () => {
      stop()
      setData(null)
      if (!document.hidden) {
        void poll()
        timer = window.setInterval(poll, 15000)
      }
    }
    visibility()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [enabled, items])
  useEffect(() => {
    if (!enabled || !data) return
    const expiry = Math.min(...(data.nodes ?? []).filter((n) => n.fresh).map((n) => n.seen + 90))
    if (!Number.isFinite(expiry)) return
    const timer = window.setTimeout(
      () =>
        setData((current) => (current === data ? expireReports(current, Date.now() / 1000) : current)),
      Math.max(0, Math.ceil(expiry * 1000 - Date.now())),
    )
    return () => window.clearTimeout(timer)
  }, [enabled, data])
  return enabled ? data : null
}
