import { IDBKeyRange, indexedDB as fakeIndexedDB } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const DB_NAME = 'lovart_local_db';

function createLocalStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
    removeItem: vi.fn((key: string) => { values.delete(key); }),
  };
}

function installFakeIndexedDb(localStorage = createLocalStorage({ lovart_db_migrated: '1' })) {
  vi.stubGlobal('window', { indexedDB: fakeIndexedDB, localStorage });
  vi.stubGlobal('indexedDB', fakeIndexedDB);
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  vi.stubGlobal('localStorage', localStorage);
  return localStorage;
}

function deleteTestDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = fakeIndexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Test database deletion was blocked'));
  });
}

function seedVersion2Projects(projects: Array<Record<string, unknown>>): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = fakeIndexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('tables');
      const elements = db.createObjectStore('elements', { keyPath: '_key' });
      elements.createIndex('by_project', 'project_id', { unique: false });
    };
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('tables', 'readwrite');
      tx.objectStore('tables').put(projects, 'projects');
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
    request.onerror = () => reject(request.error);
  });
}

beforeEach(async () => {
  vi.resetModules();
  await deleteTestDatabase();
});

describe('local-db read failures', () => {
  it('copies a large canvas and supports asynchronous and early-stopping page consumers', async () => {
    installFakeIndexedDb();
    const { localDb, elementStore } = await import('./local-db');
    const { duplicateCanvasProject } = await import('@/app/canvas/project-storage');
    await localDb.from('projects').insert({ id: 'source', title: 'Source' });
    const rows = Array.from({ length: 361 }, (_, index) => ({
      project_id: 'source', element_data: { id: String(index), type: 'text' },
    }));
    await elementStore.put(rows);
    await duplicateCanvasProject({ database: localDb, sourceProjectId: 'source', newProjectId: 'copy', newTitle: 'Copy' });
    const original = await elementStore.getAllByProject('source');
    expect(await elementStore.getAllByProject('copy')).toEqual(original.map(row => ({ ...row, project_id: 'copy' })));
    expect(original).toHaveLength(rows.length);
    await elementStore.cursorByProject('source', 100, async page => {
      await elementStore.put(page.map(row => ({ ...row, project_id: 'paged' })));
    });
    expect(await elementStore.countByProject('paged')).toBe(rows.length);
    const batches: number[] = [];
    await elementStore.cursorByProject('source', 100, batch => {
      batches.push(batch.length);
      return false;
    });
    expect(batches).toEqual([100]);
  });

  it('rolls back the project header and every element when a canvas write fails', async () => {
    installFakeIndexedDb();
    const { localDb, elementStore } = await import('./local-db');
    await localDb.saveCanvas('create', 'p', { title: 'Original' }, [{ id: 'keep' }]);
    const uncloneable = { id: 'bad', value: () => 1 };
    await expect(localDb.saveCanvas('update', 'p', { title: 'Partial' }, [{ id: 'partial' }, uncloneable], ['keep'])).rejects.toThrow();
    expect((await localDb.from('projects').select('*').eq('id', 'p').single()).data).toMatchObject({ title: 'Original' });
    expect(await elementStore.getAllByProject('p')).toEqual([{ project_id: 'p', element_data: { id: 'keep' } }]);
    await expect(localDb.duplicateCanvas('missing', 'copy', 'Copy')).rejects.toThrow();
    await expect(localDb.saveCanvas('update', 'missing', {}, [{ id: 'orphan' }])).rejects.toThrow();
    expect(await elementStore.countByProject('missing')).toBe(0);
  });

  it('applies all filters to element updates and deletes', async () => {
    installFakeIndexedDb();
    const { localDb, elementStore } = await import('./local-db');
    await elementStore.put(['a', 'b'].map(id => ({ id, project_id: 'p', element_data: { id } })));
    const query = () => localDb.from('canvas_elements');
    expect((await query().update({ flag: true }).eq('project_id', 'p').filter('element_data->>id', 'neq', 'a')).error).toBeNull();
    expect((await elementStore.getByKey('p', 'a'))?.flag).toBeUndefined();
    expect((await query().delete().eq('project_id', 'p').eq('flag', true)).error).toBeNull();
    expect(await elementStore.getAllByProject('p')).toEqual([{ id: 'a', project_id: 'p', element_data: { id: 'a' } }]);
  });

  it('recovers existing rows omitted from a legacy chunk manifest', async () => {
    installFakeIndexedDb();
    const { elementStore } = await import('./local-db');
    const { loadCanvasProjectRowsByManifest } = await import('@/app/canvas/project-storage');
    await elementStore.put(['a', 'b'].map(id => ({ project_id: 'p', element_data: { id } })));
    const rows = await loadCanvasProjectRowsByManifest('p', [{ id: 'root', label: 'root', elementCount: 2, elementIds: ['a', 'missing'] }]);
    expect(rows.map(row => row.element_data.id)).toEqual(['a', 'b']);
  });

  it('includes legacy localStorage elements in the first project load', async () => {
    const row = { project_id: 'legacy', element_data: { id: 'old-image', type: 'image' } };
    installFakeIndexedDb(createLocalStorage({
      lovart_db_projects: JSON.stringify([{ id: 'legacy', title: 'Legacy' }]),
      lovart_db_canvas_elements: JSON.stringify([row]),
    }));
    const { localDb, elementStore } = await import('./local-db');
    const { data } = await localDb.from('projects').select('*').eq('id', 'legacy').single();
    expect(data).toMatchObject({ id: 'legacy' });
    expect(await elementStore.getAllByProject('legacy')).toEqual([row]);
  });

  it('preserves the source table when a legacy canvas row cannot be migrated', async () => {
    const raw = JSON.stringify([{ project_id: 'legacy', element_data: { type: 'image' } }]);
    const storage = installFakeIndexedDb(createLocalStorage({ lovart_db_canvas_elements: raw }));
    const { elementStore } = await import('./local-db');
    await expect(elementStore.getAllByProject('legacy')).rejects.toThrow();
    expect(storage.getItem('lovart_db_canvas_elements')).toBe(raw);
    expect(storage.getItem('lovart_db_migrated')).toBeNull();
  });

  it('retains attached storyboard images and generator references during local image garbage collection', async () => {
    installFakeIndexedDb();
    const { elementStore } = await import('./local-db');
    await elementStore.put([{ project_id: 'project-animation', element_data: {
      id: 'gif', type: 'image', content: 'imgref://animation', mediaAuxiliary: [
        { content: 'imgref://storyboard', mimeType: 'image/png' },
        { content: 'https://example.com/remote.png' },
      ],
      savedReferenceImage: 'imgref://legacy',
      savedReferenceImages: JSON.stringify(['imgref://reference', 'https://example.com/image.png']),
      savedFrameImages: JSON.stringify([{ image: 'imgref://frame' }]),
      flowReferenceImages: JSON.stringify(['imgref://flow', 'imgref://reference']),
    } }]);
    expect(new Set(await elementStore.collectAllImageRefs())).toEqual(new Set([
      'imgref://animation', 'imgref://storyboard', 'imgref://legacy', 'imgref://reference', 'imgref://frame', 'imgref://flow',
    ]));
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
    await deleteTestDatabase();
  });

  it('returns an explicit query error instead of treating an IndexedDB failure as an empty table', async () => {
    const request: {
      error?: Error;
      onerror?: () => void;
    } = {};
    const indexedDbMock = {
      open: vi.fn(() => {
        queueMicrotask(() => {
          request.error = Object.assign(new Error('IndexedDB unavailable'), { name: 'UnknownError' });
          request.onerror?.();
        });
        return request;
      }),
    };
    const localStorageMock = {
      getItem: vi.fn(() => '1'),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('window', { indexedDB: indexedDbMock, localStorage: localStorageMock });
    vi.stubGlobal('indexedDB', indexedDbMock);
    vi.stubGlobal('localStorage', localStorageMock);

    const { localDb } = await import('./local-db');
    const result = await localDb.from('projects').select('*');

    expect(result.data).toBeNull();
    expect(result.error).toMatchObject({
      code: 'LOCAL_DB_ERROR',
      message: 'IndexedDB unavailable',
    });
  });

  it('atomically migrates legacy v2 project arrays into independent records', async () => {
    const projects = [
      { id: 'project-a', title: 'A', updated_at: '2026-08-01T00:00:00.000Z' },
      { id: 'project-b', title: 'B', updated_at: '2026-08-02T00:00:00.000Z' },
    ];
    await seedVersion2Projects(projects);
    installFakeIndexedDb();

    const { localDb } = await import('./local-db');
    const result = await localDb.from('projects').select('*').order('updated_at', { ascending: true });

    expect(result.error).toBeNull();
    expect(result.data).toEqual(projects);

    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = fakeIndexedDB.open(DB_NAME, 3);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const legacyRows = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction('tables', 'readonly');
      const request = tx.objectStore('tables').get('projects');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    expect(db.objectStoreNames.contains('projects')).toBe(true);
    expect(legacyRows).toBeUndefined();
    db.close();
  });

  it('preserves concurrent inserts instead of replacing a stale project array', async () => {
    installFakeIndexedDb();
    const { localDb } = await import('./local-db');

    const [first, second] = await Promise.all([
      localDb.from('projects').insert({ id: 'project-a', title: 'A' }),
      localDb.from('projects').insert({ id: 'project-b', title: 'B' }),
    ]);
    const result = await localDb.from('projects').select('*');

    expect(first.error).toBeNull();
    expect(second.error).toBeNull();
    expect((result.data as Array<{ id: string }>).map((row) => row.id).sort()).toEqual(['project-a', 'project-b']);
  });

  it('merges concurrent patches to one project in serialized transactions', async () => {
    installFakeIndexedDb();
    const { localDb } = await import('./local-db');
    await localDb.from('projects').insert({
      id: 'project-a',
      title: 'Original',
      thumbnail: null,
    });

    const [rename, cover] = await Promise.all([
      localDb.from('projects').update({ title: 'Renamed' }).eq('id', 'project-a'),
      localDb.from('projects').update({ thumbnail: 'imgref://cover' }).eq('id', 'project-a'),
    ]);
    const result = await localDb.from('projects').select('*').eq('id', 'project-a').single();

    expect(rename.error).toBeNull();
    expect(cover.error).toBeNull();
    expect(result.data).toMatchObject({
      id: 'project-a',
      title: 'Renamed',
      thumbnail: 'imgref://cover',
    });
  });

  it('deletes one project without affecting a concurrent update to another', async () => {
    installFakeIndexedDb();
    const { localDb } = await import('./local-db');
    await localDb.from('projects').insert([
      { id: 'project-a', title: 'A' },
      { id: 'project-b', title: 'B' },
    ]);

    const [deleted, updated] = await Promise.all([
      localDb.from('projects').delete().eq('id', 'project-a'),
      localDb.from('projects').update({ title: 'B updated' }).eq('id', 'project-b'),
    ]);
    const result = await localDb.from('projects').select('*');

    expect(deleted.error).toBeNull();
    expect(updated.error).toBeNull();
    expect(result.data).toEqual([
      expect.objectContaining({ id: 'project-b', title: 'B updated' }),
    ]);
  });

  it('migrates localStorage projects without overwriting a newer IndexedDB row', async () => {
    await seedVersion2Projects([
      { id: 'project-a', title: 'Newer', updated_at: '2026-08-03T00:00:00.000Z' },
    ]);
    const localStorage = installFakeIndexedDb(createLocalStorage({
      lovart_db_projects: JSON.stringify([
        { id: 'project-a', title: 'Older', updated_at: '2026-08-01T00:00:00.000Z' },
        { id: 'project-b', title: 'Recovered', updated_at: '2026-08-02T00:00:00.000Z' },
      ]),
    }));

    const { localDb } = await import('./local-db');
    const result = await localDb.from('projects').select('*');
    const rows = result.data as Array<{ id: string; title: string }>;

    expect(rows.find((row) => row.id === 'project-a')?.title).toBe('Newer');
    expect(rows.find((row) => row.id === 'project-b')?.title).toBe('Recovered');
    expect(localStorage.removeItem).toHaveBeenCalledWith('lovart_db_projects');
    expect(localStorage.setItem).toHaveBeenCalledWith('lovart_db_migrated', '1');
  });
});
