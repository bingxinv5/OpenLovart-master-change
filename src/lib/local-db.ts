'use client';

import { v4 as uuidv4 } from 'uuid';
import { collectElementImageRefs, IMAGE_REF_PREFIX } from './element-image-refs';

/**
 * IndexedDB based database that mimics Supabase's query API.
 * Uses IndexedDB for persistence (supports hundreds of MB, unlike localStorage's ~5MB).
 * Supports: from().select().insert().update().delete().eq().order().single()
 */

type Row = Record<string, unknown>;
type StoredRow = Row & { _key?: string };
type QueryResult = { data: unknown; error: { message?: string; code?: string } | null };
type ChainableQuery = QueryBuilder & Promise<QueryResult>;

const DB_NAME = 'lovart_local_db';
const DB_VERSION = 3;
const PROJECTS_STORE = 'projects';

// ── IndexedDB helpers ──────────────────────────────────────────────

let dbInstance: IDBDatabase | null = null;
let dbReady: Promise<IDBDatabase> | null = null;
let migrationReady: Promise<void> = Promise.resolve();

function openDB(): Promise<IDBDatabase> {
  if (dbInstance) return Promise.resolve(dbInstance);
  if (dbReady) return dbReady;

  dbReady = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not available'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const oldVersion = (event as IDBVersionChangeEvent).oldVersion;
      // v0 → v1: Single object store keyed by table name
      if (oldVersion < 1) {
        db.createObjectStore('tables');
      }
      // v1 → v2: Per-element storage for canvas_elements (O(1) read/write)
      if (oldVersion < 2) {
        if (!db.objectStoreNames.contains('elements')) {
          const elemStore = db.createObjectStore('elements', { keyPath: '_key' });
          elemStore.createIndex('by_project', 'project_id', { unique: false });
        }
      }
      // v2 → v3: Store each project independently to prevent whole-table
      // read/modify/write races from dropping projects across tabs.
      if (oldVersion < 3) {
        const projectStore = db.objectStoreNames.contains(PROJECTS_STORE)
          ? req.transaction!.objectStore(PROJECTS_STORE)
          : db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
        if (!projectStore.indexNames.contains('by_updated_at')) {
          projectStore.createIndex('by_updated_at', 'updated_at', { unique: false });
        }

      }
    };
    req.onsuccess = () => {
      dbInstance = req.result;
      // Handle unexpected close (e.g. browser clearing data)
      dbInstance.onclose = () => { dbInstance = null; dbReady = null; };
      dbInstance.onversionchange = () => {
        const staleInstance = dbInstance;
        staleInstance?.close();
        if (dbInstance === staleInstance) {
          dbInstance = null;
          dbReady = null;
        }
      };
      resolve(dbInstance);
    };
    req.onerror = () => {
      dbReady = null;
      reject(req.error ?? new Error('Failed to open IndexedDB'));
    };
    req.onblocked = () => {
      dbReady = null;
      reject(new Error('IndexedDB is blocked by another browser tab'));
    };
  });
  return dbReady;
}

async function getStore(table: string): Promise<Row[]> {
  if (typeof window === 'undefined') return [];
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('tables', 'readonly');
    const store = tx.objectStore('tables');
    const req = store.get(table);
    req.onsuccess = () => resolve(req.result ?? []);
    req.onerror = () => reject(req.error ?? new Error(`Failed to read local table: ${table}`));
    tx.onabort = () => reject(tx.error ?? new Error(`Local table read aborted: ${table}`));
  });
}

async function setStore(table: string, rows: Row[]): Promise<void> {
  if (typeof window === 'undefined') return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('tables', 'readwrite');
    const store = tx.objectStore('tables');
    const req = store.put(rows, table);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? req.error ?? new Error(`Failed to write local table: ${table}`));
    tx.onabort = () => reject(tx.error ?? req.error ?? new Error(`Local table write aborted: ${table}`));
  });
}

// ── Per-project storage helpers ───────────────────────────────────

function getProjectId(row: Row): string | undefined {
  const id = row.id;
  return typeof id === 'string' && id.length > 0 ? id : undefined;
}

function getProjectUpdatedAt(row: Row): number | null {
  if (typeof row.updated_at !== 'string') return null;
  const value = Date.parse(row.updated_at);
  return Number.isFinite(value) ? value : null;
}

function shouldMigrateProject(existing: Row | undefined, incoming: Row): boolean {
  if (!existing) return true;
  const existingUpdatedAt = getProjectUpdatedAt(existing);
  const incomingUpdatedAt = getProjectUpdatedAt(incoming);
  if (incomingUpdatedAt === null) return false;
  return existingUpdatedAt === null || incomingUpdatedAt > existingUpdatedAt;
}

async function getAllProjects(): Promise<Row[]> {
  if (typeof window === 'undefined') return [];
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PROJECTS_STORE, 'readonly');
    const request = tx.objectStore(PROJECTS_STORE).getAll();
    let rows: Row[] = [];
    request.onsuccess = () => { rows = (request.result ?? []) as Row[]; };
    request.onerror = () => reject(request.error ?? new Error('Failed to read projects'));
    tx.oncomplete = () => resolve(rows);
    tx.onerror = () => reject(tx.error ?? request.error ?? new Error('Project read transaction failed'));
    tx.onabort = () => reject(tx.error ?? request.error ?? new Error('Project read transaction aborted'));
  });
}

async function getProjectById(projectId: string): Promise<Row | null> {
  if (typeof window === 'undefined') return null;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PROJECTS_STORE, 'readonly');
    const request = tx.objectStore(PROJECTS_STORE).get(projectId);
    let project: Row | null = null;
    request.onsuccess = () => { project = (request.result as Row | undefined) ?? null; };
    request.onerror = () => reject(request.error ?? new Error(`Failed to read project: ${projectId}`));
    tx.oncomplete = () => resolve(project);
    tx.onerror = () => reject(tx.error ?? request.error ?? new Error(`Project read transaction failed: ${projectId}`));
    tx.onabort = () => reject(tx.error ?? request.error ?? new Error(`Project read transaction aborted: ${projectId}`));
  });
}

async function mergeMigratedProjects(rows: Row[]): Promise<void> {
  if (typeof window === 'undefined') return;
  if (!rows.length) return;
  if (rows.some(row => !row || !getProjectId(row))) throw new Error('旧项目记录缺少 ID，已保留原始数据');

  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PROJECTS_STORE, 'readwrite');
    const store = tx.objectStore(PROJECTS_STORE);
    let requestError: DOMException | null = null;

    for (const row of rows) {
      const projectId = getProjectId(row)!;
      const getRequest = store.get(projectId);
      getRequest.onsuccess = () => {
        const existing = getRequest.result as Row | undefined;
        if (!shouldMigrateProject(existing, row)) return;
        const putRequest = store.put(row);
        putRequest.onerror = () => { requestError = putRequest.error; };
      };
      getRequest.onerror = () => { requestError = getRequest.error; };
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(requestError ?? tx.error ?? new Error('Project migration transaction failed'));
    tx.onabort = () => reject(requestError ?? tx.error ?? new Error('Project migration transaction aborted'));
  });
}

async function insertProjects(rows: Row[]): Promise<void> {
  if (typeof window === 'undefined' || rows.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PROJECTS_STORE, 'readwrite');
    const store = tx.objectStore(PROJECTS_STORE);
    let requestError: DOMException | null = null;
    for (const row of rows) {
      const request = store.add(row);
      request.onerror = () => { requestError = request.error; };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(requestError ?? tx.error ?? new Error('Project insert transaction failed'));
    tx.onabort = () => reject(requestError ?? tx.error ?? new Error('Project insert transaction aborted'));
  });
}

async function updateProjects(
  projectId: string | undefined,
  matches: (row: Row) => boolean,
  patch: Row,
): Promise<Row | null> {
  if (typeof window === 'undefined') return null;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PROJECTS_STORE, 'readwrite');
    const store = tx.objectStore(PROJECTS_STORE);
    let updated: Row | null = null;
    let requestError: DOMException | null = null;

    const applyUpdate = (row: Row, write: (nextRow: Row) => IDBRequest<IDBValidKey>) => {
      if (!matches(row)) return;
      updated = { ...row, ...patch };
      const updateRequest = write(updated);
      updateRequest.onerror = () => { requestError = updateRequest.error; };
    };

    if (projectId) {
      const getRequest = store.get(projectId);
      getRequest.onsuccess = () => {
        const row = getRequest.result as Row | undefined;
        if (row) applyUpdate(row, (nextRow) => store.put(nextRow));
      };
      getRequest.onerror = () => { requestError = getRequest.error; };
    } else {
      const cursorRequest = store.openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        applyUpdate(cursor.value as Row, (nextRow) => cursor.update(nextRow));
        cursor.continue();
      };
      cursorRequest.onerror = () => { requestError = cursorRequest.error; };
    }

    tx.oncomplete = () => resolve(updated);
    tx.onerror = () => reject(requestError ?? tx.error ?? new Error('Project update transaction failed'));
    tx.onabort = () => reject(requestError ?? tx.error ?? new Error('Project update transaction aborted'));
  });
}

async function deleteProjects(
  projectId: string | undefined,
  matches: (row: Row) => boolean,
): Promise<void> {
  if (typeof window === 'undefined') return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PROJECTS_STORE, 'readwrite');
    const store = tx.objectStore(PROJECTS_STORE);
    let requestError: DOMException | null = null;

    if (projectId) {
      const getRequest = store.get(projectId);
      getRequest.onsuccess = () => {
        const row = getRequest.result as Row | undefined;
        if (!row || !matches(row)) return;
        const deleteRequest = store.delete(projectId);
        deleteRequest.onerror = () => { requestError = deleteRequest.error; };
      };
      getRequest.onerror = () => { requestError = getRequest.error; };
    } else {
      const cursorRequest = store.openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        if (matches(cursor.value as Row)) {
          const deleteRequest = cursor.delete();
          deleteRequest.onerror = () => { requestError = deleteRequest.error; };
        }
        cursor.continue();
      };
      cursorRequest.onerror = () => { requestError = cursorRequest.error; };
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(requestError ?? tx.error ?? new Error('Project delete transaction failed'));
    tx.onabort = () => reject(requestError ?? tx.error ?? new Error('Project delete transaction aborted'));
  });
}

// ── Per-element storage helpers (canvas_elements) ────────────────

function makeElementKey(projectId: string, elementDataId: string): string {
  return `${projectId}::${elementDataId}`;
}

function stripStoredRow(row: StoredRow): Row {
  const nextRow = { ...row };
  delete nextRow._key;
  return nextRow;
}

function getRowStringValue(row: Row, key: string): string | undefined {
  const value = row[key];
  return typeof value === 'string' ? value : undefined;
}

function getRowElementData(row: Row): Record<string, unknown> | undefined {
  const value = row.element_data;
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined;
}

function getRowElementId(row: Row): string | undefined {
  const elementData = getRowElementData(row);
  const elementDataId = elementData?.id;
  if (typeof elementDataId === 'string' && elementDataId.length > 0) {
    return elementDataId;
  }
  return getRowStringValue(row, 'id');
}

function isComparableValue(value: unknown): value is string | number {
  return typeof value === 'string' || typeof value === 'number';
}

async function getElementsByProject(projectId: string): Promise<Row[]> {
  if (typeof window === 'undefined') return [];
  await migrationReady;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('elements', 'readonly');
    const store = tx.objectStore('elements');
    const index = store.index('by_project');
    const req = index.getAll(projectId);
    req.onsuccess = () => {
      // Strip internal _key field before returning
      const rows = ((req.result ?? []) as StoredRow[]).map(stripStoredRow);
      resolve(rows);
    };
    req.onerror = () => reject(req.error ?? new Error(`Failed to read elements for project: ${projectId}`));
    tx.onabort = () => reject(tx.error ?? new Error(`Element read aborted for project: ${projectId}`));
  });
}

async function collectAllImageRefs(): Promise<string[]> {
  if (typeof window === 'undefined') return [];

  await migrationReady;
  const refs = new Set<string>();
  const db = await openDB();

  // Collect refs from per-element storage (canvas_elements v2)
  if (db.objectStoreNames.contains('elements')) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('elements', 'readonly');
      const store = tx.objectStore('elements');
      const req = store.openCursor();

      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve();
          return;
        }
        collectElementImageRefs(refs, getRowElementData(cursor.value as Row));
        cursor.continue();
      };

      req.onerror = () => reject(req.error ?? new Error('Failed to scan stored image references'));
      tx.onabort = () => reject(tx.error ?? new Error('Stored image reference scan aborted'));
    });
  }

  // Collect refs from legacy canvas_elements storage
  const legacyRows = await new Promise<Row[]>((resolve, reject) => {
    const tx = db.transaction('tables', 'readonly');
    const store = tx.objectStore('tables');
    const req = store.get('canvas_elements');
    req.onsuccess = () => resolve((req.result as Row[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('Failed to read legacy canvas elements'));
    tx.onabort = () => reject(tx.error ?? new Error('Legacy canvas element read aborted'));
  });

  for (const row of legacyRows) {
    collectElementImageRefs(refs, getRowElementData(row));
  }

  // Collect refs from project thumbnails (custom covers)
  const projectRows = await getAllProjects();

  for (const row of projectRows) {
    if (typeof row.thumbnail === 'string' && row.thumbnail.startsWith(IMAGE_REF_PREFIX)) {
      refs.add(row.thumbnail);
    }
  }

  return Array.from(refs);
}

/**
 * 按复合键读取单个元素 — O(1) 直接 key 查找
 */
async function getElementByKey(projectId: string, elementDataId: string): Promise<Row | null> {
  if (typeof window === 'undefined') return null;
  await migrationReady;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('elements', 'readonly');
    const store = tx.objectStore('elements');
    const req = store.get(makeElementKey(projectId, elementDataId));
    req.onsuccess = () => {
      const row = req.result;
      if (!row) { resolve(null); return; }
      resolve(stripStoredRow(row as StoredRow));
    };
    req.onerror = () => reject(req.error ?? new Error(`Failed to read element: ${elementDataId}`));
    tx.onabort = () => reject(tx.error ?? new Error(`Element read aborted: ${elementDataId}`));
  });
}

/**
 * 部分字段投影 — 只返回指定字段，减少上层处理开销
 * @param fields — 需要的字段列表。特殊值 'element_data.*field*' 支持嵌套 element_data 字段
 */
async function getElementPartial(
  projectId: string,
  elementDataId: string,
  fields: string[],
): Promise<Partial<Row> | null> {
  const row = await getElementByKey(projectId, elementDataId);
  if (!row) return null;
  const result: Record<string, unknown> = {};
  for (const field of fields) {
    const elementData = getRowElementData(row);
    if (field.startsWith('element_data.') && elementData) {
      const subField = field.slice('element_data.'.length);
      const projectedElementData = (result.element_data ?? {}) as Record<string, unknown>;
      projectedElementData[subField] = elementData[subField];
      result.element_data = projectedElementData;
    } else {
      result[field] = row[field];
    }
  }
  return result;
}

// Finish each readonly transaction before yielding to callers. A batch callback
// may await a write to the same store (for example when duplicating a canvas).
async function* projectElementPages(projectId: string, batchSize: number): AsyncGenerator<Row[]> {
  if (typeof window === 'undefined') return;
  if (!Number.isInteger(batchSize) || batchSize < 1) throw new RangeError('batchSize must be a positive integer');
  await migrationReady;
  const db = await openDB();
  let after: IDBValidKey | undefined;
  while (true) {
    const rows: Row[] = [];
    let lastKey: IDBValidKey | undefined;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('elements', 'readonly');
      const req = tx.objectStore('elements').index('by_project').openCursor(IDBKeyRange.only(projectId));
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        if (after !== undefined) {
          const order = indexedDB.cmp(cursor.primaryKey, after);
          if (order < 0) { cursor.continuePrimaryKey(projectId, after); return; }
          if (order === 0) { cursor.continue(); return; }
        }
        rows.push(stripStoredRow(cursor.value as StoredRow));
        lastKey = cursor.primaryKey;
        if (rows.length < batchSize) cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('Project element scan aborted'));
      req.onerror = () => reject(req.error);
    });
    if (rows.length > 0) yield rows;
    if (rows.length < batchSize) return;
    after = lastKey;
  }
}

async function getElementsByProjectCursor(
  projectId: string,
  batchSize: number = 100,
  onBatch: (rows: Row[]) => boolean | void | Promise<boolean | void>,
): Promise<void> {
  for await (const rows of projectElementPages(projectId, batchSize)) {
    if (await onBatch(rows) === false) return;
  }
}

async function* elementCursorIterator(projectId: string): AsyncGenerator<Row, void, undefined> {
  for await (const rows of projectElementPages(projectId, 100)) yield* rows;
}

/**
 * 统计项目元素数量 — 不加载数据，仅计数
 */
async function countElementsByProject(projectId: string): Promise<number> {
  if (typeof window === 'undefined') return 0;
  await migrationReady;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('elements', 'readonly');
    const store = tx.objectStore('elements');
    const index = store.index('by_project');
    const req = index.count(IDBKeyRange.only(projectId));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error(`Failed to count elements for project: ${projectId}`));
    tx.onabort = () => reject(tx.error ?? new Error(`Element count aborted for project: ${projectId}`));
  });
}

/**
 * 批量读取指定 ID 的元素 — 单事务多 get，比逐个调用更高效
 */
async function getElementsByKeys(
  projectId: string,
  elementIds: string[],
): Promise<Row[]> {
  if (typeof window === 'undefined' || elementIds.length === 0) return [];
  await migrationReady;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('elements', 'readonly');
    const store = tx.objectStore('elements');
    const results: Row[] = [];
    let pending = elementIds.length;
    let failed = false;

    for (const eid of elementIds) {
      const req = store.get(makeElementKey(projectId, eid));
      req.onsuccess = () => {
        if (failed) return;
        if (req.result) {
          results.push(stripStoredRow(req.result as StoredRow));
        }
        if (--pending === 0) resolve(results);
      };
      req.onerror = () => {
        if (failed) return;
        failed = true;
        reject(req.error ?? new Error(`Failed to read element: ${eid}`));
      };
    }
    tx.onabort = () => {
      if (failed) return;
      failed = true;
      reject(tx.error ?? new Error(`Batch element read aborted for project: ${projectId}`));
    };
  });
}

async function putElements(rows: Row[]): Promise<void> {
  if (typeof window === 'undefined' || rows.length === 0) return;
  await migrationReady;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('elements', 'readwrite');
    const store = tx.objectStore('elements');
    for (const row of rows) {
      const projectId = getRowStringValue(row, 'project_id');
      const elementId = getRowElementId(row);
      if (!projectId || !elementId) continue;
      const key = makeElementKey(projectId, elementId);
      store.put({ ...row, _key: key, project_id: projectId });
    }
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Element write aborted'));
  });
}

async function deleteElementByKey(projectId: string, elementDataId: string): Promise<void> {
  await deleteElementsByKeys(projectId, [elementDataId]);
}

async function deleteElementsByKeys(projectId: string, elementIds: string[]): Promise<void> {
  if (typeof window === 'undefined' || elementIds.length === 0) return;
  await migrationReady;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('elements', 'readwrite');
    const store = tx.objectStore('elements');
    for (const eid of elementIds) store.delete(makeElementKey(projectId, eid));
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Element deletion aborted'));
  });
}

async function deleteElementsByProject(projectId: string): Promise<void> {
  if (typeof window === 'undefined') return;
  await migrationReady;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('elements', 'readwrite');
    const req = tx.objectStore('elements').index('by_project').openCursor(IDBKeyRange.only(projectId));
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Project element deletion aborted'));
  });
}

// ── Migrate existing localStorage data to IndexedDB (one-time) ────

async function migrateFromLocalStorage() {
  if (typeof window === 'undefined') return;
  const migrated = localStorage.getItem('lovart_db_migrated');
  if (migrated) return;

  let migrationError: unknown;
  const tables = ['projects', 'canvas_elements', 'user_profiles'];
  for (const t of tables) {
    const key = `lovart_db_${t}`;
    const raw = localStorage.getItem(key);
    if (raw) {
      try {
        const rows: Row[] = JSON.parse(raw);
        if (!Array.isArray(rows)) throw new Error(`Invalid stored table: ${t}`);
        if (rows.length > 0) {
          if (t === 'projects') {
            await mergeMigratedProjects(rows);
          } else if (t === 'canvas_elements') {
            await migrateCanvasElementsToPerElement(rows);
          } else {
            await setStore(t, rows);
          }
        }
        localStorage.removeItem(key);
      } catch (error) {
        migrationError = error;
        console.warn(`[local-db] Failed to migrate localStorage table "${t}":`, error);
      }
    }
  }
  if (migrationError) throw migrationError;
  localStorage.setItem('lovart_db_migrated', '1');
}

// Handles databases that received a late legacy table write after the v3
// upgrade. Moving rows and deleting the legacy array happen in one transaction.
async function migrateProjectsToPerProject(): Promise<void> {
  if (typeof window === 'undefined') return;
  const db = await openDB();
  if (!db.objectStoreNames.contains(PROJECTS_STORE)) return;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['tables', PROJECTS_STORE], 'readwrite');
    const tablesStore = tx.objectStore('tables');
    const projectStore = tx.objectStore(PROJECTS_STORE);
    const legacyRequest = tablesStore.get('projects');
    let requestError: DOMException | null = null;

    legacyRequest.onsuccess = () => {
      if (legacyRequest.result === undefined) return;
      if (!Array.isArray(legacyRequest.result)) { tx.abort(); return; }
      const legacyRows = legacyRequest.result as Row[];
      for (const row of legacyRows) {
        const projectId = row && getProjectId(row);
        if (!projectId) { tx.abort(); return; }
        const existingRequest = projectStore.get(projectId);
        existingRequest.onsuccess = () => {
          const existing = existingRequest.result as Row | undefined;
          if (!shouldMigrateProject(existing, row)) return;
          const putRequest = projectStore.put(row);
          putRequest.onerror = () => { requestError = putRequest.error; };
        };
        existingRequest.onerror = () => { requestError = existingRequest.error; };
      }
      const deleteRequest = tablesStore.delete('projects');
      deleteRequest.onerror = () => { requestError = deleteRequest.error; };
    };
    legacyRequest.onerror = () => { requestError = legacyRequest.error; };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(requestError ?? tx.error ?? new Error('Legacy project migration failed'));
    tx.onabort = () => reject(requestError ?? tx.error ?? new Error('Legacy project migration aborted'));
  });
}

// ── Migrate canvas_elements from tables store to per-element store ──

async function migrateCanvasElementsToPerElement(localRows: Row[] = []): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['elements', 'tables'], 'readwrite');
    const tables = tx.objectStore('tables');
    const elements = tx.objectStore('elements');
    const req = tables.get('canvas_elements');
    req.onsuccess = () => {
      if (req.result === undefined && !localRows.length) return;
      if (req.result !== undefined && !Array.isArray(req.result)) { tx.abort(); return; }
      // Legacy IndexedDB records supersede older localStorage copies of the same element.
      const byKey = new Map<string, Row>();
      for (const row of [...localRows, ...(req.result ?? []) as Row[]]) {
        const projectId = row && getRowStringValue(row, 'project_id');
        const elementId = row && getRowElementId(row);
        if (!projectId || !elementId) { tx.abort(); return; }
        byKey.set(makeElementKey(projectId, elementId), row);
      }
      for (const [key, row] of byKey) {
        const existing = elements.getKey(key);
        existing.onsuccess = () => {
          if (existing.result === undefined) elements.put({ ...row, _key: key });
        };
      }
      tables.delete('canvas_elements');
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Canvas element migration aborted'));
  });
}

if (typeof window !== 'undefined') {
  migrationReady = migrateProjectsToPerProject()
    .then(migrateFromLocalStorage)
    .then(() => migrateCanvasElementsToPerElement());
  migrationReady.catch(error => console.warn('[local-db] Local database migration failed:', error));
}

// ── QueryBuilder ──────────────────────────────────────────────────

class QueryBuilder {
  private table: string;
  private operation: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private filters: Array<{ column: string; value: unknown }> = [];
  private orderBy: { column: string; ascending: boolean } | null = null;
  private isSingle = false;
  private insertData: Row | Row[] | null = null;
  private updateData: Row | null = null;
  private selectColumns: string = '*';
  private extraFilters: Array<{ path: string; op: string; value: unknown }> = [];

  constructor(table: string) {
    this.table = table;
  }

  select(columns: string = '*') {
    this.operation = 'select';
    this.selectColumns = columns;
    return this;
  }

  insert(data: Row | Row[]) {
    this.operation = 'insert';
    this.insertData = data;
    return this;
  }

  update(data: Row) {
    this.operation = 'update';
    this.updateData = data;
    return this;
  }

  delete() {
    this.operation = 'delete';
    return this;
  }

  eq(column: string, value: unknown) {
    this.filters.push({ column, value });
    return this;
  }

  /** Supabase-style filter for JSONB path expressions, e.g. filter('element_data->>id', 'eq', value) */
  filter(path: string, op: string, value: unknown) {
    this.extraFilters.push({ path, op, value });
    return this;
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.orderBy = { column, ascending: options?.ascending ?? true };
    return this;
  }

  single() {
    this.isSingle = true;
    return this.execute();
  }

  then(resolve: (result: { data: unknown; error: unknown }) => void, reject?: (err: unknown) => void) {
    return this.execute().then(resolve, reject);
  }

  private applyFilters(rows: Row[]): Row[] {
    let result = rows;
    for (const f of this.filters) {
      result = result.filter(r => r[f.column] === f.value);
    }
    return result;
  }

  private getSelectedColumns(): string[] | null {
    if (!this.selectColumns || this.selectColumns.trim() === '*' || this.selectColumns.trim().length === 0) {
      return null;
    }

    return this.selectColumns
      .split(',')
      .map((column) => column.trim())
      .filter((column) => column.length > 0);
  }

  private projectRows<T extends Row>(rows: T[]): T[] {
    const selectedColumns = this.getSelectedColumns();
    if (!selectedColumns) return rows;

    return rows.map((row) => {
      const projected: Row = {};
      for (const column of selectedColumns) {
        projected[column] = row[column];
      }
      return projected as T;
    });
  }

  /** Resolve Supabase-style JSONB path like 'element_data->>id' */
  private resolveJsonPath(row: Row, path: string): unknown {
    const parts = path.split('->>');
    let val: unknown = row;
    for (const part of parts) {
      if (val == null) return undefined;
      if (typeof val !== 'object') return undefined;
      val = (val as Record<string, unknown>)[part.trim()];
    }
    return val;
  }

  private applyExtraFilters(rows: Row[]): Row[] {
    if (this.extraFilters.length === 0) return rows;
    let result = rows;
    for (const f of this.extraFilters) {
      result = result.filter(row => {
        const val = this.resolveJsonPath(row, f.path);
        switch (f.op) {
          case 'eq': return val === f.value;
          case 'neq': return val !== f.value;
          case 'gt': return isComparableValue(val) && isComparableValue(f.value) ? val > f.value : false;
          case 'lt': return isComparableValue(val) && isComparableValue(f.value) ? val < f.value : false;
          default: throw new Error(`Unsupported local query filter: ${f.op}`);
        }
      });
    }
    return result;
  }

  async execute(): Promise<{ data: unknown; error: unknown }> {
    try {
      // projects: use one IndexedDB record per project so concurrent writes to
      // unrelated projects cannot overwrite one another.
      if (this.table === 'projects') {
        return await this.executeProjects();
      }

      // canvas_elements: use per-element storage for O(1) operations
      if (this.table === 'canvas_elements') {
        return await this.executeCanvasElements();
      }

      let rows = await getStore(this.table);

      switch (this.operation) {
        case 'select': {
          let result = this.applyFilters(rows);
          result = this.applyExtraFilters(result);
          if (this.orderBy) {
            const { column, ascending } = this.orderBy;
            result.sort((a, b) => {
              const aVal = a[column] ?? '';
              const bVal = b[column] ?? '';
              if (aVal < bVal) return ascending ? -1 : 1;
              if (aVal > bVal) return ascending ? 1 : -1;
              return 0;
            });
          }
          result = this.projectRows(result);
          if (this.isSingle) {
            if (result.length === 0) {
              return { data: null, error: { code: 'PGRST116', message: 'No rows found' } };
            }
            return { data: result[0], error: null };
          }
          return { data: result, error: null };
        }

        case 'insert': {
          const now = new Date().toISOString();
          const toInsert = Array.isArray(this.insertData) ? this.insertData : [this.insertData];
          const newRows = toInsert.map(item => ({
            id: item?.id || uuidv4(),
            created_at: now,
            updated_at: now,
            ...item,
          }));
          rows = [...rows, ...newRows];
          await setStore(this.table, rows);

          if (this.isSingle) {
            return { data: newRows[0], error: null };
          }
          return { data: newRows, error: null };
        }

        case 'update': {
          const now = new Date().toISOString();
          let updated: Row | null = null;
          rows = rows.map(row => {
            const matches = this.filters.every(f => row[f.column] === f.value);
            if (matches) {
              updated = { ...row, ...this.updateData, updated_at: now };
              return updated;
            }
            return row;
          });
          await setStore(this.table, rows);
          if (this.isSingle) {
            return { data: updated, error: null };
          }
          return { data: updated, error: null };
        }

        case 'delete': {
          rows = rows.filter(row => {
            return !this.filters.every(f => row[f.column] === f.value);
          });
          await setStore(this.table, rows);
          return { data: null, error: null };
        }

        default:
          return { data: null, error: { message: 'Unknown operation', code: 'LOCAL_DB_ERROR' } };
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[local-db] ${this.operation} on "${this.table}" failed:`, msg);
      return { data: null, error: { message: msg, code: 'LOCAL_DB_ERROR' } };
    }
  }

  private matchesRow(row: Row): boolean {
    return this.applyFilters([row]).length === 1
      && this.applyExtraFilters([row]).length === 1;
  }

  /**
   * Specialized execute() for projects — each project is an independent row.
   * Updates and deletes run as single readwrite transactions, avoiding stale
   * whole-array snapshots and cross-tab lost updates.
   */
  private async executeProjects(): Promise<{ data: unknown; error: unknown }> {
    await migrationReady;
    const idFilter = this.filters.find((filter) => filter.column === 'id');
    const projectId = typeof idFilter?.value === 'string' ? idFilter.value : undefined;

    switch (this.operation) {
      case 'select': {
        let rows: Row[];
        if (projectId) {
          const project = await getProjectById(projectId);
          rows = project ? [project] : [];
        } else {
          rows = await getAllProjects();
        }
        rows = this.applyFilters(rows);
        rows = this.applyExtraFilters(rows);
        if (this.orderBy) {
          const { column, ascending } = this.orderBy;
          rows.sort((a, b) => {
            const aVal = a[column] ?? '';
            const bVal = b[column] ?? '';
            if (aVal < bVal) return ascending ? -1 : 1;
            if (aVal > bVal) return ascending ? 1 : -1;
            return 0;
          });
        }
        rows = this.projectRows(rows);
        if (this.isSingle) {
          return rows.length === 0
            ? { data: null, error: { code: 'PGRST116', message: 'No rows found' } }
            : { data: rows[0], error: null };
        }
        return { data: rows, error: null };
      }

      case 'insert': {
        const now = new Date().toISOString();
        const sourceRows = (Array.isArray(this.insertData) ? this.insertData : [this.insertData])
          .filter((row): row is Row => !!row);
        const newRows = sourceRows.map((row) => ({
          id: getProjectId(row) ?? uuidv4(),
          created_at: now,
          updated_at: now,
          ...row,
        }));
        await insertProjects(newRows);
        return { data: this.isSingle ? (newRows[0] ?? null) : newRows, error: null };
      }

      case 'update': {
        const updated = await updateProjects(
          projectId,
          (row) => this.matchesRow(row),
          { ...(this.updateData ?? {}), updated_at: new Date().toISOString() },
        );
        return { data: updated, error: null };
      }

      case 'delete': {
        await deleteProjects(projectId, (row) => this.matchesRow(row));
        return { data: null, error: null };
      }

      default:
        return { data: null, error: { message: 'Unknown project operation', code: 'LOCAL_DB_ERROR' } };
    }
  }

  /**
   * Specialized execute() for canvas_elements — per-element IndexedDB storage.
   * Each element gets its own record keyed by project_id::element_data.id.
   * This makes insert/update/delete O(1) instead of O(n) full-table rewrite.
   */
  private async executeCanvasElements(): Promise<{ data: unknown; error: unknown }> {
    try {
      const now = new Date().toISOString();
      const projectFilter = this.filters.find(f => f.column === 'project_id');
      const projectId = typeof projectFilter?.value === 'string' ? projectFilter.value : undefined;

      // Extract element_data.id from extra filters (e.g. filter('element_data->>id', 'eq', val))
      const elementIdFilter = this.extraFilters.find(
        f => f.path === 'element_data->>id' && f.op === 'eq'
      );
      const elementDataId = typeof elementIdFilter?.value === 'string' ? elementIdFilter.value : undefined;

      switch (this.operation) {
        case 'select': {
          let rows: Row[];
          if (projectId) {
            rows = await getElementsByProject(projectId);
          } else {
            // Fallback: not expected in normal usage
            rows = [];
          }
          // Apply non-project_id eq filters
          for (const f of this.filters) {
            if (f.column === 'project_id') continue;
            rows = rows.filter(r => r[f.column] === f.value);
          }
          rows = this.applyExtraFilters(rows);

          if (this.orderBy) {
            const { column, ascending } = this.orderBy;
            rows.sort((a, b) => {
              const aVal = a[column] ?? '';
              const bVal = b[column] ?? '';
              if (aVal < bVal) return ascending ? -1 : 1;
              if (aVal > bVal) return ascending ? 1 : -1;
              return 0;
            });
          }
          rows = this.projectRows(rows);
          if (this.isSingle) {
            return rows.length === 0
              ? { data: null, error: { code: 'PGRST116', message: 'No rows found' } }
              : { data: rows[0], error: null };
          }
          return { data: rows, error: null };
        }

        case 'insert': {
          const toInsert = Array.isArray(this.insertData) ? this.insertData : [this.insertData];
          const newRows = toInsert.map(item => ({
            id: getRowElementId(item ?? {}) || uuidv4(),
            created_at: now,
            updated_at: now,
            ...item,
          }));
          await putElements(newRows);
          return { data: this.isSingle ? newRows[0] : newRows, error: null };
        }

        case 'update':
        case 'delete': {
          if (!projectId) return { data: null, error: null };
          await migrationReady;
          const db = await openDB();
          let updated: Row | null = null;
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('elements', 'readwrite');
            const store = tx.objectStore('elements');
            const req = elementDataId
              ? store.openCursor(makeElementKey(projectId, elementDataId))
              : store.index('by_project').openCursor(IDBKeyRange.only(projectId));
            req.onsuccess = () => {
              const cursor = req.result;
              if (!cursor) return;
              const row = stripStoredRow(cursor.value as StoredRow);
              if (this.matchesRow(row)) {
                if (this.operation === 'delete') {
                  cursor.delete();
                } else {
                  updated = { ...row, ...this.updateData, updated_at: now };
                  const nextProjectId = getRowStringValue(updated, 'project_id');
                  const nextElementId = getRowElementId(updated);
                  if (!nextProjectId || !nextElementId) { tx.abort(); return; }
                  const nextKey = makeElementKey(nextProjectId, nextElementId);
                  if (nextKey !== cursor.primaryKey) {
                    cursor.delete();
                    store.add({ ...updated, _key: nextKey });
                  } else {
                    cursor.update({ ...updated, _key: nextKey });
                  }
                }
              }
              cursor.continue();
            };
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(tx.error ?? new Error('Canvas element change aborted'));
          });
          return { data: updated, error: null };
        }

        default:
          return { data: null, error: { message: 'Unknown operation', code: 'LOCAL_DB_ERROR' } };
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[local-db] canvas_elements ${this.operation} failed:`, msg);
      return { data: null, error: { message: msg, code: 'LOCAL_DB_ERROR' } };
    }
  }
}

// ── Chainable Proxy ───────────────────────────────────────────────

function createChainableQuery(table: string): ChainableQuery {
  const builder = new QueryBuilder(table);

  const handler: ProxyHandler<QueryBuilder> = {
    get(target, prop: string | symbol) {
      if (prop === 'then') {
        // Make it thenable — when awaited, execute and resolve with {data, error}
        return (resolve: (result: { data: unknown; error: unknown }) => void, reject?: (err: unknown) => void) => {
          target.execute().then(resolve, reject);
        };
      }

      const val = Reflect.get(target, prop);
      if (typeof val === 'function') {
        return (...args: unknown[]) => {
          const result = val.apply(target, args);
          if (result === target || result instanceof QueryBuilder) {
            return new Proxy(target, handler) as ChainableQuery;
          }
          // For .single() which now returns a Promise<{data, error}>
          return result;
        };
      }
      return val;
    }
  };

  return new Proxy(builder, handler) as ChainableQuery;
}

// The project header contains the element count and chunk manifest. Commit it
// together with the referenced rows so a failed edit cannot publish a partial canvas.
async function changeCanvasRecords(
  schedule: (projects: IDBObjectStore, elements: IDBObjectStore, fail: (error: Error) => void) => void,
) {
  await migrationReady;
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([PROJECTS_STORE, 'elements'], 'readwrite');
    let failure: unknown;
    const fail = (error: unknown) => {
      failure = error;
      tx.abort();
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('Canvas transaction aborted'));
    try {
      schedule(tx.objectStore(PROJECTS_STORE), tx.objectStore('elements'), fail);
    } catch (error) {
      fail(error);
    }
  });
}

/**
 * Local database client that mimics Supabase client API.
 * Backed by IndexedDB for large-capacity persistence.
 */
export const localDb = {
  from(table: string) {
    return createChainableQuery(table);
  },

  async saveCanvas<T extends { id: string }>(
    mode: 'create' | 'update', projectId: string, header: Row, changed: T[], removedIds: string[] = [],
  ) {
    await changeCanvasRecords((projects, elements, fail) => {
      const now = new Date().toISOString();
      if (mode === 'create') {
        projects.add({ created_at: now, updated_at: now, ...header, id: projectId });
      } else {
        const get = projects.get(projectId);
        get.onsuccess = () => {
          if (!get.result) { fail(new Error('项目不存在，无法保存画布')); return; }
          projects.put({ ...get.result, ...header, updated_at: now, id: projectId });
        };
      }
      for (const id of removedIds) elements.delete(makeElementKey(projectId, id));
      for (const element of changed) {
        elements.put({ _key: makeElementKey(projectId, element.id), project_id: projectId, element_data: element });
      }
    });
  },

  async duplicateCanvas(sourceProjectId: string, newProjectId: string, title: string, thumbnail?: string | null) {
    await changeCanvasRecords((projects, elements, fail) => {
      const source = projects.get(sourceProjectId);
      source.onsuccess = () => {
        if (!source.result) { fail(new Error('找不到要复制的项目')); return; }
        if (sourceProjectId === newProjectId) { fail(new Error('副本必须使用新的项目 ID')); return; }
        const header = source.result as Row;
        const cursorRequest = elements.index('by_project').openCursor(IDBKeyRange.only(sourceProjectId));
        let count = 0;
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result;
          if (cursor) {
            const row = cursor.value as Row;
            const id = getRowElementId(row);
            if (!id) { fail(new Error('无法复制缺少 ID 的元素')); return; }
            elements.add({ ...row, _key: makeElementKey(newProjectId, id), project_id: newProjectId });
            count++;
            cursor.continue();
            return;
          }
          const now = new Date().toISOString();
          const cover = thumbnail ?? header.thumbnail ?? null;
          projects.add({
            id: newProjectId, title, thumbnail: cover, created_at: now, updated_at: now,
            element_count: count, project_stats_updated_at: now,
            thumbnail_scan_completed_at: cover ? now : undefined,
            canvas_chunk_manifest: header.canvas_chunk_manifest ?? [], canvas_chunk_stats: header.canvas_chunk_stats,
          });
        };
      };
    });
  },

  async deleteCanvas(projectId: string) {
    await changeCanvasRecords((projects, elements) => {
      projects.delete(projectId);
      const req = elements.index('by_project').openCursor(IDBKeyRange.only(projectId));
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) { cursor.delete(); cursor.continue(); }
      };
    });
  },
};

export type LocalDbClient = typeof localDb;

// ── 行级存储直接 API（绕过 QueryBuilder，用于高性能场景）──────────

import type { IElementStore } from './editor-kernel';

export const elementStore: IElementStore = {
  /** 按复合键读取单个元素 — O(1) */
  getByKey: getElementByKey,

  /** 部分字段投影 — 只返回指定字段 */
  getPartial: getElementPartial,

  /** 按项目读取全部元素 */
  getAllByProject: getElementsByProject,

  /** 批量读取指定 ID 的元素 — 单事务 */
  getByKeys: getElementsByKeys,

  /** 游标批量遍历 — 按 batchSize 分批回调，内存友好 */
  cursorByProject: getElementsByProjectCursor,

  /** 异步生成器逐条遍历 — for await (const row of ...) */
  iterateByProject: elementCursorIterator,

  /** 统计项目元素数量 — 不加载数据 */
  countByProject: countElementsByProject,

  /** 写入元素（upsert） */
  put: putElements,

  /** 删除单个元素 */
  deleteByKey: deleteElementByKey,

  /** 批量删除多个元素 — 单事务 */
  deleteByKeys: deleteElementsByKeys,

  /** 删除项目全部元素 */
  deleteByProject: deleteElementsByProject,

  /** 收集本地数据库中所有图片引用 */
  collectAllImageRefs,
};
