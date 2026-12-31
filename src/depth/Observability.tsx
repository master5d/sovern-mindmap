import type { LiveData } from './live'
import type { NetLink } from './network'
import { observe, rates } from './observations'
import './observability.css'

const words = {
  fresh: 'Свежий отчёт',
  stale: 'Устарело',
  unknown: 'Нет данных',
  pass: 'Проверка пройдена',
  fail: 'Проверка не пройдена',
}
function speed(bits: number) {
  if (bits >= 1e6) return (bits / 1e6).toFixed(2) + ' Мбит/с'
  if (bits >= 1000) return (bits / 1000).toFixed(1) + ' кбит/с'
  return Math.round(bits) + ' бит/с'
}
const time = (at: number) => new Date(at * 1000).toLocaleTimeString('ru-RU')
export function Observation({
  id,
  data,
  links,
}: {
  id: string
  data: LiveData | null
  links: NetLink[]
}) {
  const { host, machine, report, check, state } = observe(id, links, data)
  return (
    <div className="obs-item">
      <div className="obs-line">
        <span className={'obs-' + state}>● {words[state]}</span>
        <small>{report && (machine || check) ? time(report.seen) : 'Demo monitor'}</small>
      </div>
      {!machine && check && report?.fresh && (
        <small>
          Проверка на {host.slice(8)}
          {check.ms !== undefined ? ' · ' + check.ms + ' мс' : ''}
        </small>
      )}
      {machine && report?.fresh && (
        <>
          {(['cpu', 'ram', 'disk'] as const).map((k) =>
            report[k] === undefined ? null : (
              <div key={k} className="obs-meter">
                <span>{k.toUpperCase()}</span>
                <meter max={100} value={report[k]} aria-label={k} />
                <span>{Math.round(report[k])}%</span>
              </div>
            ),
          )}
          {report.checks?.map((c) => (
            <div key={c.key} className="obs-line">
              <span className={c.up ? 'obs-pass' : 'obs-fail'}>
                {c.up ? '✓' : '×'} {c.key}
              </span>
              <small>{c.ms === undefined ? '—' : c.ms + ' мс'}</small>
            </div>
          ))}
          {!!report.checks?.length && <small>Время локальной проверки сервиса</small>}
        </>
      )}
    </div>
  )
}
export function Observability({
  data,
  history,
  links,
  focus,
}: {
  data: LiveData | null
  history: LiveData[]
  links: NetLink[]
  focus: string[]
}) {
  if (!data) return <p>Читаю отчёты…</p>
  const t = data.transport
  const previous = history[history.length - (history[history.length - 1]?.at === data.at ? 2 : 1)]
  const rate = rates(previous, data)
  const count = data.nodes?.filter((r) => r.fresh).length
  return (
    <div className="obs-summary">
      <div className="obs-line">
        <span>
          {data.nodes
            ? 'Demo monitor · свежих ' + count + ' из ' + data.nodes.length
            : 'Demo monitor недоступен'}
        </span>
        <small>{data.at ? time(data.at) : 'Нет снимка'}</small>
      </div>
      {focus.length ? (
        focus.map((id) => (
          <div key={id}>
            <small>{id.split(':').slice(1).join(':')}</small>
            <Observation id={id} data={data} links={links} />
          </div>
        ))
      ) : (
        <>
          <div className="obs-key">
            <span className="obs-fresh">● Свежий</span>
            <span className="obs-stale">● Старый</span>
            <span className="obs-unknown">○ Нет данных</span>
          </div>
          <div className="obs-key">
            <span className="obs-pass">✓ Проверка</span>
            <span className="obs-fail">× Ошибка проверки</span>
          </div>
        </>
      )}
      {(!focus.length || focus.includes('machine:desk')) && (
        <div className="obs-transport">
          <small>Desk · Mesh · активные соединения</small>
          {t ? (
            <>
              <div className="obs-line">
                <span>Direct {t.direct}</span>
                <span>Relay {t.relay}</span>
                <span>Неизв. {t.unknown}</span>
              </div>
              {rate ? (
                <div className="obs-line obs-speed">
                  <span>↓ {speed(rate.rx)}</span>
                  <span>↑ {speed(rate.tx)}</span>
                </div>
              ) : (
                <small>{t.rx === undefined ? 'Счётчики недоступны' : 'Ожидаю вторую выборку…'}</small>
              )}
            </>
          ) : (
            <small>Нет данных адаптера</small>
          )}
        </div>
      )}
    </div>
  )
}
