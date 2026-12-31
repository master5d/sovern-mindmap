// Shared by the local CLI bridge and the browser. Each dimension has its own vocabulary.
export const metacodes = {
  entity: [
    'action', 'activity', 'event', 'group', 'collection', 'location', 'asset', 'map', 'model',
    'note', 'person', 'platform', 'process', 'project', 'resource', 'topic', 'task', 'tool',
    'trajectory', 'unknown',
  ],
  role: [
    'goal', 'argument', 'decision', 'example', 'observation', 'feedback', 'practice', 'idea',
    'insight', 'intent', 'claim', 'need', 'opportunity', 'perspective', 'problem', 'question',
    'research', 'narrative', 'unclassified',
  ],
  status: ['closed', 'future', 'open', 'specified', 'reported_working', 'draft', 'unknown'],
  relation: ['triggers', 'opposes', 'implies', 'supports', 'cites', 'acts_as', 'depends_on', 'references', 'unknown'],
  evidence: ['direct', 'inferred', 'proposed', 'documented', 'verified', 'unknown'],
} as const;

export type MetaDimension = keyof typeof metacodes;
