export interface BoardSource {
  id: string;
  name: string;
  path: string;
  writable: boolean;
  mtime: number;
  /** Размер файла в байтах. Часть ключа версии борда: клиент помнит
   *  «применено» по паре (mtime, size) — тем же ключом, которым здесь
   *  кэшируется разбор. Один mtime не различил бы файл, восстановленный с
   *  сохранённым таймстемпом, но другим содержимым. */
  size: number;
  /** Причина, по которой борд не прочитан. Присутствие поля = «не смог
   *  прочитать», и это ДРУГОЕ состояние, чем пустой борд. */
  error?: string;
}

/** One canvas tab. `review` = the service «Design Review» board (artifact inbox);
 * `file` = the live read-only mirror of the repo's /board.canvas feed (its content
 * is never persisted to a board key — the file is the source of truth). */
export interface BoardMeta {
  id: string;
  name: string;
  kind: 'user' | 'review' | 'file';
  /** Идентификатор живого борда из /api/boards. Есть только у kind === 'file'.
   *  Хеш пути, а не позиция: вставка борда в середину списка не должна
   *  переставлять вкладки местами. */
  sourceId?: string;
  /** Можно ли писать в этот борд (рядом лежит scripts/fb.mjs). */
  writable?: boolean;
  /** Причина, по которой борд не прочитан. Присутствие поля = «не смог
   *  прочитать»; пустой холст в этом случае соврал бы, что борд пуст. */
  sourceError?: string;
}
