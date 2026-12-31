// A topic keeps the original code. Its interpretation in a lens can be lossy.
export const canvasCodes = [
  'action', 'activity', 'aim', 'argument', 'catalyst', 'closed', 'con', 'decision',
  'event', 'example', 'experience', 'feedback', 'future dev', 'good practice', 'group', 'idea',
  'implication', 'insight', 'intention', 'knowledge', 'list', 'location', 'media', 'metamap',
  'model', 'need', 'note', 'open issue', 'opportunity', 'person', 'perspective', 'platform',
  'pro', 'problem', 'process', 'project', 'question', 'reference', 'research', 'resource',
  'role', 'status', 'story', 'subject', 'task', 'tool', 'trajectory', 'wildcard',
] as const

export type CanvasCode = typeof canvasCodes[number]
