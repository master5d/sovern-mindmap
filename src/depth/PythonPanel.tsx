import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { basename } from './tree'
import { page, sideNames, type Lens, type FileGraph, type Side } from './python'

interface Props {
  graph?: FileGraph
  lens: Lens
  update: (next: Lens) => void
  open: (path: string) => void
  retry: () => void
  error?: string
}
function kindLabel(kind: string) {
  if (kind === 'static') return 'обычный'
  if (kind === 'conditional') return 'условный'
  return kind
}
export function PythonPanel({ graph, lens, update, open, retry, error }: Props) {
  if (error)
    return (
      <div role="alert">
        <p>{error} Дерево доступно.</p>
        <button onClick={retry}>Повторить</button>
      </div>
    )
  if (!graph) return <p role="status">Собираю прямые и обратные связи Python…</p>
  const partial = graph.parsed < graph.total || graph.unresolved > 0 || graph.missing > 0
  function section(side: Side, data: FileGraph) {
    const { routes, total, start, index } = page(data, lens, side)
    if (!routes.length || (lens.filter !== 'both' && lens.filter !== side)) return null
    const end = start + routes.length
    return (
      <section className="py-group" key={side}>
        <h4>
          {sideNames[side]} · {total}
        </h4>
        {total > routes.length && (
          <div className="py-pages">
            <button
              disabled={!start}
              aria-label={'Предыдущие · ' + sideNames[side]}
              onClick={() => update({ ...lens, [side]: index - 1 })}
            >
              <ChevronLeft size={15} />
            </button>
            <small>
              {start + 1}–{end} из {total}
            </small>
            <button
              disabled={end >= total}
              aria-label={'Следующие · ' + sideNames[side]}
              onClick={() => update({ ...lens, [side]: index + 1 })}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}
        {routes.map((route) => {
          const other = side === 'out' ? route.to : route.from
          const evidence = route.evidence.map((e) => (
            <small key={e.line + e.kind}>
              {route.from}:{e.line} · {kindLabel(e.kind)}
            </small>
          ))
          return (
            <div key={other} className="py-route">
              <button onClick={() => open(other)} title={other}>
                {side === 'out' ? '→' : '←'} {basename(other)}
                {side === 'out' && <small>{other}</small>}
              </button>
              {evidence.length === 1 ? (
                evidence
              ) : (
                <details>
                  <summary>Строки импорта · {evidence.length}</summary>
                  {evidence}
                </details>
              )}
            </div>
          )
        })}
      </section>
    )
  }
  return (
    <div className="py-panel">
      <div className="py-filters" role="group" aria-label="Направление связей">
        {(['out', 'in'] as const).map((side) => (
          <button
            key={side}
            aria-pressed={lens.filter === side}
            onClick={() => update({ ...lens, filter: lens.filter === side ? 'both' : side })}
          >
            {sideNames[side]} <b>{graph[side].length}</b>
          </button>
        ))}
      </div>
      {lens.filter !== 'both' && (
        <button className="py-reset" onClick={() => update({ ...lens, filter: 'both' })}>
          Оба направления
        </button>
      )}
      {section('out', graph)}
      {section('in', graph)}
      {!graph.out.length && !graph.in.length ? (
        <p>{partial ? 'В разобранной части связей не найдено.' : 'Нет локальных связей Python.'}</p>
      ) : (
        lens.filter !== 'both' &&
        !graph[lens.filter].length && (
          <p>
            {partial
              ? 'В разобранной части нет связей в этом направлении.'
              : 'Нет связей в этом направлении.'}
          </p>
        )
      )}
      <div className="py-status">
        <small>
          {partial ? 'Неполный индекс' : 'Индекс Python'} · {graph.parsed}/{graph.total}
        </small>
        {graph.parsed < graph.total && <small>Не разобрано файлов · {graph.total - graph.parsed}</small>}
        {!!graph.unresolved && (
          <small>Неоднозначные или неразрешённые импорты во всём core · {graph.unresolved}</small>
        )}
        {!!graph.missing && <small>Состав дерева изменился. Открой core заново.</small>}
        <button onClick={retry}>
          <RefreshCw size={13} />
          Обновить индекс
        </button>
      </div>
    </div>
  )
}
