import type { LiveData, ServiceCheck } from './live'
import type { NetLink } from './network'

export const services: Record<string, ServiceCheck['key']> = {
  'workload:Demo Gateway': 'gateway',
  'workload:Dashboard': 'monitor',
  'workload:Renderer': 'renderer',
  'workload:Captioning': 'caption',
}
export function observe(id: string, links: NetLink[], data: LiveData | null) {
  const machine = id.startsWith('machine:')
  const key = services[id]
  const hosts = links.filter((l) => l.kind === 'placement' && l.from === id)
  const host = machine ? id : hosts.length === 1 ? hosts[0].to : ''
  const report = data?.nodes?.find((r) => r.machine === host)
  const check = report?.checks?.find((c) => c.key === key)
  const state =
    !data || !data.nodes || !host || !report || (!machine && !check)
      ? 'unknown'
      : !report.fresh
        ? 'stale'
        : machine
          ? 'fresh'
          : check?.up
            ? 'pass'
            : 'fail'
  return { host, report, check, state, machine } as const
}
export function rates(previous: LiveData | undefined, current: LiveData | null) {
  const a = previous?.transport,
    b = current?.transport
  if (
    !previous ||
    !current ||
    a?.rx === undefined ||
    a.tx === undefined ||
    b?.rx === undefined ||
    b.tx === undefined
  )
    return
  const seconds =
    a.sampledAt !== undefined && b.sampledAt !== undefined
      ? (b.sampledAt - a.sampledAt) / 1000
      : current.at - previous.at
  if (seconds < 5 || seconds > 30 || b.rx < a.rx || b.tx < a.tx) return
  return { rx: (8 * (b.rx - a.rx)) / seconds, tx: (8 * (b.tx - a.tx)) / seconds }
}
