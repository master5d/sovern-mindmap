import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { canvasCodes } from '../shared/canvasCodes'
import { TopicBadge, TopicPicker } from './TopicPicker'

const host = document.createElement('div')
const save = vi.fn()
const close = vi.fn()
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  document.body.append(host)
  root = createRoot(host)
  localStorage.clear()
  vi.clearAllMocks()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function show(initial?: string, label?: string) {
  act(() => root.render(
    <TopicPicker x={25} y={10} initial={initial} label={label} onSave={save} onClose={close} />,
  ))
}

function click(selector: string) {
  act(() => host.querySelector<HTMLButtonElement>(selector)!.click())
}

function key(key: string, shiftKey = false) {
  const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
  act(() => { host.querySelector('input')!.dispatchEvent(event) })
  expect(event.defaultPrevented).toBe(true)
}

function selected() {
  return host.querySelector('.topic-choices [aria-pressed=true]')?.getAttribute('data-code')
}

it('cycles through all codes without leaking shortcuts, then saves the pinned selection', () => {
  show('wildcard', '  Topic  ')
  const leaked = vi.fn()
  document.addEventListener('keydown', leaked)
  try {
    key('Tab')
    expect(selected()).toBe('action')
    key('Tab', true)
    expect(selected()).toBe('wildcard')
    key('ArrowDown')
    expect(selected()).toBe('action')
    act(() => {
      host.querySelector('.topic-carousel')!.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -1 }))
    })
    expect(selected()).toBe('wildcard')
    host.querySelector<HTMLButtonElement>('[aria-label="Next code"]')!.focus()
    click('[aria-label="Next code"]')
    expect(document.activeElement).toBe(host.querySelector('input'))
    click('[data-code="activity"]')
    click('[aria-label="Pin code"]')
    key('Enter')
    expect(save).toHaveBeenCalledWith('Topic', 'activity', true)
    expect(leaked).not.toHaveBeenCalled()
  } finally {
    document.removeEventListener('keydown', leaked)
  }
})

it('honours saved sets and custom choices, retaining the initial code for edits', () => {
  show()
  const select = host.querySelector('select')!
  act(() => {
    select.value = 'thinking'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(selected()).toBe('question')
  click('[aria-label="Custom set"]')
  const custom = () => Array.from(host.querySelectorAll<HTMLButtonElement>('.topic-custom button'))
  expect(custom()).toHaveLength(48)
  for (const code of ['idea', 'question']) {
    act(() => custom().find(button => button.textContent === code)!.click())
  }
  expect(select.value).toBe('custom')
  act(() => root.render(null))
  show()
  expect(selected()).toBe('idea')
  key('Tab')
  expect(selected()).toBe('question')
  key('Tab')
  expect(selected()).toBe('idea')
  act(() => root.render(null))
  show('task', 'Edit')
  expect(selected()).toBe('task')
  key('Enter')
  expect(save).toHaveBeenCalledWith('Edit', 'task', false)
})

it('supports pinned creation and blocked storage, rejects blank text and closes on Escape', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error() })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error() })
  show('idea')
  expect(host.querySelector('[aria-label="Pin code"]')?.getAttribute('aria-pressed')).toBe('true')
  click('[aria-label="Custom set"]')
  click('.topic-custom button')
  expect(selected()).toBe('action')
  click('.topic-custom button')
  expect(host.querySelector('select')!.value).toBe('all')
  key('Enter')
  expect(save).not.toHaveBeenCalled()
  key('Escape')
  expect(close).toHaveBeenCalledOnce()
})

it('draws distinct node marks with provenance and isolated click targets', () => {
  const clicked = vi.fn()
  const outer = vi.fn()
  act(() => root.render(<div onClick={outer}>
    {canvasCodes.map(code => <TopicBadge key={code} code={code} onClick={clicked}
      origin={{ board: 'board1', node: 'node2' }} />)}
    <TopicBadge code="unknown" />
  </div>))
  expect(host.querySelectorAll('button')).toHaveLength(48)
  expect(new Set(Array.from(host.querySelectorAll('path'), p => p.getAttribute('d'))).size).toBe(48)
  expect(host.querySelector('[data-code=idea]')!.getAttribute('title')).toContain('board1 / node2')
  click('[data-code=idea]')
  expect(clicked).toHaveBeenCalledOnce()
  expect(outer).not.toHaveBeenCalled()
})
