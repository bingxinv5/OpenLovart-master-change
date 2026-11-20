import RBush from 'rbush';
import type { CanvasBounds } from '@/lib/canvas-element-bounds';
import type { CanvasElement } from './canvas-types';

export const OVERVIEW_TILE_SIZE = 512;
const TILE_MARGIN = 160;

export function getOverviewTileRange(pan: { x: number; y: number }, width: number, height: number) {
    return {
        left: Math.floor((-pan.x - TILE_MARGIN) / OVERVIEW_TILE_SIZE),
        right: Math.ceil((width - pan.x + TILE_MARGIN) / OVERVIEW_TILE_SIZE) - 1,
        top: Math.floor((-pan.y - TILE_MARGIN) / OVERVIEW_TILE_SIZE),
        bottom: Math.ceil((height - pan.y + TILE_MARGIN) / OVERVIEW_TILE_SIZE) - 1,
    };
}

function getElementSize(element: CanvasElement) {
    return {
        width: Math.max(1, element.width || (element.type === 'text' ? 200 : 100)),
        height: Math.max(1, element.height || (element.type === 'text' ? 40 : 100)),
    };
}

function getElementColor(element: CanvasElement, dark: boolean) {
    switch (element.type) {
        case 'image': return dark ? '#6366f1' : '#818cf8';
        case 'video': return dark ? '#8b5cf6' : '#a78bfa';
        case 'text': return '#fbbf24';
        case 'shape': return '#34d399';
        case 'path': return '#f472b6';
        case 'mark': return '#f87171';
        case 'image-generator':
        case 'video-generator':
        case 'storyboard-planner':
            return dark ? '#a855f7' : '#c084fc';
        default:
            return dark ? '#64748b' : '#94a3b8';
    }
}

interface TileItem extends CanvasBounds {
    element: CanvasElement;
    order: number;
    line?: { x1: number; y1: number; x2: number; y2: number };
}

export function createOverviewTilePainter(elements: CanvasElement[], selectedIds: string[], dark: boolean, scale: number) {
    const visible = elements.filter(el => !el.hidden);
    const byId = new Map(visible.map(el => [el.id, el]));
    const selected = new Set(selectedIds);
    const index = new RBush<TileItem>();
    const items: TileItem[] = [];
    for (const [order, element] of visible.entries()) {
        if (element.type === 'connector') {
            const from = byId.get(element.connectorFrom ?? '');
            const to = byId.get(element.connectorTo ?? '');
            if (!from || !to) continue;
            const a = getElementSize(from);
            const b = getElementSize(to);
            const x1 = from.x + a.width / 2;
            const y1 = from.y + a.height / 2;
            const x2 = to.x + b.width / 2;
            const y2 = to.y + b.height / 2;
            items.push({
                element, order, line: { x1, y1, x2, y2 },
                minX: Math.min(x1, x2), minY: Math.min(y1, y2),
                maxX: Math.max(x1, x2), maxY: Math.max(y1, y2),
            });
        } else {
            const { width, height } = getElementSize(element);
            const layer = element.type === 'frame' ? 1 : 2;
            items.push({
                element, order: layer * visible.length + order,
                minX: element.x, minY: element.y, maxX: element.x + width, maxY: element.y + height,
            });
        }
    }
    index.load(items);

    return (canvas: HTMLCanvasElement, col: number, row: number) => {
        const size = OVERVIEW_TILE_SIZE;
        const left = col * size, top = row * size;
        // Include the part of a neighbouring stroke that reaches across this tile.
        const hits = index.search({
            minX: (left - 2) / scale, minY: (top - 2) / scale,
            maxX: (left + size + 2) / scale, maxY: (top + size + 2) / scale,
        });
        if (!hits.length) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(scale, 0, 0, scale, -left, -top);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        hits.sort((a, b) => a.order - b.order);
        for (const { element, line, minX: x, minY: y, maxX, maxY } of hits) {
            const active = selected.has(element.id);
            const width = maxX - x, height = maxY - y;
            if (line) {
                ctx.beginPath();
                ctx.moveTo(line.x1, line.y1);
                ctx.lineTo(line.x2, line.y2);
                ctx.strokeStyle = active ? '#60a5fa' : dark ? '#64748b' : '#94a3b8';
                ctx.globalAlpha = active ? 0.95 : 0.62;
                ctx.lineWidth = (active ? 2.2 : 1.25) / scale;
                ctx.stroke();
            } else if (element.type === 'frame') {
                ctx.globalAlpha = 1;
                ctx.fillStyle = dark ? 'rgba(148,163,184,0.07)' : 'rgba(139,92,246,0.06)';
                ctx.strokeStyle = active ? '#60a5fa' : dark ? '#64748b' : '#a78bfa';
                ctx.lineWidth = (active ? 2.2 : 1.1) / scale;
                ctx.fillRect(x, y, width, height);
                ctx.strokeRect(x, y, width, height);
            } else {
                ctx.globalAlpha = 0.92;
                ctx.fillStyle = getElementColor(element, dark);
                if (element.type === 'shape' && element.shapeType === 'circle') {
                    ctx.beginPath();
                    ctx.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
                    ctx.fill();
                } else {
                    ctx.fillRect(x, y, width, height);
                }
                if (element.type === 'image') {
                    ctx.globalAlpha = 0.28;
                    ctx.fillStyle = dark ? '#e2e8f0' : '#ffffff';
                    ctx.fillRect(x + width * 0.08, y + height * 0.08, width * 0.84, height * 0.84);
                }
                if (active) {
                    ctx.globalAlpha = 1;
                    ctx.strokeStyle = '#60a5fa';
                    ctx.lineWidth = 2.4 / scale;
                    ctx.strokeRect(x, y, width, height);
                }
            }
        }
    };
}
