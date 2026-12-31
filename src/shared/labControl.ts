/// <reference types="vite/client" />

import type { MetaDimension } from './metacodes';

export type LabLens = 'context' | 'decisions' | 'tasks' | 'intake' | 'conflicts' | 'week' | 'impact' | 'off';
export type LabDepth = 'context' | 'architecture' | 'files' | 'code';

export type LabCommand =
  | { type: 'metacode'; dimension: MetaDimension | 'off'; value?: string }
  | { type: 'lens'; lens: LabLens; project?: string }
  | { type: 'evidence'; record: string }
  | { type: 'depth'; depth: LabDepth }
  | { type: 'view'; view: 'carpet' | 'iso' }
  | { type: 'focus'; id: string }
  | { type: 'open'; project: string; path?: string }
  | { type: 'back' }
  | { type: 'compact' }
  | { type: 'follow'; project: string }
  | { type: 'marks'; enabled: boolean }
  | { type: 'dynamics'; enabled: boolean }
  | { type: 'agents'; enabled: boolean }
  | { type: 'timeline'; enabled: boolean }
  | { type: 'pillar'; pillar: 1 | 2 | 3 | null }
  | { type: 'moment'; moment: number }
  | { type: 'commit'; commit: number }
  | { type: 'zoom'; direction: 'in' | 'out' };

export interface LabControlState {
  dimension?: MetaDimension | 'off';
  value?: string | null;
  counts?: Record<string, number>;
  lens?: LabLens;
  lensProject?: string | null;
  evidence?: string | null;
  depth?: LabDepth;
  matches?: string[];
  records?: string[];
  coverage?: 'ready' | 'partial' | 'loading' | 'unavailable';
  view: 'carpet' | 'iso';
  marks: boolean;
  dynamics?: boolean;
  agents?: boolean;
  timeline?: boolean;
  pillar?: 1 | 2 | 3 | null;
  moment?: number | null;
  moments?: number;
  commit?: number | null;
  commits?: number;
  scale?: number;
  carpetRevision?: number;
  carpetSaved?: boolean;
  focus?: string | null;
  project?: string | null;
  path?: string | null;
  dependencies?: string[];
  consumers?: string[];
}

// A fresh identity per mounted tab, including tabs duplicated by the browser.
// Keep callbacks stable (or read from refs) so a render cannot drop an ack.
export function connectLabControl(
  getState: () => LabControlState,
  apply: (command: LabCommand) => void | Promise<void>,
): () => void {
  if (!import.meta.env.DEV || !import.meta.env.LOCAL_LAB_CONTROL) return () => {};
  const tab = crypto.randomUUID();
  let ack: { id: string; ok: boolean } | undefined;
  let completed: typeof ack;
  let timer: ReturnType<typeof setTimeout>;
  let closed = false;
  let active: AbortController | undefined;

  async function poll() {
    active = new AbortController();
    const timeout = setTimeout(() => active?.abort(), 3000);
    try {
      const response = await fetch('/api/lab-control', {
        method: 'POST', cache: 'no-store', credentials: 'omit', redirect: 'error',
        headers: { 'Content-Type': 'application/json', 'X-Lab-Client': 'tab' },
        body: JSON.stringify({ tab, state: getState(), ack, resume: true }), signal: active.signal,
      });
      if (closed || !response.ok) return;
      const { id, command } = await response.json();
      if (closed) return;
      ack = undefined;
      if (!command || typeof id !== 'string') return;
      if (completed?.id === id) {
        ack = completed;
        return;
      }
      try {
        await apply(command);
        ack = { id, ok: true };
      } catch {
        ack = { id, ok: false };
      }
      completed = ack;
    } catch {
      // The local dev server can restart. Retry the ack, never the action.
    } finally {
      clearTimeout(timeout);
      if (!closed) timer = setTimeout(poll, ack ? 80 : 700);
    }
  }
  timer = setTimeout(poll, 0);
  return () => {
    closed = true;
    active?.abort();
    clearTimeout(timer);
  };
}
