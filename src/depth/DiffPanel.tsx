import type { Comparison } from './networkDiff'
import { verdict, statusText } from './networkDiff'
import type { NetLink } from './network'
import './diff.css'

const filters = ['Все', 'Проверить', 'Пробелы реестра', 'Подтверждено', 'Без проверки']
export function includesDiff(r: Comparison, i: number) {
  return (
    i === 0 ||
    (i === 1
      ? r.state === 'drift' || r.observed === 'fail'
      : i === 2
        ? r.state === 'gap'
        : i === 3
          ? r.state === 'verified'
          : r.state === 'unverified')
  )
}
interface Props {
  rows: Comparison[]
  id: string
  edge?: NetLink
  links: NetLink[]
  label: (key: string) => string
  select: (key?: string, link?: NetLink) => void
  filter: number
  change: (index: number) => void
  live: boolean
}
export function DiffPanel({ rows, id, edge, links, label, select, filter, change, live }: Props) {
  const row = rows.find((r) => r.node.id === id)
  const short = (key?: string) =>
    key ? label(key).replace('compute-1', 'Compute').replace('region-a', 'Region A') : '—'
  const listed = rows.filter((r) =>
    id
      ? r.hosts.includes(id) ||
        r.target === id ||
        r.readings.some((s) => s.host === id) ||
        links.some((l) => l.kind === 'external' && l.from === r.node.id && l.to === id)
      : includesDiff(r, filter),
  )
  const related = links.filter(
    (l) =>
      l.kind !== 'placement' &&
      (!id || l.from === id || l.to === id || (l.kind === 'local' && row?.key === 'caption')),
  )
  const route = (l: NetLink) => (
    <button key={l.kind + l.from + l.to} onClick={() => select('', l)}>
      {l.label} ↗
    </button>
  )
  if (edge)
    return (
      <div className="diff-panel">
        <h3>{edge.label}</h3>
        <h4>
          {edge.evidence === 'design'
            ? 'Архитектура'
            : edge.evidence === 'registry'
              ? 'Реестр'
              : 'Конфигурация'}
        </h4>
        <p>{edge.detail}</p>
        <small>{edge.source}</small>
        {edge.conflict && <p className="net-note">{edge.conflict}</p>}
        <h4>Наблюдение</h4>
        <p>
          {edge.kind === 'local'
            ? 'Проверка Caption на Compute не подтверждает работу резервного экземпляра на edge.'
            : edge.kind === 'placement'
              ? 'Результат проверки доступен в карточке нагрузки.'
              : 'Сквозной проверки пути нет. Доступность конечных сервисов видна отдельно.'}
        </p>
        {[...new Set([edge.from, edge.to])].map((key) => (
          <button key={key} onClick={() => select(key)}>
            {label(key)} ↗
          </button>
        ))}
      </div>
    )
  if (row)
    return (
      <div className="diff-panel">
        <h3>{row.node.label}</h3>
        <strong className={'diff-' + row.state}>{verdict[row.state]}</strong>
        <h4>Цель · Intended</h4>
        {row.target ? (
          <button onClick={() => select(row.target)}>{label(row.target)} ↗</button>
        ) : (
          <p>Нет подтверждённого целевого хоста.</p>
        )}
        <small>Demo · host_target</small>
        <h4>Размещение по реестру</h4>
        {row.hosts.map((key) => (
          <button key={key} onClick={() => select(key)}>
            {label(key)} ↗
          </button>
        ))}
        {!row.hosts.length && <p>Нет подтверждённого размещения.</p>}
        {row.hosts.length > 1 && <p>Несколько хостов. Однозначного сравнения нет.</p>}
        <small>Demo · host_now</small>
        <h4>Проверка · Observed</h4>
        <p>
          {statusText[row.observed]}
          {row.current ? ' · ' + label(row.current) : ''}
        </p>
        {row.readings.map((r) => (
          <small key={r.host}>
            Demo monitor · {r.key} · {label(r.host)} · {new Date(r.seen * 1000).toLocaleString('ru-RU')} ·{' '}
            {!r.fresh ? 'устарело' : r.up ? 'успех' : 'ошибка'}
          </small>
        ))}
        {!row.key && <p>Для этой нагрузки нет привязанной проверки.</p>}
        {row.key === 'caption' && (
          <p className="net-note">Compute и резервный Caption на edge учитываются отдельно.</p>
        )}
        {!!related.length && (
          <>
            <h4>Связанные маршруты</h4>
            {related.map(route)}
          </>
        )}
      </div>
    )
  return (
    <div className="diff-panel">
      <h3>{id ? label(id) : 'Network Diff'}</h3>
      {!id && (
        <>
          <p>
            Цель совпадает с реестром у {rows.filter((r) => r.placement === 'same').length} из{' '}
            {rows.length} нагрузок.{' '}
            {live ? 'Учитываются только свежие отчёты.' : 'Включи Live для проверки сервисов.'}
          </p>
          <div className="diff-filters">
            {filters.map((title, i) => (
              <button key={i} aria-pressed={filter === i} onClick={() => change(i)}>
                {title} · {rows.filter((r) => includesDiff(r, i)).length}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="diff-cols">
        <span>Цель</span>
        <span>Реестр</span>
        <span>Проверка</span>
      </div>
      {listed.map((r) => (
        <button className={'diff-row diff-' + r.state} key={r.node.id} onClick={() => select(r.node.id)}>
          <span>{r.node.label}</span>
          <div className="diff-cols">
            <span>{short(r.target)}</span>
            <span>{r.hosts.length > 1 ? 'Несколько' : short(r.current)}</span>
            <span>{statusText[r.observed]}</span>
          </div>
        </button>
      ))}
      {!listed.length && <p>{id ? 'Нет связанных нагрузок.' : 'В этой группе нет нагрузок.'}</p>}
      {(!id || related.length > 0) && (
        <>
          <h4>Маршруты и источники</h4>
          {related.map(route)}
          <p>
            Пунктир показывает размещение. Рамка вокруг нагрузки — итог сравнения. Целевой хост без
            размещения не создаёт линию.
          </p>
        </>
      )}
    </div>
  )
}
