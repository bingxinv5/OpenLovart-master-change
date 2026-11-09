import sharp from 'sharp';
import { decodeDataUrlBytes } from '@/lib/data-url';
import { describeImageSizeMismatch, sniffImageMime, type ImageFileMetadata } from '@/lib/image-file-format';
import type { ImageOutputFormat } from '@/lib/geeknow-image';
import { fetchRemoteAsset, MAX_REMOTE_ASSET_BYTES, writeCachedAsset } from './cdn-cache';

export interface GeekNowImageArtifact extends ImageFileMetadata {
    content: string;
}

export interface GeekNowImageResult {
    images: GeekNowImageArtifact[];
    auxiliary: GeekNowImageArtifact[];
    warning?: string;
}

const MAX_DECODED_PIXELS = 32 * 1024 * 1024;
let activeDecoders = 0;
const waitingDecoders: Array<() => void> = [];

async function acquireDecoder(): Promise<void> {
    if (activeDecoders < 2) {
        activeDecoders++;
        return;
    }
    await new Promise<void>(resolve => waitingDecoders.push(resolve));
}

function releaseDecoder() {
    const next = waitingDecoders.shift();
    if (next) next();
    else activeDecoders--;
}

export async function inspectGeekNowImage(buffer: Buffer): Promise<Omit<GeekNowImageArtifact, 'content'>> {
    await acquireDecoder();
    try {
        return await decodeGeekNowImage(buffer);
    } finally {
        releaseDecoder();
    }
}

async function decodeGeekNowImage(buffer: Buffer): Promise<Omit<GeekNowImageArtifact, 'content'>> {
    const mimeType = sniffImageMime(buffer);
    if (!mimeType || mimeType === 'image/svg+xml') throw new Error('上游返回了未开放的图片格式');
    const image = sharp(buffer, { animated: true, limitInputPixels: MAX_DECODED_PIXELS, failOn: 'warning' });
    const metadata = await image.metadata();
    const frameCount = metadata.pages || 1;
    const width = metadata.width || 0;
    const height = metadata.pageHeight || metadata.height || 0;
    if (!width || !height || frameCount > 64 || width * height * frameCount > MAX_DECODED_PIXELS) {
        throw new Error('返回图片的尺寸或帧数超出校验范围');
    }
    let animated = false;
    if (mimeType === 'image/gif' && frameCount > 1) {
        // Decode composited frames, including disposal, before comparing their visible pixels.
        const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const frameBytes = width * height * info.channels;
        const first = data.subarray(0, frameBytes);
        for (let frame = 1; frame < frameCount; frame++) {
            if (!first.equals(data.subarray(frame * frameBytes, (frame + 1) * frameBytes))) {
                animated = true;
                break;
            }
        }
    } else {
        // Force decoding so a plausible header alone cannot mark a corrupt file successful.
        await image.raw().toBuffer();
    }
    return { mimeType, width, height, frameCount, animated,
        ...(metadata.delay ? { durationMs: metadata.delay.reduce((sum, delay) => sum + delay, 0) } : {}),
        ...(metadata.loop !== undefined ? { loop: metadata.loop } : {}),
    };
}

export async function normalizeGeekNowImageResults(data: Record<string, unknown>, format: ImageOutputFormat): Promise<Record<string, unknown>> {
    const candidates = Array.isArray(data.data) ? data.data : [];
    if (!candidates.length || candidates.length > 8) throw new Error('上游未返回可校验的图片结果');
    const results: Array<GeekNowImageArtifact | undefined> = new Array(candidates.length);
    const errors: string[] = [];
    let nextIndex = 0;
    await Promise.all(Array.from({ length: Math.min(2, candidates.length) }, async () => {
        while (nextIndex < candidates.length) {
            const index = nextIndex++;
            const item = candidates[index];
            try {
                if (!item || typeof item !== 'object') throw new Error('无效结果条目');
                const record = item as Record<string, unknown>;
                let content: string;
                let buffer: Buffer;
                if (typeof record.b64_json === 'string') {
                    if (record.b64_json.length > MAX_REMOTE_ASSET_BYTES * 1.4) throw new Error('结果文件过大');
                    buffer = record.b64_json.startsWith('data:')
                        ? Buffer.from(decodeDataUrlBytes(record.b64_json).bytes) : Buffer.from(record.b64_json, 'base64');
                    content = '';
                } else if (typeof record.url === 'string') {
                    const downloaded = await fetchRemoteAsset(record.url, { maxBytes: MAX_REMOTE_ASSET_BYTES, timeoutMs: 60_000 });
                    buffer = downloaded.buffer;
                    content = record.url;
                } else throw new Error('缺少结果地址或 Base64 数据');
                if (buffer.byteLength > MAX_REMOTE_ASSET_BYTES) throw new Error('结果文件过大');
                const metadata = await inspectGeekNowImage(buffer);
                if (content) {
                    try {
                        // Correct the cache metadata while retaining every byte of the original GIF.
                        await writeCachedAsset(content, buffer, metadata.mimeType);
                    } catch {
                        content = '';
                    }
                }
                if (!content) content = `data:${metadata.mimeType};base64,${buffer.toString('base64')}`;
                results[index] = { content, ...metadata };
            } catch (error) {
                errors.push(`结果 ${index + 1}: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
    }));
    const artifacts = results.filter((item): item is GeekNowImageArtifact => !!item);
    if (!artifacts.length) throw new Error(`未取得可用结果。${errors.join('；')} 已有结果下载失败时请恢复此任务，避免重新提交生成。`);
    const animations = artifacts.filter((item) => item.mimeType === 'image/gif' && item.animated);
    const images = format === 'gif' && animations.length ? animations : artifacts;
    const warnings: string[] = [];
    if (format === 'gif' && !animations.length) warnings.push('本次未取得包含不同动作帧的有效 GIF，已保留静态结果。');
    if (errors.length) warnings.push('部分附带结果无法读取，已保留可用文件。');
    if (format === 'png') {
        const requestedSize = typeof data.geeknowRequestedSize === 'string' ? data.geeknowRequestedSize
            : typeof data.size === 'string' ? data.size : undefined;
        images.forEach(image => {
            const warning = describeImageSizeMismatch(requestedSize, image);
            if (warning && !warnings.includes(warning)) warnings.push(warning);
        });
    }
    const normalized: GeekNowImageResult = {
        images,
        auxiliary: artifacts.filter((item) => !images.includes(item)),
        ...(warnings.length ? { warning: warnings.join(' ') } : {}),
    };
    // Validated artifacts already retain the original file, avoiding duplicate Base64 copies in durable jobs.
    return { ...data, data: undefined, geeknowResult: normalized };
}
