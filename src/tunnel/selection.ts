// Выбор на холсте: чистые функции, чтобы идентичность выбранного не зависела от React Flow.
// Индекс связи — не идентичность: он сдвигается при удалении, отмене и removeBlocks.

import type { Selection } from './store'
import type { RelationDoc } from './types'

const relKey = (r: RelationDoc) =>
  [r.from_block, r.to_block ?? '', r.from_button ?? '', r.condition].join('|')

// Выбранная связь после смены doc.relations: идёт за своим содержимым на новый индекс;
// правка на месте (setRelation: те же позиции, остальные связи не тронуты) выбор сохраняет;
// иначе связи больше нет — выбор снимается (чужая связь с тем же индексом его не наследует).
export function reconcileRelationSelection(
  prev: RelationDoc[], next: RelationDoc[], selected: Selection,
): Selection {
  if (!selected || selected.kind !== 'relation') return selected
  const idx = Number(selected.id)
  const was = prev[idx]
  if (!Number.isInteger(idx) || !was) return null
  const key = relKey(was)
  const moved = next.findIndex(r => relKey(r) === key)
  if (moved >= 0) return moved === idx ? selected : { kind: 'relation', id: String(moved) }
  if (next.length === prev.length && next[idx] && prev.every((r, i) => i === idx || relKey(r) === relKey(next[i]))) {
    return selected
  }
  return null
}

export function selectionFromFlow(nodeIds: string[], edgeIds: string[]): Selection {
  if (nodeIds.length === 1 && edgeIds.length === 0) return { kind: 'block', id: nodeIds[0] }
  if (edgeIds.length === 1 && nodeIds.length === 0) return { kind: 'relation', id: edgeIds[0].slice(1) }
  return null
}

// Единый источник — store.selected. Выбор в самом flow сохраняется, пока он не противоречит store
// (мультивыбор store выразить не может и пишет null — это не повод его сбрасывать);
// иначе flow приводится к store.selected.
export function resolveFlowSelection(
  selected: Selection, flowNodeIds: string[], flowEdgeIds: string[],
): { nodes: Set<string>; edges: Set<string> } {
  const fromFlow = selectionFromFlow(flowNodeIds, flowEdgeIds)
  if (fromFlow?.kind === selected?.kind && fromFlow?.id === selected?.id) {
    return { nodes: new Set(flowNodeIds), edges: new Set(flowEdgeIds) }
  }
  return {
    nodes: new Set(selected?.kind === 'block' ? [selected.id] : []),
    edges: new Set(selected?.kind === 'relation' ? [`r${selected.id}`] : []),
  }
}

// Латинская буква берётся из e.key (AZERTY/Dvorak), на нелатинской раскладке — из физической клавиши e.code.
export function shortcutKey(e: Pick<KeyboardEvent, 'key' | 'code'>): string {
  const k = e.key.toLowerCase()
  if (/^[a-z]$/.test(k)) return k
  const m = /^Key([A-Z])$/.exec(e.code)
  return m ? m[1].toLowerCase() : k
}
