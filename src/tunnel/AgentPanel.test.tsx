import { describe, it, expect, afterEach, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTunnelStore } from './store'
import { createAgentStore, type AgentStore } from './agent'
import { AgentContext, AgentPanel, FOUNDATION_UNKNOWN_TEXT } from './AgentPanel'
import { BuildPanel } from './BuildPanel'
import { SidePanel } from './PropertiesPanel'
import type { RunView, TunnelDoc } from './types'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const urls = {
  graph: '/g', draft: '/d', layout: '/l', agent: '/a', snapshots: '/s', restore: '/r', newDraft: '/n',
}

const view = (over: Partial<RunView> = {}): RunView => ({
  run_id: 'r1', slug: 's', status: 'done', request: 'собери вход по фундаменту', plan: [], events: [], last_seq: 0,
  summary: null, snapshot_before: 4, snapshot_after: null, sha_after: 'sha-1', tokens: null, duration_s: 3, pool: 'agent',
  foundation: null, ...over,
})

const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length) cleanups.pop()!()
  vi.unstubAllGlobals()
})

function setup(o: { locked?: boolean; reason?: string; withBuild?: boolean; withSide?: boolean } = {}) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })))
  const doc: TunnelDoc = { id: 't', entry: 'message-1', blocks: { 'message-1': { id: 'message-1', type: 'message' } }, relations: [] }
  const tunnel = createTunnelStore(urls)
  tunnel.setState({
    doc, layout: {}, sha: 'sha-1', readonly: !!o.locked, reason: o.reason ?? '',
    findings: { ok: false, errors: [{ code: 'no_text', where: 'message-1.content', detail: 'пустой текст' }], warnings: [] },
  })
  const agent: AgentStore = createAgentStore(urls, tunnel)
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  act(() => root.render(o.withSide
    ? <AgentContext.Provider value={agent}><SidePanel store={tunnel} /></AgentContext.Provider>
    : o.withBuild
      ? <AgentContext.Provider value={agent}><BuildPanel store={tunnel} /></AgentContext.Provider>
      : <AgentPanel agent={agent} tunnel={tunnel} />))
  cleanups.push(() => { act(() => root.unmount()); el.remove(); agent.getState().dispose() })
  return { tunnel, agent, el }
}

const q = <T extends HTMLElement = HTMLElement>(el: HTMLElement, label: string) =>
  el.querySelector(`[aria-label="${label}"]`) as T | null
const button = (el: HTMLElement, re: RegExp) =>
  Array.from(el.querySelectorAll('button')).find(b => re.test(b.textContent ?? '')) as HTMLButtonElement | undefined

function setValue(node: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(node, value)
  node.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('AgentPanel', () => {
  it('panel shows plan checkboxes, warnings and summary text', () => {
    const { agent, el } = setup()
    act(() => agent.setState({
      run: view({
        plan: [{ text: 'Собрать вход', done: true }, { text: 'Написать тексты', done: false }],
        summary: { text: '+2 блоков, +1 связей в черновике №6', snapshot: 6 },
        snapshot_after: 6,
      }),
      events: [
        { seq: 1, kind: 'step', text: 'читаю фундамент' },
        { seq: 2, kind: 'tool', text: 'get_graph: 1 блок' },
        { seq: 3, kind: 'write', text: 'add_blocks: +2', blocks: ['message-2'], snapshot: 6 },
        { seq: 4, kind: 'warning', text: 'нет текста для en' },
        { seq: 5, kind: 'error', text: 'связь отклонена' },
      ],
      canRollback: true,
    }))
    expect(el.textContent).toContain('собери вход по фундаменту')
    const items = Array.from(el.querySelectorAll('.tp-plan__item'))
    expect(items.map(i => i.textContent)).toEqual(['Собрать вход', 'Написать тексты'])
    expect(items[0].querySelector('svg.tp-plan__check--done')).toBeTruthy()
    expect(items[1].querySelector('svg.tp-plan__check--todo')).toBeTruthy()
    expect(el.textContent).not.toMatch(/[☑☐✅]/u)
    const ev = (kind: string) => el.querySelector(`.tp-event--${kind}`)?.textContent
    expect(ev('tool')).toContain('get_graph')
    expect(ev('warning')).toContain('нет текста для en')
    expect(ev('error')).toContain('связь отклонена')
    expect(el.textContent).toContain('+2 блоков, +1 связей в черновике №6')
    expect(button(el, /Откатить прогон/)).toBeTruthy()
    const css = readFileSync(join(process.cwd(), 'src/tunnel/tunnel.css'), 'utf-8')
    expect(css).toMatch(/\.tp-event--tool\s*\{[^}]*color:\s*var\(--te-text-3\)/)
    expect(css).toMatch(/\.tp-event--warning\s*\{[^}]*color:\s*var\(--te-warning\)/)
    expect(css).toMatch(/\.tp-event--error\s*\{[^}]*color:\s*var\(--te-error\)/)
  })

  it('foundation is «unknown» until the server answers, not «нет фундамента»', () => {
    const { agent, el } = setup()
    expect(el.textContent).toContain(FOUNDATION_UNKNOWN_TEXT)
    expect(el.textContent).not.toContain('Фундамента нет')
    act(() => agent.setState({ foundationKnown: true, foundation: null }))
    expect(el.textContent).toContain('Фундамента нет — тексты останутся пустыми')
    expect(el.textContent).not.toContain(FOUNDATION_UNKNOWN_TEXT)
  })

  it('Откатить прогон is hidden once the draft moved past the run', () => {
    const { tunnel, agent, el } = setup()
    act(() => agent.setState({ run: view({ snapshot_after: 6, sha_after: 'sha-6' }), canRollback: true }))
    expect(button(el, /Откатить прогон/)).toBeUndefined() // черновик на sha-1, прогон кончился на sha-6
    act(() => tunnel.setState({ sha: 'sha-6' }))
    expect(button(el, /Откатить прогон/)).toBeTruthy()
    act(() => tunnel.setState({ dirtyDoc: true }))
    expect(button(el, /Откатить прогон/)).toBeUndefined()
  })

  it('typed request and «Руками» survive a block click that swaps the side panel', () => {
    const { tunnel, el } = setup({ withSide: true })
    act(() => setValue(q<HTMLTextAreaElement>(el, 'Просьба агенту')!, 'длинная просьба агенту'))
    act(() => { tunnel.getState().select({ kind: 'block', id: 'message-1' }) })
    expect(q(el, 'Просьба агенту')).toBeNull() // справа — свойства блока
    act(() => { tunnel.getState().select(null) })
    expect(q<HTMLTextAreaElement>(el, 'Просьба агенту')!.value).toBe('длинная просьба агенту')
    act(() => { q<HTMLInputElement>(el, 'Руками')!.click() })
    act(() => { tunnel.getState().select({ kind: 'block', id: 'message-1' }) })
    act(() => { tunnel.getState().select(null) })
    expect(q<HTMLInputElement>(el, 'Руками')!.checked).toBe(true)
    expect(q(el, 'Просьба агенту')).toBeNull()
  })

  it('panel without foundation says texts stay empty', () => {
    const { agent, el } = setup()
    act(() => agent.setState({ foundationKnown: true }))
    expect(el.textContent).toContain('Фундамента нет — тексты останутся пустыми')
    act(() => agent.setState({ foundation: 'strategies/001-x/foundation.md' }))
    expect(el.textContent).toContain('Основание: strategies/001-x/foundation.md')
    expect(el.textContent).not.toContain('Фундамента нет')
  })

  it('Ctrl+Enter sends; Стоп is shown while a run is going', async () => {
    const { agent, el } = setup()
    const start = vi.fn().mockResolvedValue(true)
    agent.setState({ start })
    const ta = q<HTMLTextAreaElement>(el, 'Просьба агенту')!
    expect(button(el, /Отправить/)!.disabled).toBe(true) // пустое поле
    act(() => setValue(ta, 'собери вход'))
    expect(button(el, /Отправить/)!.disabled).toBe(false)
    await act(async () => {
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }))
    })
    expect(start).toHaveBeenCalledWith('собери вход')
    expect(button(el, /Стоп/)).toBeUndefined()
    const cancel = vi.fn().mockResolvedValue(undefined)
    act(() => agent.setState({ run: view({ status: 'running' }), cancel }))
    expect(button(el, /Отправить/)!.disabled).toBe(true)
    act(() => { button(el, /Стоп/)!.click() })
    expect(cancel).toHaveBeenCalled()
  })

  it('locked draft closes the field with the reason and the «Новая версия» hint', () => {
    const { tunnel, el } = setup({ locked: true, reason: 'версия одобрена' })
    expect(q(el, 'Просьба агенту')).toBeNull()
    expect(el.textContent).toContain('версия одобрена')
    expect(el.textContent).toContain('нажмите «Новая версия»')
    act(() => tunnel.getState().startNewVersion())
    expect(q(el, 'Просьба агенту')).not.toBeNull()
  })

  it('Руками hides the agent field, findings stay', () => {
    const { el } = setup({ withBuild: true })
    expect(q<HTMLInputElement>(el, 'Агент')!.checked).toBe(true)
    expect(q(el, 'Просьба агенту')).not.toBeNull()
    expect(el.textContent).toContain('пустой текст')
    act(() => { q<HTMLInputElement>(el, 'Руками')!.click() })
    expect(q(el, 'Просьба агенту')).toBeNull()
    expect(el.textContent).toContain('пустой текст')
    expect(el.textContent).not.toContain('Агент появится в плане 4')
  })
})
