import { useEffect, useRef, useState } from 'react'
import { ProjectMark } from '../depth/ProjectMark'
import { createTrials, summarize, type ReturnResult } from './returnTrials'
import './return-study.css'

export default function ReturnStudy({ close }: { close: () => void }) {
  const [trials, setTrials] = useState(() => createTrials())
  const [results, setResults] = useState<ReturnResult[]>([])
  const [searching, setSearching] = useState(false)
  const [wrong, setWrong] = useState<string[]>([])
  const [paused, setPaused] = useState(false)
  const start = useRef<number | null>(null)
  const trial = trials[results.length]
  useEffect(() => {
    function pause() {
      if (document.hidden && searching) {
        start.current = null
        setPaused(true)
        setSearching(false)
      }
    }
    document.addEventListener('visibilitychange', pause)
    return () => document.removeEventListener('visibilitychange', pause)
  }, [searching])
  useEffect(() => {
    if (!searching) return
    const frame = requestAnimationFrame(() => { start.current = performance.now() })
    return () => cancelAnimationFrame(frame)
  }, [searching])
  function select(project: string) {
    if (start.current === null) return
    if (project !== trial.target) {
      setWrong(old => [...old, project])
      return
    }
    const elapsed = performance.now() - start.current
    start.current = null
    setResults(old => [...old, { marks: trial.marks, errors: wrong.length, elapsed }])
    setSearching(false)
  }
  function card(name: string) {
    return <>
      <span className="study-mark">{trial.marks && <ProjectMark id={'project:' + name.toLowerCase()} size={38} />}</span>
      <span><strong>{name}</strong><small>src / main.ts</small></span>
    </>
  }
  return <main className="return-study">
    <section>
      <header><b>SOVRN　/　Lab View</b><button onClick={close}>К карте ↗</button></header>
      <progress value={results.length} max={8} aria-label="Завершено" />
      {trial ? <>
        <small>Задание {results.length + 1} из 8</small>
        <h1>{searching ? 'Вернись к исходному файлу' : 'Запомни проект'}</h1>
        {searching ? <>
          <p role="status">{wrong.length ? 'Это другой проект. Попробуй ещё раз.' : 'Выбери файл в том же проекте.'}</p>
          <div className="study-grid">{trial.choices.map(name =>
            <button key={name} disabled={wrong.includes(name)} onClick={() => select(name)}>{card(name)}</button>)}
          </div>
        </> : <>
          <p>{paused ? 'Вкладка была скрыта. Повтори это задание.' : 'У четырёх проектов есть main.ts. Время пойдёт, когда появятся варианты.'}</p>
          <div className="study-target">{card(trial.target)}</div>
          <button className="study-next" onClick={() => { setPaused(false); setWrong([]); setSearching(true) }}>Показать варианты →</button>
        </>}
      </> : <>
        <small>8 из 8</small>
        <h1>Возврат к файлу</h1>
        <table><thead><tr><th>Вариант</th><th>С ошибкой</th><th>Промахи</th><th>Медиана</th></tr></thead>
          <tbody>{[true, false].map(marks => {
            const s = summarize(results, marks)
            return <tr key={String(marks)}><td>{marks ? 'Со знаком' : 'Без знака'}</td>
              <td>{s.mistakes} / 4</td><td>{s.clicks}</td><td>{(s.median / 1000).toFixed(2)} с</td></tr>
          })}</tbody>
        </table>
        <p>Сравни число заданий с ошибкой, затем время до правильного выбора. Это результат одной сессии.</p>
        <button className="study-next" onClick={() => { setResults([]); setTrials(createTrials()) }}>Повторить</button>
      </>}
      <footer>Учебные проекты · Результаты только в этой вкладке до перезагрузки</footer>
    </section>
  </main>
}
