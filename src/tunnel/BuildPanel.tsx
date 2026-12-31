// Панель «Сборка»: правая колонка, когда на холсте ничего не выбрано.
// Переключатель «Агент | Руками» (агент — AgentPanel), список находок validate с переходом к блоку/связи
// и история снимков (HistoryPanel) — в обоих режимах.

import { useContext, useMemo, useState } from 'react'
import { useStore } from 'zustand'
import type { Selection, TunnelStore } from './store'
import { findingsByTarget } from './model'
import type { Finding, TunnelDoc } from './types'
import type { AgentStore, BuildMode } from './agent'
import { AgentContext, AgentPanel } from './AgentPanel'
import { HistoryPanel } from './HistoryPanel'

export const AGENT_UNAVAILABLE = 'Агент недоступен на этой странице — правка руками'

function targetOf(f: Finding, doc: TunnelDoc): Selection {
  const by = findingsByTarget([f])
  for (const idx of Object.keys(by.relations)) {
    if (doc.relations[Number(idx)]) return { kind: 'relation', id: idx }
  }
  const block = Object.keys(by.blocks).find(b => b in doc.blocks)
  return block ? { kind: 'block', id: block } : null
}

function FindingRow({ f, severity, target, onGo }: {
  f: Finding; severity: 'error' | 'warning'; target: Selection; onGo: (s: NonNullable<Selection>) => void
}) {
  const body = (
    <>
      <span className={`tp-finding__mark tp-finding__mark--${severity}`} aria-hidden="true" />
      <span className="tp-finding__text">
        <span className="tp-finding__detail">{f.detail}</span>
        <span className="tp-finding__meta">{f.where ? `${f.code} · ${f.where}` : f.code}</span>
      </span>
    </>
  )
  return (
    <li>
      {target ? (
        <button type="button" className="tp-finding tp-finding--link" onClick={() => onGo(target)}>{body}</button>
      ) : (
        <div className="tp-finding">{body}</div>
      )}
    </li>
  )
}

function ModeSwitch({ mode, setMode }: { mode: BuildMode; setMode: (m: BuildMode) => void }) {
  return (
    <div className="tp-seg" role="radiogroup" aria-label="Режим сборки">
      <label className="tp-seg__item">
        <input
          type="radio" name="tunnel-build-mode" aria-label="Агент"
          checked={mode === 'agent'} onChange={() => setMode('agent')}
        />
        <span>Агент</span>
      </label>
      <label className="tp-seg__item">
        <input
          type="radio" name="tunnel-build-mode" aria-label="Руками"
          checked={mode === 'hand'} onChange={() => setMode('hand')}
        />
        <span>Руками</span>
      </label>
    </div>
  )
}

const HAND_HINT = 'Выберите блок или связь на холсте; новые блоки добавляются из палитры.'

/** Режим — в store агента: клик по блоку размонтирует «Сборку», выбранное «Руками» не сбрасывается. */
function AgentBuild({ agent, store }: { agent: AgentStore; store: TunnelStore }) {
  const mode = useStore(agent, s => s.mode)
  return (
    <>
      <ModeSwitch mode={mode} setMode={agent.getState().setMode} />
      {mode === 'agent' ? <AgentPanel agent={agent} tunnel={store} /> : <p className="tp-hint">{HAND_HINT}</p>}
    </>
  )
}

function NoAgentBuild() {
  const [mode, setMode] = useState<BuildMode>('agent')
  return (
    <>
      <ModeSwitch mode={mode} setMode={setMode} />
      <p className="tp-hint">{mode === 'agent' ? AGENT_UNAVAILABLE : HAND_HINT}</p>
    </>
  )
}

export function BuildPanel({ store }: { store: TunnelStore }) {
  const findings = useStore(store, s => s.findings)
  const doc = useStore(store, s => s.doc)
  const agent = useContext(AgentContext)

  const rows = useMemo(() => [
    ...findings.errors.map(f => ({ f, severity: 'error' as const })),
    ...findings.warnings.map(f => ({ f, severity: 'warning' as const })),
  ], [findings])

  return (
    <div className="tp-panel">
      <div className="tp-head"><h2 className="tp-title">Сборка</h2></div>
      {agent ? <AgentBuild agent={agent} store={store} /> : <NoAgentBuild />}
      <h3 className="tp-section">Находки</h3>
      {rows.length === 0 ? (
        <p className="tp-hint">Находок нет</p>
      ) : (
        <>
          <p className="tp-hint">{`Ошибок: ${findings.errors.length} · предупреждений: ${findings.warnings.length}`}</p>
          <ul className="tp-findings">
            {rows.map(({ f, severity }, i) => (
              <FindingRow
                key={`${severity}-${i}`} f={f} severity={severity} target={targetOf(f, doc)}
                onGo={sel => store.getState().select(sel)}
              />
            ))}
          </ul>
        </>
      )}
      <h3 className="tp-section">История</h3>
      <HistoryPanel store={store} />
    </div>
  )
}
