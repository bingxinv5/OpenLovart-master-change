import { createContext } from 'react';

// First images paint immediately. These slots are only used when a usable layer already exists.
export function createCanvasImageLayerQueue() {
    const urgent = new Set<() => void>();
    const normal = new Set<() => void>();
    let frame: number | null = null;

    function flush() {
        frame = null;
        for (let slots = 4; slots > 0; slots--) {
            const queue = urgent.size ? urgent : normal;
            const job = queue.values().next().value;
            if (!job) break;
            queue.delete(job);
            job();
        }
        if (urgent.size || normal.size) schedule();
    }

    function schedule() {
        if (frame === null) frame = requestAnimationFrame(flush);
    }

    return (job: () => void, priority: boolean) => {
        const queue = priority ? urgent : normal;
        queue.add(job);
        schedule();
        return () => {
            queue.delete(job);
            if (!urgent.size && !normal.size && frame !== null) {
                cancelAnimationFrame(frame);
                frame = null;
            }
        };
    };
}

export const CanvasImageLayerQueueContext = createContext<ReturnType<typeof createCanvasImageLayerQueue> | null>(null);
