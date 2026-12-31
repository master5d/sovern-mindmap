import { describe, it, expect, beforeEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import type { ReactElement } from 'react';
import type { NodeProps } from '@xyflow/react';
import { ArtifactNode } from './ArtifactNode';
import type { ArtifactNode as ArtifactNodeType } from '../../types';
import { useThemeStore } from '../../store/useThemeStore';
import { useWorkflowStore } from '../../store/useWorkflowStore';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function mount(ui: ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(ui));
  return { container, cleanup: () => { act(() => root.unmount()); container.remove(); } };
}

function makeProps(data: Partial<ArtifactNodeType['data']>): NodeProps<ArtifactNodeType> {
  return {
    id: 'artifact-1', type: 'artifact',
    data: { artifactId: 'a1', code: 'const App = () => <div>hi</div>;', status: 'pending', ...data },
    selected: false, dragging: false, isConnectable: true, zIndex: 0,
    positionAbsoluteX: 0, positionAbsoluteY: 0, width: 600, height: 400,
  } as unknown as NodeProps<ArtifactNodeType>;
}

const vibe = (verdict: 'inside' | 'edge' | 'outside' = 'inside') =>
  ({ ts: '2026-10-30T20:00:00.000Z', verdict, dist: 0.1834, radius_p90: 0.2201, ref: 'c1', view: 'both' });
const badge = (c: HTMLElement) => c.querySelector('[data-testid="vibe-badge"]') as HTMLElement | null;

describe('ArtifactNode vibe badge', () => {
  beforeEach(() => {
    useThemeStore.setState({ mode: 'dark', resolved: 'dark' });
    useWorkflowStore.setState({
      nodes: [{ id: 'artifact-1', type: 'artifact', position: { x: 0, y: 0 }, data: { artifactId: 'a1', code: '', status: 'pending' } }] as any,
    });
  });

  it('shows no badge when there is no vibe', () => {
    const { container, cleanup } = mount(<ArtifactNode {...makeProps({})} />);
    expect(badge(container)).toBeNull();
    cleanup();
  });

  it('shows the verdict and both numbers, rounded to two places', () => {
    const { container, cleanup } = mount(<ArtifactNode {...makeProps({ vibe: vibe('inside') })} />);
    const b = badge(container)!;
    expect(b.textContent).toContain('inside');
    expect(b.textContent).toContain('0.18');
    expect(b.textContent).toContain('0.22');
    expect(b.getAttribute('data-verdict')).toBe('inside');
    cleanup();
  });

  it.each(['inside', 'edge', 'outside'] as const)('marks the %s verdict distinctly', (verdict) => {
    const { container, cleanup } = mount(<ArtifactNode {...makeProps({ vibe: vibe(verdict) })} />);
    expect(badge(container)!.getAttribute('data-verdict')).toBe(verdict);
    expect(badge(container)!.textContent).toContain(verdict);
    cleanup();
  });

  it('the tooltip names the reference and says it is an instrument, not a judge', () => {
    const { container, cleanup } = mount(<ArtifactNode {...makeProps({ vibe: vibe() })} />);
    const title = badge(container)!.getAttribute('title') ?? '';
    expect(title).toContain('c1');
    expect(title).toContain('both');
    expect(title).toMatch(/not a judge/i);
    expect(title).toMatch(/Design Review/);
    cleanup();
  });

  it.each(['approved', 'rejected'] as const)('stays visible after the decision (%s), so the verdict can be compared with it', (status) => {
    const { container, cleanup } = mount(<ArtifactNode {...makeProps({ status, vibe: vibe('outside') })} />);
    expect(badge(container)).not.toBeNull();
    expect(container.querySelector('button')).toBeNull(); // решённому артефакту кнопки по-прежнему не нужны
    cleanup();
  });

  it('does not take the place of Approve/Reject on a pending artifact, and is not a button', () => {
    const { container, cleanup } = mount(<ArtifactNode {...makeProps({ status: 'pending', vibe: vibe('edge') })} />);
    const buttons = Array.from(container.querySelectorAll('button')).map((b) => b.textContent ?? '');
    expect(buttons.some((t) => /approve/i.test(t))).toBe(true);
    expect(buttons.some((t) => /reject/i.test(t))).toBe(true);
    expect(buttons).toHaveLength(2);
    expect(badge(container)!.tagName).not.toBe('BUTTON');
    cleanup();
  });

  it('sits before the review buttons in the header', () => {
    const { container, cleanup } = mount(<ArtifactNode {...makeProps({ status: 'pending', vibe: vibe() })} />);
    const b = badge(container)!;
    const approve = Array.from(container.querySelectorAll('button')).find((x) => /approve/i.test(x.textContent ?? ''))!;
    expect(b.compareDocumentPosition(approve) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
  });
});
