import { describe, expect, it } from 'vitest';
import { buildCanvasRenderPlan } from './canvas-render-plan';
import type { CanvasElement } from './canvas-types';

function makeElement(id: string, attrs: Partial<CanvasElement> = {}): CanvasElement {
    return {
        id,
        type: 'image',
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        ...attrs,
    };
}

function buildDefaultPlan(overrides: Partial<Parameters<typeof buildCanvasRenderPlan>[0]> = {}) {
    return buildCanvasRenderPlan({
        elements: [],
        selectedIds: [],
        pan: { x: 0, y: 0 },
        scale: 1,
        viewportSize: { width: 1000, height: 1000 },
        isDragging: false,
        isPanning: false,
        isResizing: false,
        isSelecting: false,
        ...overrides,
    });
}

describe('buildCanvasRenderPlan', () => {
    it('mounts an approaching chunk without mounting its offscreen frames', () => {
        const elements = [
            makeElement('resident-frame', { type: 'frame', x: 9000 }),
            makeElement('entering-frame', { type: 'frame', x: 300 }),
            makeElement('child', { x: 350, parentFrameId: 'entering-frame' }),
            makeElement('another-frame', { type: 'frame', x: 14000 }),
        ];
        const plan = buildDefaultPlan({
            elements,
            residentIds: new Set(['resident-frame']),
            spatialIndex: { size: 1, search: () => [], has: id => id === 'resident-frame' },
        });
        expect(plan.visibleElements.map(el => el.id)).toEqual(['resident-frame', 'entering-frame', 'child']);
    });
    it('uses a non-virtualized fallback when viewport dimensions are not ready', () => {
        const result = buildDefaultPlan({
            viewportSize: { width: 0, height: 0 },
            elements: [
                makeElement('visible'),
                makeElement('hidden', { hidden: true }),
            ],
        });

        expect(result.visibleElements.map(element => element.id)).toEqual(['visible']);
        expect(result.culledCount).toBe(0);
        expect(result.virtualizedCount).toBe(0);
        expect(result.deferredCount).toBe(0);
        expect(result.partitionCount).toBe(1);
    });

    it('uses spatial index hits and still keeps selected elements and frames visible', () => {
        const searchCalls: unknown[] = [];
        const spatialIndex = {
            size: 1,
            search(bounds: unknown) {
                searchCalls.push(bounds);
                return ['indexed'];
            },
        };

        const result = buildDefaultPlan({
            spatialIndex,
            selectedIds: ['selected'],
            elements: [
                makeElement('indexed', { x: 100, y: 100 }),
                makeElement('selected', { x: 8000, y: 8000 }),
                makeElement('frame', { type: 'frame', x: 9000, y: 9000 }),
                makeElement('outside', { x: 11000, y: 11000 }),
            ],
        });

        expect(searchCalls).toHaveLength(1);
        expect(result.visibleElements.map(element => element.id)).toEqual([
            'indexed',
            'selected',
            'frame',
        ]);
    });

    it('culls connectors by endpoint bounds while keeping selected connectors visible', () => {
        const result = buildDefaultPlan({
            selectedIds: ['selected-connector'],
            elements: [
                makeElement('left-endpoint', { x: -1000, y: 100 }),
                makeElement('right-endpoint', { x: 1800, y: 100 }),
                makeElement('visible-connector', {
                    type: 'connector',
                    x: 9000,
                    y: 9000,
                    connectorFrom: 'left-endpoint',
                    connectorTo: 'right-endpoint',
                }),
                makeElement('far-a', { x: 4000, y: 4000 }),
                makeElement('far-b', { x: 4600, y: 4600 }),
                makeElement('culled-connector', {
                    type: 'connector',
                    x: 9200,
                    y: 9200,
                    connectorFrom: 'far-a',
                    connectorTo: 'far-b',
                }),
                makeElement('selected-connector', { type: 'connector', x: 9400, y: 9400 }),
            ],
        });

        const visibleIds = result.visibleElements.map(element => element.id);
        expect(visibleIds).toContain('visible-connector');
        expect(visibleIds).toContain('selected-connector');
        expect(visibleIds).not.toContain('culled-connector');
    });

    it('falls back to linear viewport culling when no spatial index is available', () => {
        const result = buildDefaultPlan({
            elements: [
                makeElement('inside', { x: 100, y: 100 }),
                makeElement('outside', { x: 5000, y: 5000 }),
            ],
        });

        expect(result.visibleElements.map(element => element.id)).toEqual(['inside']);
        expect(result.culledCount).toBe(1);
    });

    it('excludes hidden and stale index hits from the culling metrics', () => {
        const result = buildDefaultPlan({
            elements: [
                makeElement('visible'),
                makeElement('hidden', { hidden: true }),
                makeElement('outside', { x: 5000 }),
            ],
            spatialIndex: { size: 4, search: () => ['visible', 'hidden', 'previous-chunk'] },
        });
        expect(result.visibleElements.map(el => el.id)).toEqual(['visible']);
        expect(result.culledCount).toBe(1);
    });

    it('uses image fallback dimensions when culling legacy images without size', () => {
        const result = buildDefaultPlan({
            elements: [
                makeElement('legacy-image-edge', { x: -500, y: 100, width: undefined, height: undefined }),
                makeElement('far-legacy-image', { x: -900, y: 100, width: undefined, height: undefined }),
            ],
        });

        expect(result.visibleElements.map(element => element.id)).toEqual(['legacy-image-edge']);
    });

    it('virtualizes dense canvases while keeping selected and frame elements rendered', () => {
        const denseElements = Array.from({ length: 260 }, (_, index) => (
            makeElement(`image-${index}`, { x: index * 4, y: index * 3 })
        ));
        const specialElements = [
            makeElement('selected', { x: 10000, y: 10000 }),
            makeElement('frame', { type: 'frame', x: 12000, y: 12000 }),
            makeElement('connector', { type: 'connector', x: 14000, y: 14000 }),
        ];

        const result = buildDefaultPlan({
            elements: [...denseElements, ...specialElements],
            selectedIds: ['selected', 'connector'],
        });
        const visibleIds = new Set(result.visibleElements.map(element => element.id));

        expect(result.visibleElements.length).toBeLessThanOrEqual(result.maxVisibleElements);
        expect(result.virtualizedCount).toBeGreaterThan(0);
        expect(result.deferredCount).toBeGreaterThan(0);
        expect(result.partitionCount).toBeGreaterThan(0);
        expect(visibleIds.has('selected')).toBe(true);
        expect(visibleIds.has('frame')).toBe(true);
        expect(visibleIds.has('connector')).toBe(true);
    });

    it('lowers max visible elements during active interactions', () => {
        const idle = buildDefaultPlan({ viewportSize: { width: 1600, height: 1000 } });
        const dragging = buildDefaultPlan({
            viewportSize: { width: 1600, height: 1000 },
            isDragging: true,
        });

        expect(dragging.maxVisibleElements).toBeLessThan(idle.maxVisibleElements);
    });

    it('fills the actual viewport before spending its node budget in the preload margin', () => {
        const inside = Array.from({ length: 115 }, (_, i) => makeElement('inside-' + i, { x: 420, y: 410 }));
        const edge = makeElement('partial', { x: 985, y: 460 });
        const margin = Array.from({ length: 190 }, (_, i) => makeElement('margin-' + i, { x: 1100, y: i * 4 }));
        const result = buildDefaultPlan({ elements: [...margin, ...inside, edge] });
        const ids = new Set(result.visibleElements.map(el => el.id));
        expect([...inside, edge].every(el => ids.has(el.id))).toBe(true);
        expect(ids.size).toBe(result.maxVisibleElements);
        expect(result.deferredCount).toBe(inside.length + margin.length + 1 - ids.size);
    });

    it('defers ordinary nodes when the selection and frames already fill the budget', () => {
        const cap = buildDefaultPlan().maxVisibleElements;
        const selected = Array.from({ length: cap }, (_, i) => makeElement('selected-' + i));
        const frame = makeElement('frame', { type: 'frame' });
        const result = buildDefaultPlan({
            elements: [...selected, frame, makeElement('extra')],
            selectedIds: selected.map(el => el.id),
        });
        expect(result.visibleElements).toEqual([...selected, frame]);
        expect(result.deferredCount).toBe(1);
        expect(result.virtualizedCount).toBe(1);
    });
});
