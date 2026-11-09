"use client";

import { useLayoutEffect, type RefObject } from 'react';

/** Keep menus inside the viewport even when their scaled panel flips above its image. */
export function useCanvasPopoverBounds(panelRef: RefObject<HTMLDivElement | null>, isOpen: boolean) {
    useLayoutEffect(() => {
        const panel = panelRef.current;
        if (!isOpen || !panel) return;

        const originals = new Map<HTMLElement, { translate: string; maxHeight: string; overflowY: string; bodyMaxHeight: string }>();
        let frame: number | null = null;
        const fit = () => {
            const menus = panel.querySelectorAll<HTMLElement>(
                '[data-popover-menu] > .absolute.bottom-full, [data-popover-menu].absolute',
            );
            for (const menu of menus) {
                if (!originals.has(menu)) originals.set(menu, {
                    translate: menu.style.translate, maxHeight: menu.style.maxHeight, overflowY: menu.style.overflowY,
                    bodyMaxHeight: menu.style.getPropertyValue('--canvas-popover-body-max-height'),
                });
                menu.style.translate = originals.get(menu)!.translate;
                const computed = getComputedStyle(menu);
                const baseTranslate = computed.translate;
                const [baseX = '0px', baseY = '0px'] = baseTranslate === 'none' ? [] : baseTranslate.split(' ');
                const bounds = menu.getBoundingClientRect();
                const scale = bounds.width / menu.offsetWidth || 1;
                // Scroll toward the trigger instead of moving a menu over its own button.
                const opensAbove = menu.classList.contains('bottom-full')
                    || [...menu.classList].some(className => className.startsWith('bottom-['));
                const availableHeight = opensAbove
                    ? bounds.bottom - 64
                    : menu.classList.contains('top-full') ? window.innerHeight - 16 - bounds.top : window.innerHeight - 80;
                const maxHeight = Math.max(80, Math.min(window.innerHeight - 80, availableHeight) / scale);
                menu.style.maxHeight = `${maxHeight}px`;
                const headerHeight = (menu.firstElementChild as HTMLElement | null)?.offsetHeight || 0;
                menu.style.setProperty('--canvas-popover-body-max-height', `${Math.max(40, maxHeight - headerHeight - 2)}px`);
                menu.style.overflowY = 'auto';
                const rect = menu.getBoundingClientRect();
                const x = Math.max(16 - rect.left, Math.min(0, window.innerWidth - 16 - rect.right));
                const y = Math.max(64 - rect.top, Math.min(0, window.innerHeight - 16 - rect.bottom));
                menu.style.translate = `calc(${baseX} + ${x / scale}px) calc(${baseY} + ${y / scale}px)`;
            }
        };
        const schedule = () => {
            if (frame !== null) return;
            frame = window.requestAnimationFrame(() => { frame = null; fit(); });
        };

        fit();
        const positionObserver = new MutationObserver(schedule);
        positionObserver.observe(panel, { attributes: true, attributeFilter: ['style'] });
        const contentObserver = new MutationObserver(schedule);
        contentObserver.observe(panel, { childList: true, subtree: true });
        const resizeObserver = new ResizeObserver(schedule);
        resizeObserver.observe(panel);
        window.addEventListener('resize', schedule);
        panel.addEventListener('animationend', schedule, true);
        return () => {
            if (frame !== null) window.cancelAnimationFrame(frame);
            positionObserver.disconnect();
            contentObserver.disconnect();
            resizeObserver.disconnect();
            window.removeEventListener('resize', schedule);
            panel.removeEventListener('animationend', schedule, true);
            for (const [menu, original] of originals) {
                menu.style.translate = original.translate;
                menu.style.maxHeight = original.maxHeight;
                menu.style.overflowY = original.overflowY;
                menu.style.setProperty('--canvas-popover-body-max-height', original.bodyMaxHeight);
            }
        };
    }, [isOpen, panelRef]);
}
