import { describe, expect, it } from 'vitest';
import { getOverviewTileRange, OVERVIEW_TILE_SIZE } from './canvas-overview-tiles';
import {
    LOW_ZOOM_OVERVIEW_ENTER_SCALE,
    LOW_ZOOM_OVERVIEW_EXIT_SCALE,
    resolveLowZoomOverviewActive,
} from './CanvasLowZoomOverviewLayer';

describe('resolveLowZoomOverviewActive', () => {
    it('covers translated viewports on both sides of the tile origin with bounded overscan', () => {
        for (const x of [-100000, -512, 0, 511.9, 100000]) {
            const { left, top, right, bottom } = getOverviewTileRange({ x, y: -x }, 1920, 1080);
            expect(left * OVERVIEW_TILE_SIZE + x).toBeLessThanOrEqual(0);
            expect((right + 1) * OVERVIEW_TILE_SIZE + x).toBeGreaterThanOrEqual(1920);
            expect(top * OVERVIEW_TILE_SIZE - x).toBeLessThanOrEqual(0);
            expect((bottom + 1) * OVERVIEW_TILE_SIZE - x).toBeGreaterThanOrEqual(1080);
            expect((right - left + 1) * (bottom - top + 1)).toBeLessThanOrEqual(24);
        }
    });
    it('enters at the low zoom threshold only while pan motion is active', () => {
        expect(resolveLowZoomOverviewActive({ motionActive: true, scale: LOW_ZOOM_OVERVIEW_ENTER_SCALE, wasActive: false })).toBe(true);
        expect(resolveLowZoomOverviewActive({ motionActive: false, scale: 0.14, wasActive: false })).toBe(false);
    });

    it('uses hysteresis until the exit threshold is reached', () => {
        expect(resolveLowZoomOverviewActive({ motionActive: true, scale: LOW_ZOOM_OVERVIEW_EXIT_SCALE - 0.01, wasActive: true })).toBe(true);
        expect(resolveLowZoomOverviewActive({ motionActive: true, scale: LOW_ZOOM_OVERVIEW_EXIT_SCALE, wasActive: true })).toBe(false);
    });
});
