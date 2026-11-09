import { describe, expect, it } from 'vitest';
import {
  getLocalImageModel,
  isLegacyQwenTaskId,
  isLocalImageTaskId,
  LOCAL_IMAGE_MODELS,
  resolveLocalImageDimensions,
} from './local-image-models';

describe('local image model registry', () => {
  it('registers Qwen with its edit and size capabilities', () => {
    const model = getLocalImageModel('qwen-image-2.1-q4');
    expect(model).toMatchObject({ adapter: 'sd-cpp', maxReferenceImages: 1, maxGenerateCount: 1 });
    expect(LOCAL_IMAGE_MODELS.map((item) => item.id)).toEqual(['qwen-image-2.1-q4']);
    expect(resolveLocalImageDimensions(model!, '512', '16:9')).toEqual({ width: 512, height: 288 });
    expect(resolveLocalImageDimensions(model!, '2K', '9:16')).toEqual({ width: 1152, height: 2048 });
    expect(() => resolveLocalImageDimensions(model!, '4K', '1:1')).toThrow();
  });

  it('uses each registered model’s own dimensions and task namespace', () => {
    const secondModel = {
      ...LOCAL_IMAGE_MODELS[0],
      id: 'another-open-model',
      sizes: { small: 768 },
      aspectRatios: ['1:1'],
      dimensionMultiple: 64,
      maxReferenceImages: 0,
    };
    expect(resolveLocalImageDimensions(secondModel, 'small', '1:1')).toEqual({ width: 768, height: 768 });
    expect(() => resolveLocalImageDimensions(secondModel, '512', '1:1')).toThrow();
    expect(isLocalImageTaskId('local-image:job_abc_123')).toBe(true);
    expect(isLocalImageTaskId('local-image:../other')).toBe(false);
    expect(isLegacyQwenTaskId('qwen-local:job_old')).toBe(true);
  });
});
