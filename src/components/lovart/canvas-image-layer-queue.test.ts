import { afterEach, expect, it, vi } from 'vitest';
import { createCanvasImageLayerQueue } from './canvas-image-layer-queue';

afterEach(() => vi.unstubAllGlobals());

it('limits changes per frame, serves selected images first and drops cancelled work', () => {
    const frames = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(++frameId, cb); return frameId; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    const enqueue = createCanvasImageLayerQueue();
    const calls: number[] = [];
    const cancel = Array.from({ length: 7 }, (_, id) => enqueue(() => calls.push(id), id === 6));
    cancel[1]();
    function advance() {
        expect(frames.size).toBe(1);
        const [id, callback] = [...frames][0];
        frames.delete(id);
        callback(id * 16);
    }
    advance();
    expect(calls).toEqual([6, 0, 2, 3]);
    advance();
    expect(calls).toEqual([6, 0, 2, 3, 4, 5]);
    expect(frames.size).toBe(0);
    const removeLast = enqueue(() => calls.push(7), false);
    removeLast();
    expect(frames.size).toBe(0);
});
