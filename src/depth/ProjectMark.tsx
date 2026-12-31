import { createContext, useContext } from 'react'
import { braid, rosette } from './ornament'
import { outline } from './motif'

export const MarksEnabled = createContext(true)

export function RouteMark({ from, to }: { from: string; to: string }) {
  const enabled = useContext(MarksEnabled)
  if (!enabled || from === to || ![from, to].every(id => id.startsWith('project:'))) return null
  return <svg width="34" height="24" viewBox="-17 -12 34 24" aria-hidden="true"
    data-route-mark={from + '→' + to} style={{ verticalAlign: 'middle' }} fill="none" strokeWidth="1.4">
    {braid(from, to, 14).map((path, i) =>
      <polygon key={i} points={path.join(' ')} stroke={i ? '#c53440' : '#193871'} />)}
  </svg>
}

export function ProjectMark({ id, size = 22 }: { id: string; size?: number }) {
  const enabled = useContext(MarksEnabled)
  if (!enabled || !id.startsWith('project:')) return null
  return (
    <svg width={size} height={size} viewBox="-12 -12 24 24" aria-hidden="true"
      data-project-mark={id} style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, marginRight: 5 }}
      stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" fill="none">
      <polygon points={outline(id, 10).join(' ')} />
      <polygon points={rosette(id, 10).join(' ')} />
      <circle r="1.4" fill="currentColor" stroke="none" />
    </svg>
  )
}
