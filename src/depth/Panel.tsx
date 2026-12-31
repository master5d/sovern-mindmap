import { outline } from './motif'
import { PythonPanel } from './PythonPanel'
import { initialLens, type Lens } from './python'
import { ChevronRight, Folder, FileCode2 } from 'lucide-react'
import { basename, category, dirname, type Branch } from './tree'

interface Props {
  branch: Branch
  selected: string
  open: (path: string) => void
  up: (path: string) => void
}

interface PanelProps extends Props {
  update: (next: Lens) => void
  retry: () => void
  error?: string
}
export function DepthPanel({ branch, selected, open, up, update, retry, error }: PanelProps) {
  const { tree, dir } = branch
  const path = selected || dir
  const children = tree.children.get(path)
  const links = tree.links.get(path) ?? []
  return (
    <>
      <small>
        {tree.project.label} / {category(tree, path)}
      </small>
      <h3>{basename(path)}</h3>
      <p>Demo · {path}</p>
      {branch.evidence?.path === path && (
        <div className="lab-evidence">
          <small>{branch.evidence.relation}</small>
          <strong>Строка {branch.evidence.line} в снимке</strong>
        </div>
      )}
      {children ? (
        <>
          <h4>Состав · {children.length}</h4>
          {children.map((child) => (
            <button key={child} title={child} onClick={() => open(child)}>
              {tree.children.has(child) ? <Folder size={13} /> : <FileCode2 size={13} />}
              <span>{basename(child)}</span>
              <small>{tree.children.get(child)?.length ?? category(tree, child)}</small>
            </button>
          ))}
        </>
      ) : (
        <>
          <button onClick={() => up(dirname(path))}>К каталогу {basename(dirname(path))}</button>
          {tree.root === 'repo' ? (
            <p>Показан состав кода из Git. Импорты для этого проекта ещё не разобраны.</p>
          ) : tree.root === 'core' ? (
            path.endsWith('.py') ? (
              <PythonPanel
                graph={branch.python}
                lens={branch.lens ?? initialLens}
                open={open}
                update={update}
                retry={retry}
                error={error}
              />
            ) : (
              <p>В core связи доступны для файлов Python.</p>
            )
          ) : (
            <>
              <h4>Локальные импорты · {links.length}</h4>
              {!links.length && <p>Подтверждённых локальных импортов нет.</p>}
              {links.map((link, i) => {
                const outgoing = link.from === path
                const other = outgoing ? link.to : link.from
                return (
                  <button key={i} title={other} onClick={() => open(other)}>
                    {outgoing ? '→' : '←'} {basename(other)}
                    <small>
                      {link.kind} · {link.source}
                    </small>
                  </button>
                )
              })}
            </>
          )}
        </>
      )}
    </>
  )
}

export function Breadcrumbs({ branch, selected, up }: Props) {
  const { dir, tree } = branch
  const parts = dir.split('/')
  return (
    <div className="lab-path" aria-label="Путь проекта">
      <button onClick={() => up('')}>
        {tree.project.carpet && (
          <svg width="16" height="16" viewBox="-10 -10 20 20" aria-hidden="true">
            <polygon
              points={outline(tree.project.id, 9)
                .map((point) => point.join(','))
                .join(' ')}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
        )}
        {tree.project.label}
      </button>
      {parts.map((name, i) => (
        <button key={i} onClick={() => up(parts.slice(0, i + 1).join('/'))}>
          <ChevronRight size={12} />
          {name}
        </button>
      ))}
      {selected && (
        <small>
          {basename(selected)}
          {branch.evidence?.path === selected && ':' + branch.evidence.line}
        </small>
      )}
    </div>
  )
}
