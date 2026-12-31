import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Pin, SlidersHorizontal, X } from 'lucide-react'
import { canvasCodes, codeSets, isCanvasCode, type CanvasCode } from '../shared/canvasCodes'
import './topic-picker.css'

// One stroke vocabulary for the picker and its compact node marks.
const strokes: Record<CanvasCode, string> = {
  action: 'M13 2 4 14h7l-1 8 10-13h-8z',
  activity: 'M2 13h5l3-10 4 18 3-11 2 3h3',
  aim: 'M20 12a8 8 0 1 1-8-8M12 8a4 4 0 1 0 4 4M12 12 21 3m-5 0v5h5',
  argument: 'M3 4h18v13h-8l-5 4v-4H3zM7 9h10M7 13h6',
  catalyst: 'M12 2q0 10 10 10-10 0-10 10 0-10-10-10Q12 12 12 2Z',
  closed: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
  con: 'M4 5h16v11h-5l-3 4-3-4H4zM9 10.5h6',
  decision: 'M12 2 2 12l10 10 10-10zM8 12l3 3 5-6',
  event: 'M4 6h16v15H4zM8 3v5m8-5v5M4 11h16m-12 5h3',
  example: 'M6 3h12v18H6zM9 7h6m-6 4h4m-4 5h6',
  experience: 'M12 3a9 9 0 1 1-8 5M3 3v6h6m3-2v6l4 2',
  feedback: 'M4 9q3-7 11-5l5 4m0-5v6h-6M20 15q-3 7-11 5l-5-4m0 5v-6h6',
  'future dev': 'M3 6l6 6-6 6m8-12 6 6-6 6M21 5v14',
  'good practice': 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5zM8 11l3 3 5-6',
  group: 'M14 8a3 3 0 1 1-6 0 3 3 0 1 1 6 0M4 20q0-6 7-6t7 6M17 5q5 3 0 6m1 3q4 1 4 6',
  idea: 'M9 17q0-2-2-4a7 7 0 1 1 10 0q-2 2-2 4zM10 21h4M12 16v-6m-2-1 2 2 2-2',
  implication: 'M3 9h11V5l7 7-7 7v-4H3',
  insight: 'M2 14Q12 2 22 14 12 26 2 14zM15 14a3 3 0 1 1-6 0 3 3 0 1 1 6 0M12 2v3M5 4l2 2m10 0 2-2',
  intention: 'M6 22V3q4-2 8 0t6 0v10q-3 2-7 0t-7 0',
  knowledge: 'M12 7Q8 3 2 5v14q6-2 10 2 4-4 10-2V5q-6-2-10 2v14',
  list: 'M3 6h1m4 0h13M3 12h1m4 0h13M3 18h1m4 0h13',
  location: 'M12 22Q4 15 4 10a8 8 0 1 1 16 0q0 5-8 12zM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  media: 'M3 5h18v14H3zM10 9v6l5-3z',
  metamap: 'M3 3h6v6H3zM15 15h6v6h-6zM9 6h9v9m-12-6v9h9',
  model: 'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10',
  need: 'M12 2Q5 10 5 14a7 7 0 0 0 14 0q0-4-7-12zM9 14q0 3 3 3',
  note: 'M4 3h16v12l-6 6H4zM14 21v-6h6M8 8h8m-8 4h5',
  'open issue': 'M18 5a9 9 0 1 0 3 7M12 8v5m0 3v.2',
  opportunity: 'M4 20h16M6 20V4h12v16M6 4l8 3v13m-3-8v1',
  person: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21q0-7 8-7t8 7z',
  perspective: 'M3 3l10 4v10L3 21zM13 7l8 5-8 5M3 12h18',
  platform: 'M2 9l10-5 10 5-10 5zM2 15l10 5 10-5',
  pro: 'M4 5h16v11h-5l-3 4-3-4H4zM9 10.5h6M12 8v5',
  problem: 'M12 3 2 21h20zM12 10v5m0 3v.2',
  process: 'M3 4h6v6H3zM15 14h6v6h-6zM9 7h9v4m-3-3 3 3 3-3M6 10v7h6',
  project: 'M3 5h7l3 3h8v12H3zM3 11h18',
  question: 'M7 8a5 5 0 1 1 8 4q-3 2-3 4m0 4v.3',
  reference: 'M10 5H4v15h15v-6M11 13 21 3m-7 0h7v7',
  research: 'M16 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M14 15l7 7M7 10h5',
  resource: 'M3 6a9 3 0 1 0 18 0 9 3 0 1 0-18 0v12a9 3 0 0 0 18 0V6m-18 6a9 3 0 0 0 18 0',
  role: 'M5 6h14v15H5zM12 3v5m3 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 19h6',
  status: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 3v9l6 6',
  story: 'M4 5q0-2 3-2h13v15q0 3-3 3H4a3 3 0 0 1 0-6h12v3q0 3 2 3M4 5v10m4-8h8m-8 4h5',
  subject: 'M3 4h10l9 9-9 9-10-10zM8 9h.3',
  task: 'M20 12v8H4V4h11M8 11l4 4 9-10',
  tool: 'M20 4l-5 5-2-2 4-5q-8-1-8 8l-7 8 4 4 8-8q9 0 6-10z',
  trajectory: 'M3 20Q4 5 20 5m-5-3 5 3-4 5M8 20h1m4 0h1m4 0h1',
  wildcard: 'M12 2v20M3 7l18 10M3 17 21 7',
}

function Motif({ code }: { code: CanvasCode }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={strokes[code]} />
    </svg>
  )
}

type BadgeProps = { code: string; onClick?: () => void; origin?: { board: string; node: string } }

export function TopicBadge({ code, onClick, origin }: BadgeProps) {
  if (!isCanvasCode(code)) return null
  const title = origin ? code + ' · ' + origin.board + ' / ' + origin.node : code
  return (
    <button type="button" className="topic-badge nodrag nopan" title={title} aria-label={title}
      data-code={code} disabled={!onClick} onPointerDown={e => e.stopPropagation()}
      onDoubleClick={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); onClick?.() }}>
      <Motif code={code} />
    </button>
  )
}

type Props = {
  x: number
  y: number
  initial?: string
  label?: string
  onSave: (label: string, code: CanvasCode, pinned: boolean) => void
  onClose: () => void
}

const preferenceKey = 'sovrn.topic-picker.v1'

function preferences(initial?: string) {
  let custom: CanvasCode[] = []
  let set = 'all'
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey) ?? '{}')
    if (Array.isArray(saved.custom)) custom = [...new Set<CanvasCode>(saved.custom.filter(isCanvasCode))]
    if (Object.keys(codeSets).includes(saved.set) || (saved.set === 'custom' && custom.length)) set = saved.set
  } catch { /* Private storage may be unavailable. */ }
  const available = set === 'custom' ? custom : codeSets[set]
  if (isCanvasCode(initial) && !available.includes(initial)) set = 'all'
  return { set, custom }
}

export function TopicPicker({ x, y, initial, label, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const selector = useRef<HTMLSelectElement>(null)
  const [{set, custom}, update] = useState(() => preferences(initial))
  const choices = set === 'custom' ? custom : codeSets[set]
  const [code, select] = useState<CanvasCode>(() =>
    isCanvasCode(initial) ? initial : choices.includes('wildcard') ? 'wildcard' : choices[0])
  const [text, type] = useState(label ?? '')
  const [pinned, pin] = useState(label === undefined && isCanvasCode(initial))
  const [expanded, expand] = useState(false)
  const index = choices.indexOf(code)
  const at = (delta: number) => choices[(index + delta + choices.length) % choices.length]
  const offsets = choices.length >= 5 ? [-2,-1,0,1,2] : choices.length >= 3 ? [-1,0,1] :
    choices.length === 2 ? [0,1] : [0]

  function changeSet(next: string, selection = custom) {
    if (next === 'custom' && !selection.length) next = 'all'
    const list = next === 'custom' ? selection : codeSets[next]
    if (!list.includes(code)) select(list[0])
    const value = {set: next, custom: selection}
    update(value)
    try { localStorage.setItem(preferenceKey, JSON.stringify(value)) } catch { /* Session only. */ }
  }

  useLayoutEffect(() => {
    const el = dialog.current!
    if (el.showModal) el.showModal()
    else el.open = true
    input.current?.select()
    return () => el.close?.()
  }, [])

  useLayoutEffect(() => {
    const el = dialog.current!
    const place = () => {
      el.style.left = Math.max(8, Math.min(x - el.offsetWidth / 2, window.innerWidth - el.offsetWidth - 8)) + 'px'
      el.style.top = Math.max(8, Math.min(y - 26, window.innerHeight - el.offsetHeight - 8)) + 'px'
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [x, y, expanded])

  useLayoutEffect(() => {
    const el = dialog.current!
    let last = -Infinity
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || (e.target as Element).closest('.topic-custom, select') ||
          el.scrollHeight > el.clientHeight) return
      e.preventDefault()
      const step = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      if (!step || e.timeStamp - last < 90) return
      last = e.timeStamp
      select(current => choices[(choices.indexOf(current) + Math.sign(step) + choices.length) % choices.length])
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [choices])

  function submit() {
    if (text.trim()) onSave(text.trim(), code, pinned)
    else input.current?.focus()
  }

  function choose(item: CanvasCode) {
    select(item)
    input.current?.focus()
  }

  return (
    <dialog ref={dialog} className="topic-picker nodrag nopan nowheel" aria-label="Topic code"
      onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
      onClick={e => {
        e.stopPropagation()
        const box = e.currentTarget.getBoundingClientRect()
        if (e.target === e.currentTarget && (e.clientX < box.left || e.clientX > box.right ||
          e.clientY < box.top || e.clientY > box.bottom)) onClose()
      }}
      onCancel={e => { e.preventDefault(); onClose() }}
      onWheel={e => e.stopPropagation()} onKeyUp={e => e.stopPropagation()}
      onKeyDown={e => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') { e.preventDefault(); onClose(); return }
        if (e.ctrlKey || e.metaKey || e.altKey) return
        const editing = e.target === input.current
        if (editing && e.key === 'Enter') { e.preventDefault(); submit(); return }
        if (editing && e.key === 'F2') { e.preventDefault(); selector.current?.focus(); return }
        if (e.target === selector.current || (e.target as HTMLElement).closest('.topic-custom')) return
        const backward = e.key === 'ArrowUp' || e.key === 'ArrowLeft'
        const sideways = e.key === 'ArrowLeft' || e.key === 'ArrowRight'
        if (editing && sideways && text) return
        if ((editing && e.key === 'Tab') || backward || e.key === 'ArrowDown' || e.key === 'ArrowRight') {
          e.preventDefault()
          select(at(backward || (e.key === 'Tab' && e.shiftKey) ? -1 : 1))
        }
      }}>
      <div className="topic-row">
        <input ref={input} aria-label="Topic" placeholder="Topic" value={text}
          onChange={e => type(e.target.value)} autoComplete="off" />
        <button title="Close (Esc)" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </div>
      <div className="topic-carousel">
        <div className="topic-row">
          <button aria-label="Previous code" onClick={() => choose(at(-1))}><ChevronLeft size={18} /></button>
          <div className="topic-choices">
            {offsets.map(offset => {
              const item = at(offset)
              return <button key={offset} data-code={item} title={item} aria-label={item}
                aria-pressed={item === code} onClick={() => choose(item)}>
                <Motif code={item} />
              </button>
            })}
          </div>
          <button aria-label="Next code" onClick={() => choose(at(1))}><ChevronRight size={18} /></button>
        </div>
        <output aria-live="polite">{code} <small>{index + 1} / {choices.length}</small></output>
      </div>
      <div className="topic-row">
        <select ref={selector} aria-label="Code set" value={set} onChange={e => changeSet(e.target.value)}>
          {Object.keys(codeSets).map(name => <option key={name} value={name}>{name}</option>)}
          <option value="custom" disabled={!custom.length}>custom</option>
        </select>
        <button aria-label="Custom set" title="Custom set" aria-expanded={expanded}
          onClick={() => expand(!expanded)}><SlidersHorizontal size={16} /></button>
        <button aria-label="Pin code" title="Pin code for next topics" aria-pressed={pinned}
          onClick={() => { pin(!pinned); input.current?.focus() }}><Pin size={16} /></button>
        <button className="topic-save" disabled={!text.trim()} onClick={submit}>Save</button>
      </div>
      {expanded && <div className="topic-custom" role="group" aria-label="Custom codes">
        {canvasCodes.map(item => <button key={item} aria-pressed={custom.includes(item)}
          onClick={() => changeSet('custom', custom.includes(item) ?
            custom.filter(c => c !== item) : [...custom, item])}>
          <Motif code={item} />{item}
        </button>)}
      </div>}
      <footer>Tab / ⇧Tab · Cycle　 F2 · Sets　 Enter · Save</footer>
    </dialog>
  )
}
