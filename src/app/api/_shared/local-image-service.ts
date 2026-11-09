import { NextResponse } from 'next/server';
import {
  getLocalImageModel,
  isLocalImageTaskId,
  LOCAL_IMAGE_TASK_PREFIX,
  resolveLocalImageDimensions,
} from '@/lib/local-image-models';
import { ApiRouteError, getApiErrorMessage, parseJsonResponse } from './ai-service';

type ServiceJob = {
  id?: unknown;
  status?: unknown;
  progress?: unknown;
  error?: unknown;
  imageData?: unknown;
};

function getServiceBaseUrl(): string {
  // QWEN_IMAGE_SERVICE_URL is accepted for existing local installations.
  const configured = (process.env.LOCAL_IMAGE_SERVICE_URL || process.env.QWEN_IMAGE_SERVICE_URL)?.trim();
  if (!configured) throw new ApiRouteError('本机生图服务未配置，请设置 LOCAL_IMAGE_SERVICE_URL', 503);
  let url: URL;
  try { url = new URL(configured); }
  catch { throw new ApiRouteError('LOCAL_IMAGE_SERVICE_URL 格式无效', 500); }
  if (url.protocol !== 'http:'
    || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname.toLowerCase())
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new ApiRouteError('LOCAL_IMAGE_SERVICE_URL 仅允许本机 HTTP 地址', 500);
  }
  return url.origin;
}

async function fetchLocalJob(url: string, init?: RequestInit): Promise<{ response: Response; data: ServiceJob }> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      cache: 'no-store',
      signal: AbortSignal.timeout(init?.method === 'POST' ? 30_000 : 15_000),
    });
  } catch {
    throw new ApiRouteError('本机生图服务不可用，请启动 local-image-service/start.ps1', 503);
  }
  return { response, data: (await parseJsonResponse<ServiceJob>(response)) ?? {} };
}

export async function submitLocalImageJob(params: {
  prompt: string;
  model: unknown;
  imageSize: unknown;
  aspectRatio: unknown;
  generateCount: unknown;
  referenceImages: string[];
}) {
  const model = getLocalImageModel(params.model);
  if (!model) throw new ApiRouteError('本机生图模型未注册', 400);
  if (params.generateCount != null && params.generateCount !== 1) {
    throw new ApiRouteError('本机模型每次仅生成一张图片', 400);
  }
  if (params.referenceImages.length > model.maxReferenceImages) {
    throw new ApiRouteError(`当前模型最多支持 ${model.maxReferenceImages} 张参考图`, 400);
  }
  try { resolveLocalImageDimensions(model, params.imageSize, params.aspectRatio); }
  catch (error) { throw new ApiRouteError(error instanceof Error ? error.message : '本机模型图片尺寸无效', 400); }

  const { response, data } = await fetchLocalJob(`${getServiceBaseUrl()}/v1/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: params.prompt,
      model: model.id,
      imageSize: params.imageSize ?? model.defaultSize,
      aspectRatio: params.aspectRatio ?? model.defaultAspectRatio,
      generateCount: 1,
      referenceImages: params.referenceImages,
    }),
  });
  if (!response.ok) throw new ApiRouteError(getApiErrorMessage(data, '本机生图任务提交失败'), response.status);
  if (typeof data.id !== 'string' || !/^job_[A-Za-z0-9_-]+$/.test(data.id)) {
    throw new ApiRouteError('本机生图服务未返回有效任务号', 502);
  }
  return NextResponse.json({ taskId: `${LOCAL_IMAGE_TASK_PREFIX}${data.id}`, status: 'pending' });
}

export async function getLocalImageJobStatus(taskId: string) {
  if (!isLocalImageTaskId(taskId)) throw new ApiRouteError('本机生图任务号无效', 400);
  const upstreamId = taskId.slice(LOCAL_IMAGE_TASK_PREFIX.length);
  const { response, data } = await fetchLocalJob(`${getServiceBaseUrl()}/v1/jobs/${upstreamId}`);
  if (response.status === 404 || response.status === 410) {
    return NextResponse.json({ status: 'failed', error: '本机生图任务已失效，请重新生成' });
  }
  if (!response.ok) throw new ApiRouteError(getApiErrorMessage(data, '本机生图状态查询失败'), response.status);
  if (data.status === 'failed' || data.status === 'cancelled') {
    return NextResponse.json({ status: 'failed', error: typeof data.error === 'string' ? data.error : '本机生图失败' });
  }
  if (data.status === 'completed') {
    if (typeof data.imageData !== 'string' || !data.imageData.startsWith('data:image/png;base64,iVBORw0KGgo')) {
      return NextResponse.json({ status: 'failed', error: '本机生图服务未返回有效 PNG' });
    }
    return NextResponse.json({ status: 'completed', imageData: data.imageData }, {
      headers: { 'Cache-Control': 'no-store' },
    });
  }
  if (data.status === 'queued' || data.status === 'generating') {
    const progress = typeof data.progress === 'number' && Number.isFinite(data.progress)
      ? Math.max(0, Math.min(99, data.progress))
      : data.status === 'generating' ? 2 : 1;
    return NextResponse.json({ status: 'processing', progress });
  }
  throw new ApiRouteError('本机生图服务返回了未知任务状态', 502);
}
