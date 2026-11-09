import type { CanvasElement, CanvasElementExportFormat } from './canvas-types';
import { describeImageSizeMismatch, parseRequestedImageDimensions } from '@/lib/image-file-format';

export function getRequestedSizeExportLabel(element: CanvasElement): string | undefined {
    const requested = parseRequestedImageDimensions(element.selectedImageSize);
    if (!requested || element.selectedOutputFormat === 'gif' || element.mediaMimeType === 'image/gif') return;
    const mismatch = describeImageSizeMismatch(element.selectedImageSize, { width: element.mediaNaturalWidth || 0, height: element.mediaNaturalHeight || 0 });
    return mismatch ? `PNG ${requested.width}×${requested.height}` : undefined;
}

export function getAuxiliaryExportElement(element: CanvasElement, index: number): CanvasElement | undefined {
    const artifact = element.mediaAuxiliary?.[index];
    return artifact ? { ...element, type: 'image', content: artifact.content, mediaAuxiliary: undefined } : undefined;
}

export const IMAGE_EXPORT_OPTIONS: Array<{ label: string; format: CanvasElementExportFormat }> = [
    { label: '原格式', format: 'original' },
    { label: 'PNG', format: 'png' },
    { label: 'JPG', format: 'jpg' },
    { label: 'SVG', format: 'svg' },
];

export const VIDEO_EXPORT_OPTIONS: Array<{ label: string; format: CanvasElementExportFormat }> = [
    { label: 'MP4', format: 'original' },
];

export function getMediaExportOptions(kind: 'image' | 'video') {
    return kind === 'video' ? VIDEO_EXPORT_OPTIONS : IMAGE_EXPORT_OPTIONS;
}
