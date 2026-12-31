
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './tunnel.css'
import { createTunnelStore } from './store'
import { createAgentStore } from './agent'
import { TunnelEditor } from './TunnelEditor'
import type { Urls } from './api'

// Ключи dataset: data-new-draft → newDraft. В сообщении об ошибке — имя атрибута, как на странице.
const REQUIRED = ['slug', 'graph', 'draft', 'layout', 'agent', 'snapshots', 'restore', 'newDraft'] as const
const attrName = (key: string) => `data-${key.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e))

// Пустой экран при исключении хуже любого сообщения: ошибка показывается прямо в точке монтирования.
// Цвета — только переменные --te-* из tunnel.css (класс tunnel-editor их объявляет).
export function FatalMessage({ message }: { message: string }) {
  return (
    <div className="tunnel-editor tunnel-editor--fatal" role="alert">
      <p className="tunnel-fatal__title">{`редактор упал: ${message}`}</p>
      <p className="tunnel-fatal__hint">Перезагрузите страницу. Если ошибка повторится — сообщите её текст.</p>
    </div>
  )
}

export class EditorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null }

  static getDerivedStateFromError(error: unknown): { error: unknown } {
    // throw null/undefined тоже ошибка: маркер отличает «упало» от «не падало».
    return { error: error ?? new Error('неизвестная ошибка') }
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('tunnel editor crashed', error, info.componentStack)
  }

  render(): ReactNode {
    if (this.state.error !== null) return <FatalMessage message={errorText(this.state.error)} />
    return this.props.children
  }
}

// Режим «библиотека» (шаблон корпуса только для чтения): нужны лишь slug и graph, остальных адресов нет.
const LIBRARY_REQUIRED = ['slug', 'graph'] as const

function mountLibrary(el: HTMLElement): void {
  for (const name of LIBRARY_REQUIRED) {
    if (!el.dataset[name]) {
      el.textContent = `редактор: нет ${attrName(name)}`
      return
    }
  }
  const store = createTunnelStore({ graph: el.dataset.graph! }, { library: true })
  el.textContent = ''
  const root = createRoot(el)
  root.render(<EditorBoundary><TunnelEditor store={store} /></EditorBoundary>)
  store.getState().load().catch((e: unknown) => {
    console.error('tunnel editor load failed', e)
    root.render(<FatalMessage message={errorText(e)} />)
  })
}

export function mount(el: HTMLElement): void {
  const mode = el.dataset.mode
  if (mode === 'library') { mountLibrary(el); return }
  if (mode) {
    el.textContent = `редактор: неизвестный data-mode: ${mode}`
    return
  }
  for (const name of REQUIRED) {
    if (!el.dataset[name]) {
      el.textContent = `редактор: нет ${attrName(name)}`
      return
    }
  }
  const urls: Urls = {
    graph: el.dataset.graph!,
    draft: el.dataset.draft!,
    layout: el.dataset.layout!,
    agent: el.dataset.agent!,
    snapshots: el.dataset.snapshots!,
    restore: el.dataset.restore!,
    newDraft: el.dataset.newDraft!,
  }
  const store = createTunnelStore(urls)
  const agent = createAgentStore(urls, store)
  el.textContent = ''
  const root = createRoot(el)
  root.render(<EditorBoundary><TunnelEditor store={store} agent={agent} urls={urls} /></EditorBoundary>)
  // load() ловит сбои сети сам (баннер); сюда доходит только неожиданное исключение.
  store.getState().load().catch((e: unknown) => {
    console.error('tunnel editor load failed', e)
    root.render(<FatalMessage message={errorText(e)} />)
  })
}

function boot(): void {
  const el = document.getElementById('tunnel-editor')
  if (el) mount(el)
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot)
} else {
  boot()
}
