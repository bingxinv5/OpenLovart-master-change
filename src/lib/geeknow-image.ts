export const GEEKNOW_IMAGE_26_MODELS = ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'] as const;
export const GEEKNOW_IMAGE_QUALITY_OPTIONS = ['auto', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
// SVG stays unavailable until the channel's request and result contracts are verified.
export const GEEKNOW_IMAGE_OUTPUT_FORMATS = ['png', 'gif'] as const;
export const GEEKNOW_IMAGE_RESOLUTION_OPTIONS = ['2K', '4K'] as const;
// 21:9 and 9:21 are approximate so the long edge stays at 1920/3840.
export const GEEKNOW_IMAGE_PRESETS = [
    { aspectRatio: '1:1', sizes: { '2K': '1920x1920', '4K': '3840x3840' } },
    { aspectRatio: '16:9', sizes: { '2K': '1920x1080', '4K': '3840x2160' } },
    { aspectRatio: '9:16', sizes: { '2K': '1080x1920', '4K': '2160x3840' } },
    { aspectRatio: '21:9', sizes: { '2K': '1920x816', '4K': '3840x1648' } },
    { aspectRatio: '9:21', sizes: { '2K': '816x1920', '4K': '1648x3840' } },
] as const;
export const GEEKNOW_IMAGE_ASPECT_RATIO_OPTIONS = GEEKNOW_IMAGE_PRESETS.map(preset => preset.aspectRatio);
export const GEEKNOW_IMAGE_SIZE_OPTIONS = GEEKNOW_IMAGE_RESOLUTION_OPTIONS.flatMap(resolution =>
    GEEKNOW_IMAGE_PRESETS.map(preset => preset.sizes[resolution]));
export type GeekNowImageResolution = typeof GEEKNOW_IMAGE_RESOLUTION_OPTIONS[number];

export function resolveGeekNowImagePreset(imageSize: unknown, aspectRatio?: unknown) {
    const matchingPreset = GEEKNOW_IMAGE_PRESETS.find(preset =>
        GEEKNOW_IMAGE_RESOLUTION_OPTIONS.some(resolution => preset.sizes[resolution] === imageSize));
    const preset = matchingPreset || GEEKNOW_IMAGE_PRESETS.find(preset => preset.aspectRatio === aspectRatio)
        || GEEKNOW_IMAGE_PRESETS[0];
    const resolution: GeekNowImageResolution = imageSize === '4K'
        || (matchingPreset !== undefined && imageSize === matchingPreset.sizes['4K']) ? '4K' : '2K';
    return { aspectRatio: preset.aspectRatio, resolution, imageSize: preset.sizes[resolution] };
}

export function describeGeekNowImageAspectRatio(imageSize: unknown, aspectRatio?: unknown): string {
    const preset = resolveGeekNowImagePreset(imageSize, aspectRatio);
    return preset.aspectRatio === '21:9' || preset.aspectRatio === '9:21' ? `约 ${preset.aspectRatio}` : preset.aspectRatio;
}
export type ImageOutputFormat = typeof GEEKNOW_IMAGE_OUTPUT_FORMATS[number];
export type ImageGenerationQuality = typeof GEEKNOW_IMAGE_QUALITY_OPTIONS[number];
export interface ImageOutputSettings {
    outputFormat?: ImageOutputFormat;
    frameCount?: number;
    frameDurationMs?: number;
}

export function isGeekNowImage26Model(model: unknown): model is typeof GEEKNOW_IMAGE_26_MODELS[number] {
    return typeof model === 'string' && (GEEKNOW_IMAGE_26_MODELS as readonly string[]).includes(model);
}

export function supportsGeekNowImage26(providerId: unknown, model: unknown): boolean {
    return providerId === 'magicapi' && isGeekNowImage26Model(model);
}

export function resolveGeekNowImageQuality(value: unknown): ImageGenerationQuality {
    return (GEEKNOW_IMAGE_QUALITY_OPTIONS as readonly unknown[]).includes(value) ? value as ImageGenerationQuality : 'medium';
}

export function normalizeImageOutputSettings(value: ImageOutputSettings = {}): Required<ImageOutputSettings> {
    return {
        outputFormat: value.outputFormat === 'gif' ? 'gif' : 'png',
        frameCount: Number.isInteger(value.frameCount) ? Math.max(2, Math.min(64, value.frameCount!)) : 9,
        frameDurationMs: Number.isFinite(value.frameDurationMs)
            ? Math.max(20, Math.min(2000, Math.round(value.frameDurationMs! / 10) * 10)) : 200,
    };
}

export function resolveGeekNowImageSize(size: unknown, aspectRatio?: unknown): string {
    if (typeof size === 'string' && /^\d{2,4}x\d{2,4}$/.test(size.trim())) {
        const [width, height] = size.trim().split('x').map(Number);
        if (width >= 64 && height >= 64 && width <= 8192 && height <= 8192 && width * height <= 16_777_216) return size.trim();
    }
    return resolveGeekNowImagePreset(size, aspectRatio).imageSize;
}

export function buildGeekNowImage26Body(input: {
    model: string; prompt: string; imageSize?: unknown; aspectRatio?: unknown; quality?: unknown;
    outputFormat?: unknown; frameCount?: unknown; frameDurationMs?: unknown; generateCount?: unknown;
    referenceImages: string[];
}): Record<string, unknown> {
    if (input.outputFormat !== undefined && input.outputFormat !== 'png' && input.outputFormat !== 'gif') {
        throw new Error('当前 GeekNow 2.6 仅开放 PNG 和 GIF 输出');
    }
    const format = input.outputFormat || 'png';
    if (input.quality !== undefined && !(GEEKNOW_IMAGE_QUALITY_OPTIONS as readonly unknown[]).includes(input.quality)) {
        throw new Error('GeekNow 2.6 图片质量参数无效');
    }
    if (input.generateCount !== undefined && (!Number.isInteger(input.generateCount) || Number(input.generateCount) < 1 || Number(input.generateCount) > 4)) {
        throw new Error('生成数量必须为 1 到 4');
    }
    if (format === 'gif' && input.generateCount !== undefined && input.generateCount !== 1) throw new Error('GIF 每次生成 1 个动图');
    const body: Record<string, unknown> = {
        model: input.model, prompt: input.prompt.trim(), n: input.generateCount ?? 1,
        size: format === 'gif' ? 'auto' : resolveGeekNowImageSize(input.imageSize, input.aspectRatio),
        quality: resolveGeekNowImageQuality(input.quality), output_format: format, response_format: 'url',
    };
    if (input.referenceImages.length) body.image = input.referenceImages;
    if (format === 'gif') {
        const count = input.frameCount ?? 9;
        const duration = input.frameDurationMs ?? 200;
        if (!Number.isInteger(count) || Number(count) < 2 || Number(count) > 64) throw new Error('GIF 帧数必须为 2 到 64');
        if (!Number.isInteger(duration) || Number(duration) < 20 || Number(duration) > 2000 || Number(duration) % 10 !== 0) {
            throw new Error('GIF 每帧时长须为 20 到 2000 毫秒，且为 10 的倍数');
        }
        body.frame_count = count;
        body.frame_duration_ms = duration;
    }
    return body;
}
