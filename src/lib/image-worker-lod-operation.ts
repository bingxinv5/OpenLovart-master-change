function isTextDenseSourceMime(sourceMime: string): boolean {
  return sourceMime.startsWith('image/png') || sourceMime.includes('image/svg');
}

export function resolveLodQuality(sourceMime: string, level: number, qualities?: Record<number, number>): number {
  const baseQuality = qualities?.[level] ?? 0.7;

  if (!isTextDenseSourceMime(sourceMime)) {
    return baseQuality;
  }

  if (level <= 64) {
    return Math.max(baseQuality, 0.72);
  }

  if (level <= 256) {
    return Math.max(baseQuality, 0.84);
  }

  return baseQuality;
}

export function chooseLodEncodeType(sourceMime: string): 'image/webp' | 'image/jpeg' {
  return sourceMime.startsWith('image/png') || sourceMime === 'image/gif' ? 'image/webp' : 'image/jpeg';
}

export function getLodDimensions(width: number, height: number, level: number, levels: number[], mime: string) {
  // GIFs also need a static poster when the original fits inside the largest tier.
  if (width <= level && height <= level && (mime !== 'image/gif' || level !== Math.max(...levels))) return null;
  const ratio = Math.min(1, level / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

export async function encodeLodBlob(
  canvas: OffscreenCanvas,
  sourceMime: string,
  quality: number,
): Promise<Blob> {
  const preferredType = chooseLodEncodeType(sourceMime);

  try {
    const preferredBlob = await canvas.convertToBlob({ type: preferredType, quality });
    if (preferredBlob.size > 0) {
      return preferredBlob;
    }
  } catch {
    // Fall through to jpeg.
  }

  return canvas.convertToBlob({ type: sourceMime === 'image/gif' ? 'image/png' : 'image/jpeg', quality });
}
