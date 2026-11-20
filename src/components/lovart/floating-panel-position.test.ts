import { describe, expect, it } from 'vitest';
import {
    resolveFloatingPanelScale,
    resolveFloatingPanelScreenPosition,
} from './floating-panel-position';

const anchor = {
    x: 100,
    y: 200,
    width: 400,
    height: 400,
};

describe('resolveFloatingPanelScreenPosition', () => {
    const storyboardPanel = {
        viewport: { scale: 1, pan: { x: 0, y: 0 } },
        panelWidth: 420,
        panelHeight: 336,
        viewportWidth: 2536,
        viewportHeight: 1310,
        gap: 16,
        marginTop: 64,
        marginLeft: 76,
        sidePlacement: 'right-or-dock' as const,
    };

    it('aligns storyboard planning with the image when its right side fits', () => {
        expect(resolveFloatingPanelScreenPosition({
            ...storyboardPanel,
            anchor: { x: 639, y: 346, width: 814, height: 352 },
        })).toEqual({ left: 1469, top: 346, placement: 'right' });
    });

    it('uses the right dock when the image leaves too little room on its right', () => {
        expect(resolveFloatingPanelScreenPosition({
            ...storyboardPanel,
            anchor: { x: 1560, y: 410, width: 640, height: 340 },
        })).toEqual({ left: 2100, top: 64, placement: 'dock' });
    });

    it('clears a generation panel that extends beyond the edge of the source image', () => {
        expect(resolveFloatingPanelScreenPosition({
            ...storyboardPanel,
            anchor: { x: 610, y: 346, width: 590, height: 262 },
            avoidBounds: { x: 545, y: 629, width: 720, height: 214 },
        })).toEqual({ left: 1281, top: 346, placement: 'right' });
    });

    it('keeps the controls in view when an adjacent panel would extend below the viewport', () => {
        expect(resolveFloatingPanelScreenPosition({
            ...storyboardPanel,
            anchor: { x: 639, y: 1230, width: 814, height: 352 },
        })).toEqual({ left: 1469, top: 958, placement: 'right' });
    });

    it('keeps image panels clear of the persistent left tools and top navigation', () => {
        const position = resolveFloatingPanelScreenPosition({ anchor: { x: 188, y: 151, width: 400, height: 400 },
            viewport: { scale: 1, pan: { x: 0, y: 0 } }, panelWidth: 620, panelHeight: 240, panelScale: 1.16,
            viewportWidth: 1344, viewportHeight: 1244, marginLeft: 80, marginTop: 64 });
        expect(position.left).toBe(80);
        expect(position.top).toBeGreaterThanOrEqual(64);
        expect(position.left + 620 * 1.16).toBeLessThanOrEqual(1344 - 16);
    });
    it('leaves space for the image toolbar when the prompt panel flips above', () => {
        const position = resolveFloatingPanelScreenPosition({ anchor: { x: 500, y: 800, width: 200, height: 100 },
            viewport: { scale: 1, pan: { x: 0, y: 0 } }, panelWidth: 620, panelHeight: 200,
            viewportWidth: 1440, viewportHeight: 960, aboveGap: 64 });
        expect(position.placement).toBe('above');
        expect(position.top + 200).toBe(736);
        expect(position.top + 200).toBeLessThan(800 - 48);
    });
    it('tracks the current visual pan without changing panel scale', () => {
        const initial = resolveFloatingPanelScreenPosition({
            anchor,
            viewport: { scale: 0.5, pan: { x: 10, y: 20 } },
            panelWidth: 620,
            panelHeight: 240,
            panelScale: 1.16,
        });
        const moved = resolveFloatingPanelScreenPosition({
            anchor,
            viewport: { scale: 0.5, pan: { x: 130, y: -40 } },
            panelWidth: 620,
            panelHeight: 240,
            panelScale: 1.16,
        });

        expect(moved.left - initial.left).toBeCloseTo(120);
        expect(moved.top - initial.top).toBeCloseTo(-60);
    });

    it('projects the anchor with the visual scale while the panel remains screen-sized', () => {
        const halfScale = resolveFloatingPanelScreenPosition({
            anchor,
            viewport: { scale: 0.5, pan: { x: 0, y: 0 } },
            panelWidth: 620,
            panelHeight: 200,
            panelScale: 1.16,
        });
        const quarterScale = resolveFloatingPanelScreenPosition({
            anchor,
            viewport: { scale: 0.25, pan: { x: 0, y: 0 } },
            panelWidth: 620,
            panelHeight: 200,
            panelScale: 1.16,
        });

        expect(halfScale.top).toBe(320);
        expect(quarterScale.top).toBe(170);
        expect(resolveFloatingPanelScale('scale(1.16)')).toBe(1.16);
    });

    it('flips above the anchor when the panel does not fit below', () => {
        const position = resolveFloatingPanelScreenPosition({
            anchor: { x: 500, y: 800, width: 200, height: 100 },
            viewport: { scale: 1, pan: { x: 0, y: 0 } },
            panelWidth: 620,
            panelHeight: 200,
            panelScale: 1.16,
            viewportWidth: 1440,
            viewportHeight: 960,
        });

        expect(position.placement).toBe('above');
        expect(position.top).toBeCloseTo(548);
    });

    it('clamps the panel inside the viewport margins', () => {
        const position = resolveFloatingPanelScreenPosition({
            anchor: { x: -1000, y: -1000, width: 100, height: 100 },
            viewport: { scale: 1, pan: { x: 0, y: 0 } },
            panelWidth: 620,
            panelHeight: 1200,
            panelScale: 1,
            viewportWidth: 800,
            viewportHeight: 600,
            margin: 16,
        });

        expect(position.left).toBe(16);
        expect(position.top).toBe(16);
    });
});
