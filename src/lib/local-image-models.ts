import modelDefinitions from './local-image-models.json';

export interface LocalImageModelDefinition {
  id: string;
  label: string;
  adapter: string;
  sizes: Record<string, number>;
  aspectRatios: string[];
  dimensionMultiple: number;
  maxReferenceImages: number;
  maxGenerateCount: number;
  defaultSize: string;
  defaultAspectRatio: string;
}

// Keep the persisted provider ID stable for existing canvas and workbench settings.
export const LOCAL_IMAGE_PROVIDER_ID = 'qwen-local';
export const LOCAL_IMAGE_TASK_PREFIX = 'local-image:';
export const LEGACY_QWEN_TASK_PREFIX = 'qwen-local:';
export const LOCAL_IMAGE_MODELS = modelDefinitions as LocalImageModelDefinition[];
export const DEFAULT_LOCAL_IMAGE_MODEL = LOCAL_IMAGE_MODELS[0];

export function getLocalImageModel(value: unknown): LocalImageModelDefinition | undefined {
  return typeof value === 'string' ? LOCAL_IMAGE_MODELS.find((model) => model.id === value) : undefined;
}

export function isLocalImageTaskId(value: string): boolean {
  return /^local-image:job_[A-Za-z0-9_-]+$/.test(value);
}

export function isLegacyQwenTaskId(value: string): boolean {
  return /^qwen-local:job_[A-Za-z0-9_-]+$/.test(value);
}

export function resolveLocalImageDimensions(
  model: LocalImageModelDefinition,
  size: unknown,
  aspectRatio: unknown,
): { width: number; height: number } {
  const selectedSize = size == null ? model.defaultSize : size;
  const longEdge = typeof selectedSize === 'string' ? model.sizes[selectedSize] : undefined;
  if (!Number.isInteger(longEdge) || !longEdge || longEdge < 32) {
    throw new Error(`本机模型仅支持 ${Object.keys(model.sizes).join('、')} 分辨率`);
  }
  const selectedRatio = aspectRatio == null || aspectRatio === 'auto' ? model.defaultAspectRatio : aspectRatio;
  if (typeof selectedRatio !== 'string' || !model.aspectRatios.includes(selectedRatio)) {
    throw new Error('本机模型不支持该画面比例');
  }
  const [horizontal, vertical] = selectedRatio.split(':').map(Number);
  const round = (value: number) => Math.max(model.dimensionMultiple, Math.round(value / model.dimensionMultiple) * model.dimensionMultiple);
  return horizontal >= vertical
    ? { width: longEdge, height: round(longEdge * vertical / horizontal) }
    : { width: round(longEdge * horizontal / vertical), height: longEdge };
}
