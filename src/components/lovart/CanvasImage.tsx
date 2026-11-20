'use client';

import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { acquireCachedImageThumbnail } from '@/lib/editor-kernel';
import { WorkbenchImage, type WorkbenchImageProps } from './WorkbenchImage';

// The element renderer keys this component by content. A replacement never inherits
// the previous asset's preview, decode callback, or error state.
export function CanvasImage(props: WorkbenchImageProps & { content: string }) {
    const { content, fit = 'contain', surfaceMode = 'checker' } = props;
    const [state, setState] = useState<'waiting' | 'presented' | 'error'>('waiting');
    const backingRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const backing = backingRef.current;
        if (!backing) return;
        const thumbnail = acquireCachedImageThumbnail(content);
        if (!thumbnail) return;

        let current = true;
        const preview = new Image();
        preview.src = thumbnail.url;
        void preview.decode().then(() => {
            if (!current) return;
            backing.style.setProperty('--canvas-backing-image', `url("${thumbnail.url}")`);
            backing.dataset.canvasImageBacking = 'thumbnail';
        }, () => { /* Keep the overview colour until the primary image arrives. */ });
        return () => { current = false; thumbnail.release(); };
    }, [content, state]);

    const primaryLoaded = useCallback((image: HTMLImageElement, animated: boolean) => {
        const backing = backingRef.current;
        if (!backing) return;
        const src = image.currentSrc;
        const present = () => requestAnimationFrame(() => {
            if (backing === backingRef.current && image.isConnected && image.currentSrc === src && image.naturalWidth > 0) {
                setState('presented');
            }
        });
        // A playing GIF already has a first frame. Decoding it explicitly can wait for all frames.
        if (animated) present();
        else void image.decode().then(present, () => {
            if (image.complete && image.currentSrc === src && image.naturalWidth) present();
        });
    }, []);

    const loadStateChanged = useCallback((next: 'loading' | 'ready' | 'error') => {
        if (next === 'error') setState('error');
        else if (next === 'loading') setState(previous => previous === 'error' ? 'waiting' : previous);
    }, []);

    return (
        <div className="canvas-image-tile relative z-0 h-full w-full">
            <WorkbenchImage {...props} onLoadStateChange={loadStateChanged} onPrimaryImageLoad={primaryLoaded} />
            {state === 'waiting' && (
                <div ref={backingRef} aria-hidden="true" data-canvas-image-backing="overview" data-fit={fit}
                    className={`canvas-image-backing workbench-image-surface-${surfaceMode} pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-lg`} />
            )}
        </div>
    );
}
