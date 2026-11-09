export interface GifMetadata {
    width: number;
    height: number;
    frameCount: number;
    decodedBytes: number;
}

/** Inspect GIF blocks without expanding pixels or retaining the file buffer. */
export function readGifMetadata(bytes: Uint8Array): GifMetadata | null {
    if (bytes.length < 13 || !/^GIF8[79]a$/.test(new TextDecoder().decode(bytes.subarray(0, 6)))) return null;
    const width = bytes[6] | (bytes[7] << 8);
    const height = bytes[8] | (bytes[9] << 8);
    if (!width || !height) return null;
    let offset = 13 + ((bytes[10] & 0x80) ? 3 * (1 << ((bytes[10] & 7) + 1)) : 0);
    let frameCount = 0;
    const skipBlocks = () => {
        while (offset < bytes.length) {
            const length = bytes[offset++];
            if (!length) return true;
            offset += length;
        }
        return false;
    };
    while (offset < bytes.length) {
        const block = bytes[offset++];
        if (block === 0x3b) {
            return frameCount ? { width, height, frameCount, decodedBytes: width * height * frameCount * 4 } : null;
        }
        if (block === 0x21) {
            offset++; // extension label
            if (!skipBlocks()) return null;
        } else if (block === 0x2c) {
            if (offset + 9 > bytes.length) return null;
            const flags = bytes[offset + 8];
            offset += 9 + ((flags & 0x80) ? 3 * (1 << ((flags & 7) + 1)) : 0);
            offset++; // LZW minimum code size
            if (!skipBlocks()) return null;
            frameCount++;
        } else return null;
    }
    return null;
}
