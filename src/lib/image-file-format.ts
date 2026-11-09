export interface ImageFileMetadata {
    mimeType: string;
    width: number;
    height: number;
    frameCount: number;
    durationMs?: number;
    loop?: number;
    animated: boolean;
}

export interface ImageFileArtifact extends ImageFileMetadata {
    content: string;
}

export function parseRequestedImageDimensions(size: string | undefined): { width: number; height: number } | undefined {
    const match = /^(\d+)x(\d+)$/.exec(size || '');
    if (!match) return;
    const width = Number(match[1]);
    const height = Number(match[2]);
    if (width > 0 && height > 0 && width <= 4096 && height <= 4096) return { width, height };
}

export function describeImageSizeMismatch(requestedSize: string | undefined, media: Pick<ImageFileMetadata, 'width' | 'height'>): string | undefined {
    const requested = /^(\d+)x(\d+)$/.exec(requestedSize || '');
    if (!requested || !media.width || !media.height
        || (Number(requested[1]) === media.width && Number(requested[2]) === media.height)) return;
    return `请求 ${requested[1]}×${requested[2]}，实际返回 ${media.width}×${media.height}，已保留原图。`;
}

/** Detect file encoding without trusting a gateway's MIME header or URL suffix. */
export function sniffImageMime(bytes: Uint8Array): string | undefined {
    if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
        && bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10) return 'image/png';
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    const header = new TextDecoder().decode(bytes.subarray(0, 512));
    if (header.startsWith('GIF87a') || header.startsWith('GIF89a')) return 'image/gif';
    if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return 'image/webp';
    if (/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(header)) return 'image/svg+xml';
    return undefined;
}

export async function normalizeImageBlobType(blob: Blob): Promise<Blob> {
    const mime = sniffImageMime(new Uint8Array(await blob.slice(0, 512).arrayBuffer()));
    return mime && mime !== blob.type ? new Blob([blob], { type: mime }) : blob;
}
