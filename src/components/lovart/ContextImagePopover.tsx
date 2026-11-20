import { useLayoutEffect, useRef, type ReactNode } from 'react';

export type ContextImageAction = 'references' | 'edit' | 'tools' | 'fields';

interface ContextImagePopoverProps {
    action: ContextImageAction;
    elementId: string;
    rightInset: number;
    testId: string;
    title: string;
    headingActions?: ReactNode;
    children: ReactNode;
    footer?: ReactNode;
}

const POPOVER_WIDTHS: Record<ContextImageAction, number> = {
    references: 384,
    edit: 352,
    tools: 224,
    fields: 336,
};

const GAP = 8;

type Bounds = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

function overlapArea(x: number, y: number, width: number, height: number, bounds: Bounds) {
    return Math.max(0, Math.min(x + width, bounds.right) - Math.max(x, bounds.left))
        * Math.max(0, Math.min(y + height, bounds.bottom) - Math.max(y, bounds.top));
}

export function ContextImagePopover({ action, elementId, rightInset, testId, title, headingActions, children, footer }: ContextImagePopoverProps) {
    const panelRef = useRef<HTMLDivElement>(null);
    const bodyRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const panel = panelRef.current;
        const body = bodyRef.current;
        const toolbar = panel?.parentElement?.querySelector<HTMLElement>('[data-context-actions]');
        const trigger = toolbar?.querySelector<HTMLElement>(`[data-context-action="${action}"]`);
        const canvas = panel?.closest<HTMLElement>('[data-testid="canvas-area"]');
        const parent = panel?.parentElement;
        if (!panel || !body || !toolbar || !trigger || !canvas || !parent) return;

        const shell = canvas.closest('.canvas-page-shell');
        const media = canvas.querySelector<HTMLElement>(`[data-element-id="${CSS.escape(elementId)}"]`);
        const generator = shell?.querySelector<HTMLElement>('[data-testid="image-generator-panel"], [data-testid="video-generator-panel"]');
        const leftTools = shell?.querySelector<HTMLElement>('.canvas-floating-toolbar-surface.workbench-panel-elevated');

        const position = () => {
            const canvasBounds = canvas.getBoundingClientRect();
            const origin = parent.getBoundingClientRect();
            const anchor = trigger.getBoundingClientRect();
            const toolbarBounds = toolbar.getBoundingClientRect();
            const mediaBounds = media?.getBoundingClientRect();
            const generatorBounds = generator?.getBoundingClientRect();
            const leftToolsBounds = leftTools?.getBoundingClientRect();
            const width = panel.offsetWidth;
            const chrome = panel.offsetHeight - body.offsetHeight;
            const bodyLimit = parseFloat(getComputedStyle(body).maxHeight) || Infinity;
            const preferredHeight = chrome + Math.min(body.scrollHeight, bodyLimit);
            const left = canvasBounds.left + 12;
            const top = (shell?.querySelector('.canvas-header')?.getBoundingClientRect().bottom ?? canvasBounds.top) + GAP;
            const right = canvasBounds.right - 12;
            const unobstructedRight = right - rightInset;
            const bottom = canvasBounds.bottom - 12;
            const edge = unobstructedRight - left >= width ? unobstructedRight : right;
            const anchorX = (anchor.left + anchor.right - width) / 2;
            const regions = [
                { left, right: edge, top, bottom: toolbarBounds.top - GAP, alignBottom: true },
                { left: Math.max(left, (mediaBounds?.right ?? anchor.right) + GAP), right: edge, top, bottom },
                { left, right: Math.min(edge, (mediaBounds?.left ?? anchor.left) - GAP), top, bottom },
                { left, right: edge, top: Math.max(top, mediaBounds?.bottom ?? top, generatorBounds?.bottom ?? top) + GAP, bottom },
                { left, right: edge, top: Math.max(top, toolbarBounds.bottom + GAP), bottom },
                { left, right: edge, top, bottom },
            ];

            let best: { x: number; y: number; height: number; cost: number } | undefined;
            for (const region of regions) {
                const height = Math.min(preferredHeight, region.bottom - region.top);
                if (region.right - region.left < width || height < Math.min(preferredHeight, chrome + 48)) continue;
                const x = Math.max(region.left, Math.min(anchorX, region.right - width));
                const y = region.alignBottom
                    ? region.bottom - height
                    : Math.max(region.top, Math.min(toolbarBounds.bottom + GAP, region.bottom - height));
                if (overlapArea(x, y, width, height, anchor) > 0) continue;

                const area = width * height;
                const obstruction = (bounds?: Bounds) => bounds ? overlapArea(x, y, width, height, bounds) / area : 0;
                const cost = obstruction(toolbarBounds) * 3200
                    + (obstruction(mediaBounds) + obstruction(generatorBounds) + obstruction(leftToolsBounds)) * 720
                    + (height < preferredHeight - 1 ? 950 : 0)
                    + (preferredHeight - height) * 3
                    + (Math.abs(x - anchorX) + Math.min(Math.abs(y - anchor.bottom), Math.abs(y + height - anchor.top))) * 0.18;
                if (!best || cost < best.cost) best = { x, y, height, cost };
            }

            const x = best?.x ?? Math.max(left, Math.min(anchorX, right - width));
            const y = best?.y ?? top;
            panel.style.left = `${x - origin.left}px`;
            panel.style.top = `${y - origin.top}px`;
            panel.style.maxHeight = `${best?.height ?? Math.max(0, bottom - top)}px`;
            panel.dataset.positioned = 'true';
        };

        let frame: number | undefined;
        const schedulePosition = () => {
            if (frame !== undefined) return;
            frame = requestAnimationFrame(() => {
                frame = undefined;
                position();
            });
        };

        position();
        const resize = new ResizeObserver(schedulePosition);
        for (const node of [canvas, toolbar, body.firstElementChild, media, generator]) {
            if (node) resize.observe(node);
        }
        const viewport = new MutationObserver(schedulePosition);
        viewport.observe(canvas, { attributes: true, attributeFilter: ['data-visual-scale', 'data-visual-pan-x', 'data-visual-pan-y'] });

        // Keep native scrolling inside the popover before the canvas handles the wheel event.
        const stopWheelPropagation = (event: WheelEvent) => event.stopPropagation();
        panel.addEventListener('wheel', stopWheelPropagation, { passive: true });
        return () => {
            if (frame !== undefined) cancelAnimationFrame(frame);
            viewport.disconnect();
            resize.disconnect();
            panel.removeEventListener('wheel', stopWheelPropagation);
        };
    }, [action, elementId, rightInset]);

    return (
        <div
            ref={panelRef}
            data-testid={testId}
            data-context-popover={action}
            style={{ width: `min(${POPOVER_WIDTHS[action]}px, calc(100vw - 24px))` }}
            className="canvas-context-glass canvas-context-popover"
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
        >
            <div className="canvas-context-popover-header">
                <h3>{title}</h3>
                {headingActions}
            </div>
            <div ref={bodyRef} className="canvas-context-popover-body">
                <div>{children}</div>
            </div>
            {footer && <div className="canvas-context-popover-footer">{footer}</div>}
        </div>
    );
}
