// Линейные SVG-иконки типов блоков (свои, 16 px, штрих currentColor).

import type { ReactElement } from 'react'

const PATHS: Record<string, ReactElement> = {
  message: <path d="M3 4h10v7H8l-3 2.5V11H3z" />,
  ask: <><circle cx="8" cy="8" r="5.5" /><path d="M6.4 6.3a1.7 1.7 0 1 1 2.4 1.5c-.5.3-.8.7-.8 1.2M8 11.3v.2" /></>,
  delay: <><circle cx="8" cy="8" r="5.5" /><path d="M8 5v3.2l2 1.3" /></>,
  filter: <path d="M2.5 3.5h11L9.2 8.6v3.9L6.800 11.200V8.6z" />,
  action: <path d="M9 2 4 9h3.5L7 14l5-7H8.500z" />,
  deliver: <><path d="M2.500 6 8 3l5.500 3v6.500h-11z" /><path d="M2.500 6 8 9l5.500-3M8 9v3.500" /></>,
  offer: <><path d="M2.500 8.500 8 3h5v5l-5.500 5.500z" /><circle cx="10.500" cy="5.500" r=".8" /></>,
  wait_event: <><path d="M4.500 2.500h7M4.500 13.500h7M5 2.500c0 3 3 3.500 3 5.500s-3 2.500-3 5.500M11 2.500c0 3-3 3.500-3 5.500s3 2.500 3 5.500" /></>,
  menu: <path d="M3 4.500h10M3 8h10M3 11.500h10" />,
  split: <path d="M3 8h3.500M6.500 8 11 4.500h2.500M6.500 8 11 11.500h2.500" />,
  save: <path d="M3 3h8l2 2v8H3zM5.500 3v3.500h4V3M5.500 13V9.500h5V13" />,
  plus: <path d="M8 3.500v9M3.500 8h9" />,
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  trash: <path d="M3 4.500h10M6.500 4.500V3h3v1.500M4.500 4.500l.6 8.500h5.800l.6-8.500M7 7v4M9 7v4" />,
  version: <><path d="M4 2.500v8a2 2 0 0 0 2 2h5.500" /><path d="M9.500 10.500l2 2-2 2" /><circle cx="4" cy="2.500" r="1" /></>,
}

export function TypeIcon({ type, size = 16 }: { type: string; size?: number }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor"
      strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      className="tunnel-icon"
    >
      {PATHS[type] ?? PATHS.message}
    </svg>
  )
}
