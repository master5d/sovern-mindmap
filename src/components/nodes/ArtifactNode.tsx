import { useMemo, useRef, useState } from 'react';
import { NodeProps } from '@xyflow/react';
import type { ArtifactNode as ArtifactNodeType } from '../../types';
import { useThemeStore } from '../../store/useThemeStore';
import { useWorkflowStore, withoutHistory } from '../../store/useWorkflowStore';
import { CAPTURE_LIB_SRC, CAPTURE_LISTENER_JS, requestCapture } from '../../utils/artifactCapture';
import { loadVibeRefs, type VibeRefOption, type VibeRefsResult } from '../../hooks/vibeRefsCache';

const STATUS_DOT: Record<string, string> = {
  pending: 'bg-amber-500', // nosemgrep
  approved: 'bg-green-500', // nosemgrep
  rejected: 'bg-red-500', // nosemgrep
};

/** Patches this node's data.status (and optionally exportedTo) without polluting undo history. */
function patchNodeStatus(nodeId: string, patch: Record<string, unknown>): void {
  const { nodes, setNodes } = useWorkflowStore.getState();
  withoutHistory(() => {
    setNodes(
      nodes.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n)) as typeof nodes,
    );
  });
}

/** Данные приходят с диска (доска сохраняется в JSON): нечисло не должно ронять шапку ноды. */
const fmt = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n.toFixed(2) : '?');

const refText = (r: VibeRefOption) => `${r.ref}${r.label ? ` · ${r.label}` : ''}${r.size != null ? ` (${r.size})` : ''}`;
const refTitle = (r: VibeRefOption) =>
  `${r.kind === 'selection' ? 'selection center' : 'cluster center'}${r.radius_p90 != null ? `, radius_p90 ${r.radius_p90.toFixed(2)}` : ''}`;

export function ArtifactNode({ id, data }: NodeProps<ArtifactNodeType>) {
  const resolved = useThemeStore((s) => s.resolved);
  const [exportedTo, setExportedTo] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [vibeBusy, setVibeBusy] = useState(false);
  const vibeBusyRef = useRef(false); // защита от второго запуска до перерисовки
  const [refs, setRefs] = useState<VibeRefsResult | 'error' | null>(null);
  const status = data.status ?? 'pending';

  const srcDoc = useMemo(() => {
    return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="/desops/tokens.css">
  <script src="https://cdn.tailwindcss.com"></script>
  <script>
    tailwind.config = {
      theme: {
        extend: {
          colors: {
            primary: 'var(--color-primary)',
            secondary: 'var(--color-secondary)',
            accent: 'var(--color-accent)',
            background: 'var(--color-background)',
            surface: 'var(--color-surface)',
            'text-primary': 'var(--color-text-primary)',
            'text-secondary': 'var(--color-text-secondary)',
          },
        },
      },
    };
  </script>
</head>
<body data-theme="${resolved}" class="${resolved === 'dark' ? 'dark ' : ''}p-4 bg-background text-text-primary min-h-screen">
  <div id="root"></div>
  <script crossorigin src="https://unpkg.com/react@18/umd/react.development.js"></script>
  <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.development.js"></script>
  <script crossorigin src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
  <script src="${CAPTURE_LIB_SRC}"></script>
  <script>${CAPTURE_LISTENER_JS}</script>
  <script type="text/babel" data-type="module">
    ${(data.code || 'const App = () => <div>No code provided</div>;').replace(/<\/script>/gi, '<\\/script>')}
    const root = ReactDOM.createRoot(document.getElementById('root'));
    root.render(React.createElement(App));
  </script>
</body>
</html>
    `;
  }, [data.code, resolved]);

  /** Центры мудборда грузятся лениво — по наведению/фокусу на меню (общий кэш, не по запросу на ноду). */
  function ensureRefs() {
    loadVibeRefs().then(setRefs, () => setRefs('error'));
  }

  /** Вайб-чек: снимок изнутри iframe → POST /api/artifacts/vibe → бейдж. Прибор, не судья: решение не трогаем. */
  async function runVibe(ref: string) {
    if (vibeBusyRef.current) return;
    vibeBusyRef.current = true;
    setVibeBusy(true);
    setError(null);
    try {
      const png = await requestCapture(iframeRef.current);
      const res = await fetch('/api/artifacts/vibe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ artifactId: data.artifactId, ref, png }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.vibe) {
        setError(`Vibe failed: ${body?.error ?? `HTTP ${res.status}`}`);
        return;
      }
      patchNodeStatus(id, { vibe: body.vibe });
    } catch (err) {
      setError(`Vibe failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      vibeBusyRef.current = false;
      setVibeBusy(false);
    }
  }

  /** POST the review decision; only patch node status after a confirmed ok response.
   * Approve+projectDir writes ONE ledger entry via /export (server fills
   * variant_group + exportedTo); /decision remains for reject, plain approve,
   * and the export-failure fallback (approved-not-exported). */
  async function decide(e: React.MouseEvent, decision: 'approved' | 'rejected') {
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      let newExportedTo: string | undefined;
      if (decision === 'approved' && data.projectDir) {
        const exportRes = await fetch('/api/artifacts/export', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            artifactId: data.artifactId,
            projectDir: data.projectDir,
            name: data.name ?? data.artifactId,
          }),
        }).catch(() => null);
        if (exportRes?.ok) {
          newExportedTo = (await exportRes.json())?.path;
        } else {
          // export failed — record the approve alone (single fallback write)
          console.warn(`artifact export failed: HTTP ${exportRes?.status ?? 'network'}`);
          const res = await fetch('/api/artifacts/decision', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              artifactId: data.artifactId,
              decision,
              name: data.name,
              variant_group: data.variantGroup,
            }),
          });
          if (!res.ok) {
            console.warn(`artifact decision failed: HTTP ${res.status}`);
            setError(`Decision failed (HTTP ${res.status}) — retry`);
            return;
          }
          setError('Export failed — approved, not exported');
        }
      } else {
        const res = await fetch('/api/artifacts/decision', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            artifactId: data.artifactId,
            decision,
            name: data.name,
            variant_group: data.variantGroup,
          }),
        });
        if (!res.ok) {
          console.warn(`artifact decision failed: HTTP ${res.status}`);
          setError(`Decision failed (HTTP ${res.status}) — retry`);
          return;
        }
      }
      setExportedTo(newExportedTo);
      patchNodeStatus(id, { status: decision, ...(newExportedTo ? { exportedTo: newExportedTo } : {}) });
    } catch (err) {
      // network failure — nothing recorded, keep pending and allow retry
      console.warn('artifact decision failed:', err);
      setError('Decision failed (network) — retry');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-surface-container rounded-xl shadow-lg border border-outline-variant overflow-hidden flex flex-col" style={{ width: 600, height: 400 }}>
      <div
        className="bg-surface-container-highest px-3 py-1 border-b border-outline-variant text-xs font-mono text-on-surface-variant flex items-center justify-between gap-2"
        title={exportedTo ?? data.exportedTo as string | undefined}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className={`inline-block h-2 w-2 rounded-full shrink-0 ${STATUS_DOT[status] ?? STATUS_DOT.pending}`} />
          <span className="truncate">{data.name ?? 'Artifact'}</span>
          {data.variantGroup && (
            <span className="px-1.5 py-0.5 rounded bg-surface-container-high text-[10px] shrink-0">
              {data.variantGroup}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <select
            data-testid="vibe-select"
            aria-label="Vibe-check this artifact against a moodboard center"
            title="Vibe-check: screenshot this node and compare it with a moodboard center. An instrument, not a judge."
            value=""
            disabled={vibeBusy}
            onMouseEnter={ensureRefs}
            onFocus={ensureRefs}
            onChange={(e) => {
              if (e.target.value) void runVibe(e.target.value);
            }}
            className="nodrag nopan px-1 py-0.5 rounded bg-surface-container-high text-[10px] max-w-28 disabled:opacity-50"
          >
            <option value="" disabled>{vibeBusy ? 'vibe…' : 'vibe ▾'}</option>
            {refs === 'error' && <option value="" disabled>centers unavailable</option>}
            {refs && refs !== 'error' && refs.refs.length === 0 && <option value="" disabled>no moodboard centers</option>}
            {refs && refs !== 'error' && refs.refs.map((r) => (
              <option key={r.ref} value={r.ref} title={refTitle(r)}>{refText(r)}</option>
            ))}
          </select>
          {data.vibe && (
            // Прибор, а не судья: нейтральная плашка (не зелёная/красная — рядом Approve/Reject), не кнопка.
            <span
              data-testid="vibe-badge"
              data-verdict={data.vibe.verdict}
              title={`Vibe-check vs ${data.vibe.ref} (${data.vibe.view}): distance ${fmt(data.vibe.dist)} vs radius_p90 ${fmt(data.vibe.radius_p90)}. Instrument, not a judge: the threshold is not calibrated against Design Review yet.`}
              className="px-1.5 py-0.5 rounded bg-surface-container-high text-[10px] shrink-0"
            >
              vibe {data.vibe.verdict} · {fmt(data.vibe.dist)}/{fmt(data.vibe.radius_p90)}
            </span>
          )}
          {error && (
            <span className="text-red-500 text-[10px] truncate max-w-48" title={error}> {/* nosemgrep */}
              {error}
            </span>
          )}
          {status === 'pending' && (
            <>
              <button
                type="button"
                onClick={(e) => decide(e, 'approved')}
                disabled={busy}
                className={/* nosemgrep */ "nodrag nopan px-2 py-0.5 rounded bg-green-600/20 text-green-500 hover:bg-green-600/30 disabled:opacity-50"}
              >
                ✓ Approve
              </button>
              <button
                type="button"
                onClick={(e) => decide(e, 'rejected')}
                disabled={busy}
                className={/* nosemgrep */ "nodrag nopan px-2 py-0.5 rounded bg-red-600/20 text-red-500 hover:bg-red-600/30 disabled:opacity-50"}
              >
                ✗ Reject
              </button>
            </>
          )}
        </div>
      </div>
      <iframe
        ref={iframeRef}
        srcDoc={srcDoc}
        className="flex-1 w-full h-full bg-white"
        sandbox="allow-scripts"
      />
    </div>
  );
}
