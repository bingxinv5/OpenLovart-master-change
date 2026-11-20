import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { boundsIntersect, getCanvasElementBounds } from '@/lib/canvas-element-bounds';
import type { CanvasElement } from './canvas-types';
import type { CanvasZoomViewport } from './canvas-zoom-session';

export interface CanvasDetailWindow {
    kind: 'pan' | 'zoom';
    viewport: CanvasZoomViewport;
    retainedIds: ReadonlySet<string>;
    restoring: boolean;
    releasePoint?: { x: number; y: number };
}

const FIRST_BATCH = 8;
const RESTORE_BUDGET_MS = 5;

function nextBatchSize(previous: number, spentMs: number, frameMs: number, inMargin: boolean) {
    // Work that ran before our frame callback and a missed frame both reduce the next batch.
    const busy = spentMs > RESTORE_BUDGET_MS || frameMs > 21;
    const next = busy ? Math.floor(previous * 0.75) : previous + 3;
    return inMargin ? Math.max(12, Math.min(32, next)) : Math.max(6, Math.min(16, next));
}

export function useCanvasDetailRestore(
    elements: CanvasElement[],
    detailWindow: CanvasDetailWindow | null,
    pan: CanvasZoomViewport['pan'],
    scale: number,
    size: { width: number; height: number },
    selectedIds: string[],
    reveal: () => void,
    finish: () => void,
) {
    const order = useMemo(() => {
        if (!detailWindow?.restoring) return null;
        const bounds = {
            minX: -pan.x / scale, minY: -pan.y / scale,
            maxX: (size.width - pan.x) / scale, maxY: (size.height - pan.y) / scale,
        };
        const selected = new Set(selectedIds);
        const point = detailWindow.releasePoint;
        // Ports extend a few CSS pixels beyond their element.
        const hitBounds = point && {
            minX: (point.x - pan.x - 20) / scale, minY: (point.y - pan.y - 20) / scale,
            maxX: (point.x - pan.x + 20) / scale, maxY: (point.y - pan.y + 20) / scale,
        };
        const onscreen: string[] = [];
        const margin: string[] = [];
        for (const el of elements) {
            if (el.type === 'connector' || selected.has(el.id) || detailWindow.retainedIds.has(el.id)) continue;
            const elementBounds = getCanvasElementBounds(el);
            if (hitBounds && boundsIntersect(elementBounds, hitBounds)) continue;
            const group = boundsIntersect(elementBounds, bounds) ? onscreen : margin;
            group.push(el.id);
        }
        return {
            rank: new Map([...onscreen, ...margin].map((id, i) => [id, i])),
            onscreenCount: onscreen.length,
        };
    }, [elements, detailWindow, pan, scale, size, selectedIds]);

    const [progress, setProgress] = useState<{ window: CanvasDetailWindow; count: number } | null>(null);
    const lastBatch = useRef<{ window: CanvasDetailWindow; size: number; frameTime: number } | null>(null);
    const current = progress?.window === detailWindow ? progress : null;
    const count = current?.count ?? FIRST_BATCH;
    useLayoutEffect(() => {
        if (!order || !detailWindow) {
            lastBatch.current = null;
            return;
        }
        if (detailWindow.kind === 'zoom') reveal();
        const frame = requestAnimationFrame(time => {
            if (count >= order.rank.size) finish();
            else {
                const last = lastBatch.current;
                const size = last?.window === detailWindow
                    ? nextBatchSize(last.size, performance.now() - time, time - last.frameTime, count >= order.onscreenCount)
                    : FIRST_BATCH;
                lastBatch.current = { window: detailWindow, size, frameTime: time };
                setProgress({ window: detailWindow, count: count + size });
            }
        });
        return () => cancelAnimationFrame(frame);
    }, [order, detailWindow, count, reveal, finish]);

    const visibleElements = useMemo(() => {
        if (!detailWindow) return elements;
        if (!detailWindow.restoring) return elements.filter(el => detailWindow.retainedIds.has(el.id));
        if (!order || count >= order.rank.size) return elements;
        return elements.filter(el => (order.rank.get(el.id) ?? -1) < count);
    }, [elements, detailWindow, order, count]);
    const fillingViewport = !!order && count < order.onscreenCount;
    return {
        visibleElements,
        showPanBackdrop: detailWindow?.kind === 'pan' && fillingViewport,
        showZoomBackdrop: detailWindow?.kind === 'zoom' && fillingViewport,
    };
}
