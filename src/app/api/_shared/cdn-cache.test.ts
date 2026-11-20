import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

it('follows public media redirects without forwarding credentials to another origin', async () => {
  const { fetchRemoteAssetPrefix } = await import('./cdn-cache');
  const requests: Array<{ url: string; authorization: string | null; range: string | null }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: URL, init: RequestInit) => {
    const headers = new Headers(init.headers);
    requests.push({ url: url.href, authorization: headers.get('authorization'), range: headers.get('range') });
    if (requests.length === 1) return Response.redirect('https://203.0.113.2/media');
    return new Response('1234', { headers: { 'content-type': 'image/png' } });
  }));
  try {
    const result = await fetchRemoteAssetPrefix('https://203.0.113.1/start', { maxBytes: 2, headers: { Authorization: 'example' } });
    expect(requests).toEqual([
      { url: 'https://203.0.113.1/start', authorization: 'example', range: 'bytes=0-1' },
      { url: 'https://203.0.113.2/media', authorization: null, range: 'bytes=0-1' },
    ]);
    expect(result.buffer.toString()).toBe('12');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('returns HTTP 413 at the cache write endpoint when content exceeds the shared limit', async () => {
  const { POST } = await import('../cdn-cache/route');
  const { MAX_REMOTE_ASSET_BYTES } = await import('./cdn-cache');
  const request = new NextRequest('http://localhost/api/cdn-cache?url=https://203.0.113.1/image.png', {
    method: 'POST', body: 'x', headers: { 'content-length': String(MAX_REMOTE_ASSET_BYTES + 1) },
  });
  expect((await POST(request)).status).toBe(413);
});

it('counts and clears OpenLovart assets in a shared cache directory', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'openlovart-cache-test-'));
  const directory = path.join(root, 'shared');
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
  try {
    vi.resetModules();
    const cache = await import('./cdn-cache');
    await cache.updateConfiguredCdnCacheDirectory(directory);
    const { cacheKey } = await cache.writeCachedAsset('https://example.com/scene.png', Buffer.from('image'), 'image/png');
    await mkdir(path.join(directory, 'references'));
    await writeFile(path.join(directory, 'references', 'keep.txt'), 'reference');
    await writeFile(path.join(directory, '0123456789abcdef.png'), 'other application');
    await writeFile(path.join(directory, '0123456789abcdef.png.meta'), '{}');

    const before = await cache.getCdnCacheDirectoryStatus();
    expect(before.fileCount).toBe(1);
    const after = await cache.clearConfiguredCdnCacheDirectory();
    expect(after).toMatchObject({ fileCount: 0, usageBytes: 0, clearedFiles: 1, clearedBytes: before.usageBytes });
    await expect(readFile(path.join(directory, cacheKey))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(path.join(directory, '0123456789abcdef.png'), 'utf8')).toBe('other application');
    expect(await readFile(path.join(directory, 'references', 'keep.txt'), 'utf8')).toBe('reference');
  } finally {
    cwd.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
});
