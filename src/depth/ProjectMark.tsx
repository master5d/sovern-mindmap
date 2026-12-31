import { createContext, useContext } from 'react'
import { outline, seal } from './motif'

export const MarksEnabled = createContext(true)

export function ProjectMark({ id, size = 22 }: { id: string; size?: number }) {
  const enabled = useContext(MarksEnabled)
  if (!enabled || !id.startsWith('project:')) return null
  return (
    <svg width={size} height={size} viewBox="-12 -12 24 24" aria-hidden="true"
      data-project-mark={id} style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, marginRight: 5 }}
      stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" fill="none">
      <polygon points={outline(id, 10).join(' ')} />
      <polygon points={seal(id, 10).join(' ')} />
      <circle r="1.4" fill="currentColor" stroke="none" />
    </svg>
  )
}
