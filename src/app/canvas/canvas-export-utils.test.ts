import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareImageExport, saveBlobToLocalFile } from './canvas-export-utils';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('media save modes', () => {
    it('downloads through the browser even if the advertised file picker cannot open', async () => {
        vi.useFakeTimers();
        const picker = vi.fn().mockRejectedValue(new DOMException('not supported', 'AbortError'));
        const anchor = { href: '', download: '', click: vi.fn() };
        vi.stubGlobal('window', { showSaveFilePicker: picker, isSecureContext: true });
        vi.stubGlobal('document', { createElement: () => anchor, body: { appendChild: vi.fn(), removeChild: vi.fn() } });
        vi.stubGlobal('URL', { createObjectURL: () => 'blob:original', revokeObjectURL: vi.fn() });
        expect(await saveBlobToLocalFile(new Blob(['GIF89a']), 'animation.gif', 'download')).toBe('download');
        expect(picker).not.toHaveBeenCalled();
        expect(anchor.download).toBe('animation.gif');
        expect(anchor.click).toHaveBeenCalledOnce();
    });

    it('honors an explicit save-as cancellation without downloading anyway', async () => {
        const picker = vi.fn().mockRejectedValue(new DOMException('cancelled', 'AbortError'));
        vi.stubGlobal('window', { showSaveFilePicker: picker, isSecureContext: true });
        expect(await saveBlobToLocalFile(new Blob(['original']), 'image.png', 'save-as')).toBe('cancelled');
        expect(picker).toHaveBeenCalledOnce();
    });
});

describe('original image export', () => {
    it('corrects misleading PNG MIME and preserves every GIF byte', async () => {
        const bytes = Buffer.from('GIF89a-original-animation-bytes');
        const result = await prepareImageExport(new Blob([bytes], { type: 'image/png' }), 'original');
        expect(result.extension).toBe('gif');
        expect(result.blob.type).toBe('image/gif');
        expect(Buffer.from(await result.blob.arrayBuffer())).toEqual(bytes);
    });

    it('keeps actual SVG source rather than wrapping or rasterizing it', async () => {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><path d="M0 0h1v1z"/></svg>';
        const result = await prepareImageExport(new Blob([svg], { type: 'application/octet-stream' }), 'original');
        expect(result.extension).toBe('svg');
        expect(await result.blob.text()).toBe(svg);
    });
});
