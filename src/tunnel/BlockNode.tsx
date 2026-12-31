// Узел холста туннеля: карточка блока с полосой типа, текстом, кнопками и ручками связей.
// Ручки: `in` (приёмник), `out` (общий источник), `btn:<id кнопки>` (источник на каждую кнопку).
// `in`/`out` — прямые дети корня карточки и сидят на её левом/правом крае; ручка кнопки — на правом крае карточки
// в строке кнопки (tunnel.css), так что ни одна не лежит поверх текста.

import { memo } from 'react'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import type { BlockDoc } from './types'
import { COLOR_ERROR, COLOR_WARNING, blockText, buttonLabel, stripeColor, typeLabel } from './palette'
import { TypeIcon } from './icons'

export interface BlockNodeFinding {
  severity: 'error' | 'warning'
  reason: string
}

export interface BlockNodeData extends Record<string, unknown> {
  block: BlockDoc
  isEntry: boolean
  finding?: BlockNodeFinding
  /** Блок из последней записи агента: обводка `--te-agent` (класс tunnel-node--agent). */
  agent?: boolean
}

export type BlockFlowNode = Node<BlockNodeData, 'block'>

function BlockNodeView({ data, selected }: NodeProps<BlockFlowNode>) {
  const { block, isEntry, finding, agent } = data
  const text = blockText(block)
  const buttons = block.buttons ?? []
  const cardStyle = finding
    ? { borderStyle: 'dashed', borderColor: finding.severity === 'error' ? COLOR_ERROR : COLOR_WARNING }
    : undefined
  return (
    <div
      className={`tunnel-block${selected ? ' tunnel-block--selected' : ''}${agent ? ' tunnel-node--agent' : ''}`}
      style={cardStyle}
    >
      <div className="tunnel-block__stripe" style={{ backgroundColor: stripeColor(block, isEntry) }} />
      <Handle type="target" position={Position.Left} id="in" className="tunnel-handle tunnel-handle--edge" />
      <Handle type="source" position={Position.Right} id="out" className="tunnel-handle tunnel-handle--edge" />
      <div className="tunnel-block__body">
        <div className="tunnel-block__head">
          <TypeIcon type={block.type} />
          <span className="tunnel-block__type">{typeLabel(block.type)}</span>
          <span className="tunnel-block__id">{block.id}</span>
        </div>
        {text === null
          ? <div className="tunnel-block__text tunnel-block__text--empty">нет текста</div>
          : <div className="tunnel-block__text">{text}</div>}
        {buttons.length > 0 && (
          <ul className="tunnel-block__buttons">
            {buttons.map(b => (
              <li key={b.id} className="tunnel-block__button">
                <span>{buttonLabel(b)}</span>
                <Handle type="source" position={Position.Right} id={`btn:${b.id}`} className="tunnel-handle tunnel-handle--edge" />
              </li>
            ))}
          </ul>
        )}
        {finding && (
          <div
            className="tunnel-block__finding"
            style={{ color: finding.severity === 'error' ? COLOR_ERROR : COLOR_WARNING }}
          >
            {finding.reason}
          </div>
        )}
      </div>
    </div>
  )
}

export const BlockNode = memo(BlockNodeView)
