
export interface ButtonDoc {
  id: string
  kind: string
  label?: Record<string, string>
  url?: string | null
  tunnel?: string | null
  [k: string]: unknown
}

export interface BlockDoc {
  id: string
  type: string
  content?: Record<string, Record<string, string[]>>
  buttons?: ButtonDoc[]
  params?: Record<string, unknown>
  note?: string | null
  stage?: string | null
  entry?: boolean
  [k: string]: unknown
}

export interface RelationDoc {
  from_block: string
  condition: string
  from_button?: string | null
  to_block?: string | null
  to_tunnel?: string | null
  branch?: string | null
  [k: string]: unknown
}

export interface TunnelDoc {
  id: string
  name?: string
  status?: string
  version?: number
  entry?: string
  blocks: Record<string, BlockDoc>
  relations: RelationDoc[]
  [k: string]: unknown
}

export interface Finding {
  code: string
  where: string
  detail: string
}

export type Layout = Record<string, [number, number]>


export type RunStatus = 'running' | 'done' | 'failed' | 'conflict' | 'cancelled' | 'limit'

export interface RunEvent {
  seq: number
  kind: 'step' | 'tool' | 'write' | 'warning' | 'error' | 'final'
  text: string
  /** Блоки, которых коснулся шаг (write/tool). */
  blocks?: string[]
  /** Номер снимка, записанного шагом (write/final). */
  snapshot?: number | null
  [k: string]: unknown
}

export interface PlanStep {
  text: string
  done: boolean
}

export interface RunSummary {
  text: string
  snapshot?: number | null
  blocks_added?: number
  blocks_removed?: number
  relations_added?: number
  relations_removed?: number
}

export interface RunView {
  run_id: string
  slug: string
  status: RunStatus
  request: string
  plan: PlanStep[]
  events: RunEvent[]
  last_seq: number
  summary: RunSummary | null
  snapshot_before: number | null
  snapshot_after: number | null
  /** sha черновика после последней своей записи прогона (до прогона, если записей нет); откат идёт поверх него. */
  sha_after: string | null
  tokens: { prompt: number; completion: number } | null
  duration_s: number
  pool: string
  foundation: string | null
}

/** Строка истории снимков (новые сверху); `by: 'agent'` — только у снимков агента, иначе ключа нет. */
export interface SnapshotRow {
  n: number
  ts: string
  blocks?: number
  relations?: number
  error?: string
  by?: 'agent'
}

export interface GraphPayload {
  slug: string
  version: number | null
  sha: string | null
  snapshot: number | null
  approval: 'none' | 'waiting' | 'stale' | 'approved'
  readonly: boolean
  reason: string
  /** true — черновика нет и показана последняя опубликованная версия vN (ключа может не быть у старого сервера). */
  no_draft?: boolean
  tunnel: TunnelDoc
  layout: Layout
  validate: { ok: boolean; errors: Finding[]; warnings: Finding[] }
  vocabulary: {
    block_types: string[]
    conditions: string[]
    button_kinds: string[]
    stages: string[]
    delay_kinds: string[]
    actions: string[]
    ask_types: string[]
    /** Каналы ядра; у старого сервера поля нет — панель берёт запасной список. */
    channels?: string[]
  }
}
