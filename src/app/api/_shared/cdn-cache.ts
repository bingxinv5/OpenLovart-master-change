import crypto from 'crypto';
import { lookup } from 'dns/promises';
import { promises as fs } from 'fs';
import path from 'path';

// Cache paths are runtime data, not inputs to Next.js standalone file tracing.
const DEFAULT_CONTENT_TYPE = 'application/octet-stream';
const DEFAULT_EXTENSION = '.bin';
const BLOCKED_REMOTE_CONTENT_TYPES = ['text/html', 'application/xhtml+xml'];
const PRIVATE_HOST_SUFFIXES = ['.local', '.lan', '.internal', '.corp', '.home', '.localdomain'];
const CACHE_SETTINGS_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), '.runtime');
const CACHE_SETTINGS_FILE = path.join(/* turbopackIgnore: true */ CACHE_SETTINGS_DIR, 'cdn-cache-settings.json');
export const MAX_REMOTE_ASSET_BYTES = 25 * 1024 * 1024;

export type CachedAsset = {
  data: Buffer;
  contentType: string;
  cacheKey: string;
};

type CacheSettingsFile = {
  directory?: string;
};

export type CdnCacheDirectoryStatus = {
  defaultDirectory: string;
  effectiveDirectory: string;
  configuredDirectory: string | null;
  isCustomDirectory: boolean;
  exists: boolean;
  writable: boolean;
  usageBytes: number;
  fileCount: number;
};

export type CdnCacheClearResult = CdnCacheDirectoryStatus & {
  clearedBytes: number;
  clearedFiles: number;
};

export class RemoteFetchError extends Error {
  readonly status: number;

  constructor(message: string, status: number = 400) {
    super(message);
    this.name = 'RemoteFetchError';
    this.status = status;
  }
}

export function getDefaultCdnCacheDirectory(): string {
  return path.join(/* turbopackIgnore: true */ process.cwd(), '.cdn-cache');
}

export function cacheKeyFromUrl(url: string): string {
  const hash = crypto.createHash('sha256').update(url).digest('hex').slice(0, 16);
  const extension = path.extname(new URL(url).pathname) || DEFAULT_EXTENSION;
  return `${hash}${extension}`;
}

export function validateCacheDirectoryPath(directory: string): string {
  const trimmed = directory.trim();

  if (!trimmed) {
    throw new RemoteFetchError('缓存目录不能为空');
  }

  if (!path.isAbsolute(trimmed)) {
    throw new RemoteFetchError('缓存目录必须是绝对路径');
  }

  const resolved = path.resolve(/* turbopackIgnore: true */ trimmed);
  const parsed = path.parse(resolved);

  if (isSamePath(resolved, parsed.root)) {
    throw new RemoteFetchError('不能将缓存目录设置为磁盘根目录');
  }

  if (isSamePath(resolved, process.cwd())) {
    throw new RemoteFetchError('不能将缓存目录设置为当前运行目录');
  }

  if (isSamePath(resolved, CACHE_SETTINGS_DIR)) {
    throw new RemoteFetchError('不能将缓存目录设置为运行配置目录');
  }

  return resolved;
}

export async function resolveCdnCacheDirectory(): Promise<string> {
  return (await readConfiguredCdnCacheDirectory()) ?? getDefaultCdnCacheDirectory();
}

export async function getCdnCacheDirectoryStatus(): Promise<CdnCacheDirectoryStatus> {
  const configuredDirectory = await readConfiguredCdnCacheDirectory();
  const defaultDirectory = getDefaultCdnCacheDirectory();
  const effectiveDirectory = configuredDirectory ?? defaultDirectory;
  const writable = await ensureDirectoryWritable(effectiveDirectory);
  const exists = await directoryExists(effectiveDirectory);
  const { usageBytes, fileCount } = await scanCacheFiles(effectiveDirectory);

  return {
    defaultDirectory,
    effectiveDirectory,
    configuredDirectory,
    isCustomDirectory: configuredDirectory !== null,
    exists,
    writable,
    usageBytes,
    fileCount,
  };
}

export async function updateConfiguredCdnCacheDirectory(directory: string): Promise<CdnCacheDirectoryStatus> {
  const resolvedDirectory = validateCacheDirectoryPath(directory);
  const writable = await ensureDirectoryWritable(resolvedDirectory);

  if (!writable) {
    throw new RemoteFetchError('缓存目录不可写，请检查路径和权限', 400);
  }

  await writeCacheSettingsFile(resolvedDirectory);
  return getCdnCacheDirectoryStatus();
}

export async function resetConfiguredCdnCacheDirectory(): Promise<CdnCacheDirectoryStatus> {
  await writeCacheSettingsFile(null);
  return getCdnCacheDirectoryStatus();
}

export async function clearConfiguredCdnCacheDirectory(): Promise<CdnCacheClearResult> {
  const effectiveDirectory = await resolveCdnCacheDirectory();
  const cleared = await scanCacheFiles(effectiveDirectory, file => fs.unlink(/* turbopackIgnore: true */ file));

  return {
    ...(await getCdnCacheDirectoryStatus()),
    clearedBytes: cleared.usageBytes,
    clearedFiles: cleared.fileCount,
  };
}

export async function validateRemoteUrl(url: string): Promise<URL> {
  let parsedUrl: URL;

  try {
    parsedUrl = new URL(url);
  } catch {
    throw new RemoteFetchError('无效的 URL');
  }

  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new RemoteFetchError('仅支持 HTTP/HTTPS URL');
  }

  if (parsedUrl.username || parsedUrl.password) {
    throw new RemoteFetchError('远程地址不能包含用户名或密码');
  }

  await assertSafeRemoteHostname(parsedUrl.hostname);

  return parsedUrl;
}

type RemoteAssetOptions = {
  timeoutMs?: number;
  maxBytes?: number;
  allowedContentTypePrefixes?: string[];
  headers?: HeadersInit;
};

async function requestRemoteAsset(url: string, options: RemoteAssetOptions, headers: Headers) {
  let target = await validateRemoteUrl(url);
  const signal = AbortSignal.timeout(options.timeoutMs ?? 30_000);
  for (let redirects = 0; ; redirects++) {
    let response: Response;
    try {
      response = await fetch(target, { headers, signal, redirect: 'manual' });
    } catch (error) {
      throw new RemoteFetchError(`连接目标地址失败: ${error instanceof Error ? error.message : String(error)}`, 502);
    }
    const location = response.headers.get('location');
    if (location && [301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      if (redirects >= 10) throw new RemoteFetchError('远程资源重定向次数过多', 502);
      const next = await validateRemoteUrl(new URL(location, target).href);
      if (next.origin !== target.origin) {
        headers.delete('authorization');
        headers.delete('cookie');
        headers.delete('proxy-authorization');
      }
      target = next;
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new RemoteFetchError(`下载失败: HTTP ${response.status}`, response.status);
    }
    const contentType = (response.headers.get('content-type') || DEFAULT_CONTENT_TYPE).toLowerCase();
    if (BLOCKED_REMOTE_CONTENT_TYPES.some(value => contentType.startsWith(value))) {
      await response.body?.cancel();
      throw new RemoteFetchError('不支持代理下载 HTML 页面', 415);
    }
    if (options.allowedContentTypePrefixes && !options.allowedContentTypePrefixes.some(prefix => contentType.startsWith(prefix))) {
      await response.body?.cancel();
      throw new RemoteFetchError('远程资源类型不受支持', 415);
    }
    return { response, contentType, url: target };
  }
}

export async function fetchRemoteAsset(url: string, options: RemoteAssetOptions = {}) {
  const asset = await requestRemoteAsset(url, options, new Headers(options.headers));
  const buffer = await readBodyWithLimit(asset.response, options.maxBytes ?? MAX_REMOTE_ASSET_BYTES);
  return { buffer, contentType: asset.contentType, url: asset.url };
}

export async function fetchRemoteAssetPrefix(url: string, options: RemoteAssetOptions = {}) {
  const maxBytes = options.maxBytes ?? 256 * 1024;
  const headers = new Headers(options.headers);
  if (!headers.has('Range')) headers.set('Range', `bytes=0-${Math.max(maxBytes - 1, 0)}`);
  const asset = await requestRemoteAsset(url, options, headers);
  const buffer = await readResponsePrefix(asset.response, maxBytes);
  return { buffer, contentType: asset.contentType, url: asset.url };
}

export async function getCacheFilePath(url: string): Promise<string> {
  return path.join(/* turbopackIgnore: true */ await resolveCdnCacheDirectory(), cacheKeyFromUrl(url));
}

export async function ensureCacheDir(): Promise<string> {
  const cacheDirectory = await resolveCdnCacheDirectory();
  await fs.mkdir(/* turbopackIgnore: true */ cacheDirectory, { recursive: true });
  return cacheDirectory;
}

export async function readCachedAsset(url: string): Promise<CachedAsset | null> {
  const cachePath = await getCacheFilePath(url);

  try {
    const data = await fs.readFile(/* turbopackIgnore: true */ cachePath);
    const contentType = await readCacheContentType(cachePath);

    return {
      data,
      contentType,
      cacheKey: cacheKeyFromUrl(url),
    };
  } catch {
    return null;
  }
}

export async function writeCachedAsset(
  url: string,
  data: Buffer,
  contentType: string,
): Promise<{ cacheKey: string }> {
  if (data.byteLength > MAX_REMOTE_ASSET_BYTES) {
    throw new RemoteFetchError(`远程资源超过 ${(MAX_REMOTE_ASSET_BYTES / 1024 / 1024).toFixed(0)}MB 限制`, 413);
  }

  const cacheDirectory = await ensureCacheDir();

  const cacheKey = cacheKeyFromUrl(url);
  const cachePath = path.join(/* turbopackIgnore: true */ cacheDirectory, cacheKey);

  await fs.writeFile(/* turbopackIgnore: true */ cachePath, data);
  await fs.writeFile(/* turbopackIgnore: true */
    `${cachePath}.meta`,
    JSON.stringify({
      url,
      contentType: contentType || DEFAULT_CONTENT_TYPE,
      size: data.byteLength,
      cachedAt: new Date().toISOString(),
    }),
  );

  return { cacheKey };
}

async function readConfiguredCdnCacheDirectory(): Promise<string | null> {
  const settings = await readCacheSettingsFile();

  if (typeof settings.directory !== 'string' || settings.directory.trim().length === 0) {
    return null;
  }

  try {
    return validateCacheDirectoryPath(settings.directory);
  } catch {
    return null;
  }
}

async function readCacheSettingsFile(): Promise<CacheSettingsFile> {
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ CACHE_SETTINGS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;

    if (!isObject(parsed)) {
      return {};
    }

    return {
      directory: typeof parsed.directory === 'string' ? parsed.directory : undefined,
    };
  } catch {
    return {};
  }
}

async function writeCacheSettingsFile(directory: string | null): Promise<void> {
  if (!directory) {
    try {
      await fs.unlink(/* turbopackIgnore: true */ CACHE_SETTINGS_FILE);
    } catch (error: unknown) {
      if (!isMissingError(error)) {
        throw error;
      }
    }
    return;
  }

  await fs.mkdir(/* turbopackIgnore: true */ CACHE_SETTINGS_DIR, { recursive: true });
  await fs.writeFile(/* turbopackIgnore: true */
    CACHE_SETTINGS_FILE,
    JSON.stringify({ directory }, null, 2),
    'utf-8',
  );
}

async function ensureDirectoryWritable(directory: string): Promise<boolean> {
  try {
    await fs.mkdir(/* turbopackIgnore: true */ directory, { recursive: true });
    const probePath = path.join(/* turbopackIgnore: true */ directory, `.lovart-cache-write-test-${crypto.randomUUID()}.tmp`);
    await fs.writeFile(/* turbopackIgnore: true */ probePath, 'ok');
    await fs.unlink(/* turbopackIgnore: true */ probePath);
    return true;
  } catch {
    return false;
  }
}

async function directoryExists(directory: string): Promise<boolean> {
  try {
    const stats = await fs.stat(/* turbopackIgnore: true */ directory);
    return stats.isDirectory();
  } catch {
    return false;
  }
}

async function scanCacheFiles(directory: string, onFile?: (file: string) => Promise<void>) {
  const entries = await fs.readdir(/* turbopackIgnore: true */ directory, { withFileTypes: true }).catch((error: unknown) => {
    if (isMissingError(error)) return [];
    throw error;
  });
  let usageBytes = 0;
  let fileCount = 0;
  for (const entry of entries) {
    if (!entry.isFile() || !/^[a-f0-9]{16}\.[^.]*\.meta$/.test(entry.name)) continue;
    const key = entry.name.slice(0, -'.meta'.length);
    const metaPath = path.join(/* turbopackIgnore: true */ directory, entry.name);
    // A custom directory can also contain other applications' files. Only our
    // sidecar, including its matching original URL, identifies a cache entry.
    try {
      const meta = JSON.parse(await fs.readFile(/* turbopackIgnore: true */ metaPath, 'utf8'));
      if (typeof meta?.url !== 'string' || !URL.canParse(meta.url) || cacheKeyFromUrl(meta.url) !== key) continue;
    } catch (error) {
      if (error instanceof SyntaxError || isMissingError(error)) continue;
      throw error;
    }
    for (const name of [key, entry.name]) {
      const file = path.join(/* turbopackIgnore: true */ directory, name);
      try {
        const stats = await fs.lstat(/* turbopackIgnore: true */ file);
        if (!stats.isFile()) continue;
        await onFile?.(file);
        usageBytes += stats.size;
        if (name === key) fileCount++;
      } catch (error) {
        if (!isMissingError(error)) throw error;
      }
    }
  }
  return { usageBytes, fileCount };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isMissingError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && (error as NodeJS.ErrnoException).code === 'ENOENT';
}

function isSamePath(left: string, right: string): boolean {
  return normalizePathForComparison(left) === normalizePathForComparison(right);
}

function normalizePathForComparison(targetPath: string): string {
  const resolved = trimTrailingPathSeparator(path.resolve(/* turbopackIgnore: true */ targetPath));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function trimTrailingPathSeparator(targetPath: string): string {
  const parsed = path.parse(targetPath);
  if (targetPath === parsed.root) {
    return parsed.root;
  }
  return targetPath.replace(/[\\/]+$/, '');
}

async function readCacheContentType(cachePath: string): Promise<string> {
  try {
    const meta = JSON.parse(await fs.readFile(/* turbopackIgnore: true */ `${cachePath}.meta`, 'utf-8')) as {
      contentType?: string;
    };

    return meta.contentType || DEFAULT_CONTENT_TYPE;
  } catch {
    return DEFAULT_CONTENT_TYPE;
  }
}

export async function readBodyWithLimit(response: Request | Response, maxBytes: number): Promise<Buffer> {
  const contentLength = Number(response.headers.get('content-length'));

  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await response.body?.cancel();
    throw new RemoteFetchError(`远程资源超过 ${(maxBytes / 1024 / 1024).toFixed(0)}MB 限制`, 413);
  }

  const reader = response.body?.getReader();

  if (!reader) {
    const buffer = Buffer.from(await response.arrayBuffer());

    if (buffer.byteLength > maxBytes) {
      throw new RemoteFetchError(`远程资源超过 ${(maxBytes / 1024 / 1024).toFixed(0)}MB 限制`, 413);
    }

    return buffer;
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      const chunk = Buffer.from(value);
      totalBytes += chunk.byteLength;

      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new RemoteFetchError(`远程资源超过 ${(maxBytes / 1024 / 1024).toFixed(0)}MB 限制`, 413);
      }

      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes);
}

async function readResponsePrefix(response: Response, maxBytes: number): Promise<Buffer> {
  const safeMaxBytes = Math.max(1, Math.trunc(maxBytes));
  const reader = response.body?.getReader();

  if (!reader) {
    const buffer = Buffer.from(await response.arrayBuffer());
    return buffer.byteLength > safeMaxBytes ? buffer.subarray(0, safeMaxBytes) : buffer;
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    while (totalBytes < safeMaxBytes) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      const chunk = Buffer.from(value);
      const remainingBytes = safeMaxBytes - totalBytes;
      if (chunk.byteLength > remainingBytes) {
        chunks.push(chunk.subarray(0, remainingBytes));
        totalBytes += remainingBytes;
        break;
      }

      chunks.push(chunk);
      totalBytes += chunk.byteLength;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancellation failures for already-completed streams.
    }
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes);
}

async function assertSafeRemoteHostname(hostname: string): Promise<void> {
  const normalizedHost = hostname.trim().toLowerCase();

  if (!normalizedHost) {
    throw new RemoteFetchError('远程地址缺少主机名');
  }

  if (normalizedHost === 'localhost' || !normalizedHost.includes('.')) {
    throw new RemoteFetchError('禁止访问本地主机或内网短主机名');
  }

  if (PRIVATE_HOST_SUFFIXES.some((suffix) => normalizedHost.endsWith(suffix))) {
    throw new RemoteFetchError('禁止访问内网域名');
  }

  if (isIpv4Literal(normalizedHost) || isIpv6Literal(normalizedHost)) {
    if (isBlockedIpAddress(normalizedHost)) {
      throw new RemoteFetchError('禁止访问本地、私网或链路本地地址');
    }
    return;
  }

  try {
    const records = await lookup(normalizedHost, { all: true });

    if (records.length === 0) {
      throw new RemoteFetchError('无法解析远程地址');
    }

    if (records.some((record) => isBlockedIpAddress(record.address))) {
      throw new RemoteFetchError('禁止访问解析到本地或私网地址的远程主机');
    }
  } catch (error: unknown) {
    if (error instanceof RemoteFetchError) {
      throw error;
    }

    throw new RemoteFetchError(
      `远程地址解析失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function isBlockedIpAddress(address: string): boolean {
  if (isIpv4Literal(address)) {
    const [a, b] = address.split('.').map(Number);

    return a === 0
      || a === 10
      || a === 127
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168);
  }

  if (isIpv6Literal(address)) {
    const normalized = address.toLowerCase();

    return normalized === '::1'
      || normalized === '::'
      || normalized.startsWith('fe80:')
      || normalized.startsWith('fc')
      || normalized.startsWith('fd')
      || normalized.startsWith('::ffff:127.')
      || normalized.startsWith('::ffff:10.')
      || normalized.startsWith('::ffff:192.168.')
      || /^::ffff:172\.(1[6-9]|2\d|3[01])\./.test(normalized)
      || normalized.startsWith('::ffff:169.254.');
  }

  return false;
}

function isIpv4Literal(value: string): boolean {
  const segments = value.split('.');

  if (segments.length !== 4) {
    return false;
  }

  return segments.every((segment) => /^\d+$/.test(segment) && Number(segment) >= 0 && Number(segment) <= 255);
}

function isIpv6Literal(value: string): boolean {
  return value.includes(':');
}
