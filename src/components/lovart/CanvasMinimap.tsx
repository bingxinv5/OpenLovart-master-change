import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Focus, ChevronDown, ChevronUp, Scan } from 'lucide-react';
import type { CanvasElement } from './canvas-types';
import {
    CANVAS_FIT_ALL_MAX_SCALE,
    CANVAS_ZOOM_BUTTON_STEP,
    clampCanvasScale,
    formatCanvasZoomPercent,
    offsetCanvasScale,
} from './canvas-viewport-utils';

interface CanvasMinimapProps {
    elements: CanvasElement[];
    scale: number;
    pan: { x: number; y: number };
    viewportSize: { width: number; height: number };
    selectedIds: string[];
    onPanChange: (pan: { x: number; y: number }) => void;
    onScaleChange?: (scale: number) => void;
    rightOffset?: number;
    canvasTheme?: 'light' | 'dark';
    isPanning?: boolean;
}

/* ─── Layout ─── */
const WORLD_PADDING = 250;
const MINIMAP_W = 218;
const MINIMAP_H = 148;

function prepareMinimapCanvas(canvas: HTMLCanvasElement, pixelRatio: number) {
    const width = Math.round(MINIMAP_W * pixelRatio);
    const height = Math.round(MINIMAP_H * pixelRatio);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
        ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        ctx.clearRect(0, 0, MINIMAP_W, MINIMAP_H);
    }
    return ctx;
}

type MinimapPalette = {
    canvasBg: string;
    gridDot: string;
    elImage: string;
    elVideo: string;
    elText: string;
    elShape: string;
    elPath: string;
    elFrame: string;
    elFrameStroke: string;
    elMark: string;
    elGenerator: string;
    elSelected: string;
    elDefault: string;
    vpStroke: string;
    vpFill: string;
    vpGlow: string;
    dimOverlay: string;
    crosshair: string;
    crossDot: string;
};

const MINIMAP_PALETTES: Record<'light' | 'dark', MinimapPalette> = {
    light: {
        canvasBg: '#f2f2f5',
        gridDot: 'rgba(0,0,0,0.045)',
        elImage: '#818cf8',
        elVideo: '#a78bfa',
        elText: '#fbbf24',
        elShape: '#34d399',
        elPath: '#f472b6',
        elFrame: 'rgba(139,92,246,0.08)',
        elFrameStroke: 'rgba(139,92,246,0.25)',
        elMark: '#f87171',
        elGenerator: '#c084fc',
        elSelected: '#7c3aed',
        elDefault: 'rgba(0,0,0,0.10)',
        vpStroke: 'rgba(124,58,237,0.55)',
        vpFill: 'rgba(124,58,237,0.04)',
        vpGlow: 'rgba(124,58,237,0.12)',
        dimOverlay: 'rgba(255,255,255,0.50)',
        crosshair: 'rgba(124,58,237,0.25)',
        crossDot: '#7c3aed',
    },
    dark: {
        canvasBg: '#050607',
        gridDot: 'rgba(122,139,153,0.18)',
        elImage: '#818cf8',
        elVideo: '#a78bfa',
        elText: '#fbbf24',
        elShape: '#34d399',
        elPath: '#f472b6',
        elFrame: 'rgba(148,163,184,0.08)',
        elFrameStroke: 'rgba(148,163,184,0.24)',
        elMark: '#f87171',
        elGenerator: '#c084fc',
        elSelected: '#a78bfa',
        elDefault: 'rgba(148,163,184,0.16)',
        vpStroke: 'rgba(167,139,250,0.7)',
        vpFill: 'rgba(167,139,250,0.08)',
        vpGlow: 'rgba(167,139,250,0.18)',
        dimOverlay: 'rgba(0,0,0,0.34)',
        crosshair: 'rgba(148,163,184,0.28)',
        crossDot: '#a78bfa',
    },
};

/**
 * Minimap – light-theme glass panel that matches the workbench's
 * white / gray-100 / violet-accent design system.
 */
export const CanvasMinimap = React.memo(function CanvasMinimap({
    elements,
    scale,
    pan,
    viewportSize,
    selectedIds,
    onPanChange,
    onScaleChange,
    rightOffset,
    canvasTheme = 'light',
    isPanning = false,
}: CanvasMinimapProps) {
    const [collapsed, setCollapsed] = useState(false);
    const [hovered, setHovered] = useState(false);
    const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
    const [isDragging, setIsDragging] = useState(false);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const mapRef = useRef<HTMLCanvasElement>(null);
    const isDraggingRef = useRef(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const rafRef = useRef(0);
    const lastPanDrawAtRef = useRef(0);
    const hoverRafRef = useRef(0);
    const pendingHoverPosRef = useRef<{ x: number; y: number } | null>(null);
    const palette = MINIMAP_PALETTES[canvasTheme];
    const pixelRatio = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
    const minimapPositionCss = useMemo(
        () => `.canvas-minimap-position { right: ${(rightOffset ?? 0) + 4}px; }`,
        [rightOffset],
    );

    /* ── World bounds ── */
    const worldBounds = useMemo(() => {
        const vis = elements.filter(el => !el.hidden && el.type !== 'connector');
        if (vis.length === 0) return { minX: -500, minY: -500, maxX: 500, maxY: 500 };
        let mnX = Infinity, mnY = Infinity, mxX = -Infinity, mxY = -Infinity;
        for (const el of vis) {
            const r = el.x + (el.width || 100), b = el.y + (el.height || 100);
            if (el.x < mnX) mnX = el.x;
            if (el.y < mnY) mnY = el.y;
            if (r > mxX) mxX = r;
            if (b > mxY) mxY = b;
        }
        return { minX: mnX - WORLD_PADDING, minY: mnY - WORLD_PADDING, maxX: mxX + WORLD_PADDING, maxY: mxY + WORLD_PADDING };
    }, [elements]);

    /* ── Expanded bounds (always include viewport) ── */
    const expandedBounds = useMemo(() => {
        const vl = -pan.x / scale, vt = -pan.y / scale;
        const vr = (viewportSize.width - pan.x) / scale, vb = (viewportSize.height - pan.y) / scale;
        return {
            minX: Math.min(worldBounds.minX, vl - WORLD_PADDING),
            minY: Math.min(worldBounds.minY, vt - WORLD_PADDING),
            maxX: Math.max(worldBounds.maxX, vr + WORLD_PADDING),
            maxY: Math.max(worldBounds.maxY, vb + WORLD_PADDING),
        };
    }, [worldBounds, pan, scale, viewportSize]);

    const worldW = expandedBounds.maxX - expandedBounds.minX || 1;
    const worldH = expandedBounds.maxY - expandedBounds.minY || 1;
    const mapScale = Math.min(MINIMAP_W / worldW, MINIMAP_H / worldH);

    const toMX = useCallback((wx: number) => (wx - expandedBounds.minX) * mapScale, [expandedBounds.minX, mapScale]);
    const toMY = useCallback((wy: number) => (wy - expandedBounds.minY) * mapScale, [expandedBounds.minY, mapScale]);

    const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

    /* ── Element color resolver ── */
    const elColor = useCallback((el: CanvasElement, sel: boolean): string => {
        if (sel) return palette.elSelected;
        switch (el.type) {
            case 'image': return palette.elImage;
            case 'video': return palette.elVideo;
            case 'text': return palette.elText;
            case 'shape': return palette.elShape;
            case 'path': return palette.elPath;
            case 'frame': return palette.elFrame;
            case 'mark': return palette.elMark;
            case 'image-generator': case 'video-generator': return palette.elGenerator;
            default: return palette.elDefault;
        }
    }, [palette]);

    /* Draw the map when its contents or world-to-map projection changes. */
    useEffect(() => {
        const canvas = mapRef.current;
        if (!canvas || collapsed) return;

        const frame = requestAnimationFrame(() => {
            const ctx = prepareMinimapCanvas(canvas, pixelRatio);
            if (!ctx) return;

            /* Background */
            ctx.fillStyle = palette.canvasBg;
            ctx.beginPath();
            ctx.roundRect(0, 0, MINIMAP_W, MINIMAP_H, 4);
            ctx.fill();

            /* Dot grid */
            ctx.fillStyle = palette.gridDot;
            const step = 20 * mapScale;
            if (step > 3) {
                for (let gx = step; gx < MINIMAP_W; gx += step) {
                    for (let gy = step; gy < MINIMAP_H; gy += step) {
                        ctx.beginPath();
                        ctx.arc(gx, gy, 0.6, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
            }

            /* ── Draw elements ── */
            const vis = elements.filter(el => !el.hidden && el.type !== 'connector');
            const frames = vis.filter(el => el.type === 'frame');
            const rest = vis.filter(el => el.type !== 'frame');

            // Frames
            for (const el of frames) {
                const mx = toMX(el.x), my = toMY(el.y);
                const mw = Math.max(3, (el.width || 100) * mapScale);
                const mh = Math.max(3, (el.height || 100) * mapScale);
                const sel = selectedSet.has(el.id);
                ctx.fillStyle = sel ? palette.vpFill : palette.elFrame;
                ctx.strokeStyle = sel ? palette.elSelected : palette.elFrameStroke;
                ctx.lineWidth = sel ? 1 : 0.6;
                ctx.beginPath();
                ctx.roundRect(mx, my, mw, mh, 2);
                ctx.fill();
                ctx.stroke();
            }

            // Other elements
            for (const el of rest) {
                const mx = toMX(el.x), my = toMY(el.y);
                const mw = Math.max(2.5, (el.width || 60) * mapScale);
                const mh = Math.max(2.5, (el.height || 60) * mapScale);
                const sel = selectedSet.has(el.id);
                const color = elColor(el, sel);

                ctx.save();
                if (sel) {
                    ctx.shadowColor = palette.elSelected;
                    ctx.shadowBlur = 5;
                }
                ctx.fillStyle = color;

                if (el.type === 'shape' && el.shapeType === 'circle') {
                    ctx.beginPath();
                    ctx.ellipse(mx + mw / 2, my + mh / 2, mw / 2, mh / 2, 0, 0, Math.PI * 2);
                    ctx.fill();
                } else if (el.type === 'mark') {
                    const cx = mx + mw / 2, cy = my + mh / 2, r = Math.max(2, Math.min(mw, mh) / 2);
                    ctx.beginPath();
                    ctx.moveTo(cx, cy - r);
                    ctx.lineTo(cx + r, cy);
                    ctx.lineTo(cx, cy + r);
                    ctx.lineTo(cx - r, cy);
                    ctx.closePath();
                    ctx.fill();
                } else {
                    ctx.beginPath();
                    const rad = Math.min(1.5, mw / 3, mh / 3);
                    ctx.roundRect(mx, my, mw, mh, rad);
                    ctx.fill();
                }
                ctx.restore();
            }

        });
        return () => cancelAnimationFrame(frame);
    }, [collapsed, elements, elColor, mapScale, palette, pixelRatio, selectedSet, toMX, toMY]);

    /* The viewport and hover crosshair move independently of the map. */
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || collapsed) return;
        if (isPanning) {
            const now = performance.now();
            if (now - lastPanDrawAtRef.current < 96) return;
            lastPanDrawAtRef.current = now;
        } else {
            lastPanDrawAtRef.current = 0;
        }

        rafRef.current = requestAnimationFrame(() => {
            const ctx = prepareMinimapCanvas(canvas, pixelRatio);
            if (!ctx) return;
            const vl = -pan.x / scale, vt = -pan.y / scale;
            const vW = viewportSize.width / scale, vH = viewportSize.height / scale;
            const vx = toMX(vl), vy = toMY(vt), vw = vW * mapScale, vh = vH * mapScale;

            // Dim area outside viewport
            ctx.save();
            ctx.fillStyle = palette.dimOverlay;
            ctx.beginPath();
            ctx.roundRect(0, 0, MINIMAP_W, MINIMAP_H, 4);
            ctx.moveTo(vx, vy);
            ctx.lineTo(vx, vy + vh);
            ctx.lineTo(vx + vw, vy + vh);
            ctx.lineTo(vx + vw, vy);
            ctx.closePath();
            ctx.fill('evenodd');
            ctx.restore();

            // Viewport glow + stroke
            ctx.save();
            ctx.shadowColor = palette.vpGlow;
            ctx.shadowBlur = 6;
            ctx.strokeStyle = palette.vpStroke;
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.roundRect(vx, vy, vw, vh, 2);
            ctx.stroke();
            ctx.restore();

            // Viewport fill
            ctx.fillStyle = palette.vpFill;
            ctx.beginPath();
            ctx.roundRect(vx, vy, vw, vh, 2);
            ctx.fill();

            // Corner handles
            ctx.fillStyle = palette.crossDot;
            for (const [cx, cy] of [[vx, vy], [vx + vw, vy], [vx, vy + vh], [vx + vw, vy + vh]]) {
                ctx.beginPath();
                ctx.arc(cx, cy, 2, 0, Math.PI * 2);
                ctx.fill();
            }

            /* ── Hover crosshair ── */
            if (hoverPos && hovered && !isDragging) {
                ctx.save();
                ctx.strokeStyle = palette.crosshair;
                ctx.lineWidth = 0.8;
                ctx.setLineDash([3, 3]);
                ctx.beginPath();
                ctx.moveTo(hoverPos.x, 0);
                ctx.lineTo(hoverPos.x, MINIMAP_H);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(0, hoverPos.y);
                ctx.lineTo(MINIMAP_W, hoverPos.y);
                ctx.stroke();
                ctx.restore();

                ctx.fillStyle = palette.crossDot;
                ctx.beginPath();
                ctx.arc(hoverPos.x, hoverPos.y, 2.2, 0, Math.PI * 2);
                ctx.fill();
            }
        });

        return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
    }, [pan, scale, viewportSize, collapsed, toMX, toMY, mapScale, hoverPos, hovered, isDragging, palette, pixelRatio, isPanning]);

    /* ── Navigation ── */
    const navigateTo = useCallback((clientX: number, clientY: number) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const mx = (clientX - rect.left) * (MINIMAP_W / rect.width);
        const my = (clientY - rect.top) * (MINIMAP_H / rect.height);
        const wx = mx / mapScale + expandedBounds.minX;
        const wy = my / mapScale + expandedBounds.minY;
        onPanChange({ x: -(wx * scale - viewportSize.width / 2), y: -(wy * scale - viewportSize.height / 2) });
    }, [expandedBounds.minX, expandedBounds.minY, mapScale, onPanChange, scale, viewportSize]);

    const handleMouseDown = useCallback((e: React.MouseEvent) => {
        e.stopPropagation(); e.preventDefault();
        isDraggingRef.current = true;
        setIsDragging(true);
        navigateTo(e.clientX, e.clientY);
    }, [navigateTo]);

    const scheduleHoverPos = useCallback((nextPos: { x: number; y: number }) => {
        pendingHoverPosRef.current = nextPos;
        if (hoverRafRef.current) {
            return;
        }

        hoverRafRef.current = requestAnimationFrame(() => {
            hoverRafRef.current = 0;
            const pending = pendingHoverPosRef.current;
            pendingHoverPosRef.current = null;
            if (!pending) {
                return;
            }

            setHoverPos((current) => {
                if (current && current.x === pending.x && current.y === pending.y) {
                    return current;
                }
                return pending;
            });
        });
    }, []);

    const clearHoverPos = useCallback(() => {
        pendingHoverPosRef.current = null;
        if (hoverRafRef.current) {
            cancelAnimationFrame(hoverRafRef.current);
            hoverRafRef.current = 0;
        }
        setHoverPos((current) => current === null ? current : null);
    }, []);

    const handleCanvasMouseMove = useCallback((e: React.MouseEvent) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
            scheduleHoverPos({
                x: Math.round((e.clientX - rect.left) * (MINIMAP_W / rect.width)),
                y: Math.round((e.clientY - rect.top) * (MINIMAP_H / rect.height)),
            });
        }
        if (isDraggingRef.current) { e.stopPropagation(); e.preventDefault(); navigateTo(e.clientX, e.clientY); }
    }, [navigateTo, scheduleHoverPos]);

    const handleMouseUp = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        isDraggingRef.current = false;
        setIsDragging(false);
    }, []);

    useEffect(() => {
        const up = () => {
            isDraggingRef.current = false;
            setIsDragging(false);
        };
        window.addEventListener('mouseup', up);
        return () => window.removeEventListener('mouseup', up);
    }, []);

    useEffect(() => {
        const move = (e: MouseEvent) => { if (isDraggingRef.current) navigateTo(e.clientX, e.clientY); };
        window.addEventListener('mousemove', move);
        return () => window.removeEventListener('mousemove', move);
    }, [navigateTo]);

    useEffect(() => () => {
        if (hoverRafRef.current) {
            cancelAnimationFrame(hoverRafRef.current);
        }
    }, []);

    /* ── Fit All ── */
    const fitAll = useCallback(() => {
        const vis = elements.filter(el => !el.hidden && el.type !== 'connector');
        if (vis.length === 0) return;
        let mnX = Infinity, mnY = Infinity, mxX = -Infinity, mxY = -Infinity;
        for (const el of vis) {
            mnX = Math.min(mnX, el.x); mnY = Math.min(mnY, el.y);
            mxX = Math.max(mxX, el.x + (el.width || 100)); mxY = Math.max(mxY, el.y + (el.height || 100));
        }
        const cw = Math.max(1, mxX - mnX), ch = Math.max(1, mxY - mnY), pad = 80;
        const safeViewportWidth = Math.max(1, viewportSize.width - pad * 2);
        const safeViewportHeight = Math.max(1, viewportSize.height - pad * 2);
        const s = clampCanvasScale(Math.min(safeViewportWidth / cw, safeViewportHeight / ch, CANVAS_FIT_ALL_MAX_SCALE));
        onScaleChange?.(s);
        onPanChange({ x: viewportSize.width / 2 - (mnX + cw / 2) * s, y: viewportSize.height / 2 - (mnY + ch / 2) * s });
    }, [elements, viewportSize, onPanChange, onScaleChange]);

    const elementCount = useMemo(() => elements.filter(el => !el.hidden && el.type !== 'connector').length, [elements]);

    /* ═══ Collapsed ═══ */
    if (collapsed) {
        return (
            <>
            <style>{minimapPositionCss}</style>
            <div className="canvas-minimap-position absolute bottom-4 z-[25] transition-all duration-300" ref={containerRef}>
                <button
                    onClick={() => setCollapsed(false)}
                    className="canvas-minimap-button group flex items-center gap-1 px-2 py-[5px]
                               rounded-2xl
                               shadow-xl
                               transition-all duration-200"
                    title="展开小地图"
                >
                    <Scan size={12} strokeWidth={1.8} className="text-gray-400 group-hover:text-violet-500 transition-colors" />
                    <ChevronUp size={10} strokeWidth={2} className="text-gray-300 group-hover:text-gray-500 transition-colors" />
                    {elementCount > 0 && (
                        <span className="text-[9px] font-semibold text-gray-400 tabular-nums ml-px">
                            {elementCount}
                        </span>
                    )}
                </button>
            </div>
            </>
        );
    }

    /* ═══ Expanded ═══ */
    return (
        <>
        <style>{minimapPositionCss}</style>
        <div
            ref={containerRef}
            className="canvas-minimap-position absolute bottom-4 z-[25] select-none group/map flex flex-col items-end transition-all duration-300"
            onMouseDown={e => e.stopPropagation()}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => { setHovered((current) => current ? false : current); clearHoverPos(); }}
        >
            {/* ── Map canvas ── */}
            <div
                className="canvas-minimap-frame rounded-2xl overflow-hidden
                           transition-shadow duration-200
                           group-hover/map:shadow-2xl
                           relative canvas-minimap-size"
            >
                <canvas
                    ref={mapRef}
                    width={MINIMAP_W}
                    height={MINIMAP_H}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-0 top-0"
                    style={{ width: MINIMAP_W, height: MINIMAP_H }}
                />
                <canvas
                    ref={canvasRef}
                    width={MINIMAP_W}
                    height={MINIMAP_H}
                    className={`canvas-minimap-canvas relative ${isDragging ? 'cursor-grabbing' : 'cursor-crosshair'}`}
                    onMouseDown={handleMouseDown}
                    onMouseMove={handleCanvasMouseMove}
                    onMouseUp={handleMouseUp}
                />
                {/* Subtle inset shadow */}
                <div className="canvas-minimap-inset pointer-events-none absolute inset-0 rounded-2xl" />
            </div>

            {/* ── Control strip below canvas (slides up on hover) ── */}
            <div
                className="overflow-hidden transition-all duration-200 ease-out
                           max-h-0 opacity-0 group-hover/map:max-h-8 group-hover/map:opacity-100 canvas-minimap-size"
            >
                <div className="flex items-center justify-between mt-[3px] px-[2px]">
                    {/* Left: legend dots */}
                    <div className="flex items-center gap-[6px]">
                        {([
                            ['canvas-minimap-legend-image', '图'],
                            ['canvas-minimap-legend-video', '视'],
                            ['canvas-minimap-legend-text', '文'],
                            ['canvas-minimap-legend-shape', '形'],
                        ] as const).map(([color, label]) => (
                            <div key={label} className="flex items-center gap-[2px]">
                                <div className={`w-[4px] h-[4px] rounded-[1px] ${color}`} />
                                <span className="text-[8px] text-gray-400">{label}</span>
                            </div>
                        ))}
                    </div>

                    {/* Right: actions */}
                    <div className="flex items-center gap-0">
                        <span className="text-[9px] tabular-nums text-gray-400 mr-[2px]">
                            {formatCanvasZoomPercent(scale)}
                        </span>
                        <button
                            onClick={(e) => { e.stopPropagation(); fitAll(); }}
                            className="canvas-minimap-action p-[2px] rounded text-gray-400 hover:text-gray-600 transition-colors"
                            title="适配全部"
                        >
                            <Focus size={10} strokeWidth={1.8} />
                        </button>
                        {onScaleChange && (
                            <>
                                <button
                                    onClick={(e) => { e.stopPropagation(); onScaleChange(offsetCanvasScale(scale, -CANVAS_ZOOM_BUTTON_STEP)); }}
                                    className="canvas-minimap-action p-[2px] rounded text-gray-400 hover:text-gray-600 transition-colors"
                                    title="缩小"
                                >
                                    <Minus size={10} strokeWidth={1.8} />
                                </button>
                                <button
                                    onClick={(e) => { e.stopPropagation(); onScaleChange(offsetCanvasScale(scale, CANVAS_ZOOM_BUTTON_STEP)); }}
                                    className="canvas-minimap-action p-[2px] rounded text-gray-400 hover:text-gray-600 transition-colors"
                                    title="放大"
                                >
                                    <Plus size={10} strokeWidth={1.8} />
                                </button>
                            </>
                        )}
                        <button
                            onClick={(e) => { e.stopPropagation(); setCollapsed(true); }}
                            className="canvas-minimap-action p-[2px] rounded text-gray-400 hover:text-gray-600 transition-colors"
                            title="收起"
                        >
                            <ChevronDown size={10} strokeWidth={2} />
                        </button>
                    </div>
                </div>
            </div>
        </div>
        </>
    );
});
