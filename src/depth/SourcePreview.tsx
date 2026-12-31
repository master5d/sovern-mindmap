import { useEffect, useState } from 'react'

type Props = { project: string; path: string; line?: number; local: boolean }
type Snippet = { start: number; lines: string[]; line: number; total: number }

function sample(path: string, line: number): Snippet | null {
  const lines: Record<string, string[]> = {
    'core/main.py': ['from .utils import label', '', 'print(label("Atlas"))'],
    'core/utils.py': ['def label(name):', '    return name.strip()'],
    'src/main.ts': ["import { label } from './lib/utils'", '', "console.log(label('Canvas'))"],
    'repo/main.ts': ["import { label } from './lib/utils'", '', "console.log(label('Demo'))"],
  }
  const code = /^(src|repo)\/lib\/utils\.ts$/.test(path)
    ? ['export function label(name: string) {', '  return name.trim()', '}']
    : Object.prototype.hasOwnProperty.call(lines, path) ? lines[path] : undefined
  return code && line >= 1 && line <= code.length
    ? { start: 1, line, lines: code, total: code.length }
    : null
}

export function SourcePreview(props: Props) {
  return <Excerpt key={JSON.stringify([props.local, props.project, props.path, props.line])} {...props} />
}

function Excerpt({ project, path, line = 1, local }: Props) {
  const [snippet, setSnippet] = useState<Snippet | null | undefined>(() =>
    local ? undefined : sample(path, line),
  )
  useEffect(() => {
    if (!local) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      controller.abort()
      setSnippet(null)
    }, 14000)
    void fetch('/api/lab-source', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lab-View': '1' },
      body: JSON.stringify({ project, path, line }),
      mode: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw Error()
      const data: Snippet = await response.json()
      if (!Number.isInteger(data.start) || data.start < 1 || data.line !== line ||
          !Number.isInteger(data.total) || !Array.isArray(data.lines) || data.lines.length > 11 ||
          !data.lines.every(s => typeof s === 'string' && s.length <= 400) ||
          line < data.start || line >= data.start + data.lines.length ||
          data.start + data.lines.length - 1 > data.total) throw Error()
      if (!controller.signal.aborted) setSnippet(data)
    }).catch(() => {
      if (!controller.signal.aborted) setSnippet(null)
    }).finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [project, path, line, local])

  return (
    <section data-source-preview="" style={{ minWidth: 0, maxWidth: '100%' }}>
      <small>{local ? 'Git · индекс' : 'Демо · пример кода'}{snippet && ' · ' + line + '/' + snippet.total}</small>
      {snippet ? (
        <pre tabIndex={0} aria-label={path} style={{ overflow: 'auto', margin: '4px 0', fontSize: 12, lineHeight: 1.6, tabSize: 2 }}>
          <code style={{ display: 'block', width: 'max-content', minWidth: '100%' }}>
            {snippet.lines.map((text, i) => {
              const n = snippet.start + i
              return (
                <span key={n} aria-current={line === n ? 'location' : undefined}
                  style={{ display: 'block', background: line === n ? 'rgba(70,180,174,.24)' : undefined }}>
                  <span aria-hidden style={{ opacity: .72 }}>{String(n).padStart(String(snippet.total).length)}{'  '}</span>{text}
                </span>
              )
            })}
          </code>
        </pre>
      ) : <div role="status">{snippet === null ? 'Фрагмент недоступен' : 'Загрузка…'}</div>}
    </section>
  )
}
