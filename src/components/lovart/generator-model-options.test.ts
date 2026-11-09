import { describe, expect, it } from 'vitest';
import {
    getMaxAudiosForVideoModel,
    getMaxImagesForVideoModel,
    getMaxVideosForVideoModel,
    getVideoAddImageTitle,
    getVideoAspectRatioOptions,
    getVideoDurationOptions,
    getVideoModelOptionsForProvider,
    getVideoResolutionOptions,
    getImageModelOptionsForProvider,
    getCanvasImageModelMenuOptions,
    resolveImageGeneratorFallbackSize,
    resolveImageGeneratorModelOptions,
} from './generator-model-options';

describe('generator model options', () => {
    it('shows local models alongside the active cloud provider in the canvas menu', () => {
        expect(getImageModelOptionsForProvider('magicapi')).not.toContain('qwen-image-2.1-q4');
        expect(getCanvasImageModelMenuOptions('magicapi')).toEqual([
            'qwen-image-2.1-q4',
            ...getImageModelOptionsForProvider('magicapi'),
        ]);
        expect(getCanvasImageModelMenuOptions('qwen-local')).toEqual(getImageModelOptionsForProvider('qwen-local'));
    });
    it.each(['gpt-image-2.5-sunburst', 'gpt-image-2.5-flare'] as const)(
        'exposes %s only for GeekNow with consistent size selection and fallback', (model) => {
            expect(getImageModelOptionsForProvider('magicapi')).toContain(model);
            for (const providerId of ['bltcy', 'jiekou', 'vapi', 'mkeai', 'laomandi'] as const) {
                expect(getImageModelOptionsForProvider(providerId)).not.toContain(model);
            }
            const options = resolveImageGeneratorModelOptions({
                providerId: 'magicapi', model, aspectRatio: '21:9', imageSize: '2240x960',
                quality: 'high', generateCount: 1, referenceImageCount: 1,
            });
            expect(options.isOpenAiGptImageModel).toBe(true);
            expect(options.availableImageSizes).toEqual(['2048x2048', '2048x1152', '1152x2048', '2240x960', '960x2240']);
            expect(options.displayedAspectRatio).toBe('21:9');
            expect(resolveImageGeneratorFallbackSize({
                providerId: 'magicapi', model, aspectRatio: '21:9', imageSize: '2K',
            })).toBe('2240x960');
        },
    );
    it('derives OpenAI image options with size, quality, aspect ratio and count summary', () => {
        const options = resolveImageGeneratorModelOptions({
            model: 'gpt-image-2',
            imageSize: '1536x1024',
            aspectRatio: '16:9',
            quality: 'high',
            generateCount: 2,
            referenceImageCount: 0,
        });

        expect(options.isOpenAiGptImageModel).toBe(true);
        expect(options.availableAspectRatios).toEqual(['auto', '1:1', '4:3', '3:4', '16:9', '9:16', '2:3', '3:2', '4:5', '5:4', '21:9', '9:21']);
        expect(options.availableImageQualities).toEqual(['auto', 'low', 'medium', 'high']);
        expect(options.displayedAspectRatio).toBe('3:2');
        expect(options.settingsSummary).toBe('1536x1024 · 高 · 3:2 · ×2');
    });

    it('keeps MKEAI gpt-image-2 auto and 9:21 ratios available to avoid option normalization loops', () => {
        expect(getImageModelOptionsForProvider('mkeai')).toEqual([
            'gemini-3.1-flash-image-preview',
            'gemini-3-pro-image-preview',
            'gpt-image-2',
        ]);

        const options = resolveImageGeneratorModelOptions({
            providerId: 'mkeai',
            model: 'gpt-image-2',
            imageSize: '960x2240',
            aspectRatio: '9:21',
            quality: 'auto',
            generateCount: 1,
            referenceImageCount: 0,
        });

        expect(options.availableAspectRatios).toContain('auto');
        expect(options.availableAspectRatios).toContain('9:21');
        expect(options.displayedAspectRatio).toBe('9:21');
    });

    it('uses reference-image aspect ratio wording for Grok image references', () => {
        const options = resolveImageGeneratorModelOptions({
            model: 'grok-4.2-image',
            imageSize: '2K',
            aspectRatio: '16:9',
            quality: 'auto',
            generateCount: 1,
            referenceImageCount: 1,
        });

        expect(options.grokUsesReferenceAspectRatio).toBe(true);
        expect(options.availableImageSizes).toEqual(['1K', '2K']);
        expect(options.settingsSummary).toBe('参考图比例 · 2K · ×1');
    });

    it('exposes MagicAPI-specific image model options by provider', () => {
        expect(getImageModelOptionsForProvider('magicapi')).toEqual([
            'gemini-3-pro-image-preview',
            'gemini-3.1-flash-image-preview',
            'gpt-image-2.6-flare',
            'gpt-image-2.6-sunburst',
            'gpt-image-2.5-sunburst',
            'gpt-image-2.5-flare',
        ]);
    });

    it('exposes JieKou-specific image options by provider', () => {
        expect(getImageModelOptionsForProvider('jiekou')).toEqual([
            'gemini-3-pro-image',
            'nano-banana-2',
            'gpt-image-2',
        ]);

        const gptOptions = resolveImageGeneratorModelOptions({
            providerId: 'jiekou',
            model: 'gpt-image-2',
            imageSize: '3840x2160',
            aspectRatio: '16:9',
            quality: 'high',
            generateCount: 1,
            referenceImageCount: 0,
        });
        expect(gptOptions.availableAspectRatios).toEqual(['1:1', '3:2', '2:3', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']);
        expect(gptOptions.availableImageSizes).toEqual(['1024x1024', '1024x1536', '1536x1024', '2048x2048', '2048x1152', '3840x2160', '2160x3840']);
        expect(gptOptions.availableImageQualities).toEqual(['low', 'medium', 'high']);
    });

    it('exposes V-API-specific image options by provider', () => {
        expect(getImageModelOptionsForProvider('vapi')).toEqual([
            'gemini-3.1-flash-image-preview',
            'nano-banana-pro',
            'gpt-image-2',
        ]);

        const nanoOptions = resolveImageGeneratorModelOptions({
            providerId: 'vapi',
            model: 'nano-banana-pro',
            imageSize: '2K',
            aspectRatio: '16:9',
            quality: 'auto',
            generateCount: 1,
            referenceImageCount: 0,
        });
        expect(nanoOptions.availableImageSizes).toEqual(['1K', '2K', '4K']);
        expect(nanoOptions.availableImageQualities).toEqual(['auto']);
    });

    it('derives MagicAPI Gemini options from the GeekNow adapter profile', () => {
        const proOptions = resolveImageGeneratorModelOptions({
            providerId: 'magicapi',
            model: 'gemini-3-pro-image-preview',
            imageSize: '2K',
            aspectRatio: '16:9',
            quality: 'auto',
            generateCount: 1,
            referenceImageCount: 0,
        });
        expect(proOptions.availableAspectRatios).toEqual(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9']);
        expect(proOptions.availableImageSizes).toEqual(['1K', '2K', '4K']);

        const flashOptions = resolveImageGeneratorModelOptions({
            providerId: 'magicapi',
            model: 'gemini-3.1-flash-image-preview',
            imageSize: '4K',
            aspectRatio: '16:9',
            quality: 'auto',
            generateCount: 1,
            referenceImageCount: 0,
        });
        expect(flashOptions.availableImageSizes).toEqual(['1K', '2K', '4K']);
    });

    it('derives MagicAPI GPT image options by model capability', () => {
        const standardOptions = resolveImageGeneratorModelOptions({
            providerId: 'magicapi',
            model: 'gpt-image-2',
            imageSize: '2240x960',
            aspectRatio: '21:9',
            quality: 'high',
            generateCount: 1,
            referenceImageCount: 0,
        });
        expect(standardOptions.displayedAspectRatio).toBe('21:9');
        expect(standardOptions.settingsSummary).toBe('2240x960 · 高 · 21:9 · ×1');
        expect(standardOptions.availableAspectRatios).toEqual(['1:1', '16:9', '9:16', '21:9', '9:21']);
        expect(standardOptions.availableImageSizes).toEqual([
            '2048x2048',
            '2048x1152',
            '1152x2048',
            '2240x960',
            '960x2240',
        ]);

        const gptOptions = resolveImageGeneratorModelOptions({
            providerId: 'magicapi',
            model: 'gpt-image-2-pro',
            imageSize: '3840x2160',
            aspectRatio: '16:9',
            quality: 'low',
            generateCount: 1,
            referenceImageCount: 0,
        });
        expect(gptOptions.availableAspectRatios).toEqual(['1:1', '16:9', '9:16', '21:9', '9:21']);
        expect(gptOptions.availableImageSizes).toEqual([
            '2880x2880',
            '3840x2160',
            '2160x3840',
            '3360x1440',
            '1440x3360',
        ]);
        expect(gptOptions.availableImageQualities).toEqual(['high']);
    });

    it('resolves MagicAPI GPT fallback image size from aspect ratio instead of defaulting to square', () => {
        expect(resolveImageGeneratorFallbackSize({
            providerId: 'magicapi',
            model: 'gpt-image-2-pro',
            imageSize: '2K',
            aspectRatio: '21:9',
        })).toBe('3360x1440');
    });

    it('resolves non-MagicAPI GPT fallback image size from aspect ratio', () => {
        expect(resolveImageGeneratorFallbackSize({
            providerId: 'mkeai',
            model: 'gpt-image-2',
            imageSize: '2K',
            aspectRatio: '21:9',
        })).toBe('2240x960');
    });

    it('prefers the configured standard fallback size for non-GPT models', () => {
        expect(resolveImageGeneratorFallbackSize({
            providerId: 'magicapi',
            model: 'gemini-3-pro-image-preview',
            imageSize: '3360x1440',
            aspectRatio: '21:9',
            preferredStandardImageSize: '2K',
        })).toBe('2K');
    });

    it('derives MagicAPI OpenAI-style non-GPT image options from plugin size maps', () => {
        const doubaoOptions = resolveImageGeneratorModelOptions({
            providerId: 'magicapi',
            model: 'doubao-seedream-5-0-260128',
            imageSize: '2K',
            aspectRatio: '21:9',
            quality: 'auto',
            generateCount: 1,
            referenceImageCount: 0,
        });
        expect(doubaoOptions.availableImageSizes).toEqual(['3024x1296']);
    });

    it('derives video media limits by model', () => {
        expect(getMaxImagesForVideoModel('veo3.1-components')).toBe(3);
        expect(getMaxImagesForVideoModel('doubao-seedance-2-0-260128')).toBe(9);
        expect(getMaxVideosForVideoModel('doubao-seedance-2-0-260128')).toBe(3);
        expect(getMaxAudiosForVideoModel('doubao-seedance-2-0-260128')).toBe(3);
        expect(getMaxVideosForVideoModel('veo3.1')).toBe(0);
    });

    it('derives domestic video model option lists and copy', () => {
        expect(getVideoAspectRatioOptions('doubao-seedance-2-0-260128')).toEqual(['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', '9:21']);
        expect(getVideoDurationOptions('doubao-seedance-2-0-260128')).toEqual(['4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s']);
        expect(getVideoResolutionOptions('doubao-seedance-2-0-260128')).toEqual(['480p', '720p', '1080p']);
        expect(getVideoAddImageTitle('doubao-seedance-2-0-260128', 'first-last-frame')).toBe('添加首尾帧图片');
        expect(getVideoAddImageTitle('doubao-seedance-2-0-260128', 'omni-reference')).toBe('添加全能参考素材');
    });

    it('exposes MagicAPI-specific video model options by provider', () => {
        expect(getVideoModelOptionsForProvider('magicapi')).toEqual([
            'sora-2',
            'grok-video-3-pro',
            'doubao-seed-2-0-pro-260215',
            'veo_3_1',
            'veo_3_1-fast',
            'veo_3_1-components',
        ]);
        expect(getVideoDurationOptions('sora-2')).toEqual(['5s', '10s', '15s']);
        expect(getVideoDurationOptions('grok-video-3-pro')).toEqual(['10s']);
        expect(getVideoResolutionOptions('grok-video-3-pro')).toEqual(['720p', '1080p']);
        expect(getVideoDurationOptions('doubao-seed-2-0-pro-260215')).toEqual(['4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s']);
        expect(getVideoAspectRatioOptions('doubao-seed-2-0-pro-260215')).toEqual(['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', '9:21']);
        expect(getVideoResolutionOptions('doubao-seed-2-0-pro-260215')).toEqual(['480p', '720p', '1080p']);
        expect(getVideoDurationOptions('veo_3_1')).toEqual(['5s', '8s']);
        expect(getVideoDurationOptions('veo_3_1-fast')).toEqual(['5s', '8s']);
        expect(getVideoDurationOptions('veo_3_1-components')).toEqual(['5s', '8s']);
    });

    it('exposes JieKou-specific video options by provider', () => {
        expect(getVideoModelOptionsForProvider('jiekou')).toEqual([
            'jiekou-sora-2',
            'jiekou-veo-3.1',
        ]);
        expect(getMaxImagesForVideoModel('jiekou-sora-2')).toBe(1);
        expect(getMaxImagesForVideoModel('jiekou-veo-3.1')).toBe(2);
        expect(getVideoDurationOptions('jiekou-sora-2')).toEqual(['4s', '8s', '12s']);
        expect(getVideoDurationOptions('jiekou-veo-3.1')).toEqual(['4s', '6s', '8s']);
        expect(getVideoResolutionOptions('jiekou-veo-3.1')).toEqual(['720p', '1080p']);
    });

    it('exposes V-API-specific video options by provider', () => {
        expect(getVideoModelOptionsForProvider('vapi')).toEqual([
            'sora-2_1280x720',
            'ssora-2-pro_1280x720',
            'sora-2-pro_1792x1024',
        ]);
        expect(getMaxImagesForVideoModel('sora-2_1280x720')).toBe(1);
        expect(getVideoDurationOptions('sora-2_1280x720')).toEqual(['4s', '8s', '12s']);
        expect(getVideoAspectRatioOptions('sora-2-pro_1792x1024')).toEqual(['16:9']);
        expect(getVideoResolutionOptions('sora-2-pro_1792x1024')).toEqual(['1080p']);
        expect(getVideoAddImageTitle('ssora-2-pro_1280x720')).toBe('添加首帧图片');
    });
});
