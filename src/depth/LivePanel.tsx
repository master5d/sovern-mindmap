import type { Item } from '../lab/geometry'
import type { LiveData, Session } from './live'

function sum(rows: Session[]) {
  return rows.reduce((total, row) => total + row.count, 0)
}
export function liveTotal(data: LiveData | null) {
  return !data ? '…' : data.sessions ? sum(data.sessions) : '—'
}
function age(at: number, seen: number) {
  const sec = Math.max(0, at - seen)
  if (sec < 60) return sec + ' с'
  if (sec < 3600) return Math.floor(sec / 60) + ' мин'
  if (sec < 86400) return Math.floor(sec / 3600) + ' ч'
  return Math.floor(sec / 86400) + ' д'
}
interface Props {
  data: LiveData | null
  items: Item[]
  selected?: Item
  visit: (n: Item) => void
}
export function LivePanel({ data, items, selected, visit }: Props) {
  if (
    selected &&
    (selected.layer === 1 ||
      (selected.layer === 2 && !['core', 'product', 'spike', 'showcase'].includes(selected.group)))
  )
    return null
  if (!data) return <p>Читаю bus и Demo monitor…</p>
  const machine = selected?.layer === 0
  const { sessions, nodes, at } = data
  const report = nodes?.find((n) => n.machine === selected?.id)
  const rows = sessions?.filter((s) => !selected || (machine ? s.machine : s.project) === selected.id)
  const name = (id: string | null) => items.find((n) => n.id === id)?.label ?? 'Машина неизвестна'
  const projects = [...new Set(sessions?.map((s) => s.project))]
  const fresh = nodes?.filter((n) => n.fresh) ?? []
  return (
    <div className="live-panel">
      <small>Live · {at ? new Date(at * 1000).toLocaleTimeString('ru-RU') : 'нет данных'}</small>
      {!selected && (
        <>
          <h4>Сессии · {liveTotal(data)}</h4>
          {projects.map((id) => (
            <button key={id} onClick={() => visit(items.find((n) => n.id === id)!)}>
              {name(id)}
              <b>{sum(sessions!.filter((s) => s.project === id))}</b>
            </button>
          ))}
          <p>
            Bus показывает присутствие клиентов в проектах. Загрузка процессора и выполнение задач не
            измеряются.
          </p>
          <h4>Свежие отчёты · {nodes ? fresh.length : '—'}</h4>
          {fresh.map((n) => (
            <button key={n.machine} onClick={() => visit(items.find((item) => item.id === n.machine)!)}>
              {name(n.machine)}
              <small>{age(at, n.seen)}</small>
            </button>
          ))}
          <p>Demo monitor · зелёная точка означает свежий отчёт. Серый контур — нет свежих данных.</p>
        </>
      )}
      {machine && (
        <p>
          Demo monitor · {report?.fresh ? 'свежий отчёт' : 'нет свежих данных'}
          {report ? ' · ' + age(at, report.seen) : ''}
        </p>
      )}
      {!nodes && !selected && <p>Demo monitor недоступен</p>}
      {!rows ? (
        <p>Bus недоступен</p>
      ) : (
        selected && (
          <>
            <h4>Сессии bus · {sum(rows)}</h4>
            {rows.map((s, i) => (
              <div className="live-line" key={i}>
                <span>
                  {name(machine ? s.project : s.machine)} · {s.client} × {s.count}
                </span>
                <small>{age(at, s.seen)}</small>
              </div>
            ))}
          </>
        )
      )}
    </div>
  )
}
