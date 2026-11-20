import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { acquireCachedImageThumbnail, acquireOriginalImagePreview, getImageAnimationSource, getImageBlob, getImageBlobUrlWithLODResolution, getImageStaticPreview, inspectImageStoredLodLevels, migrateElementsToImageStore, saveImageBlob } from './image-store';

const worker = vi.hoisted(() => ({ generateLOD: vi.fn() }));
vi.mock('./image-worker-bridge', () => ({ generateLOD: worker.generateLOD }));

describe('native image-store previews', () => {
    afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); worker.generateLOD.mockReset(); });

    it('can prefer exactly one stored preview while keeping the normal fallback for older images', async () => {
        vi.stubGlobal('window', { indexedDB, requestIdleCallback: vi.fn() });
        const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'green' } }).png().toBuffer();
        const blob = new Blob([Uint8Array.from(png)], { type: 'image/png' });
        const ref = await saveImageBlob(blob);
        const key = ref.slice('imgref://'.length);
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open('lovart_images');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        const put = (level: number) => new Promise<void>((resolve, reject) => {
            const tx = db.transaction('blobs', 'readwrite');
            tx.objectStore('blobs').put(blob, key + '__lod_' + level);
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(tx.error);
        });
        try {
            await put(64);
            const transactions = vi.spyOn(IDBDatabase.prototype, 'transaction');
            expect(acquireCachedImageThumbnail(ref)).toBeNull();
            expect(transactions).not.toHaveBeenCalled();
            expect(await getImageBlobUrlWithLODResolution(ref, 128, { exactLevelOnly: true })).toBeNull();
            const small = await getImageBlobUrlWithLODResolution(ref, 64);
            expect(small?.resolvedLevel).toEqual(64);
            transactions.mockClear();
            const cachedSmall = acquireCachedImageThumbnail(ref);
            expect(cachedSmall).toMatchObject(small!);
            cachedSmall!.release();
            expect(transactions).not.toHaveBeenCalled();
            await put(256);
            const large = await getImageBlobUrlWithLODResolution(ref, 128, { exactLevelOnly: true });
            expect(large?.resolvedLevel).toEqual(256);
            transactions.mockClear();
            const cachedLarge = acquireCachedImageThumbnail(ref);
            expect(cachedLarge).toMatchObject(large!);
            cachedLarge!.release();
            cachedLarge!.release();
            expect(transactions).not.toHaveBeenCalled();
        } finally {
            db.close();
        }
    });

    it('uses original GIF bytes at thumbnail zoom and fixes misleading PNG MIME', async () => {
        vi.stubGlobal('window', { indexedDB, requestIdleCallback: vi.fn() });
        const bytes = Buffer.from('GIF89a-animation-byte-fixture');
        const ref = await saveImageBlob(new Blob([bytes], { type: 'image/png' }));
        const resolved = await getImageBlobUrlWithLODResolution(ref, 32);
        expect(resolved?.resolvedLevel).toBeNull();
        const stored = await getImageBlob(ref);
        expect(stored?.type).toBe('image/gif');
        expect(Buffer.from(await stored!.arrayBuffer())).toEqual(bytes);
        const preview = await fetch(resolved!.url).then(response => response.blob());
        expect(Buffer.from(await preview.arrayBuffer())).toEqual(bytes);
    });

    it('generates one static poster set for concurrent consumers while preserving animation bytes', async () => {
        vi.stubGlobal('window', { indexedDB, requestIdleCallback: vi.fn() });
        const gif = await sharp(Buffer.from([255, 0, 0, 0, 255, 0]), { raw: { width: 1, height: 2, channels: 3, pageHeight: 1 } }).gif({ delay: [200, 200] }).toBuffer();
        const poster = await sharp(gif, { page: 0, pages: 1 }).png().toBuffer();
        worker.generateLOD.mockResolvedValue({ results: [{ level: 2048, mime: 'image/png', buffer: Uint8Array.from(poster).buffer }] });
        const ref = await saveImageBlob(new Blob([Uint8Array.from(gif)], { type: 'image/gif' }));
        const [a, b] = await Promise.all([getImageStaticPreview(ref, 32), getImageStaticPreview(ref, 32)]);
        expect(worker.generateLOD).toHaveBeenCalledTimes(1);
        expect(a).toEqual(b);
        expect(a?.resolvedLevel).toBe(2048);
        const response = await fetch(a!.url);
        const previewBuffer: ArrayBuffer = await response.arrayBuffer();
        const preview = Buffer.from(previewBuffer);
        expect((await sharp(preview).metadata()).format).toBe('png');
        expect(Buffer.from(await (await getImageBlob(ref))!.arrayBuffer())).toEqual(gif);
        expect((await getImageAnimationSource(ref))?.metadata.frameCount).toBe(2);
        await getImageStaticPreview(ref, 128);
        expect(worker.generateLOD).toHaveBeenCalledTimes(1);
        const readBlob = vi.spyOn(IDBObjectStore.prototype, 'get');
        const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction');
        expect(await inspectImageStoredLodLevels(ref)).toEqual({ hasBase: true, levels: [2048] });
        expect(readBlob).not.toHaveBeenCalled();
        expect(transaction).toHaveBeenCalledTimes(1);
    });

    it('returns cached original native URLs without reading IndexedDB again', async () => {
        vi.stubGlobal('window', { indexedDB, requestIdleCallback: vi.fn() });
        const ref = await saveImageBlob(new Blob(['GIF89a-animation-byte-fixture'], { type: 'image/gif' }));
        const first = await getImageBlobUrlWithLODResolution(ref, 32);
        const reads = vi.spyOn(IDBObjectStore.prototype, 'get');
        expect(await getImageBlobUrlWithLODResolution(ref, 4096)).toEqual(first);
        expect(reads).not.toHaveBeenCalled();
        reads.mockRestore();
    });

    it('keeps an acquired original URL valid under cache pressure and evicts after release', async () => {
        vi.stubGlobal('window', { indexedDB, requestIdleCallback: vi.fn() });
        const ref = await saveImageBlob(new Blob(['GIF89a-animation-byte-fixture'], { type: 'image/gif' }));
        // Simulate accounting pressure without allocating hundreds of MB of test pixels.
        vi.spyOn(Blob.prototype, 'size', 'get').mockReturnValue(600 * 1024 * 1024);
        const revoke = vi.spyOn(URL, 'revokeObjectURL');
        const acquired = await acquireOriginalImagePreview(ref);
        expect(acquired).not.toBeNull();
        expect(revoke).not.toHaveBeenCalledWith(acquired!.url);
        acquired!.release();
        expect(revoke).toHaveBeenCalledWith(acquired!.url);
        const count = revoke.mock.calls.length;
        acquired!.release();
        expect(revoke).toHaveBeenCalledTimes(count);
    });

    it('preserves different originals when two migrated projects share an element ID', async () => {
        vi.stubGlobal('window', { indexedDB });
        const migrate = (color: string) => migrateElementsToImageStore([{
            id: 'shared-element', type: 'image', content: 'data:image/svg+xml,' + encodeURIComponent(`<svg fill="${color}"/>`),
        }]);
        const first = await migrate('red');
        const second = await migrate('blue');
        expect(first.migratedCount).toBe(1);
        expect(second.migratedCount).toBe(1);
        expect(await (await getImageBlob(first.elements[0].content))?.text()).toBe('<svg fill="red"/>');
        expect(await (await getImageBlob(second.elements[0].content))?.text()).toBe('<svg fill="blue"/>');
    });

    it('keeps SVG previews as native vector files at thumbnail zoom', async () => {
        vi.stubGlobal('window', { indexedDB });
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="5" height="5"><path d="M0 0h5v5z"/></svg>';
        const ref = await saveImageBlob(new Blob([svg], { type: 'image/svg+xml' }));
        const resolved = await getImageBlobUrlWithLODResolution(ref, 16);
        expect(resolved?.resolvedLevel).toBeNull();
        expect(await (await getImageBlob(ref))!.text()).toBe(svg);
    });
});
