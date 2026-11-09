import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { readGifMetadata } from './gif-metadata';

describe('GIF metadata without frame expansion', () => {
    it('counts frames across extensions and image sub-blocks', async () => {
        const pixels = Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255]);
        const gif = await sharp(pixels, { raw: { width: 1, height: 3, channels: 3, pageHeight: 1 } }).gif({ delay: [200, 200, 200], loop: 0 }).toBuffer();
        expect(readGifMetadata(gif)).toEqual({ width: 1, height: 1, frameCount: 3, decodedBytes: 12 });
        expect(readGifMetadata(gif.subarray(0, gif.length - 2))).toBeNull();
    });

    it('rejects invalid headers, dimensions and incomplete blocks', () => {
        expect(readGifMetadata(new Uint8Array())).toBeNull();
        expect(readGifMetadata(Buffer.from('GIF89a-animation-byte-fixture'))).toBeNull();
        expect(readGifMetadata(Buffer.from('GIF89a\0\0\0\0\0\0\0\x3b', 'binary'))).toBeNull();
    });
});
