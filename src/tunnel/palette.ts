// Палитра холста туннеля: имена цветов (var(--te-*), значения — в tunnel.css), русские подписи, чтение текста блока.

import type { BlockDoc, ButtonDoc } from './types'

export const COLOR_ERROR = 'var(--te-error)'
export const COLOR_WARNING = 'var(--te-warning)'
export const COLOR_NEUTRAL = 'var(--te-text-3)'

export const TYPE_COLORS: Record<string, string> = {
  entry: 'var(--te-type-entry)',
  message: 'var(--te-type-message)',
  delay: 'var(--te-type-delay)',
  action: 'var(--te-type-action)',
  offer: 'var(--te-type-offer)',
  ask: 'var(--te-type-ask)',
  filter: 'var(--te-type-filter)',
  deliver: 'var(--te-type-deliver)',
  wait_event: 'var(--te-type-wait_event)',
  menu: 'var(--te-type-menu)',
  split: 'var(--te-type-split)',
}

export const TYPE_LABELS: Record<string, string> = {
  message: 'Сообщение',
  ask: 'Вопрос',
  delay: 'Задержка',
  filter: 'Фильтр',
  action: 'Действие',
  deliver: 'Выдача',
  offer: 'Оффер',
  wait_event: 'Ожидание события',
  menu: 'Меню',
  split: 'Развилка',
}

/** Вход перекрывает тип: полоса входного блока всегда светлая. */
export function stripeColor(block: Pick<BlockDoc, 'type'>, isEntry: boolean): string {
  if (isEntry) return TYPE_COLORS.entry
  return TYPE_COLORS[block.type] ?? COLOR_NEUTRAL
}

export function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type
}

/** ru, en, затем прочие языки по алфавиту. */
export function orderLangs(langs: Iterable<string>): string[] {
  const all = Array.from(new Set(langs))
  const rest = all.filter(l => l !== 'ru' && l !== 'en').sort()
  return [...(all.includes('ru') ? ['ru'] : []), ...(all.includes('en') ? ['en'] : []), ...rest]
}

/** Первая строка первого непустого текста: content[канал][язык][i], язык по orderLangs. */
export function blockText(block: BlockDoc): string | null {
  const content = block.content ?? {}
  const langs = new Set<string>()
  for (const byLang of Object.values(content)) for (const l of Object.keys(byLang ?? {})) langs.add(l)
  for (const lang of orderLangs(langs)) {
    for (const byLang of Object.values(content)) {
      for (const msg of byLang?.[lang] ?? []) {
        if (typeof msg !== 'string') continue
        const line = msg.split('\n').find(s => s.trim() !== '')
        if (line !== undefined) return line.trim()
      }
    }
  }
  return null
}

export function buttonLabel(b: ButtonDoc): string {
  const label = b.label ?? {}
  for (const lang of orderLangs(Object.keys(label))) {
    if (label[lang]) return label[lang]
  }
  return b.id
}
