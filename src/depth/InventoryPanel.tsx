import type { Device, Fact, InventoryLink } from './inventory'

const fields = [
  ['Площадка', 'site'],
  ['Интерфейсы', 'interfaces'],
  ['Overlay', 'overlay'],
  ['Домен отказа', 'failure'],
  ['Питание', 'power'],
] as const

export function DeviceFacts({ device }: { device: Device }) {
  return (
    <div className="inv-facts">
      {device.note && (
        <p className="net-note">
          {device.note.label}
          <small>{device.note.source}</small>
        </p>
      )}
      <dl>
        {fields.map(([label, key]) => {
          const value = device[key]
          const entries = Array.isArray(value) ? value : value ? [value] : []
          return (
            <div key={key}>
              <dt>{label}</dt>
              {entries.length ? (
                entries.map((f: Fact) => (
                  <dd key={f.label + f.source}>
                    {f.label}
                    <small>{f.source}</small>
                  </dd>
                ))
              ) : (
                <dd className="inv-gap">Нет данных</dd>
              )}
            </div>
          )
        })}
      </dl>
    </div>
  )
}
type Props = {
  devices: Device[]
  links: InventoryLink[]
  label: (key: string) => string
  visit: (key: string) => void
  inspect: (i: number) => void
}
export function InventoryPanel({ devices, links, label, visit, inspect }: Props) {
  return (
    <>
      <h3>Инвентаризация</h3>
      <p>
        В реестре · {devices.length}. Включены планируемые устройства. Цвет обозначает логическую зону.
      </p>
      <div className="inv-links">
        {(['overlay', 'physical'] as const).map((kind) => (
          <div key={kind}>
            <h4>
              {kind === 'physical' ? 'Физические линии' : 'Overlay'} ·{' '}
              {links.filter((l) => l.kind === kind).length}
            </h4>
            {links.map(
              (l, i) =>
                l.kind === kind && (
                  <button key={i} onClick={() => inspect(i)}>
                    {l.label}
                    <small>
                      {label(l.from)} → {label(l.to)}
                    </small>
                  </button>
                ),
            )}
            {!links.some((l) => l.kind === kind) && <p>Нет подтверждённых пар устройств.</p>}
          </div>
        ))}
      </div>
      <h4>Полнота данных</h4>
      <div className="inv-matrix">
        <div className="inv-head">
          <span>Устройство</span>
          {fields.map(([title, key], i) => (
            <span key={key} title={title}>
              {i + 1}
            </span>
          ))}
        </div>
        {devices.map((d) => (
          <button key={d.id} onClick={() => visit(d.id)}>
            <span title={label(d.id)}>{label(d.id)}</span>
            {fields.map(([title, key]) => {
              const present = key === 'interfaces' ? d.interfaces.length > 0 : !!d[key]
              const hint = title + ' · ' + (present ? 'есть источник' : 'нет данных')
              return (
                <span
                  key={key}
                  aria-label={hint}
                  title={hint}
                  className={present ? 'inv-known' : 'inv-gap'}
                >
                  {present ? '●' : '·'}
                </span>
              )
            })}
          </button>
        ))}
      </div>
      <p>
        1 Площадка　2 Интерфейсы　3 Overlay
        <br />4 Домен отказа　5 Питание
      </p>
      <small>● Есть источник　· Нет данных</small>
      <p>Выбери устройство, чтобы увидеть сведения и источники. Снимок не проверяет доступность.</p>
    </>
  )
}
