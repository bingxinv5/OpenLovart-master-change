import React from 'react';
import type { CanvasElement } from './canvas-types';
import type { CanvasZoomViewport } from './canvas-zoom-session';
import { createOverviewTilePainter, getOverviewTileRange, OVERVIEW_TILE_SIZE } from './canvas-overview-tiles';

export const LOW_ZOOM_OVERVIEW_ENTER_SCALE = 0.32;
export const LOW_ZOOM_OVERVIEW_EXIT_SCALE = 0.36;
export function resolveLowZoomOverviewActive({
    motionActive,
    scale,
    wasActive,
}: {
    motionActive: boolean;
    scale: number;
    wasActive: boolean;
}) {
    if (!motionActive) return false;
    return wasActive
        ? scale < LOW_ZOOM_OVERVIEW_EXIT_SCALE
        : scale <= LOW_ZOOM_OVERVIEW_ENTER_SCALE;
}

interface CanvasLowZoomOverviewLayerProps {
    elements: CanvasElement[];
    selectedIds: string[];
    scale: number;
    active: boolean;
    outerRef: React.RefObject<HTMLDivElement | null>;
    visualViewportRef: React.RefObject<CanvasZoomViewport>;
    viewportSize: { width: number; height: number };
    canvasTheme?: 'light' | 'dark';
}

export const CanvasLowZoomOverviewLayer = React.memo(function CanvasLowZoomOverviewLayer({
    elements, selectedIds, scale, active, outerRef, visualViewportRef, viewportSize, canvasTheme,
}: CanvasLowZoomOverviewLayerProps) {
    const layerRef = React.useRef<HTMLDivElement>(null);
    const tilesRef = React.useRef(new Map<string, HTMLCanvasElement>());
    const paintsRef = React.useRef(0);
    const paint = React.useMemo(() => createOverviewTilePainter(elements, selectedIds, canvasTheme === 'dark', scale),
        [elements, selectedIds, canvasTheme, scale]);
    const count = React.useMemo(() => elements.reduce((sum, el) => sum + Number(!el.hidden), 0), [elements]);

    React.useLayoutEffect(() => {
        const tiles = tilesRef.current;
        paintsRef.current = 0;
        return () => {
            for (const canvas of tiles.values()) canvas.width = 0;
            tiles.clear();
        };
    }, [paint]);

    React.useLayoutEffect(() => {
        const root = outerRef.current;
        const layer = layerRef.current;
        if (!active || !root || !layer || viewportSize.width <= 0 || viewportSize.height <= 0) return;
        const tiles = tilesRef.current;
        const worldSize = OVERVIEW_TILE_SIZE / scale;
        let previousRange = '';
        const update = () => {
            const { pan } = visualViewportRef.current;
            const { left, right, top, bottom } = getOverviewTileRange(pan, viewportSize.width, viewportSize.height);
            const range = [left,right,top,bottom].join(':');
            if (range === previousRange) return;
            previousRange = range;
            layer.style.left = `${left * worldSize}px`;
            layer.style.top = `${top * worldSize}px`;
            layer.style.width = `${(right - left + 1) * worldSize}px`;
            layer.style.height = `${(bottom - top + 1) * worldSize}px`;
            const activeTiles = new Set<HTMLCanvasElement>();
            for (let row = top; row <= bottom; row++) {
                for (let col = left; col <= right; col++) {
                    const key = `${col}:${row}`;
                    let tile = tiles.get(key);
                    if (tile) tiles.delete(key);
                    else {
                        tile = document.createElement('canvas');
                        tile.width = tile.height = OVERVIEW_TILE_SIZE;
                        tile.style.position = 'absolute';
                        tile.style.width = tile.style.height = `${worldSize}px`;
                        tile.dataset.tile = key;
                        paint(tile, col, row);
                        paintsRef.current++;
                    }
                    tiles.set(key, tile);
                    activeTiles.add(tile);
                    tile.style.left = `${(col - left) * worldSize}px`;
                    tile.style.top = `${(row - top) * worldSize}px`;
                    if (tile.parentNode !== layer) layer.appendChild(tile);
                }
            }
            for (const child of Array.from(layer.children)) {
                if (!activeTiles.has(child as HTMLCanvasElement)) child.remove();
            }
            // Keep a small strip for reversals as well as the viewport and its margin.
            const limit = activeTiles.size + 8;
            for (const [key, tile] of tiles) {
                if (tiles.size <= limit) break;
                tiles.delete(key);
                tile.width = 0;
            }
            layer.dataset.tilePaints = String(paintsRef.current);
            layer.dataset.cachedTiles = String(tiles.size);
        };
        update();
        const observer = new MutationObserver(update);
        observer.observe(root, { attributes: true, attributeFilter: ['data-visual-pan-x', 'data-visual-pan-y'] });
        return () => { observer.disconnect(); layer.replaceChildren(); };
    }, [active, paint, outerRef, scale, viewportSize.width, viewportSize.height, visualViewportRef]);

    return active ? (
        <div ref={layerRef} className="canvas-low-zoom-overview pointer-events-none absolute z-20"
            data-testid="canvas-low-zoom-overview" data-active="true" data-overview-elements={count} aria-hidden="true" />
    ) : null;
});
