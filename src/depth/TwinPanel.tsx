import { useEffect, useMemo, useState } from 'react'
import type { Item } from '../lab/geometry'
import type { NetLink } from './network'
import { simulate } from './twin'
import './twin.css'

type Scenario = { disabled: Set<string>; cut: Set<NetLink> }
const baseline: Scenario = { disabled: new Set(), cut: new Set() }
function toggle<T>(values: Set<T>, key: T) {
  const next = new Set(values)
  if (!next.delete(key)) next.add(key)
  return next
}
export function useScenario(nodes: Item[], links: NetLink[]) {
  const [steps, save] = useState<Scenario[]>([])
  const [compare, show] = useState(false)
  const current = steps[steps.length - 1] ?? baseline
  const active = compare ? baseline : current
  const result = useMemo(
    () => simulate(nodes, links, active.disabled, active.cut),
    [nodes, links, active],
  )
  function change(key: string | NetLink) {
    const next =
      typeof key === 'string'
        ? { ...current, disabled: toggle(current.disabled, key) }
        : { ...current, cut: toggle(current.cut, key) }
    save([...steps, next])
    show(false)
  }
  const count = current.disabled.size + current.cut.size
  return {
    current,
    active,
    result,
    change,
    count,
    compare,
    show,
    undo: () => {
      save(steps.slice(0, -1))
      show(false)
    },
    canUndo: !!steps.length,
    reset: () => {
      save([])
      show(false)
    },
  }
}
type Props = {
  replay: (machine: string) => void
  scenario: ReturnType<typeof useScenario>
  nodes: Item[]
  links: NetLink[]
  selected?: Item
  edge?: NetLink
  select: (id?: string, edge?: NetLink) => void
  label: (id: string) => string
}
export function TwinPanel({ scenario, nodes, links, selected, edge, select, label, replay }: Props) {
  const { result, current, count, change, compare, show, undo, canUndo, reset } = scenario
  const { blocked, down, affected, uncertain, alternatives } = result
  const workloads = nodes.filter((n) => n.id.startsWith('workload:'))
  const lost = workloads.filter((n) => down.has(n.id))
  const machines = nodes.filter((n) => n.layer === 0)
  const offline = machines.filter((n) => current.disabled.has(n.id))
  const preferred = selected?.layer === 0 ? selected : offline.length === 1 ? offline[0] : undefined
  const [choice, choose] = useState('')
  useEffect(() => choose(''), [current, selected?.id])
  const machine = machines.find((n) => n.id === choice) ?? preferred
  const routes = links.filter((l) => l.kind !== 'placement')
  const candidates = [...new Set([...alternatives.values()].flat())]
  const target = selected?.id ?? (edge?.kind === 'placement' ? undefined : edge)
  const excluded =
    typeof target === 'string' ? current.disabled.has(target) : !!target && current.cut.has(target)
  const causes = (key: string) =>
    links.filter((l) => l.kind === 'placement' && l.from === key && down.has(l.to))
  const node = (id: string) => (
    <button key={id} onClick={() => select(id)}>
      {label(id)} ↗
    </button>
  )
  const route = (l: NetLink) => (
    <button key={links.indexOf(l)} onClick={() => select('', l)}>
      {l.label}
      <small>{blocked.has(l) ? 'Потерян' : candidates.includes(l) ? 'Кандидат' : 'Без потери'} ↗</small>
    </button>
  )
  const restore = (key: string | NetLink) => (
    <button
      key={typeof key === 'string' ? key : links.indexOf(key)}
      onClick={() => {
        change(key)
        select()
      }}
      title="Вернуть в модель"
    >
      {typeof key === 'string' ? label(key) : key.label}
      <small>Вернуть</small>
    </button>
  )
  return (
    <div className="twin-panel">
      <h3>Digital Twin</h3>
      <p>Симуляция по снимку. Сеть не меняется.</p>
      <div className="twin-replay">
        <select
          aria-label="Машина для истории"
          value={machine?.id ?? ''}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="" disabled>
            Выбери машину
          </option>
          {machines.map((n) => (
            <option key={n.id} value={n.id}>
              {current.disabled.has(n.id) ? '× ' : ''}
              {n.label}
            </option>
          ))}
        </select>
        <button disabled={!machine} onClick={() => machine && replay(machine.id)}>
          По времени
        </button>
      </div>
      {count > 1 && <small>На шкале моделируется только выбранная машина.</small>}
      <div className="twin-actions">
        <button aria-pressed={compare} disabled={!count} onClick={() => show(!compare)}>
          {compare ? 'К сценарию' : 'До отказа'}
        </button>
        <button
          disabled={!canUndo}
          onClick={() => {
            undo()
            select()
          }}
        >
          Отменить
        </button>
        <button
          disabled={!canUndo}
          onClick={() => {
            reset()
            select()
          }}
        >
          Сбросить
        </button>
      </div>
      <div className="twin-stats" aria-live="polite">
        <div>
          <span>
            {lost.length} / {workloads.length}
          </span>
          Нагрузки
        </div>
        <div>
          <span>
            {blocked.size} / {routes.length}
          </span>
          Маршруты
        </div>
      </div>
      <small>
        {compare ? 'Исходный снимок, без отказов' : 'Потери в сценарии · исключено ' + count}
      </small>
      {!!candidates.length && (
        <p className="twin-fallback">
          Возможный резерв · {candidates.map((l) => l.label).join(', ')}. Автопереключение не
          подтверждено.
        </p>
      )}
      {(selected || edge) && (
        <div className="twin-selected">
          <h4>{selected?.label ?? edge?.label}</h4>
          {selected && (
            <p>
              {down.has(selected.id)
                ? excluded
                  ? 'Исключён вручную.'
                  : 'Нет доступного размещения.'
                : affected.has(selected.id)
                  ? 'Часть зависимостей недоступна.'
                  : uncertain.has(selected.id)
                    ? 'Недостаточно данных о размещении.'
                    : !links.some((l) => l.from === selected.id || l.to === selected.id)
                      ? 'В графе нет подтверждённых зависимостей.'
                      : 'По сценарию потери узла нет.'}
            </p>
          )}
          {edge && (
            <>
              {blocked.has(edge) && (
                <p className="twin-cause">
                  Маршрут потерян. {current.cut.has(edge) && 'Исключён вручную. '}
                  {[...new Set([edge.from, edge.to])]
                    .filter((key) => down.has(key))
                    .map((key) => (
                      <span key={key}>
                        Недоступен {label(key)}
                        {causes(key)
                          .map((l) => ' · ' + label(l.to))
                          .join('')}
                        .{' '}
                      </span>
                    ))}
                </p>
              )}
              <p>{edge.detail}</p>
              <small>{edge.source}</small>
            </>
          )}
          {target &&
            !compare &&
            (excluded || !(edge ? blocked.has(edge) : selected && down.has(selected.id))) && (
              <button className="twin-change" data-restore={excluded} onClick={() => change(target)}>
                {excluded ? 'Вернуть в модель' : edge ? 'Исключить маршрут' : 'Исключить узел'}
              </button>
            )}
          {edge?.kind === 'placement' && (
            <>
              {node(edge.from)}
              {node(edge.to)}
            </>
          )}
          {selected &&
            causes(selected.id).map((l) => (
              <small key={l.to}>
                Причина · {label(l.to)} · {l.source}
              </small>
            ))}
        </div>
      )}
      {!compare && count > 0 && (
        <>
          <h4>Исключены вручную</h4>
          {[...current.disabled].map(restore)}
          {[...current.cut].map(restore)}
        </>
      )}
      {count === 0 && (
        <>
          <p>Выбери узел или маршрут на карте. Можно объединить несколько отказов.</p>
          <h4>Быстрые сценарии</h4>
          {nodes
            .filter((n) =>
              ['machine:edge-1', 'machine:compute-1', 'external:cloud'].includes(n.id),
            )
            .map((n) => (
              <button
                key={n.id}
                onClick={() => {
                  select(n.id)
                  change(n.id)
                }}
              >
                Без{' '}
                {n.id === 'machine:edge-1'
                  ? 'Edge'
                  : n.id === 'external:cloud'
                    ? 'Cloud API'
                    : 'Compute'}{' '}
                ↗
              </button>
            ))}
        </>
      )}
      {!!lost.length && (
        <>
          <h4>Недоступные нагрузки</h4>
          {lost.map((n) => node(n.id))}
        </>
      )}
      {!!affected.size && (
        <>
          <h4>Потеряли маршрут</h4>
          {[...affected].map(node)}
        </>
      )}
      <h4>Маршруты</h4>
      {routes.map(route)}
      <details>
        <summary>Неопределённость · {uncertain.size}</summary>
        {[...uncertain].map(node)}
        <p>
          Неизвестные и частичные размещения. Судить о работе проектов, питания и физических линий по
          этой карте нельзя.
        </p>
      </details>
      <details>
        <summary>Выбрать узел · {nodes.length}</summary>
        {nodes.map((n) => node(n.id))}
      </details>
      <p>
        Источник · реестр размещений и документированные маршруты. Сценарий удаляется при закрытии
        Network Lens.
      </p>
    </div>
  )
}
