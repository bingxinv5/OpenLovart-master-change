import type { SpatialIndex } from '@/lib/editor-kernel';
import {
    boundsIntersect,
    getCanvasElementBounds,
    getCanvasElementCenter,
    type CanvasBounds,
} from '@/lib/canvas-element-bounds';
import type { CanvasElement } from './canvas-types';
import { isCanvasElementOfType } from './canvas-types';
import { buildCanvasElementIndex, type CanvasElementIndex } from './canvas-element-index';

export interface CanvasRenderPlanInput {
    elements: CanvasElement[];
    elementIndex?: CanvasElementIndex;
    residentIds?: ReadonlySet<string>;
    selectedIds: string[];
    pan: { x: number; y: number };
    scale: number;
    viewportSize: { width: number; height: number };
    spatialIndex?: Pick<SpatialIndex, 'search' | 'size'> & Partial<Pick<SpatialIndex, 'has'>>;
    isDragging: boolean;
    isPanning: boolean;
    isResizing: boolean;
    isSelecting: boolean;
}

export interface CanvasRenderPlan {
    visibleElements: CanvasElement[];
    culledCount: number;
    virtualizedCount: number;
    deferredCount: number;
    maxVisibleElements: number;
    viewportMargin: number;
    partitionCount: number;
    partitionTileSize: number;
}

function clampValue(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, value));
}

function isAlwaysRenderedElement(element: CanvasElement, selectedSet: Set<string>, residentIds?: ReadonlySet<string>) {
    return selectedSet.has(element.id) || (isCanvasElementOfType(element, 'frame') && (!residentIds || residentIds.has(element.id)));
}

export function buildCanvasRenderPlan({
    elements,
    elementIndex = buildCanvasElementIndex(elements),
    residentIds,
    selectedIds,
    pan,
    scale,
    viewportSize,
    spatialIndex,
    isDragging,
    isPanning,
    isResizing,
    isSelecting,
}: CanvasRenderPlanInput): CanvasRenderPlan {
    const dynamicViewportMargin = clampValue(Math.round(240 / Math.max(scale, 0.16)), 180, 1400);
    const viewportPixels = Math.max(1, viewportSize.width * viewportSize.height);
    const baseVisibleCap = clampValue(Math.round(viewportPixels / 7200), 180, 900);
    const interactionPenalty = (isPanning || isDragging || isResizing || isSelecting) ? 80 : 0;
    const zoomAdjustment = scale <= 0.2 ? -100 : scale <= 0.45 ? -40 : scale >= 1.75 ? 120 : scale >= 1.1 ? 40 : 0;
    const maxVisibleElements = clampValue(baseVisibleCap + zoomAdjustment - interactionPenalty, 160, 1000);
    const partitionTileSize = clampValue(Math.round(520 / Math.max(scale, 0.2)), 260, 1400);

    if (viewportSize.width === 0 || viewportSize.height === 0) {
        const visibleFallback = elements.filter(el => !el.hidden);
        return {
            visibleElements: visibleFallback,
            culledCount: 0,
            virtualizedCount: 0,
            deferredCount: 0,
            maxVisibleElements,
            viewportMargin: dynamicViewportMargin,
            partitionCount: 1,
            partitionTileSize,
        };
    }

    const vpLeft = (-pan.x / scale) - dynamicViewportMargin;
    const vpTop = (-pan.y / scale) - dynamicViewportMargin;
    const vpRight = (viewportSize.width - pan.x) / scale + dynamicViewportMargin;
    const vpBottom = (viewportSize.height - pan.y) / scale + dynamicViewportMargin;
    const viewportBounds: CanvasBounds = { minX: vpLeft, minY: vpTop, maxX: vpRight, maxY: vpBottom };

    const selectedSet = new Set(selectedIds);
    const indexedHits = spatialIndex && spatialIndex.size > 0 ? new Set(spatialIndex.search(viewportBounds)) : null;
    let visible = elements.filter(el => {
        if (el.hidden) return false;
        if (isAlwaysRenderedElement(el, selectedSet, residentIds) || indexedHits?.has(el.id)) return true;
        const connectorBounds = elementIndex.connectorBounds.get(el.id);
        if (connectorBounds) return boundsIntersect(connectorBounds, viewportBounds);
        return (!indexedHits || spatialIndex?.has?.(el.id) === false)
            && boundsIntersect(getCanvasElementBounds(el), viewportBounds);
    });
    const culledCount = elements.length - elementIndex.hiddenElementIds.length - visible.length;

    let virtualizedCount = 0;
    let deferredCount = 0;
    let partitionCount = 0;
    if (visible.length > maxVisibleElements) {
        const vpCenterX = (vpLeft + vpRight) / 2;
        const vpCenterY = (vpTop + vpBottom) / 2;
        const alwaysRender: CanvasElement[] = [];
        const sortable: CanvasElement[] = [];

        for (const el of visible) {
            if (isAlwaysRenderedElement(el, selectedSet, residentIds)) {
                alwaysRender.push(el);
            } else {
                sortable.push(el);
            }
        }

        const remaining = maxVisibleElements - alwaysRender.length;
        if (remaining <= 0) {
            deferredCount = sortable.length;
            sortable.length = 0;
        } else if (sortable.length > remaining) {
            const partitions = new Map<string, CanvasElement[]>();
            for (const el of sortable) {
                const { x: centerX, y: centerY } = getCanvasElementCenter(el);
                const tileX = Math.floor(centerX / partitionTileSize);
                const tileY = Math.floor(centerY / partitionTileSize);
                const key = `${tileX}:${tileY}`;
                const bucket = partitions.get(key) || [];
                bucket.push(el);
                partitions.set(key, bucket);
            }

            partitionCount = partitions.size;
            const orderedPartitions = Array.from(partitions.entries())
                .map(([key, bucket]) => {
                    bucket.sort((a, b) => {
                        const centerA = getCanvasElementCenter(a);
                        const centerB = getCanvasElementCenter(b);
                        const dA = Math.abs(centerA.x - vpCenterX) + Math.abs(centerA.y - vpCenterY);
                        const dB = Math.abs(centerB.x - vpCenterX) + Math.abs(centerB.y - vpCenterY);
                        return dA - dB;
                    });
                    const [tileX, tileY] = key.split(':').map(Number);
                    return {
                        bucket,
                        distance: Math.abs((tileX + 0.5) * partitionTileSize - vpCenterX) + Math.abs((tileY + 0.5) * partitionTileSize - vpCenterY),
                    };
                })
                .sort((a, b) => a.distance - b.distance);

            const screenBounds: CanvasBounds = {
                minX: -pan.x / scale, minY: -pan.y / scale,
                maxX: (viewportSize.width - pan.x) / scale, maxY: (viewportSize.height - pan.y) / scale,
            };
            const nextVisible: CanvasElement[] = [];
            const preload: CanvasElement[] = [];
            // Keep the partition round-robin within each tier. A preload must never
            // displace an image that is already on the screen.
            for (let depth = 0, visited = 0; visited < sortable.length && nextVisible.length < remaining; depth++) {
                for (const partition of orderedPartitions) {
                    const candidate = partition.bucket[depth];
                    if (!candidate) continue;
                    visited++;
                    const bounds = elementIndex.connectorBounds.get(candidate.id) ?? getCanvasElementBounds(candidate);
                    if (boundsIntersect(bounds, screenBounds)) {
                        nextVisible.push(candidate);
                        if (nextVisible.length === remaining) break;
                    } else if (preload.length < remaining) {
                        preload.push(candidate);
                    }
                }
            }
            nextVisible.push(...preload.slice(0, remaining - nextVisible.length));

            deferredCount = Math.max(0, sortable.length - nextVisible.length);
            sortable.length = 0;
            sortable.push(...nextVisible);
        } else {
            partitionCount = sortable.length > 0 ? 1 : 0;
        }

        virtualizedCount = Math.max(0, visible.length - (alwaysRender.length + sortable.length));
        visible = [...alwaysRender, ...sortable];
    } else {
        partitionCount = visible.length > 0 ? 1 : 0;
    }

    return {
        visibleElements: visible,
        culledCount,
        virtualizedCount,
        deferredCount,
        maxVisibleElements,
        viewportMargin: dynamicViewportMargin,
        partitionCount,
        partitionTileSize,
    };
}
