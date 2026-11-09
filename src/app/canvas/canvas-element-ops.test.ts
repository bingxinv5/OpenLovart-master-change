import { describe, expect, expectTypeOf, it } from 'vitest';
import type { CanvasElement, CanvasFrameElement, CanvasImageElement } from '@/components/lovart/canvas-types';
import { buildAutoGroupFrame, findGeneratorPlacementBounds, isValidImageElement } from './canvas-element-ops';

function makeElement(id: string, attrs: Partial<CanvasElement> = {}): CanvasElement {
    return {
        id,
        type: 'shape',
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        ...attrs,
    };
}

describe('canvas-element-ops typed helpers', () => {
    it('finds a visible edge slot next to an existing centered image', () => {
        const bounds = findGeneratorPlacementBounds({ elements: [makeElement('center', { x: 473, y: 422, width: 400, height: 400 })],
            viewport: { width: 1344, height: 1244, scale: 1, pan: { x: 0, y: 0 } }, width: 400, height: 400 });
        expect(bounds.x).toBe(905);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(1312);
        expect(bounds.y).toBe(422);
    });
    it('places four new nodes visibly without overlap, ignoring stale mouse coordinates outside the canvas', () => {
        const elements: CanvasElement[] = [];
        const viewport = { width: 1440, height: 1200, scale: 1, pan: { x: 0, y: 0 } };
        for (let index = 0; index < 4; index++) {
            const bounds = findGeneratorPlacementBounds({ elements, viewport, width: 400, height: 400,
                preferred: { x: -1000, y: -1000 } });
            expect(bounds.x).toBeGreaterThanOrEqual(80);
            expect(bounds.y).toBeGreaterThanOrEqual(64);
            expect(bounds.x + bounds.width).toBeLessThanOrEqual(1440 - 32);
            expect(bounds.y + bounds.height).toBeLessThanOrEqual(1200 - 32);
            for (const previous of elements) {
                expect(bounds.x >= previous.x + 432 || bounds.x + 432 <= previous.x
                    || bounds.y >= previous.y + 432 || bounds.y + 432 <= previous.y).toBe(true);
            }
            elements.push(makeElement(String(index), bounds));
        }
    });

    it('uses canvas coordinates after pan/zoom and finds a free fallback when the view is full', () => {
        const viewport = { width: 900, height: 700, scale: 0.5, pan: { x: 200, y: -300 } };
        const bounds = findGeneratorPlacementBounds({ elements: [], viewport, width: 400, height: 400 });
        expect(bounds.x * 0.5 + 200).toBeGreaterThanOrEqual(80);
        expect(bounds.y * 0.5 - 300).toBeGreaterThanOrEqual(64);
        const full = makeElement('full', { x: -1000, y: -1000, width: 5000, height: 5000 });
        expect(findGeneratorPlacementBounds({ elements: [full], viewport, width: 400, height: 400 }).x).toBeGreaterThan(4000);
    });
    it('narrows valid image elements to the image union member with content', () => {
        const element = makeElement('image-1', { type: 'image', content: 'imgref:1' });

        expect(isValidImageElement(element)).toBe(true);
        if (isValidImageElement(element)) {
            expectTypeOf(element).toMatchTypeOf<CanvasImageElement & { content: string }>();
            expect(element.content).toBe('imgref:1');
        }

        expect(isValidImageElement(makeElement('image-empty', { type: 'image' }))).toBe(false);
        expect(isValidImageElement(makeElement('video-1', { type: 'video', content: 'video.mp4' }))).toBe(false);
    });

    it('returns a frame union member when building auto group frames', () => {
        const result = buildAutoGroupFrame([
            makeElement('shape-1', { x: 20, y: 30, width: 80, height: 60 }),
            makeElement('connector-1', { type: 'connector', x: 0, y: 0, width: 999, height: 999 }),
        ], 'Group', () => 'frame-1');

        expect(result?.frame).toMatchObject({
            id: 'frame-1',
            type: 'frame',
            x: 0,
            y: 10,
            width: 120,
            height: 100,
            frameName: 'Group',
            groupFrame: true,
        });

        if (result) {
            expectTypeOf(result.frame).toEqualTypeOf<CanvasFrameElement>();
        }
    });
});
