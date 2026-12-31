import { useEffect, useRef } from 'react';
import { useWorkflowStore } from '../store/useWorkflowStore';
import { loadBoardsRegistry } from '../utils/boardStorage';
import { fromJSONCanvas } from '../utils/canvasConverter';
import { POLL_MS, nextDelay } from './pollBackoff';

import type { BoardSource } from '../shared/boardSource';

/** Штамп версии борда — ТОТ ЖЕ ключ, которым сервер кэширует разбор файла
 *  (пара mtime+size, см. CacheEntry в src/mcp/boardIndex.ts). Одна функция на
 *  клиентскую сторону, чтобы ключ нельзя было сузить в одном месте и забыть
 *  в другом. */
const stamp = (b: { mtime: number; size: number }): string => `${b.mtime}:${b.size}`;

/**
 * Browser-режим: опрашивает /api/boards и подтягивает содержимое АКТИВНОЙ
 * живой вкладки. Сообщает об исходе первой загрузки через onFirstLoad.
 *
 * Почему индекс, а не файл: живых бордов может быть много, и поллинг каждого
 * целиком означал бы N полных файлов на каждый тик. Индекс несёт mtime —
 * перечитываем только изменившееся.
 */
export const useBoardSync = (
  onFirstLoad: (loaded: boolean) => void | Promise<void>,
  onChange?: () => void,
) => {
  /** Ключ — sourceId борда, значение — штамп (mtime, size) последнего
   *  применённого чтения. Пара, а не один mtime: сервер кэширует разбор борда
   *  ровно по этой паре (см. CacheEntry в src/mcp/boardIndex.ts). Ключуй клиент
   *  одним mtime — файл, восстановленный из бэкапа с сохранённым таймстемпом,
   *  но другого размера, промахнулся бы мимо серверного кэша (вкладка
   *  переименовалась бы по НОВОМУ содержимому), а клиент тело не перечитал бы:
   *  новое имя со старым графом. Ключи двух сторон обязаны совпадать. */
  const applied = useRef<Map<string, string>>(new Map());

  const lastRenderedTabId = useRef<string | null>(null);
  const onFirstLoadRef = useRef(onFirstLoad);
  onFirstLoadRef.current = onFirstLoad;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (import.meta.env.AGENT_BOARD) return;
    if (import.meta.env.MODE === 'demo') {
      // Pages has no board API. Restore browser state or seed the example.
      void onFirstLoadRef.current(false);
      return;
    }
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    let pending: AbortController | undefined;

    // Инвалидация привязана к СОБЫТИЮ смены активной вкладки, а не к
    // наблюдению тиком: см. комментарий у lastRenderedTabId.
    const unsubscribe = useWorkflowStore.subscribe((s, prev) => {
      if (s.activeBoardId !== prev.activeBoardId) lastRenderedTabId.current = null;
    });
    // Отступ при ошибках: упавший дев-сервер иначе опрашивается вечно
    // с базовым интервалом. Сбрасывается первым же успешным ответом.
    let delay = POLL_MS;

    const tick = async (first: boolean) => {
      let ok = true;
      let deadline: ReturnType<typeof setTimeout> | undefined;
      try {
        // Existing workspaces open locally before any network wait. Only a fresh
        // install needs the first poll to decide between live content and demo.
        if (first && (await loadBoardsRegistry())) {
          if (!alive) return;
          first = false;
          await onFirstLoadRef.current(true);
        }
        if (!alive) return;
        const controller = new AbortController();
        pending = controller;
        deadline = setTimeout(() => controller.abort(), POLL_MS);
        const { signal } = controller;
        const res = await fetch('/api/boards', { cache: 'no-store', signal });
        if (!res.ok) throw new Error(String(res.status));
        const index: BoardSource[] = JSON.parse(await res.text());
        signal.throwIfAborted();
        if (!alive) return;

        // view-first: пока пользователь редактирует руками, ничего не трогаем —
        // ни содержимое (ниже), ни список вкладок. Список — тоже: снос
        // пропавшей вкладки или переключение активной прямо под курсором во
        // время правки не менее разрушительны, чем перезапись графа.
        // applied/lastRenderedTabId НЕ трогаем — переподхватится после exitEditMode.
        if (useWorkflowStore.getState().isEditing) {
          if (first) await onFirstLoadRef.current(true);
          return; // finally{} перепланирует следующий tick
        }

        useWorkflowStore
          .getState()
          .syncFileBoards(
            index.map((b) => ({ id: b.id, name: b.name, writable: b.writable, error: b.error })),
          );

        // Живых бордов, которых больше нет в индексе, applied помнить не должен —
        // иначе Map растёт вечно на удалённые/переименованные пути.
        const liveIds = new Set(index.map((b) => b.id));
        for (const id of applied.current.keys()) {
          if (!liveIds.has(id)) applied.current.delete(id);
        }

        // Multi-board data safety: when a boards registry exists, the boards system
        // owns canvas content and a live feed renders ONLY on its own file tab
        // (kind 'file' — a live mirror of the repo file, never persisted to a board
        // key). Applying to any other tab — including the FIRST apply — is forbidden:
        // StrictMode runs the effect twice, and a stray first-apply landing after
        // initBoardsFlow flooded the active board with board.canvas content that the
        // next tab switch persisted under the board's key. Fresh installs without a
        // registry keep the legacy live-feed-as-main-canvas behavior.
        const registry = await loadBoardsRegistry();
        signal.throwIfAborted();
        if (!alive) return;
        const store = useWorkflowStore.getState();
        const active = store.boards.find((b) => b.id === store.activeBoardId);

        if (registry && active?.kind !== 'file') {
          // Don't consume `applied` — switching to a file tab must re-apply.
          if (first) await onFirstLoadRef.current(true);
          return;
        }

        // Тянем ТОЛЬКО активный борд: иначе каждый тик качает N файлов целиком.
        const target = active?.kind === 'file' && active.sourceId
          ? index.find((b) => b.id === active.sourceId)
          : index[0];
        if (!target) {
          if (first) await onFirstLoadRef.current(true);
          return;
        }
        // Борд с error — это «не смог прочитать», а не «пустой»: пустой граф
        // здесь соврал бы, что борд пуст.
        if (target.error) {
          if (first) await onFirstLoadRef.current(true);
          return;
        }
        const unchanged =
          lastRenderedTabId.current === store.activeBoardId &&
          applied.current.get(target.id) === stamp(target);
        if (unchanged) {
          if (first) await onFirstLoadRef.current(true);
          return;
        }

        const body = await fetch(`/board/${target.id}.canvas`, { cache: 'no-store', signal });
        if (!body.ok) throw new Error(String(body.status));
        const text = await body.text();
        signal.throwIfAborted();
        if (!alive) return;

        // C1: пока тело летело, активная вкладка могла смениться (или сама
        // вкладка — исчезнуть). Применять контент target'а сейчас — тот же
        // класс порчи, от которой существует StrictMode-заслон выше, только
        // через другой канал (гонка await, а не двойной рендер эффекта).
        // Перепроверяем состояние ПОСЛЕ await, а не полагаемся на active/target,
        // снятые до него — тот же приём, что switchBoard применяет к своему
        // собственному await (см. useWorkflowStore.switchBoard).
        const storeAfter = useWorkflowStore.getState();

        // F1: view-first перепроверяется ПОСЛЕ await, а не только до него.
        // Между проверкой наверху и этой строкой было ДВА await (индекс и
        // тело); пользователь, вошедший в правку, пока летело тело, иначе
        // получал setNodes/setEdges поверх своей работы — ровно то, от чего
        // заслон наверху и существует. applied/lastRenderedTabId НЕ трогаем:
        // после exitEditMode содержимое обязано подхватиться следующим тиком.
        if (storeAfter.isEditing) {
          if (first) await onFirstLoadRef.current(true);
          return;
        }

        const activeAfter = storeAfter.boards.find((b) => b.id === storeAfter.activeBoardId);
        const targetAfter = activeAfter?.kind === 'file' && activeAfter.sourceId
          ? index.find((b) => b.id === activeAfter.sourceId)
          : index[0];
        const stillTarget =
          !(registry && activeAfter?.kind !== 'file') && targetAfter?.id === target.id;
        if (!stillTarget) {
          if (first) await onFirstLoadRef.current(true);
          return; // applied/lastRenderedTabId НЕ трогаем — target не наш
        }

        // applied помечается ТОЛЬКО после успешного разбора и применения:
        // если тело битое, JSON.parse бросает исключение до этой строки, и
        // борд не должен навсегда застрять «уже применённым» без содержимого —
        // следующий тик обязан попробовать снова.
        const { nodes, edges } = fromJSONCanvas(JSON.parse(text));
        applied.current.set(target.id, stamp(target));
        lastRenderedTabId.current = storeAfter.activeBoardId;
        const s = useWorkflowStore.getState();
        s.setNodes(nodes);
        s.setEdges(edges);
        // пере-применить layout текущего вида, чтобы новые ноды встали по местам
        s.setViewMode(s.viewMode);
        if (!first) onChangeRef.current?.();
        if (first) await onFirstLoadRef.current(true);
      } catch {
        ok = false;
        if (first && alive) await onFirstLoadRef.current(false);
      } finally {
        clearTimeout(deadline);
        pending = undefined;
        delay = nextDelay(delay, ok);
        if (alive) timer = setTimeout(() => tick(false), delay);
      }
    };

    tick(true);
    return () => {
      alive = false;
      pending?.abort();
      unsubscribe();
      clearTimeout(timer);
    };
  }, []);
};
