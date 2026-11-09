import { beforeEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { inspectGeekNowImage, normalizeGeekNowImageResults } from './geeknow-image-results';
import { fetchRemoteAsset, writeCachedAsset } from './cdn-cache';

vi.mock('./cdn-cache', () => ({ MAX_REMOTE_ASSET_BYTES: 25 * 1024 * 1024, fetchRemoteAsset: vi.fn(), writeCachedAsset: vi.fn() }));

async function fixtureGif(duplicateFrames = false) {
    const raw = Buffer.from([255, 0, 0, 255, ...(duplicateFrames ? [255, 0, 0, 255] : [0, 0, 255, 255])]);
    return sharp(raw, { raw: { width: 1, height: 2, channels: 4, pageHeight: 1 } })
        .gif({ loop: 0, delay: [100, 200], keepDuplicateFrames: true }).toBuffer();
}

describe('GeekNow result file validation', () => {
    beforeEach(() => vi.resetAllMocks());

    it('checks decoded frame changes and reports actual animation timing', async () => {
        expect(await inspectGeekNowImage(await fixtureGif())).toMatchObject({ mimeType: 'image/gif', width: 1, height: 1, frameCount: 2, durationMs: 300, animated: true, loop: 0 });
        expect(await inspectGeekNowImage(await fixtureGif(true))).toMatchObject({ mimeType: 'image/gif', frameCount: 2, animated: false });
    });

    it('selects the real GIF after a static storyboard, correcting misleading PNG MIME without changing the file', async () => {
        const gif = await fixtureGif();
        const png = await sharp({ create: { width: 2, height: 2, channels: 4, background: 'red' } }).png().toBuffer();
        vi.mocked(fetchRemoteAsset).mockImplementation(async (url) => ({ buffer: String(url).includes('storyboard') ? png : gif, contentType: 'image/png', url: new URL(String(url)) }));
        const data = await normalizeGeekNowImageResults({ data: [{ url: 'https://example.com/storyboard.png' }, { url: 'https://example.com/animation.png' }] }, 'gif');
        expect(data.geeknowResult).toMatchObject({ images: [{ content: 'https://example.com/animation.png', mimeType: 'image/gif', animated: true }], auxiliary: [{ content: 'https://example.com/storyboard.png', mimeType: 'image/png' }] });
        expect(writeCachedAsset).toHaveBeenCalledWith('https://example.com/animation.png', gif, 'image/gif');
    });

    it('preserves typed Base64 and retains static output with a warning instead of claiming animation success', async () => {
        const gif = await fixtureGif(true);
        const data = await normalizeGeekNowImageResults({ data: [{ b64_json: gif.toString('base64') }] }, 'gif');
        expect(data.geeknowResult).toMatchObject({ warning: expect.stringContaining('未取得'), images: [{ content: `data:image/gif;base64,${gif.toString('base64')}`, animated: false }] });
    });

    it('rejects malformed files even when the header claims GIF', async () => {
        await expect(inspectGeekNowImage(Buffer.from('GIF89a corrupted'))).rejects.toThrow();
    });

    it('warns about the real decoded size using the original request, while preserving the PNG bytes', async () => {
        const png = await sharp({ create: { width: 13, height: 13, channels: 4, background: 'red' } }).png().toBuffer();
        const data = await normalizeGeekNowImageResults({ geeknowRequestedSize: '1024x1024', size: '13x13', data: [{ b64_json: png.toString('base64') }] }, 'png');
        expect(data.geeknowResult).toMatchObject({ warning: expect.stringContaining('请求 1024×1024，实际返回 13×13'),
            images: [{ width: 13, height: 13, content: `data:image/png;base64,${png.toString('base64')}` }] });
    });

    it('retains a downloadable file when local cache writing fails', async () => {
        const gif = await fixtureGif();
        vi.mocked(fetchRemoteAsset).mockResolvedValue({ buffer: gif, contentType: 'image/png', url: new URL('https://example.com/out.png') });
        vi.mocked(writeCachedAsset).mockRejectedValue(new Error('disk full'));
        const data = await normalizeGeekNowImageResults({ data: [{ url: 'https://example.com/out.png' }] }, 'gif');
        expect(data.geeknowResult).toMatchObject({ images: [{ content: `data:image/gif;base64,${gif.toString('base64')}` }] });
    });
});
