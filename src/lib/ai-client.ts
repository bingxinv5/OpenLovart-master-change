import type { ImageOutputSettings } from './geeknow-image';
import type { ImageFileArtifact, ImageFileMetadata } from './image-file-format';
import { apiSettingsHeaders, type AiFeatureId } from './api-settings';
import { isLocalImageTaskId, isLegacyQwenTaskId } from './local-image-models';
import { resolveImageRequest, resolveVideoRequest } from './generation-defaults';
import {
  shouldUseDomesticImageBatching,
} from './image-generation-models';

export type GenerationTaskType = 'image' | 'video';

export const GENERATION_POLLING_CONFIG = {
  intervalMs: 1500,
  statusRequestTimeoutMs: 15_000,
  imageResultRequestTimeoutMs: 75_000,
  retryableErrorThreshold: 3,
  videoRetryableErrorTimeoutMs: 15 * 60 * 1000,
  videoBackoffAfterMs: 10 * 60 * 1000,
  videoBackoffIntervalMs: 10_000,
  videoLongRunningIntervalMs: 30_000,
  staleTimeoutMs: {
    image: 12 * 60 * 1000,
    video: 20 * 60 * 1000,
  },
  hardTimeoutMs: {
    image: 12 * 60 * 1000,
    video: 4 * 60 * 60 * 1000,
  },
} as const;

const LOCAL_IMAGE_POLL_INTERVAL_MS = 5_000;
const LOCAL_IMAGE_TIMEOUT_MS = 4 * 60 * 60 * 1000;

export function getGenerationTaskPollingTimeouts(taskType: GenerationTaskType, taskId: string) {
  if (taskType === 'image' && (isLocalImageTaskId(taskId) || isLegacyQwenTaskId(taskId))) {
    return { staleTimeoutMs: LOCAL_IMAGE_TIMEOUT_MS, hardTimeoutMs: LOCAL_IMAGE_TIMEOUT_MS };
  }
  return {
    staleTimeoutMs: GENERATION_POLLING_CONFIG.staleTimeoutMs[taskType],
    hardTimeoutMs: GENERATION_POLLING_CONFIG.hardTimeoutMs[taskType],
  };
}

export type GenerationPollResult =
  | {
      status: 'completed';
      resultUrl: string | null;
      resultUrls?: string[];
      warning?: string;
      media?: ImageFileMetadata[];
      auxiliary?: ImageFileArtifact[];
    }
  | {
      status: 'failed';
      error: string;
    }
  | {
      status: 'retryable-error';
      error: string;
    }
  | {
      status: 'processing';
      progress: number;
    };

export type ImageGenerationRequest = ImageOutputSettings & {
  prompt: string;
  model?: string;
  aspectRatio?: string;
  imageSize?: string;
  quality?: string;
  generateCount?: number;
  referenceImages?: string[];
  referenceImage?: string;
  preferDirect?: boolean;
  forceAsync?: boolean;
};

export type ImageGenerationResponse = {
  taskId?: string | null;
  status?: string;
  imageUrl?: string;
  imageData?: string;
  images?: string[];
  raw?: unknown;
};

export type VideoGenerationRequest = {
  prompt: string;
  model?: string;
  aspectRatio?: string;
  duration?: string;
  generationMode?: 'first-last-frame' | 'omni-reference';
  enhancePrompt?: boolean;
  enableUpsample?: boolean;
  referenceImages?: string[];
  images?: Array<{ image: string; image_type: string }>;
  videos?: string[];
  audios?: string[];
  resolution?: '480p' | '720p' | '1080p';
  generateAudio?: boolean;
  returnLastFrame?: boolean;
  tools?: Array<{ type: string }>;
};

export type VideoGenerationResponse = {
  taskId?: string | null;
  status?: string;
  videoUrl?: string;
};

export type UploadedReferenceFile = {
  reference: string;
  filename: string;
  mimeType?: string;
  bytes?: number;
};

export type AiChatRequest = {
  messages: unknown[];
  model?: string;
  stream?: boolean;
  skipSystemMessage?: boolean;
};

export type StoryboardPlanMode = 'shot' | 'story';

export type StoryboardPlanShot = {
  index: number;
  shotCode: string;
  sceneType: string;
  cameraMove: string;
  duration: string;
  note: string;
  promptZh: string;
  referenceImageIndexes: number[];
};

export type StoryboardPlanRequest = {
  mode: StoryboardPlanMode;
  shotCount: number;
  referenceImages?: string[];
  sceneDescription?: string;
  storyContext?: string;
  model?: string;
};

export type StoryboardPlanResponse = {
  title: string;
  summary: string;
  mode: StoryboardPlanMode;
  shotCount: number;
  shots: StoryboardPlanShot[];
  raw?: unknown;
};

export async function requestImageGeneration(
  request: ImageGenerationRequest,
): Promise<ImageGenerationResponse> {
  // Resolve defaults once via the settings adapter — ai-client does not read settings itself.
  // Always use async proxy submission so every image model follows the same
  // task-based polling/recovery flow and can persist taskId when the upstream provides one.
  const resolved = resolveImageRequest(request);
  const requestBody: Record<string, unknown> = {
    prompt: resolved.prompt,
    model: resolved.model,
    aspectRatio: resolved.aspectRatio,
    imageSize: resolved.imageSize,
    quality: resolved.quality,
    generateCount: resolved.generateCount,
    referenceImages: resolved.referenceImages,
    referenceImage: resolved.referenceImage,
    forceAsync: true,
    ...(resolved.outputFormat ? { outputFormat: resolved.outputFormat, frameCount: resolved.frameCount, frameDurationMs: resolved.frameDurationMs } : {}),
  };

  const response = await requestJsonResponse('/api/generate-image', requestBody, { feature: 'image' });
  return await readJsonResponse<ImageGenerationResponse>(response, '图片生成请求失败');
}

export async function requestVideoGeneration(
  request: VideoGenerationRequest,
): Promise<VideoGenerationResponse> {
  // Resolve defaults once via the settings adapter
  const resolved = resolveVideoRequest(request);
  const response = await requestJsonResponse('/api/generate-video', {
    ...resolved,
  }, { feature: 'video' });
  return await readJsonResponse<VideoGenerationResponse>(response, '视频生成请求失败');
}

export async function uploadReferenceFile(file: File): Promise<UploadedReferenceFile> {
  const formData = new FormData();
  formData.append('file', file, file.name);

  const response = await fetch('/api/upload-ai-file', {
    method: 'POST',
    headers: { ...apiSettingsHeaders('video') },
    body: formData,
  });

  return await readJsonResponse<UploadedReferenceFile>(response, '上传参考素材失败');
}

export async function requestAiChat(
  request: AiChatRequest,
  options: { signal?: AbortSignal } = {},
): Promise<Response> {
  return requestJsonResponse('/api/ai-chat', request, { ...options, feature: 'chat' });
}

export async function requestStoryboardPlan(
  request: StoryboardPlanRequest,
): Promise<StoryboardPlanResponse> {
  const response = await requestJsonResponse('/api/storyboard-plan', request, { feature: 'chat' });
  return await readJsonResponse<StoryboardPlanResponse>(response, '分镜规划请求失败');
}

export async function pollGenerationTask(
  taskId: string,
  taskType: GenerationTaskType,
): Promise<GenerationPollResult> {
  const apiPath = taskType === 'image'
    ? `/api/image-status?taskId=${encodeURIComponent(taskId)}`
    : `/api/video-status?taskId=${encodeURIComponent(taskId)}`;

  const response = await fetch(apiPath, {
    headers: { ...apiSettingsHeaders(taskType) },
    signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(taskType === 'image' && taskId.startsWith('magicapi-local:')
        ? GENERATION_POLLING_CONFIG.imageResultRequestTimeoutMs : GENERATION_POLLING_CONFIG.statusRequestTimeoutMs)
      : undefined,
  });
  const data = await parseResponseJson(response);
  const taskLabel = taskType === 'image' ? '图片' : '视频';

  if (!response.ok) {
    const error = getStringValue(data.details)
      ?? getStringValue(data.error)
      ?? `${taskLabel}状态查询失败 (${response.status})`;

    return {
      status: isPermanentGenerationStatusError(response.status, error) ? 'failed' : 'retryable-error',
      error,
    };
  }

  const status = getStringValue(data.status);

  if (status === 'completed') {
    const resultUrls = taskType === 'image' && Array.isArray(data.images)
      ? data.images.filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      : undefined;
    const resultUrl = taskType === 'image'
      ? getStringValue(data.imageUrl) ?? getStringValue(data.imageData) ?? resultUrls?.[0] ?? null
      : getStringValue(data.videoUrl);

    return {
      status: 'completed',
      resultUrl,
      resultUrls,
      ...(typeof data.warning === 'string' ? { warning: data.warning } : {}),
      ...(Array.isArray(data.media) ? { media: data.media as ImageFileMetadata[] } : {}),
      ...(Array.isArray(data.auxiliary) ? { auxiliary: data.auxiliary.filter((item): item is ImageFileArtifact =>
        !!item && typeof item === 'object' && typeof item.content === 'string'
        && (item.content.startsWith('data:image/') || /^https?:\/\//.test(item.content))) } : {}),
    };
  }

  if (status === 'failed') {
    return {
      status: 'failed',
      error: getStringValue(data.details) ?? getStringValue(data.error) ?? '生成失败',
    };
  }

  if (status && !['processing', 'pending', 'queued', 'running', 'submitted', 'in_progress'].includes(status)) {
    return {
      status: 'failed',
      error: `${taskLabel}状态响应异常，请重试`,
    };
  }

  return {
    status: 'processing',
    progress: getNumberValue(data.progress),
  };
}

export async function waitForGenerationTask(
  taskId: string,
  taskType: GenerationTaskType,
  options: {
    intervalMs?: number;
    maxAttempts?: number;
    retryableErrorThreshold?: number;
    onProgress?: (progress: number) => void;
  } = {},
): Promise<GenerationPollResult> {
  const strategy = getGenerationPollingStrategy(taskType, options, taskId);
  const {
    intervalMs,
    maxAttempts,
    retryableErrorThreshold,
    onProgress,
  } = strategy;
  let consecutiveErrors = 0;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    await delay(intervalMs);
    const result = await pollGenerationTask(taskId, taskType);

    if (result.status === 'processing') {
      consecutiveErrors = 0;
      onProgress?.(result.progress);
      continue;
    }

    if (result.status === 'retryable-error') {
      consecutiveErrors += 1;
      if (consecutiveErrors >= retryableErrorThreshold) {
        return {
          status: 'failed',
          error: result.error,
        };
      }
      continue;
    }

    return result;
  }

  return {
    status: 'failed',
    error: `${taskType === 'image' ? '图片' : '视频'}生成超时，请重试`,
  };
}

export function getGenerationPollingStrategy(
  taskType: GenerationTaskType,
  options: {
    intervalMs?: number;
    maxAttempts?: number;
    retryableErrorThreshold?: number;
    onProgress?: (progress: number) => void;
  } = {},
  taskId: string = '',
) {
  const intervalMs = options.intervalMs ?? getGenerationPollingDelay(taskType, 0, false, taskId);
  const { staleTimeoutMs, hardTimeoutMs } = getGenerationTaskPollingTimeouts(taskType, taskId);

  return {
    intervalMs,
    maxAttempts: options.maxAttempts ?? Math.max(1, Math.ceil(hardTimeoutMs / intervalMs)),
    retryableErrorThreshold: options.retryableErrorThreshold ?? GENERATION_POLLING_CONFIG.retryableErrorThreshold,
    staleTimeoutMs,
    hardTimeoutMs,
    onProgress: options.onProgress,
  };
}

export function getGenerationPollingDelay(
  taskType: GenerationTaskType,
  elapsedMs: number,
  isLongRunning: boolean = false,
  taskId: string = '',
): number {
  if (taskType === 'image' && (isLocalImageTaskId(taskId) || isLegacyQwenTaskId(taskId))) {
    return LOCAL_IMAGE_POLL_INTERVAL_MS;
  }
  if (taskType !== 'video') {
    return GENERATION_POLLING_CONFIG.intervalMs;
  }

  if (isLongRunning || elapsedMs >= GENERATION_POLLING_CONFIG.staleTimeoutMs.video) {
    return GENERATION_POLLING_CONFIG.videoLongRunningIntervalMs;
  }

  if (elapsedMs >= GENERATION_POLLING_CONFIG.videoBackoffAfterMs) {
    return GENERATION_POLLING_CONFIG.videoBackoffIntervalMs;
  }

  return GENERATION_POLLING_CONFIG.intervalMs;
}

async function requestJsonResponse(
  path: string,
  body: Record<string, unknown>,
  options: { signal?: AbortSignal; feature?: AiFeatureId } = {},
): Promise<Response> {
  try {
    return await fetch(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...apiSettingsHeaders(options.feature),
      },
      body: JSON.stringify(removeUndefinedValues(body)),
      signal: options.signal,
    });
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }

    throw new Error(
      `fetch failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

async function readJsonResponse<T>(
  response: Response,
  fallbackMessage: string,
): Promise<T> {
  const data = await parseResponseJson(response);

  if (!response.ok) {
    const rawMessage = getStringValue(data.details)
      ?? getStringValue(data.error)
      ?? `${fallbackMessage} (${response.status})`;

    throw new Error(
      formatApiResponseError(rawMessage, fallbackMessage, response.status),
    );
  }

  return data as T;
}

function formatApiResponseError(rawMessage: string, fallbackMessage: string, status: number): string {
  const normalizedMessage = rawMessage.trim() || `${fallbackMessage} (${status})`;
  const lower = normalizedMessage.toLowerCase();

  if (
    lower.includes('invalid token')
    || lower.includes('invalid api key')
    || lower.includes('invalid key')
    || lower.includes('unauthorized')
    || lower.includes('authentication')
    || status === 401
    || status === 403
  ) {
    return `${fallbackMessage}：当前平台 API Key 无效或已过期，请在右上角设置中重新填写后再试。上游原始错误：${normalizedMessage}`;
  }

  return normalizedMessage.includes(fallbackMessage)
    ? normalizedMessage
    : `${fallbackMessage}：${normalizedMessage}`;
}

async function parseResponseJson(response: Response): Promise<Record<string, unknown>> {
  return await response.json().catch(() => ({})) as Record<string, unknown>;
}

export { shouldUseDomesticImageBatching };

function removeUndefinedValues(payload: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined),
  );
}

function getStringValue(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function getNumberValue(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function isPermanentGenerationStatusError(status: number, message: string): boolean {
  if ([400, 401, 403, 404, 422].includes(status)) {
    return true;
  }

  const lower = message.toLowerCase();
  return (
    lower.includes('invalid token')
    || lower.includes('invalid api key')
    || lower.includes('invalid key')
    || lower.includes('unauthorized')
    || lower.includes('authentication')
    || lower.includes('forbidden')
    || (lower.includes('api key') && (lower.includes('missing') || lower.includes('not configured')))
    || message.includes('未配置')
    || (message.includes('无效') && (message.includes('API') || message.includes('Key') || message.includes('密钥')))
    || (message.includes('过期') && (message.includes('API') || message.includes('Key') || message.includes('密钥')))
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
