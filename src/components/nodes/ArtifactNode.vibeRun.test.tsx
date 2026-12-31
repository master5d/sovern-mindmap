import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import type { ReactElement } from 'react';
import type { NodeProps } from '@xyflow/react';

vi.mock('../../utils/artifactCapture', async (orig) => {
  const m = await orig<typeof import('../../utils/artifactCapture')>();
  return { ...m, requestCapture: vi.fn() };
});

import { ArtifactNode } from './ArtifactNode';
import { requestCapture, CAPTURE_LIB_SRC } from '../../utils/artifactCapture';
import { resetVibeRefsCache } from '../../hooks/vibeRefsCache';
import type { ArtifactNode as ArtifactNodeType } from '../../types';
import { useThemeStore } from '../../store/useThemeStore';
import { useWorkflowStore } from '../../store/useWorkflowStore';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// Кнопка вайб-чека на ноде: выбор центра → снимок изнутри iframe → POST /api/artifacts/vibe → бейдж.
// Прибор, а не судья: меню не трогает Approve/Reject и журнал решений.
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const REFS = {
  ok: true,
  refs: [
    { ref: 'c0', kind: 'cluster', label: 'Путешествие', size: 135, radius_p90: 0.53 },
    { ref: 'c1', kind: 'cluster', label: null, size: 143, radius_p90: 0.42 },
    { ref: 'sel-1a2b3c4d5e6f', kind: 'selection', label: null, size: null, radius_p90: 0.3 },
  ],
};
const VIBE = { ts: '2026-10-31T16:00:00.000Z', verdict: 'edge', dist: 0.47, radius_p90: 0.42, ref: 'c1', view: 'both' };

function mount(ui: ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(ui));
  return { container, cleanup: () => { act(() => root.unmount()); container.remove(); } };
}
function makeProps(data: Partial<ArtifactNodeType['data']> = {}): NodeProps<ArtifactNodeType> {
  return {
    id: 'artifact-1', type: 'artifact',
    data: { artifactId: 'a1', code: 'const App = () => <div>hi</div>;', status: 'pending', ...data },
    selected: false, dragging: false, isConnectable: true, zIndex: 0,
    positionAbsoluteX: 0, positionAbsoluteY: 0, width: 600, height: 400,
  } as unknown as NodeProps<ArtifactNodeType>;
}
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response;
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); }); };
const select = (c: HTMLElement) => c.querySelector('[data-testid="vibe-select"]') as HTMLSelectElement;
const badge = (c: HTMLElement) => c.querySelector('[data-testid="vibe-badge"]') as HTMLElement | null;
const hover = (el: HTMLElement) => act(() => { el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });
async function choose(el: HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
}

describe('ArtifactNode vibe-check menu', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let captureMock: ReturnType<typeof vi.fn>;
  let handlers: { refs: () => Response | Promise<Response>; vibe: (init?: RequestInit) => Response | Promise<Response> };

  beforeEach(() => {
    useThemeStore.setState({ mode: 'dark', resolved: 'dark' });
    useWorkflowStore.setState({
      nodes: [{ id: 'artifact-1', type: 'artifact', position: { x: 0, y: 0 }, data: { artifactId: 'a1', code: '', status: 'pending' } }] as any,
      edges: [],
    });
    resetVibeRefsCache();
    handlers = { refs: () => json(REFS), vibe: () => json({ ok: true, vibe: VIBE }) };
    fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/artifacts/vibe-refs') return handlers.refs();
      if (url === '/api/artifacts/vibe') return handlers.vibe(init);
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    captureMock = requestCapture as unknown as ReturnType<typeof vi.fn>;
    captureMock.mockReset();
    captureMock.mockResolvedValue(PNG);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('keeps the sandbox exactly allow-scripts and wires the capture library and listener before the artifact code', () => {
    const { container, cleanup } = mount(<ArtifactNode {...makeProps()} />);
    const f = container.querySelector('iframe')!;
    expect(f.getAttribute('sandbox')).toBe('allow-scripts'); // allow-same-origin не добавляем — это и есть смысл схемы
    const doc = f.getAttribute('srcdoc') ?? f.srcdoc;
    const lib = doc.indexOf(`<script src="${CAPTURE_LIB_SRC}">`);
    const listener = doc.indexOf("'mm:capture'");
    const app = doc.indexOf('<script type="text/babel"');
    expect(lib).toBeGreaterThan(-1);
    expect(listener).toBeGreaterThan(lib);
    expect(app).toBeGreaterThan(listener);
    cleanup();
  });

  it('does not touch the network until the menu is used (many nodes on a board)', async () => {
    const { cleanup } = mount(<ArtifactNode {...makeProps()} />);
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    cleanup();
  });

  it('loads the centers on hover and lists them with label, size and radius', async () => {
    const { container, cleanup } = mount(<ArtifactNode {...makeProps()} />);
    hover(select(container));
    await settle();
    const opts = [...select(container).querySelectorAll('option')].filter((o) => o.value);
    expect(opts.map((o) => o.value)).toEqual(['c0', 'c1', 'sel-1a2b3c4d5e6f']);
    expect(opts[0].textContent).toContain('Путешествие');
    expect(opts[0].textContent).toContain('135');
    expect(opts[0].title).toContain('0.53');
    expect(opts[2].textContent).toContain('sel-1a2b3c4d5e6f');
    cleanup();
  });

  it('also loads on keyboard focus', async () => {
    const { container, cleanup } = mount(<ArtifactNode {...makeProps()} />);
    await act(async () => { select(container).focus(); });
    await settle();
    expect(fetchMock).toHaveBeenCalledWith('/api/artifacts/vibe-refs');
    cleanup();
  });

  it('captures the iframe, posts {artifactId, ref, png} and shows the badge — decision untouched', async () => {
    const { container, cleanup } = mount(<ArtifactNode {...makeProps()} />);
    hover(select(container));
    await settle();
    await choose(select(container), 'c1');
    expect(captureMock).toHaveBeenCalledTimes(1);
    expect(captureMock.mock.calls[0][0]).toBe(container.querySelector('iframe'));
    const post = fetchMock.mock.calls.find((c) => c[0] === '/api/artifacts/vibe')!;
    expect((post[1] as RequestInit).method).toBe('POST');
    expect(JSON.parse((post[1] as RequestInit).body as string)).toEqual({ artifactId: 'a1', ref: 'c1', png: PNG });
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/decision') || String(c[0]).includes('/export'))).toBe(false);
    // Бейдж рисуется из data.vibe, который React Flow подставляет из стора (рендер бейджа — в ArtifactNode.vibe.test.tsx);
    // контракт этой ноды — пропатчить data.vibe в сторе, не трогая статус решения.
    expect(useWorkflowStore.getState().nodes[0].data).toMatchObject({ status: 'pending', vibe: VIBE });
    expect(container.textContent).toContain('Approve');
    expect(container.textContent).toContain('Reject');
    cleanup();
  });

  it('resets the menu after a run so the same center can be checked again', async () => {
    const { container, cleanup } = mount(<ArtifactNode {...makeProps()} />);
    hover(select(container));
    await settle();
    await choose(select(container), 'c1');
    expect(select(container).value).toBe('');
    await choose(select(container), 'c1');
    expect(captureMock).toHaveBeenCalledTimes(2);
    cleanup();
  });

  it('shows the capture failure and posts nothing', async () => {
    captureMock.mockRejectedValueOnce(new Error('capture timed out — is the node in view? Pan it into view and retry'));
    const { container, cleanup } = mount(<ArtifactNode {...makeProps()} />);
    hover(select(container));
    await settle();
    await choose(select(container), 'c0');
    expect(container.textContent).toContain('Vibe failed');
    expect(container.textContent).toContain('in view');
    expect(fetchMock.mock.calls.some((c) => c[0] === '/api/artifacts/vibe')).toBe(false);
    expect(badge(container)).toBeNull();
    expect(select(container).disabled).toBe(false);
    cleanup();
  });

  it.each([
    ['the server explains (502)', () => json({ ok: false, error: 'vibe check failed: beast down' }, 502), 'beast down'],
    ['the server says nothing useful', () => json({}, 500), 'HTTP 500'],
    ['the body is not JSON', () => ({ ok: false, status: 502, json: async () => { throw new Error('bad json'); } }) as unknown as Response, 'HTTP 502'],
  ])('shows a failure when %s and keeps the old state', async (_n, vibeResp, expected) => {
    handlers.vibe = vibeResp;
    const { container, cleanup } = mount(<ArtifactNode {...makeProps()} />);
    hover(select(container));
    await settle();
    await choose(select(container), 'c0');
    expect(container.textContent).toContain('Vibe failed');
    expect(container.textContent).toContain(expected);
    expect(badge(container)).toBeNull();
    expect(select(container).disabled).toBe(false);
    cleanup();
  });

  it('shows a network failure of the post too', async () => {
    handlers.vibe = () => { throw new Error('socket hang up'); };
    const { container, cleanup } = mount(<ArtifactNode {...makeProps()} />);
    hover(select(container));
    await settle();
    await choose(select(container), 'c0');
    expect(container.textContent).toContain('socket hang up');
    cleanup();
  });

  it('is disabled while a run is in flight and does not start a second one', async () => {
    let release!: (v: string) => void;
    captureMock.mockReturnValueOnce(new Promise<string>((r) => { release = r; }));
    const { container, cleanup } = mount(<ArtifactNode {...makeProps()} />);
    hover(select(container));
    await settle();
    await choose(select(container), 'c0');
    expect(select(container).disabled).toBe(true);
    expect(select(container).textContent).toContain('vibe…');
    await choose(select(container), 'c1'); // игнорируется
    expect(captureMock).toHaveBeenCalledTimes(1);
    await act(async () => { release(PNG); });
    await settle();
    expect(select(container).disabled).toBe(false);
    expect(useWorkflowStore.getState().nodes[0].data).toMatchObject({ vibe: VIBE });
    cleanup();
  });

  it.each([
    ['an empty index', () => json({ ok: true, refs: [], reason: 'mood index not found' }), /no moodboard centers/i],
    ['a failing list request', () => { throw new Error('offline'); }, /unavailable/i],
  ])('explains %s inside the menu and offers nothing to pick', async (_n, refsResp, text) => {
    handlers.refs = refsResp as any;
    const { container, cleanup } = mount(<ArtifactNode {...makeProps()} />);
    hover(select(container));
    await settle();
    const real = [...select(container).querySelectorAll('option')].filter((o) => o.value);
    expect(real).toEqual([]);
    expect(select(container).textContent).toMatch(text);
    expect(captureMock).not.toHaveBeenCalled();
    cleanup();
  });

  it('is available on a decided artifact too (instrument, not a gate)', () => {
    const { container, cleanup } = mount(<ArtifactNode {...makeProps({ status: 'approved' })} />);
    expect(select(container)).toBeTruthy();
    cleanup();
  });
});
