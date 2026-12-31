import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useWorkflowStore as store } from '../store/useWorkflowStore';
import { useAutosave } from '../hooks/useAutosave';
import { EditModeBanner } from './EditModeBanner';
import { loadBoardContent, saveBoardsRegistry } from '../utils/persistence';

const boards = ['a', 'b'].map((id) => ({ id, name: id, kind: 'user' as const }));
const registry = { boards, activeBoardId: 'a' };
let root: Root;
const el = document.createElement('div');
function Banner() {
  return <EditModeBanner saveState={useAutosave()} />;
}
function fail(key: string) {
  const write = localStorage.setItem.bind(localStorage);
  return vi.spyOn(localStorage, 'setItem').mockImplementation(function (this: Storage, k, v) {
    if (k === key) throw new DOMException('quota', 'QuotaExceededError');
    write(k, v);
  });
}
async function click(label: string) {
  const button = Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(label));
  expect(button).toBeTruthy();
  await act(async () => button!.click());
}
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  localStorage.clear();
  await saveBoardsRegistry(registry);
  store.setState({ ...registry, nodes: [], edges: [], boardsReady: true, isEditing: false });
  store.getState().addShapeNode('server', { x: 0, y: 0 });
  root = createRoot(el);
  act(() => root.render(<Banner />));
});
afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it('Done immediately flushes the active board without writing legacy data', async () => {
  await click('Done');
  expect((await loadBoardContent('a'))?.nodes).toHaveLength(1);
  expect(localStorage.getItem('sovern-workspace')).toBeNull();
  expect(store.getState().isEditing).toBe(false);
});
it('failed autosave, Done and switch retain edits until retry', async () => {
  const spy = fail('sovern-workspace:a');
  await act(async () => vi.advanceTimersByTimeAsync(850));
  expect(el.textContent).not.toContain('Saved ✓');
  expect(el.querySelector('[role=alert]')).toBeTruthy();
  await click('Done');
  await act(async () => store.getState().switchBoard('b'));
  expect(store.getState()).toMatchObject({ activeBoardId: 'a', isEditing: true });
  spy.mockRestore();
  await click('Retry');
  expect((await loadBoardContent('a'))?.nodes).toHaveLength(1);
  expect(el.querySelector('[role=alert]')).toBeNull();
  expect(el.textContent).toContain('Saved ✓');
});
it('registry failure keeps the active board and surfaces an actionable error', async () => {
  const spy = fail('sovern-boards');
  await act(async () => store.getState().switchBoard('b'));
  expect(store.getState().activeBoardId).toBe('a');
  expect(el.querySelector('[role=alert]')).toBeTruthy();
  spy.mockRestore();
  await click('Retry');
  expect(store.getState().activeBoardId).toBe('b');
});
it('does not discard a newer edit while switching', async () => {
  await act(async () => {
    const pending = store.getState().switchBoard('b');
    store.getState().addShapeNode('server', { x: 20, y: 0 });
    await pending;
  });
  expect(store.getState().activeBoardId).toBe('a');
  expect(store.getState().nodes).toHaveLength(2);
});
it('never persists live board edits under either key', async () => {
  act(() => store.setState({ boards: [{ id: 'a', kind: 'file', name: 'file' }] }));
  await click('Done');
  expect(await loadBoardContent('a')).toBeNull();
  expect(localStorage.getItem('sovern-workspace')).toBeNull();
});

it('restores a usable local board when the active live tab disappears during quota failure', async () => {
  act(() =>
    store.setState({
      isEditing: false,
      boards: [{ id: 'a', kind: 'file', sourceId: 'old', name: 'live' }, boards[1]],
    }),
  );
  const spy = fail('sovern-boards');
  await act(async () => {
    store.getState().syncFileBoards([]);
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(store.getState().activeBoardId).toBe('b');
  expect(store.getState().nodes).toHaveLength(0);
  expect(el.querySelector('[role=alert]')).toBeTruthy();
  spy.mockRestore();
  await click('Retry');
  expect(JSON.parse(localStorage.getItem('sovern-boards')!).activeBoardId).toBe('b');
});
