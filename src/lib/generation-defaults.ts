/**
 * Generation Settings Adapter
 *
 * Single source of truth for resolving generation request options.
 * Reads persisted workbench settings and fills in missing fields
 * so that downstream transport (ai-client) never needs to know
 * about settings or defaults.
 *
 * Boundary:
 *   workbench-settings.ts → persistence & normalization
 *   this module           → defaults resolution for generation requests
 *   ai-client.ts          → transport & response parsing only
 *
 * Panel hooks:
 *   useImageGenerationDefaults()  — reactive hook for image panels
 *   useVideoGenerationDefaults()  — reactive hook for video panels
 */

import { useState, useEffect } from 'react';
import {
    getImageDefaultsForProvider,
    getVideoDefaultsForProvider,
    getWorkbenchSettings,
    subscribeWorkbenchSettingsChange,
    type ImageGenerationDefaults,
    type VideoGenerationDefaults,
} from './workbench-settings';
import { getApiSettings, subscribeApiSettingsChange } from './api-settings';
import type { AiProviderId } from './ai-providers';
import type { ImageGenerationRequest, VideoGenerationRequest } from './ai-client';
import { isGeekNowImage26Model, normalizeImageOutputSettings } from './geeknow-image';

// ── Re-export canonical types from workbench-settings ───────

export type { ImageGenerationDefaults, VideoGenerationDefaults };

export function getImageGenerationDefaults(providerId: AiProviderId = getApiSettings().featureProviders.image): ImageGenerationDefaults {
    return getImageDefaultsForProvider(getWorkbenchSettings(), providerId);
}

export function getVideoGenerationDefaults(providerId: AiProviderId = getApiSettings().featureProviders.video): VideoGenerationDefaults {
    return getVideoDefaultsForProvider(getWorkbenchSettings(), providerId);
}

// ── Request Resolvers ───────────────────────────────────────

/**
 * Resolve an image generation request: fill any omitted fields
 * with the user's persisted workbench defaults.
 * After this call, model/aspectRatio/imageSize are guaranteed present.
 */
export function resolveImageRequest<T extends ImageGenerationRequest>(
    request: T,
): T & Required<Pick<T, 'model' | 'aspectRatio' | 'imageSize' | 'quality'>> {
    const defaults = getImageGenerationDefaults();
    const model = request.model || defaults.model;
    return {
        ...request,
        model,
        aspectRatio: request.aspectRatio || defaults.aspectRatio,
        imageSize: request.imageSize || defaults.imageSize,
        quality: request.quality || defaults.quality,
        ...(isGeekNowImage26Model(model) ? normalizeImageOutputSettings({
            outputFormat: request.outputFormat ?? defaults.outputFormat,
            frameCount: request.frameCount ?? defaults.frameCount,
            frameDurationMs: request.frameDurationMs ?? defaults.frameDurationMs,
        }) : {}),
    } as T & Required<Pick<T, 'model' | 'aspectRatio' | 'imageSize' | 'quality'>>;
}

/**
 * Resolve a video generation request: fill any omitted fields
 * with the user's persisted workbench defaults.
 */
export function resolveVideoRequest<T extends VideoGenerationRequest>(
    request: T,
): T & Required<Pick<T, 'model' | 'aspectRatio' | 'duration'>> {
    const defaults = getVideoGenerationDefaults();
    return {
        ...request,
        model: request.model || defaults.model,
        aspectRatio: request.aspectRatio || defaults.aspectRatio,
        duration: request.duration || defaults.duration,
        enhancePrompt: request.enhancePrompt ?? defaults.enhancePrompt,
    } as T & Required<Pick<T, 'model' | 'aspectRatio' | 'duration'>>;
}

// ── Reactive hooks for panels ───────────────────────────────

/**
 * React hook that provides reactive image generation defaults.
 * Replaces the pattern of calling getWorkbenchSettings().imageDefaults
 * + subscribeWorkbenchSettingsChange() in each panel.
 */
export function useImageGenerationDefaults(): ImageGenerationDefaults {
    const [defaults, setDefaults] = useState<ImageGenerationDefaults>(
        () => getImageGenerationDefaults(),
    );

    useEffect(() => {
        const syncDefaults = () => setDefaults(getImageGenerationDefaults());
        const unsubscribeWorkbench = subscribeWorkbenchSettingsChange(syncDefaults);
        const unsubscribeApiSettings = subscribeApiSettingsChange(syncDefaults);

        return () => {
            unsubscribeWorkbench();
            unsubscribeApiSettings();
        };
    }, []);

    return defaults;
}

/**
 * React hook that provides reactive video generation defaults.
 */
export function useVideoGenerationDefaults(): VideoGenerationDefaults {
    const [defaults, setDefaults] = useState<VideoGenerationDefaults>(
        () => getVideoGenerationDefaults(),
    );

    useEffect(() => {
        const syncDefaults = () => setDefaults(getVideoGenerationDefaults());
        const unsubscribeWorkbench = subscribeWorkbenchSettingsChange(syncDefaults);
        const unsubscribeApiSettings = subscribeApiSettingsChange(syncDefaults);

        return () => {
            unsubscribeWorkbench();
            unsubscribeApiSettings();
        };
    }, []);

    return defaults;
}
