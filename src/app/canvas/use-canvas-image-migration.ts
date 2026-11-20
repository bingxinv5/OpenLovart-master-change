import { useCallback } from 'react';
import { hasCurrentCanvasLegacyMigration, markCanvasLegacyMigrationApplied, type CanvasElement } from '@/components/lovart/canvas-types';
import { cleanupUnusedImages, elementStore } from '@/lib/editor-kernel';
import { debugLog } from '@/lib/debug-log';
import { collectRetainedLocalImageRefs } from '@/lib/local-image-ref-usage';
import type { WorkbenchSettings } from '@/lib/workbench-settings';
import { fetchRemoteBlob } from '@/lib/blob-utils';
import {
    BACKGROUND_IMAGE_FIX_BATCH_SIZE,
    BACKGROUND_IMAGE_FIX_CONCURRENCY,
} from './canvas-runtime-types';
import {
    collectImageRefsFromElements,
    getElementViewportPriority,
    getViewportBounds,
    mapWithConcurrency,
} from './canvas-media-utils';

type ImageDisplayMetrics = { width: number; height: number; x?: number; y?: number };

interface UseCanvasImageMigrationOptions {
    scale: number;
    pan: { x: number; y: number };
    workbenchSettings: WorkbenchSettings;
    refreshStorageEstimate: () => Promise<void> | void;
    normalizeGeneratedImageContent: (content: string, source: string, prefetchedBlob?: Blob | null) => Promise<string>;
    resolveImageDisplayMetrics: (
        content: string,
        source: string,
        options: {
            maxWidth: number;
            maxHeight: number;
            anchor: { x: number; y: number; width: number; height: number };
        },
        prefetchedBlob?: Blob | null,
    ) => Promise<ImageDisplayMetrics | null>;
}

export function useCanvasImageMigration({
    scale,
    pan,
    workbenchSettings,
    refreshStorageEstimate,
    normalizeGeneratedImageContent,
    resolveImageDisplayMetrics,
}: UseCanvasImageMigrationOptions) {
    const syncImageStoreCleanup = useCallback(async (currentElements: CanvasElement[]) => {
        try {
            const persistedRefs = await elementStore.collectAllImageRefs();
            const liveRefs = new Set<string>([
                ...persistedRefs,
                ...collectImageRefsFromElements(currentElements),
                ...collectRetainedLocalImageRefs(),
            ]);
            const removedCount = await cleanupUnusedImages(liveRefs);
            if (removedCount > 0) {
                debugLog(`[ImageStore] Cleaned ${removedCount} orphaned images`);
            }
            await refreshStorageEstimate();
        } catch (error) {
            console.warn('[ImageStore] Cleanup skipped:', error);
        }
    }, [refreshStorageEstimate]);

    const normalizeLoadedImageElements = useCallback(async (
        loadedElements: CanvasElement[],
        onBatch: (changes: Array<{ original: CanvasElement; updated: CanvasElement }>) => void,
    ) => {
        const viewport = getViewportBounds(scale, pan);
        const prioritizedElements = loadedElements
            .filter(element => element.type === 'image' && element.content)
            .map(element => ({ element, priority: getElementViewportPriority(element, viewport) }))
            .sort((a, b) => a.priority - b.priority);

        for (let start = 0; start < prioritizedElements.length; start += BACKGROUND_IMAGE_FIX_BATCH_SIZE) {
            const batch = prioritizedElements.slice(start, start + BACKGROUND_IMAGE_FIX_BATCH_SIZE);
            const results = await mapWithConcurrency(batch, BACKGROUND_IMAGE_FIX_CONCURRENCY, async ({ element }) => {
                if (!element.content) return null;
                const originalContent = element.content;
                const hasCurrentLegacyMigration = hasCurrentCanvasLegacyMigration(element);
                let loadBlob: Blob | null = null;
                const isRemoteUrl = originalContent.startsWith('http://') || originalContent.startsWith('https://');
                if (isRemoteUrl) {
                    loadBlob = await fetchRemoteBlob(originalContent, 'lovart-load-image');
                }
                const localizedContent = isRemoteUrl
                    ? await normalizeGeneratedImageContent(originalContent, 'load-localize', loadBlob)
                    : originalContent;

                const nextElement: CanvasElement = {
                    ...element,
                    content: localizedContent,
                    imageFit: element.imageFit || workbenchSettings.defaultImageFit,
                    imageSurface: element.imageSurface || workbenchSettings.defaultImageSurface,
                };

                const needsMetrics = !hasCurrentLegacyMigration && (!element.imageFit || !element.imageSurface);
                if (needsMetrics) {
                    const metrics = await resolveImageDisplayMetrics(localizedContent, 'load-legacy', {
                        maxWidth: element.width || 400,
                        maxHeight: element.height || 400,
                        anchor: { x: element.x, y: element.y, width: element.width || 400, height: element.height || 400 },
                    }, loadBlob);
                    if (metrics) {
                        nextElement.width = metrics.width;
                        nextElement.height = metrics.height;
                        nextElement.x = metrics.x ?? element.x;
                        nextElement.y = metrics.y ?? element.y;
                    }
                }
                if (nextElement.content === element.content && nextElement.imageFit === element.imageFit
                    && nextElement.imageSurface === element.imageSurface && nextElement.width === element.width
                    && nextElement.height === element.height && nextElement.x === element.x && nextElement.y === element.y) return null;
                return { original: element, updated: markCanvasLegacyMigrationApplied(nextElement) };
            });
            const changes = results.filter(change => change !== null);
            if (changes.length) onBatch(changes);

            if (start + BACKGROUND_IMAGE_FIX_BATCH_SIZE < prioritizedElements.length) {
                await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
            }
        }

    }, [normalizeGeneratedImageContent, pan, resolveImageDisplayMetrics, scale, workbenchSettings.defaultImageFit, workbenchSettings.defaultImageSurface]);

    return {
        syncImageStoreCleanup,
        normalizeLoadedImageElements,
    };
}