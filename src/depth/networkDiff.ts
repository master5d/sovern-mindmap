import type { Entity } from '../lab/geometry'
import type { LiveData } from './live'
import type { NetLink } from './network'
import { services } from './observations'

export function networkDiff(
  nodes: readonly Entity[],
  links: readonly NetLink[],
  live: boolean,
  data: LiveData | null,
) {
  const machines = new Set(nodes.filter((n) => n.layer === 0).map((n) => n.id))
  return nodes
    .filter((n) => n.layer === 1 && n.id.startsWith('workload:'))
    .map((node) => {
      const target = node.targetHost && machines.has(node.targetHost) ? node.targetHost : undefined
      const hosts = [
        ...new Set(
          links
            .filter((l) => l.kind === 'placement' && l.from === node.id && machines.has(l.to))
            .map((l) => l.to),
        ),
      ]
      const current = hosts.length === 1 ? hosts[0] : undefined
      const key = services[node.id]
      const readings =
        live && key
          ? (data?.nodes ?? []).flatMap((report) => {
              if (!machines.has(report.machine)) return []
              const check = report.checks?.find((c) => c.key === key)
              return check
                ? [{ ...check, host: report.machine, seen: report.seen, fresh: report.fresh }]
                : []
            })
          : []
      const reading = readings.find((r) => r.host === current)
      const observed = !live
        ? 'off'
        : !data
          ? 'pending'
          : !data.nodes
            ? 'unavailable'
            : !reading
              ? 'unknown'
              : !reading.fresh
                ? 'stale'
                : reading.up
                  ? 'pass'
                  : 'fail'
      const placement = !target || !current ? 'gap' : target === current ? 'same' : 'drift'
      const state =
        placement === 'drift'
          ? 'drift'
          : observed === 'fail'
            ? 'failure'
            : placement === 'gap'
              ? 'gap'
              : observed === 'pass'
                ? 'verified'
                : 'unverified'
      return { node, hosts, target, current, key, observed, placement, state, readings } as const
    })
}
export type Comparison = ReturnType<typeof networkDiff>[number]
export const verdict = {
  drift: 'Разные хосты',
  failure: 'Ошибка проверки',
  gap: 'Пробел в реестре',
  verified: 'Подтверждено',
  unverified: 'Без подтверждения',
}
export const statusText = {
  off: 'Live выключен',
  pending: 'Ожидание',
  unavailable: 'Нет Demo monitor',
  unknown: 'Нет проверки',
  stale: 'Устарело',
  pass: 'Пройдена',
  fail: 'Ошибка',
}
