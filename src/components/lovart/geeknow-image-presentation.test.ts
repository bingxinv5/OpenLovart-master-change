import { describe, expect, it } from 'vitest';
import type { CanvasElement } from './canvas-types';
import { buildImageMetaChips } from './canvas-element-display-utils';
import { buildGenerationQueueItems } from '@/app/canvas/canvas-generation';
import { getAuxiliaryExportElement, getRequestedSizeExportLabel } from './export-format-options';

const element: CanvasElement = { id: 'gif-node', type: 'image', x: 0, y: 0,
    selectedModel: 'gpt-image-2.6-flare', selectedOutputFormat: 'gif', selectedImageSize: '1024x1024',
    selectedAspectRatio: '1:1', selectedFrameCount: 9, selectedFrameDurationMs: 200,
    mediaMimeType: 'image/gif', mediaFrameCount: 9, mediaDurationMs: 1800, mediaAnimated: true,
    mediaNaturalWidth: 876, mediaNaturalHeight: 776 };

describe('GeekNow request and result presentation', () => {
    it('describes a static GIF fallback without presenting the hidden PNG setting as its request', () => {
        const chips = buildImageMetaChips({ ...element, mediaMimeType: 'image/png', mediaAnimated: false,
            mediaNaturalWidth: 1330, mediaNaturalHeight: 1182 }).join(' ');
        expect(chips).toContain('PNG');
        expect(chips).toContain('GIF 静态回退');
        expect(chips).toContain('1330×1182');
        expect(chips).not.toContain('1024x1024');
    });
    it('offers an explicit requested-size PNG export only when the PNG size differs', () => {
        expect(getRequestedSizeExportLabel({ ...element, selectedOutputFormat: 'png', mediaMimeType: 'image/png',
            mediaNaturalWidth: 1254, mediaNaturalHeight: 1254 })).toBe('PNG 1024×1024');
        expect(getRequestedSizeExportLabel(element)).toBeUndefined();
        expect(getRequestedSizeExportLabel({ ...element, selectedOutputFormat: 'png', mediaMimeType: 'image/png',
            mediaNaturalWidth: 1024, mediaNaturalHeight: 1024 })).toBeUndefined();
    });
    it('shows actual GIF dimensions and timing rather than the hidden PNG setting', () => {
        const chips = buildImageMetaChips(element).join(' ');
        expect(chips).toContain('876×776');
        expect(chips).toContain('1800ms 总时长');
        expect(chips).not.toContain('1024x1024');
        expect(chips).not.toContain('1:1');
    });

    it('identifies GIF parameters and hides fabricated task percentages in the queue', () => {
        const [item] = buildGenerationQueueItems([{ ...element, generatingTaskId: 'magicapi-local:task',
            generatingTaskType: 'image', generatingProgress: 1 }], {});
        expect(item.metaChips?.join(' ')).toContain('200ms/帧');
        expect(item.metaChips).toContain('自动画幅');
        expect(item.metaChips?.join(' ')).not.toContain('1024x1024');
        expect(item.progress).toBe(0);
        expect(item.statusLabel).toBe('生成中');
    });

    it('exports the attached storyboard content without replacing the primary animation', () => {
        const auxiliary = { content: 'imgref://storyboard', mimeType: 'image/png', width: 1330, height: 1182, frameCount: 1, animated: false };
        const source = { ...element, content: 'imgref://animation', mediaAuxiliary: [auxiliary] };
        expect(getAuxiliaryExportElement(source, 0)?.content).toBe(auxiliary.content);
        expect(source.content).toBe('imgref://animation');
        expect(getAuxiliaryExportElement(source, 1)).toBeUndefined();
    });
});
