import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import type { ReactElement } from 'react';
import { MatrixView } from './MatrixView';
import { TimelineView } from './TimelineView';
import { taskRange } from './taskViews';
import { KanbanBoard } from './KanbanBoard';
import { useWorkflowStore } from '../store/useWorkflowStore';
import type { BoardMeta } from '../store/useWorkflowStore';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function mount(ui: ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(ui));
  return { container, cleanup: () => { act(() => root.unmount()); container.remove(); } };
}

const ticket = {
  id: 'fb_000000000000',
  type: 'default',
  position: { x: 0, y: 0 },
  data: { label: 'ticket', status: 'idle', layer: 'infra', impact: 5, urgency: 5 },
} as any;

/** The column div is two levels up from its title <span> (span → header row → column). */
function columnByTitle(container: HTMLElement, title: string): HTMLElement {
  const titleEl = [...container.querySelectorAll('span')].find((el) => el.textContent === title)!;
  return titleEl.parentElement!.parentElement as HTMLElement;
}

/** Simulate a card drop the way KanbanBoard's onDrop reads it: text/plain payload
 *  on a fake DataTransfer, dispatched on the target column's native `drop` event. */
function dropCard(container: HTMLElement, columnTitle: string, id: string) {
  const column = columnByTitle(container, columnTitle);
  const data: Record<string, string> = { 'text/plain': id };
  const evt = new Event('drop', { bubbles: true, cancelable: true }) as any;
  evt.dataTransfer = { getData: (k: string) => data[k], setData: (k: string, v: string) => { data[k] = v; } };
  Object.defineProperty(evt, 'preventDefault', { value: vi.fn() });
  column.dispatchEvent(evt);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('KanbanBoard onDrop × запись только там, где она возможна', () => {
  it('на непишущем живом борде drop не шлёт /api/feedback/status', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const readOnly: BoardMeta = { id: 'fb-board', name: 'ghost', kind: 'file', sourceId: 'src-1', writable: false };
    useWorkflowStore.setState({ nodes: [ticket], boards: [readOnly], activeBoardId: 'fb-board' });

    const { container, cleanup } = mount(<KanbanBoard />);
    await act(async () => {
      dropCard(container, 'Готово', 'fb_000000000000');
      await Promise.resolve();
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    cleanup();
  });

  it('на писабельном борде drop шлёт boardId = sourceId активной вкладки', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue({ json: async () => ({ ok: true }) } as any);
    const writable: BoardMeta = { id: 'fb-board', name: 'live', kind: 'file', sourceId: 'src-42', writable: true };
    useWorkflowStore.setState({ nodes: [ticket], boards: [writable], activeBoardId: 'fb-board' });

    const { container, cleanup } = mount(<KanbanBoard />);
    await act(async () => {
      dropCard(container, 'Готово', 'fb_000000000000');
      await Promise.resolve();
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/feedback/status',
      expect.objectContaining({ body: expect.stringContaining('"boardId":"src-42"') }),
    );
    cleanup();
  });

  it('на непишущем борде показывает причину тостом, а не молчит', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const readOnly: BoardMeta = { id: 'fb-board', name: 'ghost', kind: 'file', sourceId: 'src-1', writable: false };
    useWorkflowStore.setState({ nodes: [ticket], boards: [readOnly], activeBoardId: 'fb-board' });

    const { container, cleanup } = mount(<KanbanBoard />);
    await act(async () => {
      dropCard(container, 'Готово', 'fb_000000000000');
      await Promise.resolve();
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(container.textContent).toContain('правки не сохраняются');
    cleanup();
  });
});

describe('Обычные узлы и тикеты на одной доске', () => {
  const garden = { ...ticket, id: 'garden', type: 'sovern', data: {
    ...ticket.data, label: 'Community garden', status: 'active', urgency: 8, impact: 10,
    dates: { start: '2027-03-01', end: '2027-04-30' },
  } };
  const soil = { ...ticket, id: 'soil', data: { ...ticket.data, label: 'Test soil' } };
  const group = { ...ticket, id: 'area_infra', data: { ...ticket.data, label: 'Group' } };
  const init = () => useWorkflowStore.setState({ nodes: [garden, soil, group, ticket], boards: [] });

  it('перенос обычной карточки меняет статус без feedback API', async () => {
    init();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container, cleanup } = mount(<KanbanBoard />);
    expect(columnByTitle(container, 'В работе').textContent).toContain('Community garden');
    expect(container.textContent).not.toContain('Group');
    await act(async () => dropCard(container, 'Готово', garden.id));
    expect(columnByTitle(container, 'Готово').textContent).toContain('Community garden');
    expect(fetchSpy).not.toHaveBeenCalled();
    cleanup();
  });

  it('матрица размещает узлы по срочности и влиянию', () => {
    init();
    const { container, cleanup } = mount(<MatrixView />);
    const chip = container.querySelector<HTMLButtonElement>('button[title^="Community garden"]')!;
    expect(chip.title).toContain('срочность 8 · влияние 10');
    expect(chip.parentElement?.style.left).toBe('70%');
    expect(container.textContent).not.toContain('Group');
    cleanup();
  });

  it('шкала разделяет интервалы и узлы без даты', () => {
    init();
    const { container, cleanup } = mount(<TimelineView />);
    expect(container.textContent).toContain('Community garden');
    expect(container.textContent).toContain('Без дат · 2');
    expect(container.textContent).toContain('Test soil');
    expect(container.textContent).not.toContain('Group');
    expect(taskRange(garden)).toEqual({ start: Date.parse('2027-03-01'), end: Date.parse('2027-04-30') });
    cleanup();
  });

  it('для тикета берёт created, для родителя без своих дат — rollup', () => {
    const start = Date.parse('2026-12-01');
    expect(taskRange({ ...ticket, data: { ...garden.data, created: '2026-12-01' } })).toEqual({ start, end: start });
    expect(taskRange({ ...soil, data: { ...soil.data, rollupDates: garden.data.dates } })).toEqual(taskRange(garden));
    expect(taskRange({ ...soil, data: { ...soil.data, dates: { end: 'invalid' } } })).toBeNull();
  });
});
