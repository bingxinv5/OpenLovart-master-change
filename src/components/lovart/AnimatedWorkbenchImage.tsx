'use client';

import React, { useEffect, useRef, useState } from 'react';
import { acquireImageStaticPreview, acquireOriginalImagePreview, getImageAnimationSource, isImageRef, type ImageAnimationSource, type ImagePreviewResource } from '@/lib/editor-kernel';
import { imageAnimationPlayback } from '@/lib/image-animation-playback';
import type { WorkbenchImageProps } from './WorkbenchImage';

const EMPTY_POSTER = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/%3E';

export function useImageAnimationSource(content: string | undefined, mimeType: string | undefined) {
    const [result, setResult] = useState<{ content: string; source: ImageAnimationSource | null } | null>(null);
    const needsInspection = !!content && (isImageRef(content) || mimeType === 'image/gif'
        || /^data:image\/gif[;,]/i.test(content) || /\.gif(?:[?#]|$)/i.test(content));
    useEffect(() => {
        if (!content || !needsInspection) return;
        let cancelled = false;
        void getImageAnimationSource(content).then(source => {
            if (!cancelled) setResult({ content, source });
        });
        return () => { cancelled = true; };
    }, [content, needsInspection]);
    return {
        ready: !needsInspection || result?.content === content,
        source: result && result.content === content ? result.source : null,
    };
}

export function AnimatedWorkbenchImage({ source, ...props }: WorkbenchImageProps & { source: ImageAnimationSource }) {
    const {
        content: _content, resolvedSrc: _resolvedSrc, debugId, mimeType: _mimeType,
        displayPixels = 1024, canvasScale: _canvasScale, prioritizeDetail: _prioritizeDetail,
        forceOriginal: _forceOriginal, deferFinalUpgrade: _deferFinalUpgrade, detailRequestKey: _detailRequestKey,
        animationPlayback = 'preview', animationPriority = 0,
        containerClassName, imageClassName, fit = 'contain', showSurface = true, surfaceMode = 'checker',
        onLoadStateChange, onPrimaryImageLoad, onLoad, onError, style, alt, ...imgProps
    } = props;
    const rootRef = useRef<HTMLDivElement>(null);
    const imageRef = useRef<HTMLImageElement>(null);
    const latestPosterRef = useRef<ImagePreviewResource | null>(null);
    const requestRef = useRef<ReturnType<typeof imageAnimationPlayback.register> | null>(null);
    const [urls, setUrls] = useState<(ImagePreviewResource & { content: string; poster: string; level: number | null }) | null>(null);
    const validUrls = urls?.content === source.content ? urls : null;
    const onLoadStateChangeRef = useRef(onLoadStateChange);
    useEffect(() => { onLoadStateChangeRef.current = onLoadStateChange; }, [onLoadStateChange]);

    useEffect(() => {
        let cancelled = false;
        void acquireImageStaticPreview(source.content, displayPixels).then(poster => {
            if (cancelled) { poster?.release(); return; }
            const preview = poster || { url: EMPTY_POSTER, resolvedLevel: null, release: () => {} };
            latestPosterRef.current = preview;
            setUrls({ ...preview, content: source.content, poster: preview.url, level: preview.resolvedLevel });
        }).catch(() => { if (!cancelled) onLoadStateChangeRef.current?.('error'); });
        return () => { cancelled = true; };
    }, [displayPixels, source.content]);

    useEffect(() => () => latestPosterRef.current?.release(), []);

    useEffect(() => {
        const root = rootRef.current;
        const image = imageRef.current;
        if (!root || !image || !validUrls) return;
        const scope = root.closest<HTMLElement>('[data-testid="canvas-area"]');
        let original: ImagePreviewResource | null = null;
        let version = 0;
        let disposed = false;
        image.src = validUrls.poster;
        const request = imageAnimationPlayback.register({
            metadata: source.metadata, mode: 'preview', priority: 0,
            scope, visible: false,
            onChange: playing => {
                const pendingVersion = ++version;
                original?.release();
                original = null;
                if (disposed) return;
                image.src = validUrls.poster;
                root.dataset.gifPlaying = 'false';
                root.dataset.imageActiveSource = 'gif-poster';
                if (!playing) return;
                void acquireOriginalImagePreview(source.content).then(resource => {
                    if (disposed || pendingVersion !== version) { resource?.release(); return; }
                    if (!resource) return;
                    original = resource;
                    image.src = resource.url;
                    root.dataset.gifPlaying = 'true';
                    root.dataset.imageActiveSource = 'gif-animation';
                }).catch(() => { if (!disposed) onLoadStateChangeRef.current?.('error'); });
            },
        });
        requestRef.current = request;
        const visibility = () => imageAnimationPlayback.setPageVisible(!document.hidden);
        visibility();
        document.addEventListener('visibilitychange', visibility);
        const observer = new IntersectionObserver(entries => request.update({ visible: !!entries[0]?.isIntersecting }), { threshold: 0.01 });
        observer.observe(root);
        return () => {
            disposed = true;
            version++;
            observer.disconnect();
            document.removeEventListener('visibilitychange', visibility);
            request.release();
            original?.release();
            validUrls.release();
            requestRef.current = null;
        };
    }, [source.content, source.metadata, validUrls]);

    useEffect(() => {
        requestRef.current?.update({ mode: animationPlayback, priority: animationPriority });
    }, [animationPlayback, animationPriority, validUrls]);

    const surface = !showSurface ? '' : `workbench-image-surface-${surfaceMode}`;
    return (
        <div ref={rootRef} className={`relative overflow-hidden ${surface} ${containerClassName || ''}`}
            data-image-debug-id={debugId} data-image-content-kind="imgref" data-image-load-state={validUrls ? 'ready' : 'loading'}
            data-image-active-layer={validUrls?.level ?? 'poster'} data-image-active-source="gif-poster"
            data-gif-playing="false" data-gif-decoded-bytes={source.metadata.decodedBytes}>
            {/* This element owns its src imperatively: motion suspension must not wait for a React commit. */}
            {/* eslint-disable-next-line @next/next/no-img-element -- original GIF and cached static poster have independent lifetimes. */}
            <img {...imgProps} ref={imageRef} src={validUrls?.poster || EMPTY_POSTER} alt={alt} draggable={false}
                className={`relative z-10 h-full w-full select-none ${fit === 'cover' ? 'object-cover' : 'object-contain object-center'} ${imageClassName || ''}`}
                style={style} onLoad={event => {
                    if (!validUrls) return;
                    onLoadStateChangeRef.current?.('ready');
                    const playing = rootRef.current?.dataset.gifPlaying === 'true';
                    if (event.currentTarget.currentSrc !== EMPTY_POSTER) onPrimaryImageLoad?.(event.currentTarget, playing);
                    if (playing) onLoad?.(event);
                }}
                onError={event => { onLoadStateChangeRef.current?.('error'); onError?.(event); }} />
            <span className="pointer-events-none absolute bottom-2 right-2 z-20 rounded bg-slate-950/55 px-1.5 py-0.5 text-[10px] font-medium text-white">GIF</span>
            <div className="workbench-image-outline pointer-events-none absolute inset-0" />
        </div>
    );
}
