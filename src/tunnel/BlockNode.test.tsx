import { describe, it, expect, afterEach } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { ReactFlowProvider, type NodeProps } from '@xyflow/react'
import { BlockNode, type BlockFlowNode, type BlockNodeData } from './BlockNode'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

class RO { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).ResizeObserver = RO
class DM { m22 = 1; constructor(_?: string) {} }
;(globalThis as any).DOMMatrixReadOnly = DM

const cleanups: Array<() => void> = []
afterEach(() => { while (cleanups.length) cleanups.pop()!() })

function render(data: BlockNodeData): HTMLElement {
  const props = {
    id: data.block.id, type: 'block', data, selected: false, dragging: false, isConnectable: true,
    zIndex: 0, positionAbsoluteX: 0, positionAbsoluteY: 0,
  } as unknown as NodeProps<BlockFlowNode>
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  act(() => root.render(
    <ReactFlowProvider><div className="tunnel-editor"><BlockNode {...props} /></div></ReactFlowProvider>,
  ))
  cleanups.push(() => { act(() => root.unmount()); el.remove() })
  return el
}

const bg = (el: Element | null) => (el as HTMLElement | null)?.style.backgroundColor ?? ''

describe('BlockNode', () => {
  it('block node shows type stripe, text or «нет текста», buttons with handles', () => {
    const el = render({
      isEntry: false,
      block: {
        id: 'message-1', type: 'message',
        content: { telegram: { en: ['Hello\nsecond line'], ru: ['Привет\nвторая'] } },
        buttons: [
          { id: 'b1', kind: 'callback', label: { ru: 'Да' } },
          { id: 'b2', kind: 'callback', label: { en: 'No' } },
        ],
      },
    })
    expect(bg(el.querySelector('.tunnel-block__stripe'))).toBe('var(--te-type-message)')
    expect(el.textContent).toContain('Сообщение')
    expect(el.textContent).toContain('message-1')
    expect(el.textContent).toContain('Привет')
    expect(el.textContent).not.toContain('вторая')
    expect(el.textContent).toContain('Да')
    expect(el.textContent).toContain('No')
    const ids = Array.from(el.querySelectorAll('.react-flow__handle')).map(h => h.getAttribute('data-handleid'))
    expect(ids).toEqual(expect.arrayContaining(['in', 'out', 'btn:b1', 'btn:b2']))
    const empty = render({ isEntry: false, block: { id: 'delay-1', type: 'delay' } })
    const t = empty.querySelector('.tunnel-block__text--empty')
    expect(t?.textContent).toBe('нет текста')
    expect(bg(empty.querySelector('.tunnel-block__stripe'))).toBe('var(--te-type-delay)')
  })

  it('entry block stripe is #E8E8EA', () => {
    const el = render({ isEntry: true, block: { id: 'message-1', type: 'message' } })
    expect(bg(el.querySelector('.tunnel-block__stripe'))).toBe('var(--te-type-entry)')
  })

  it('finding marks dashed border and reason', () => {
    const warn = render({
      isEntry: false, block: { id: 'message-1', type: 'message' },
      finding: { severity: 'warning', reason: 'нет текста для ru' },
    })
    const card = warn.querySelector('.tunnel-block') as HTMLElement
    expect(card.style.borderStyle).toBe('dashed')
    expect(card.style.borderColor).toBe('var(--te-warning)')
    expect(warn.textContent).toContain('нет текста для ru')
    const err = render({
      isEntry: false, block: { id: 'message-1', type: 'message' },
      finding: { severity: 'error', reason: 'сломано' },
    })
    expect((err.querySelector('.tunnel-block') as HTMLElement).style.borderColor).toBe('var(--te-error)')
  })
})
