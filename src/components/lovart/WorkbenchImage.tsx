"use client";

import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CanvasImageLayerQueueContext } from './canvas-image-layer-queue';
import { cachedDataUrlToBlobUrl } from '@/lib/blob-utils';
import { DEBUG_LOGS_ENABLED } from '@/lib/debug-log';
import { inspectImageStoredLodLevels, isImageRef, getImageBlobUrlWithLODResolution, reprioritizeImageLodCache } from '@/lib/editor-kernel';
import {
    normalizeDisplayPixels,
    getEffectiveDevicePixelRatio,
    getPreviewRequestPixels,
    getPriorityPreviewRequestPixels,
    getFinalRequestPixels,
    getPriorityFinalRequestPixels,
    shouldRequestFinalLod,
} from '@/lib/lod-request-utils';
import type { ImageAnimationPlayback } from '@/lib/image-animation-playback';
import { AnimatedWorkbenchImage, useImageAnimationSource } from './AnimatedWorkbenchImage';

type LoadState = 'loading' | 'ready' | 'error';

type ImageLayer = {
    src: string;
    content: string;
    requestPixels: number;
};

const ORIGINAL_IMAGE_REQUEST_PIXELS = Number.MAX_SAFE_INTEGER;
const FINAL_LAYER_RETRY_DELAYS_MS = [0, 320, 800, 1600, 3200, 5000] as const;
const DEFAULT_FINAL_UPGRADE_DELAY_MS = 140;
const PRIORITY_FINAL_UPGRADE_DELAY_MS = 40;
const DEFAULT_LAYER_PROMOTION_DELAY_MS = 180;
const PRIORITY_LAYER_PROMOTION_DELAY_MS = 90;
const DIRECT_PREVIEW_WAIT_MS = 48;

async function firstAvailablePreview(
    detail: Promise<ImageLayer | null>, loadPreview: () => Promise<ImageLayer | null>, signal: AbortSignal,
) {
    let timer: number | undefined;
    const deadline = new Promise<null>(resolve => { timer = window.setTimeout(resolve, DIRECT_PREVIEW_WAIT_MS, null); });
    const first = await Promise.race([detail, deadline]);
    window.clearTimeout(timer);
    if (first || signal.aborted) return first;
    const preview = loadPreview();
    return Promise.race([detail.then(layer => layer ?? preview), preview.then(layer => layer ?? detail)]);
}

async function resolveImageLayerWithRetry(content: string, displayPixels: number, retries = 2, delayMs = 120): Promise<ImageLayer | null> {
    let result: { url: string; resolvedLevel: number | null } | null = null;

    for (let attempt = 0; attempt <= retries; attempt += 1) {
        result = await getImageBlobUrlWithLODResolution(content, displayPixels);
        if (result) {
            return {
                src: result.url,
                content,
                requestPixels: result.resolvedLevel === null ? ORIGINAL_IMAGE_REQUEST_PIXELS : result.resolvedLevel,
            };
        }

        if (attempt < retries) {
            await new Promise<void>((resolve) => window.setTimeout(resolve, delayMs));
        }
    }

    return null;
}

function joinClasses(...values: Array<string | undefined | false | null>) {
    return values.filter(Boolean).join(' ');
}

function clearTimer(timerRef: React.MutableRefObject<number | null>) {
    if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
    }
}

function formatImageSize(width: number | null | undefined, height: number | null | undefined): string | null {
    if (!width || !height) {
        return null;
    }

    return `${Math.round(width)}x${Math.round(height)}`;
}

function readLoadedImageSize(image: HTMLImageElement | null): string | null {
    if (!image || !image.complete || image.naturalWidth <= 0 || image.naturalHeight <= 0) {
        return null;
    }

    return formatImageSize(image.naturalWidth, image.naturalHeight);
}

export interface WorkbenchImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src' | 'className'> {
    content?: string;
    debugId?: string;
    resolvedSrc?: string;
    displayPixels?: number;
    canvasScale?: number;
    prioritizeDetail?: boolean;
    preferDirectPreview?: boolean;
    forceOriginal?: boolean;
    deferFinalUpgrade?: boolean;
    detailRequestKey?: string | number;
    containerClassName?: string;
    imageClassName?: string;
    fit?: 'contain' | 'cover';
    showSurface?: boolean;
    surfaceMode?: 'checker' | 'light' | 'dark';
    onLoadStateChange?: (state: LoadState) => void;
    onPrimaryImageLoad?: (image: HTMLImageElement, animated: boolean) => void;
    mimeType?: string;
    animationPlayback?: ImageAnimationPlayback;
    animationPriority?: number;
}

export function WorkbenchImage({ preferDirectPreview, ...props }: WorkbenchImageProps) {
    const animation = useImageAnimationSource(props.content, props.mimeType);
    return animation.source
        ? <AnimatedWorkbenchImage {...props} source={animation.source} />
        : <WorkbenchImageLayers {...props} preferDirectPreview={preferDirectPreview} sourcePending={!animation.ready} content={animation.ready ? props.content : undefined} />;
}

function WorkbenchImageLayers({
    content,
    debugId,
    resolvedSrc,
    displayPixels,
    canvasScale = 1,
    prioritizeDetail = false,
    preferDirectPreview = false,
    forceOriginal = false,
    deferFinalUpgrade = false,
    detailRequestKey,
    containerClassName,
    imageClassName,
    fit = 'contain',
    showSurface = true,
    surfaceMode = 'checker',
    onLoadStateChange,
    onPrimaryImageLoad,
    sourcePending,
    mimeType: _mimeType,
    animationPlayback: _animationPlayback,
    animationPriority: _animationPriority,
    alt,
    onLoad: externalOnLoad,
    onError: externalOnError,
    style: externalStyle,
    ...imgProps
}: WorkbenchImageProps & { sourcePending: boolean }) {
    const containerRef = useRef<HTMLDivElement>(null);
    const primaryImageRef = useRef<HTMLImageElement>(null);
    const pendingImageRef = useRef<HTMLImageElement>(null);
    const firstDetailRef = useRef<{ content: string; pixels: number; layer: Promise<ImageLayer | null> } | null>(null);
    const currentSrcRef = useRef<string | null>(null);
    const currentContentRef = useRef<string | null>(null);
    /** 当前使用的 LOD 请求像素，用于检测降级 */
    const currentLodRef = useRef<number>(0);
    const lastDetailRequestKeyRef = useRef<string | number | undefined>(undefined);
    const detailRequestPendingRef = useRef(false);
    const promotionTimerRef = useRef<number | null>(null);
    const enqueueLayerChange = useContext(CanvasImageLayerQueueContext);
    const cancelRevealRef = useRef<(() => void) | undefined>(undefined);
    const [activeLayer, setActiveLayer] = useState<ImageLayer | null>(null);
    const [pendingLayer, setPendingLayer] = useState<(ImageLayer & { visible: boolean }) | null>(null);
    const [loadState, _setLoadState] = useState<LoadState>('loading');
    const [activeNaturalSizeState, setActiveNaturalSizeState] = useState<{ src: string | null; summary: string | null }>({
        src: null,
        summary: null,
    });
    const [pendingNaturalSizeState, setPendingNaturalSizeState] = useState<{ src: string | null; summary: string | null }>({
        src: null,
        summary: null,
    });
    const onLoadStateChangeRef = useRef(onLoadStateChange);
    const setLoadState = useCallback((state: LoadState) => {
        _setLoadState(state);
        onLoadStateChangeRef.current?.(state);
    }, []);
    const [isNearViewport, setIsNearViewport] = useState(() => {
        if (typeof window === 'undefined') {
            return false;
        }

        return typeof window.IntersectionObserver === 'undefined';
    });
    const devicePixelRatio = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
    const previewDevicePixelRatio = getEffectiveDevicePixelRatio(canvasScale, devicePixelRatio);
    const finalDevicePixelRatio = getEffectiveDevicePixelRatio(canvasScale, devicePixelRatio);
    const previewDisplayPixels = normalizeDisplayPixels((displayPixels || 1024) * previewDevicePixelRatio);
    const finalDisplayPixels = normalizeDisplayPixels((displayPixels || 1024) * finalDevicePixelRatio);
    const previewRequestPixels = prioritizeDetail
        ? getPriorityPreviewRequestPixels(previewDisplayPixels, canvasScale)
        : getPreviewRequestPixels(previewDisplayPixels, canvasScale);
    const finalRequestPixels = prioritizeDetail
        ? getPriorityFinalRequestPixels(finalDisplayPixels, canvasScale)
        : getFinalRequestPixels(finalDisplayPixels, canvasScale);
    const usesImageStoreLod = !!content && isImageRef(content);
    const preferredResolvedSrc = resolvedSrc?.trim() || null;
    const shouldUpgradeToFinal = shouldRequestFinalLod({
        isNearViewport,
        isScaleSettled: true,
        canvasScale,
        previewRequestPixels,
        finalRequestPixels,
        prioritizeDetail,
        deferFinalUpgrade,
    });
    // Remote/data URLs don't participate in the image-store LOD pipeline.
    // Re-running the load effect on hover would revoke the currently displayed blob URL and cause flicker.
    const loadRequestPixels = usesImageStoreLod
        ? (forceOriginal || preferredResolvedSrc ? ORIGINAL_IMAGE_REQUEST_PIXELS : previewRequestPixels)
        : 0;
    const tryDirectPreview = preferDirectPreview && !deferFinalUpgrade && loadRequestPixels === 64
        && finalRequestPixels > 96 && finalRequestPixels <= 256;
    const activeNaturalSize = activeNaturalSizeState.src === (activeLayer?.src ?? null)
        ? activeNaturalSizeState.summary
        : null;
    const pendingNaturalSize = pendingNaturalSizeState.src === (pendingLayer?.src ?? null)
        ? pendingNaturalSizeState.summary
        : null;

    const imageRenderStyle = useMemo<React.CSSProperties>(() => {
        const renderHints: React.CSSProperties = canvasScale > 1
            ? {
                willChange: 'transform, opacity',
                transform: 'translateZ(0)',
                backfaceVisibility: 'hidden',
            }
            : {};

        return {
            ...renderHints,
            ...externalStyle,
        };
    }, [canvasScale, externalStyle]);

    const formatLayerPixels = useCallback((value: number | null | undefined) => {
        if (value === ORIGINAL_IMAGE_REQUEST_PIXELS) {
            return 'original';
        }

        if (typeof value !== 'number' || value <= 0) {
            return 'runtime';
        }

        return String(value);
    }, []);

    const classifyRawContent = useCallback((value: string | undefined) => {
        if (!value) return 'empty';
        if (isImageRef(value)) return 'imgref';
        if (value.startsWith('blob:')) return 'blob';
        if (value.startsWith('data:')) return 'data';
        if (value.startsWith('http://') || value.startsWith('https://')) return 'remote';
        return 'other';
    }, []);

    const describeLayerSource = useCallback((layer: ImageLayer | null) => {
        if (!layer) return 'none';
        if (layer.requestPixels === 0) {
            return preferredResolvedSrc && layer.src === preferredResolvedSrc ? 'runtime-resolved' : 'direct-src';
        }
        if (layer.requestPixels === ORIGINAL_IMAGE_REQUEST_PIXELS) {
            return 'image-store-original';
        }
        return 'image-store-lod';
    }, [preferredResolvedSrc]);

    useEffect(() => {
        currentSrcRef.current = activeLayer?.src ?? null;
        currentContentRef.current = activeLayer?.content ?? null;
        currentLodRef.current = activeLayer?.requestPixels ?? 0;
    }, [activeLayer]);

    useEffect(() => {
        onLoadStateChangeRef.current = onLoadStateChange;
    }, [onLoadStateChange]);

    useEffect(() => {
        const node = containerRef.current;
        if (!node || typeof window === 'undefined') {
            return;
        }

        const recordSize = (width: number, height: number) => {
            const size = formatImageSize(width, height);
            if (size) node.dataset.imageContainerSize = size;
            else delete node.dataset.imageContainerSize;
        };

        if (typeof ResizeObserver === 'undefined') {
            const update = () => recordSize(node.clientWidth, node.clientHeight);
            update();
            window.addEventListener('resize', update);
            return () => window.removeEventListener('resize', update);
        }

        const observer = new ResizeObserver(([entry]) => recordSize(entry.contentRect.width, entry.contentRect.height));
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (typeof window === 'undefined') {
            return;
        }

        const frame = window.requestAnimationFrame(() => {
            const activeSrc = activeLayer?.src ?? null;
            const nextActiveSize = readLoadedImageSize(primaryImageRef.current);
            setActiveNaturalSizeState((current) => current.src === activeSrc && current.summary === nextActiveSize
                ? current
                : { src: activeSrc, summary: nextActiveSize });

            const pendingSrc = pendingLayer?.src ?? null;
            const nextPendingSize = readLoadedImageSize(pendingImageRef.current);
            setPendingNaturalSizeState((current) => current.src === pendingSrc && current.summary === nextPendingSize
                ? current
                : { src: pendingSrc, summary: nextPendingSize });
        });

        return () => window.cancelAnimationFrame(frame);
    }, [activeLayer?.src, loadState, pendingLayer?.src]);

    useEffect(() => {
        let cancelled = false;
        const node = containerRef.current;
        if (!node) return;
        delete node.dataset.imageStoreLevels;
        if (!content || !isImageRef(content)) return;
        const inspect = async () => {
            const summary = await inspectImageStoredLodLevels(content);
            if (cancelled || !summary) return;
            node.dataset.imageStoreLevels = `${summary.hasBase ? 'base' : 'no-base'}${summary.levels.length ? '|' + summary.levels.join(',') : ''}`;
        };
        // Metadata is for inspection. Keep its IndexedDB reads and DOM updates out of the image paint path.
        const idle = typeof window.requestIdleCallback === 'function';
        const handle = idle ? window.requestIdleCallback(inspect, { timeout: 1000 }) : window.setTimeout(inspect, 100);
        return () => {
            cancelled = true;
            if (idle) window.cancelIdleCallback(handle);
            else window.clearTimeout(handle);
        };
    }, [activeLayer?.requestPixels, content, pendingLayer?.requestPixels]);

    useEffect(() => {
        if (!DEBUG_LOGS_ENABLED || process.env.NODE_ENV !== 'development' || !debugId) {
            return;
        }

        console.debug('[WorkbenchImageDebug]', {
            id: debugId,
            contentKind: classifyRawContent(content),
            activeLayer: formatLayerPixels(activeLayer?.requestPixels),
            activeSource: describeLayerSource(activeLayer),
            activeNaturalSize,
            pendingLayer: formatLayerPixels(pendingLayer?.requestPixels),
            pendingSource: describeLayerSource(pendingLayer),
            pendingNaturalSize,
            previewTarget: previewRequestPixels,
            finalTarget: finalRequestPixels,
            hasResolvedSrc: !!preferredResolvedSrc,
            isNearViewport,
            shouldUpgradeToFinal,
            prioritizeDetail,
            forceOriginal,
            deferFinalUpgrade,
            detailRequestKey,
            containerSize: containerRef.current?.dataset.imageContainerSize,
            storedLevels: containerRef.current?.dataset.imageStoreLevels,
            loadState,
        });
    }, [activeLayer, activeNaturalSize, classifyRawContent, content, debugId, deferFinalUpgrade, describeLayerSource, detailRequestKey, finalRequestPixels, forceOriginal, formatLayerPixels, isNearViewport, loadState, pendingLayer, pendingNaturalSize, preferredResolvedSrc, previewRequestPixels, prioritizeDetail, shouldUpgradeToFinal]);

    const commitResolvedLayer = useCallback((nextLayer: ImageLayer) => {
        const shouldKeepCurrentLayer = !!currentSrcRef.current
            && nextLayer.src !== currentSrcRef.current;

        if (shouldKeepCurrentLayer) {
            setPendingLayer({ ...nextLayer, visible: false });
            setLoadState('loading');
            return;
        }

        setPendingLayer(null);
        setActiveLayer(nextLayer);
        setLoadState(nextLayer.src === currentSrcRef.current ? 'ready' : 'loading');
    }, [setLoadState]);

    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.IntersectionObserver === 'undefined') {
            return;
        }

        const node = containerRef.current;
        if (!node) return;

        const observer = new window.IntersectionObserver(
            (entries) => {
                const entry = entries[0];
                if (entry?.isIntersecting) {
                    setIsNearViewport(true);
                }
            },
            {
                root: null,
                rootMargin: '300px',
                threshold: 0.01,
            },
        );

        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        let cancelled = false;

        const controller = new AbortController();
        const load = async () => {
            clearTimer(promotionTimerRef);

            if (!content) {
                if (sourcePending) { setLoadState('loading'); return; }
                if (!cancelled) {
                    setActiveLayer(null);
                    setPendingLayer(null);
                    setLoadState('error');
                }
                return;
            }

            if (!isImageRef(content)) {
                const nextSrc = preferredResolvedSrc || cachedDataUrlToBlobUrl(content) || content;
                if (!cancelled) {
                    // Remote URLs can be handed to <img> immediately; caching/localization
                    // happens elsewhere and should not block first paint of generated results.
                    commitResolvedLayer({ src: nextSrc, content, requestPixels: 0 });
                }
                return;
            }

            if (
                preferredResolvedSrc
                && currentSrcRef.current !== preferredResolvedSrc
                && (currentContentRef.current !== content || currentLodRef.current === 0)
            ) {
                commitResolvedLayer({ src: preferredResolvedSrc, content, requestPixels: 0 });
            }

            if (currentContentRef.current === content && currentSrcRef.current && currentLodRef.current >= loadRequestPixels) {
                setLoadState('ready');
                return;
            }

            try {
                if (!cancelled) {
                    setLoadState('loading');
                }

                const loadPreview = () => resolveImageLayerWithRetry(content, loadRequestPixels);
                let previewLayer: ImageLayer | null;
                if (tryDirectPreview) {
                    const detail = getImageBlobUrlWithLODResolution(content, finalRequestPixels, { exactLevelOnly: true })
                        .then(result => result && ({ src: result.url, content, requestPixels: result.resolvedLevel ?? ORIGINAL_IMAGE_REQUEST_PIXELS }))
                        .catch(() => null);
                    firstDetailRef.current = { content, pixels: finalRequestPixels, layer: detail };
                    void detail.then(() => {
                        if (firstDetailRef.current?.layer === detail) firstDetailRef.current = null;
                    });
                    previewLayer = await firstAvailablePreview(detail, loadPreview, controller.signal);
                } else {
                    previewLayer = await loadPreview();
                }
                if (cancelled) return;

                if (!previewLayer) {
                    setActiveLayer(null);
                    setPendingLayer(null);
                    setLoadState('error');
                    return;
                }

                const shouldPreserveRuntimeLayer = currentContentRef.current === content
                    && currentLodRef.current === 0
                    && previewLayer.requestPixels > 0
                    && previewLayer.requestPixels < finalRequestPixels
                    && !forceOriginal;

                if (shouldPreserveRuntimeLayer) {
                    setLoadState('ready');
                    return;
                }

                // 这里不能主动 revoke 旧的 blob URL：这些 URL 由 image-store 的全局 LRU 缓存统一管理。
                // 如果组件单方面释放，缓存仍可能继续返回已失效 URL，造成偶发断图。
                commitResolvedLayer(previewLayer);
            } catch {
                if (!cancelled) {
                    setActiveLayer(null);
                    setPendingLayer(null);
                    setLoadState('error');
                }
            }
        };

        void load();

        return () => {
            cancelled = true;
            controller.abort();
            firstDetailRef.current = null;
            clearTimer(promotionTimerRef);
        };
    }, [commitResolvedLayer, content, finalRequestPixels, forceOriginal, loadRequestPixels, preferredResolvedSrc, setLoadState, sourcePending, tryDirectPreview]);

    useEffect(() => {
        if (detailRequestKey === undefined) {
            return;
        }

        if (Object.is(lastDetailRequestKeyRef.current, detailRequestKey)) {
            return;
        }

        lastDetailRequestKeyRef.current = detailRequestKey;
        detailRequestPendingRef.current = true;
    }, [detailRequestKey]);

    useEffect(() => {
        const shouldUseImmediateUpgrade = detailRequestPendingRef.current;
        detailRequestPendingRef.current = false;

        if (!content || !isImageRef(content) || !shouldUpgradeToFinal) {
            return;
        }

        let cancelled = false;
        let upgradeTimer: number | null = null;

        if (loadRequestPixels >= finalRequestPixels) {
            return;
        }

        if (currentContentRef.current === content && currentLodRef.current >= finalRequestPixels) {
            return;
        }

        const upgrade = async () => {
            let bestResolvedPixels = currentLodRef.current;
            if (currentContentRef.current === content && bestResolvedPixels >= finalRequestPixels) return;

            for (let attempt = 0; attempt < FINAL_LAYER_RETRY_DELAYS_MS.length; attempt += 1) {
                if (attempt > 0) {
                    await new Promise<void>((resolve) => window.setTimeout(resolve, FINAL_LAYER_RETRY_DELAYS_MS[attempt]));
                    if (cancelled) {
                        return;
                    }
                }

                try {
                    const first = firstDetailRef.current;
                    const reused = first?.content === content && first.pixels === finalRequestPixels ? await first.layer : null;
                    if (cancelled) return;
                    const resolvedLayer = reused ?? await resolveImageLayerWithRetry(content, finalRequestPixels, 1, 80);
                    if (cancelled || !resolvedLayer) {
                        return;
                    }

                    const shouldPreserveRuntimeLayer = currentContentRef.current === content
                        && currentLodRef.current === 0
                        && resolvedLayer.requestPixels < finalRequestPixels
                        && !forceOriginal;

                    if (!shouldPreserveRuntimeLayer && resolvedLayer.requestPixels > bestResolvedPixels && resolvedLayer.src !== currentSrcRef.current) {
                        bestResolvedPixels = resolvedLayer.requestPixels;
                        setLoadState('loading');
                        setPendingLayer({ ...resolvedLayer, visible: false });
                    }

                    if (resolvedLayer.requestPixels >= finalRequestPixels) {
                        return;
                    }
                } catch {
                    return;
                }
            }
        };

        const upgradeDelayMs = shouldUseImmediateUpgrade
            ? 0
            : prioritizeDetail
                ? PRIORITY_FINAL_UPGRADE_DELAY_MS
                : DEFAULT_FINAL_UPGRADE_DELAY_MS;

        upgradeTimer = window.setTimeout(() => {
            void upgrade();
        }, upgradeDelayMs);

        return () => {
            cancelled = true;
            if (upgradeTimer !== null) {
                window.clearTimeout(upgradeTimer);
            }
        };
    }, [content, detailRequestKey, finalRequestPixels, forceOriginal, loadRequestPixels, prioritizeDetail, setLoadState, shouldUpgradeToFinal]);

    useLayoutEffect(() => () => {
        cancelRevealRef.current?.();
    }, [enqueueLayerChange, content, pendingLayer?.src]);

    useLayoutEffect(() => {
        if (!pendingLayer?.visible || pendingLayer.content !== content) {
            return;
        }

        clearTimer(promotionTimerRef);
        const promotionDelayMs = prioritizeDetail ? PRIORITY_LAYER_PROMOTION_DELAY_MS : DEFAULT_LAYER_PROMOTION_DELAY_MS;
        const promote = () => {
            if (
                currentContentRef.current === pendingLayer.content
                && currentLodRef.current > 0
                && currentLodRef.current !== pendingLayer.requestPixels
            ) {
                reprioritizeImageLodCache(
                    pendingLayer.content,
                    pendingLayer.requestPixels,
                    currentLodRef.current,
                );
            }
            setActiveLayer({ src: pendingLayer.src, content: pendingLayer.content, requestPixels: pendingLayer.requestPixels });
            setPendingLayer(null);
        };
        let cancelPromotion: (() => void) | undefined;
        promotionTimerRef.current = window.setTimeout(() => {
            if (enqueueLayerChange) cancelPromotion = enqueueLayerChange(promote, prioritizeDetail);
            else promote();
        }, promotionDelayMs);

        return () => { clearTimer(promotionTimerRef); cancelPromotion?.(); };
    }, [content, enqueueLayerChange, pendingLayer, prioritizeDetail]);

    const surfaceClassName = !showSurface
        ? undefined
        : surfaceMode === 'light'
            ? 'workbench-image-surface-light'
            : surfaceMode === 'dark'
                ? 'workbench-image-surface-dark'
                : 'workbench-image-surface-checker';

    const isLoading = loadState === 'loading';
    const hasError = loadState === 'error';
    const visiblePrimarySrc = activeLayer?.src ?? null;
    const visiblePendingSrc = pendingLayer?.src ?? null;

    return (
        <div
            ref={containerRef}
            className={joinClasses('relative overflow-hidden', surfaceClassName, containerClassName)}
            data-image-debug-id={debugId}
            data-image-content-kind={classifyRawContent(content)}
            data-image-active-layer={formatLayerPixels(activeLayer?.requestPixels)}
            data-image-active-source={describeLayerSource(activeLayer)}
            data-image-pending-layer={formatLayerPixels(pendingLayer?.requestPixels)}
            data-image-pending-source={describeLayerSource(pendingLayer)}
            data-image-preview-target={String(previewRequestPixels)}
            data-image-final-target={String(finalRequestPixels)}
            data-image-has-resolved-src={preferredResolvedSrc ? '1' : '0'}
            data-image-near-viewport={isNearViewport ? '1' : '0'}
            data-image-should-upgrade={shouldUpgradeToFinal ? '1' : '0'}
            data-image-priority-detail={prioritizeDetail ? '1' : '0'}
            data-image-force-original={forceOriginal ? '1' : '0'}
            data-image-defer-final-upgrade={deferFinalUpgrade ? '1' : '0'}
            data-image-detail-request-key={detailRequestKey === undefined ? undefined : String(detailRequestKey)}
            data-image-load-state={loadState}
            data-image-active-natural-size={activeNaturalSize ?? undefined}
            data-image-pending-natural-size={pendingNaturalSize ?? undefined}
        >
            {visiblePrimarySrc && !hasError && (
                // eslint-disable-next-line @next/next/no-img-element -- workbench preview needs to support blob/data URLs and direct object URL lifecycle control.
                <img
                    ref={primaryImageRef}
                    src={visiblePrimarySrc}
                    alt={alt}
                    draggable={false}
                    className={joinClasses(
                        'relative z-10 h-full w-full select-none transition-opacity duration-200 opacity-100',
                        canvasScale > 1 ? 'workbench-image-hires' : undefined,
                        fit === 'cover' ? 'object-cover' : 'object-contain object-center',
                        surfaceMode === 'dark' ? 'drop-shadow-[0_2px_10px_rgba(15,23,42,0.35)]' : undefined,
                        imageClassName,
                    )}
                    style={imageRenderStyle}
                    onLoad={(e) => {
                        const nextNaturalSize = formatImageSize(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight);
                        setActiveNaturalSizeState((current) => current.src === visiblePrimarySrc && current.summary === nextNaturalSize
                            ? current
                            : { src: visiblePrimarySrc, summary: nextNaturalSize });
                        setLoadState('ready');
                        onPrimaryImageLoad?.(e.currentTarget, false);
                        externalOnLoad?.(e);
                    }}
                    onError={(e) => {
                        setLoadState('error');
                        externalOnError?.(e);
                    }}
                    onDragStart={(e) => {
                        e.preventDefault();
                        imgProps.onDragStart?.(e);
                    }}
                    {...imgProps}
                    loading={onPrimaryImageLoad && isNearViewport ? 'eager' : imgProps.loading}
                />
            )}

            {visiblePendingSrc && !hasError && (
                // eslint-disable-next-line @next/next/no-img-element -- workbench preview needs to support blob/data URLs and direct object URL lifecycle control.
                <img
                    ref={pendingImageRef}
                    src={visiblePendingSrc}
                    alt={alt}
                    draggable={false}
                    className={joinClasses(
                        'pointer-events-none absolute inset-0 z-20 h-full w-full select-none object-center transition-opacity duration-200',
                        pendingLayer?.visible ? 'opacity-100' : 'opacity-0',
                        canvasScale > 1 ? 'workbench-image-hires' : undefined,
                        fit === 'cover' ? 'object-cover' : 'object-contain',
                        surfaceMode === 'dark' ? 'drop-shadow-[0_2px_10px_rgba(15,23,42,0.35)]' : undefined,
                        imageClassName,
                    )}
                    style={imageRenderStyle}
                    onLoad={(e) => {
                        const nextNaturalSize = formatImageSize(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight);
                        setPendingNaturalSizeState((current) => current.src === visiblePendingSrc && current.summary === nextNaturalSize
                            ? current
                            : { src: visiblePendingSrc, summary: nextNaturalSize });
                        const reveal = () => setPendingLayer(current =>
                            current?.src === visiblePendingSrc && !current.visible ? { ...current, visible: true } : current);
                        cancelRevealRef.current?.();
                        if (enqueueLayerChange && visiblePrimarySrc) cancelRevealRef.current = enqueueLayerChange(reveal, prioritizeDetail);
                        else reveal();
                        setLoadState('ready');
                        externalOnLoad?.(e);
                    }}
                    onError={(e) => {
                        setPendingLayer(null);
                        setLoadState('ready');
                        externalOnError?.(e);
                    }}
                    onDragStart={(e) => {
                        e.preventDefault();
                        imgProps.onDragStart?.(e);
                    }}
                    {...imgProps}
                />
            )}

            {isLoading && !visiblePrimarySrc ? (
                <div className="workbench-image-state-panel flex h-full w-full items-center justify-center">
                    <div className="flex flex-col items-center gap-1.5">
                        <div className="workbench-image-state-dot h-7 w-7 animate-pulse rounded-full" />
                        <span className="text-[10px]">加载中</span>
                    </div>
                </div>
            ) : isLoading && !visiblePendingSrc ? (
                <div className="workbench-image-state-pill pointer-events-none absolute right-2 top-2 z-20 rounded-full px-2 py-1 text-[10px]">
                    加载中
                </div>
            ) : hasError || !visiblePrimarySrc ? (
                <div className="workbench-image-state-panel flex h-full w-full items-center justify-center">
                    <div className="flex flex-col items-center gap-1.5 text-center">
                        <div className="workbench-image-state-dot h-7 w-7 rounded-full" />
                        <span className="text-[10px]">图片不可用</span>
                    </div>
                </div>
            ) : null}
            <div className="workbench-image-outline pointer-events-none absolute inset-0" />
        </div>
    );
}
