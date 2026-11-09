import { describe, expect, it } from 'vitest';
import { buildGeekNowImage26Body, normalizeImageOutputSettings, resolveGeekNowImagePreset, supportsGeekNowImage26 } from './geeknow-image';
import { getImageModelOptionsForProvider, resolveImageGeneratorFallbackSize, resolveImageGeneratorModelOptions } from '@/components/lovart/generator-model-options';
import { DEFAULT_WORKBENCH_SETTINGS, normalizeWorkbenchSettings } from './workbench-settings';

describe('GeekNow Image 2.6 capability contract', () => {
    it.each(['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'] as const)('keeps %s scoped to GeekNow and exposes its documented controls', model => {
        expect(supportsGeekNowImage26('magicapi', model)).toBe(true);
        expect(getImageModelOptionsForProvider('magicapi')).toContain(model);
        expect(getImageModelOptionsForProvider('vapi')).not.toContain(model);
        const options = resolveImageGeneratorModelOptions({ model, providerId: 'magicapi', imageSize: '1920x1080', aspectRatio: '16:9', quality: 'max', generateCount: 1, referenceImageCount: 1 });
        expect(options.availableImageSizes).toContain('1920x1080');
        expect(options.availableAspectRatios).toEqual(['1:1', '16:9', '9:16', '21:9', '9:21']);
        expect(options.availableImageQualities).toContain('xhigh');
        expect(options.availableImageQualities).toContain('max');
        expect(buildGeekNowImage26Body({ model, prompt: 'Looping character', referenceImages: ['cmVmZXJlbmNl'], outputFormat: 'gif', imageSize: '1536x864' })).toEqual({
            model, prompt: 'Looping character', image: ['cmVmZXJlbmNl'], n: 1, size: 'auto', quality: 'medium', output_format: 'gif', response_format: 'url', frame_count: 9, frame_duration_ms: 200,
        });
    });

    it.each([
        { ratio: '1:1', daily: '1920x1920', large: '3840x3840' },
        { ratio: '16:9', daily: '1920x1080', large: '3840x2160' },
        { ratio: '9:16', daily: '1080x1920', large: '2160x3840' },
        { ratio: '21:9', daily: '1920x816', large: '3840x1648' },
        { ratio: '9:21', daily: '816x1920', large: '1648x3840' },
    ] as const)('uses the agreed long-edge dimensions for $ratio across UI, requests and persistence', ({ ratio, daily, large }) => {
        for (const model of ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'] as const) {
            for (const [resolution, size] of [['2K', daily], ['4K', large]] as const) {
                expect(resolveImageGeneratorFallbackSize({ model, providerId: 'magicapi', aspectRatio: ratio, imageSize: resolution })).toBe(size);
                // A stale ratio must not change the ratio selected by an explicit preset.
                expect(resolveGeekNowImagePreset(size, '1:1')).toEqual({ aspectRatio: ratio, resolution, imageSize: size });
                const options = resolveImageGeneratorModelOptions({ model, providerId: 'magicapi', aspectRatio: ratio,
                    imageSize: size, quality: 'high', generateCount: 1, referenceImageCount: 0 });
                expect(options.availableImageSizes).toHaveLength(10);
                expect(options.availableImageSizes).toContain(size);
                expect(options.displayedAspectRatio).toBe(ratio === '21:9' || ratio === '9:21' ? `约 ${ratio}` : ratio);
                expect(buildGeekNowImage26Body({ model, prompt: 'Landscape', referenceImages: [], imageSize: resolution,
                    aspectRatio: ratio, quality: 'high' })).toMatchObject({ size, output_format: 'png' });
                expect(buildGeekNowImage26Body({ model, prompt: 'Loop', referenceImages: [], imageSize: size,
                    aspectRatio: ratio, outputFormat: 'gif' })).toMatchObject({ size: 'auto', output_format: 'gif' });
                const settings = normalizeWorkbenchSettings({ imageProviderDefaults: { magicapi: {
                    model, aspectRatio: ratio, imageSize: size, quality: 'high', generateCount: 1,
                } } });
                expect(settings.imageProviderDefaults.magicapi).toMatchObject({ model, aspectRatio: ratio, imageSize: size });
            }
        }
    });

    it('defaults to the daily tier and maps legacy UI sizes without losing the requested ratio', () => {
        expect(resolveGeekNowImagePreset(undefined)).toEqual({ aspectRatio: '1:1', resolution: '2K', imageSize: '1920x1920' });
        expect(buildGeekNowImage26Body({ model: 'gpt-image-2.6-flare', prompt: 'Square', referenceImages: [] })).toMatchObject({ size: '1920x1920' });
        expect(resolveImageGeneratorFallbackSize({ model: 'gpt-image-2.6-flare', providerId: 'magicapi', aspectRatio: '16:9', imageSize: '1536x864' })).toBe('1920x1080');
    });

    it.each([
        { outputFormat: 'svg' }, { frameCount: 1 }, { frameCount: 65 }, { frameDurationMs: 25 },
        { frameDurationMs: 2010 }, { frameCount: '9' }, { generateCount: 2 }, { quality: 'ultra' },
    ])('rejects unsupported or invalid GIF options before submission: %j', invalid => {
        expect(() => buildGeekNowImage26Body({ model: 'gpt-image-2.6-flare', prompt: 'test', referenceImages: [], outputFormat: 'gif', ...invalid })).toThrow();
    });

    it('omits animation-only fields from PNG requests', () => {
        const body = buildGeekNowImage26Body({ model: 'gpt-image-2.6-flare', prompt: 'Poster', referenceImages: [], quality: 'xhigh', imageSize: '1536x864', outputFormat: 'png', frameCount: 64 });
        expect(body).toMatchObject({ size: '1536x864', output_format: 'png', quality: 'xhigh' });
        expect(body).not.toHaveProperty('frame_count');
    });

    it('restores animation options, static dimensions and extended quality from persisted defaults', () => {
        const defaults = DEFAULT_WORKBENCH_SETTINGS;
        const settings = normalizeWorkbenchSettings({ ...defaults, imageProviderDefaults: { ...defaults.imageProviderDefaults,
            magicapi: { model: 'gpt-image-2.6-sunburst', aspectRatio: '16:9', imageSize: '1536x864', quality: 'max', generateCount: 1, outputFormat: 'gif', frameCount: 12, frameDurationMs: 120 },
        } });
        expect(settings.imageProviderDefaults.magicapi).toMatchObject({ model: 'gpt-image-2.6-sunburst', imageSize: '1536x864', quality: 'max', outputFormat: 'gif', frameCount: 12, frameDurationMs: 120 });
        expect(normalizeImageOutputSettings({ frameCount: 70, frameDurationMs: 29 })).toEqual({ outputFormat: 'png', frameCount: 64, frameDurationMs: 30 });
    });
});
