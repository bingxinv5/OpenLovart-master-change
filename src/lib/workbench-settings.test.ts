import { describe, expect, it } from 'vitest';

import {
  DEFAULT_WORKBENCH_SETTINGS,
  getImageDefaultsForProvider,
  getVideoDefaultsForProvider,
  normalizeWorkbenchSettings,
  setImageDefaultsForProvider,
} from './workbench-settings';

describe('workbench-settings', () => {
  it.each(['gpt-image-2.5-sunburst', 'gpt-image-2.5-flare'] as const)(
    'preserves GeekNow %s and its selected dimensions after settings reload', (model) => {
      const initial = normalizeWorkbenchSettings({});
      const updated = setImageDefaultsForProvider(initial, 'magicapi', {
        model, imageSize: '2240x960', aspectRatio: '21:9', quality: 'high', generateCount: 2,
      });
      const reloaded = normalizeWorkbenchSettings(JSON.parse(JSON.stringify(updated)));
      expect(getImageDefaultsForProvider(reloaded, 'magicapi')).toEqual({
        model, imageSize: '2240x960', aspectRatio: '21:9', quality: 'high', generateCount: 2,
      });
      expect(getImageDefaultsForProvider(reloaded, 'bltcy')).toEqual(getImageDefaultsForProvider(initial, 'bltcy'));
    },
  );
  it('defaults the canvas theme to light', () => {
    const normalized = normalizeWorkbenchSettings({});

    expect(DEFAULT_WORKBENCH_SETTINGS.canvasTheme).toBe('light');
    expect(normalized.canvasTheme).toBe('light');
  });

  it('preserves supported canvas themes', () => {
    const normalized = normalizeWorkbenchSettings({
      canvasTheme: 'dark',
    });

    expect(normalized.canvasTheme).toBe('dark');
  });

  it('falls back to light for invalid canvas themes', () => {
    const normalized = normalizeWorkbenchSettings({
      canvasTheme: 'system',
    });

    expect(normalized.canvasTheme).toBe('light');
  });

  it('uses 2K as the default size for standard image models', () => {
    const normalized = normalizeWorkbenchSettings({
      imageDefaults: {
        ...DEFAULT_WORKBENCH_SETTINGS.imageDefaults,
        model: 'nano-banana-2',
        imageSize: '1915x821',
      },
    });

    expect(DEFAULT_WORKBENCH_SETTINGS.imageDefaults.model).toBe('gemini-3.1-flash-image-preview');
    expect(DEFAULT_WORKBENCH_SETTINGS.imageDefaults.imageSize).toBe('2K');
    expect(normalized.imageDefaults.model).toBe('nano-banana-2');
    expect(normalized.imageDefaults.imageSize).toBe('2K');
  });

  it('keeps image defaults isolated by provider', () => {
    const normalized = normalizeWorkbenchSettings({});

    expect(getImageDefaultsForProvider(normalized, 'bltcy')).toEqual({
      model: 'gemini-3.1-flash-image-preview',
      aspectRatio: '21:9',
      imageSize: '2K',
      quality: 'auto',
      generateCount: 1,
    });
    expect(getImageDefaultsForProvider(normalized, 'magicapi')).toEqual({
      model: 'gemini-3-pro-image-preview',
      aspectRatio: '21:9',
      imageSize: '2K',
      quality: 'auto',
      generateCount: 1,
    });
    expect(getImageDefaultsForProvider(normalized, 'jiekou')).toEqual({
      model: 'gemini-3-pro-image',
      aspectRatio: '1:1',
      imageSize: '1K',
      quality: 'auto',
      generateCount: 1,
    });
    expect(getImageDefaultsForProvider(normalized, 'vapi')).toEqual({
      model: 'gemini-3.1-flash-image-preview',
      aspectRatio: '1:1',
      imageSize: '1K',
      quality: 'auto',
      generateCount: 1,
    });
    expect(getImageDefaultsForProvider(normalized, 'mkeai')).toEqual({
      model: 'gemini-3.1-flash-image-preview',
      aspectRatio: '1:1',
      imageSize: '1K',
      quality: 'auto',
      generateCount: 1,
    });
    expect(getImageDefaultsForProvider(normalized, 'laomandi')).toEqual({
      model: 'gemini-3.1-flash-image-preview',
      aspectRatio: '1:1',
      imageSize: '1K',
      quality: 'auto',
      generateCount: 1,
    });
    expect(getVideoDefaultsForProvider(normalized, 'jiekou')).toEqual({
      model: 'jiekou-sora-2',
      aspectRatio: '16:9',
      duration: '8s',
      enhancePrompt: true,
    });
    expect(getVideoDefaultsForProvider(normalized, 'vapi')).toEqual({
      model: 'sora-2_1280x720',
      aspectRatio: '16:9',
      duration: '8s',
      enhancePrompt: false,
    });
    expect(getVideoDefaultsForProvider(normalized, 'mkeai')).toEqual({
      model: 'mkeai-sora-2',
      aspectRatio: '16:9',
      duration: '8s',
      enhancePrompt: false,
    });
    expect(getVideoDefaultsForProvider(normalized, 'laomandi')).toEqual({
      model: 'doubao-seedance-2-0-260128',
      aspectRatio: '16:9',
      duration: '5s',
      enhancePrompt: true,
    });
  });

  it('preserves persisted 4K defaults for GeekNow Gemini preview models', () => {
    const flashSettings = normalizeWorkbenchSettings({
      imageProviderDefaults: {
        magicapi: {
          ...DEFAULT_WORKBENCH_SETTINGS.imageProviderDefaults.magicapi,
          model: 'gemini-3.1-flash-image-preview',
          imageSize: '4K',
        },
      },
    });
    const proSettings = normalizeWorkbenchSettings({
      imageProviderDefaults: {
        magicapi: {
          ...DEFAULT_WORKBENCH_SETTINGS.imageProviderDefaults.magicapi,
          model: 'gemini-3-pro-image-preview',
          imageSize: '4K',
        },
      },
    });

    expect(getImageDefaultsForProvider(flashSettings, 'magicapi').imageSize).toBe('4K');
    expect(getImageDefaultsForProvider(proSettings, 'magicapi').imageSize).toBe('4K');
  });

  it('updates MagicAPI image defaults without changing the default provider defaults', () => {
    const updated = setImageDefaultsForProvider(normalizeWorkbenchSettings({}), 'magicapi', {
      model: 'gpt-image-2.5-flare',
      aspectRatio: '16:9',
      imageSize: '2048x1152',
      quality: 'high',
      generateCount: 2,
    });

    expect(updated.imageDefaults.model).toBe('gemini-3.1-flash-image-preview');
    expect(getImageDefaultsForProvider(updated, 'bltcy').model).toBe('gemini-3.1-flash-image-preview');
    expect(getImageDefaultsForProvider(updated, 'magicapi')).toEqual({
      model: 'gpt-image-2.5-flare',
      aspectRatio: '16:9',
      imageSize: '2048x1152',
      quality: 'high',
      generateCount: 2,
    });
  });

  it.each(['doubao-seedream-5-0-260128', 'grok-4-2-image', 'gpt-image-2', 'gpt-image-2-pro'] as const)(
    'migrates removed GeekNow model %s to a usable provider default', (model) => {
    const normalized = normalizeWorkbenchSettings({
      imageProviderDefaults: {
        magicapi: {
          ...DEFAULT_WORKBENCH_SETTINGS.imageProviderDefaults.magicapi,
          model,
          aspectRatio: '16:9',
          imageSize: '3840x2160',
          quality: 'high',
        },
      },
    });

    const magicDefaults = getImageDefaultsForProvider(normalized, 'magicapi');
    expect(normalized.imageDefaults.model).toBe('gemini-3.1-flash-image-preview');
    expect(magicDefaults.model).toBe('gemini-3-pro-image-preview');
    expect(magicDefaults.imageSize).toBe('2K');
    expect(magicDefaults.quality).toBe('auto');
    expect(magicDefaults.aspectRatio).toBe('16:9');
  });

  it('preserves MagicAPI GPT portrait widescreen defaults for provider-specific settings', () => {
    const normalized = normalizeWorkbenchSettings({
      imageProviderDefaults: {
        magicapi: {
          ...DEFAULT_WORKBENCH_SETTINGS.imageProviderDefaults.magicapi,
          model: 'gpt-image-2.5-flare',
          aspectRatio: '9:21',
          imageSize: '960x2240',
          quality: 'high',
        },
      },
    });

    const magicDefaults = getImageDefaultsForProvider(normalized, 'magicapi');
    expect(magicDefaults.model).toBe('gpt-image-2.5-flare');
    expect(magicDefaults.aspectRatio).toBe('9:21');
    expect(magicDefaults.imageSize).toBe('960x2240');
  });

  it('remaps removed MagicAPI GPT sizes to the remaining size for the same aspect ratio', () => {
    const normalized = normalizeWorkbenchSettings({
      imageProviderDefaults: {
        magicapi: {
          ...DEFAULT_WORKBENCH_SETTINGS.imageProviderDefaults.magicapi,
          model: 'gpt-image-2.5-flare',
          aspectRatio: '9:21',
          imageSize: '1440x3360',
          quality: 'high',
        },
      },
    });

    const magicDefaults = getImageDefaultsForProvider(normalized, 'magicapi');
    expect(magicDefaults.model).toBe('gpt-image-2.5-flare');
    expect(magicDefaults.aspectRatio).toBe('9:21');
    expect(magicDefaults.imageSize).toBe('960x2240');
  });

  it('remaps removed MagicAPI GPT 2.5 sizes to the remaining size for the same aspect ratio', () => {
    const normalized = normalizeWorkbenchSettings({
      imageProviderDefaults: {
        magicapi: {
          ...DEFAULT_WORKBENCH_SETTINGS.imageProviderDefaults.magicapi,
          model: 'gpt-image-2.5-sunburst',
          aspectRatio: '21:9',
          imageSize: '1344x576',
          quality: 'high',
        },
      },
    });

    const magicDefaults = getImageDefaultsForProvider(normalized, 'magicapi');
    expect(magicDefaults.model).toBe('gpt-image-2.5-sunburst');
    expect(magicDefaults.aspectRatio).toBe('21:9');
    expect(magicDefaults.imageSize).toBe('2240x960');
  });

  it('migrates legacy gpt-image-2 defaults to explicit pixel sizes', () => {
    const normalized = normalizeWorkbenchSettings({
      imageDefaults: {
        ...DEFAULT_WORKBENCH_SETTINGS.imageDefaults,
        model: 'gpt-image-2',
        aspectRatio: '16:9',
        imageSize: '4K',
      },
    });

    expect(normalized.imageDefaults.model).toBe('gpt-image-2');
    expect(normalized.imageDefaults.aspectRatio).toBe('16:9');
    expect(normalized.imageDefaults.imageSize).toBe('2048x1152');
  });

  it('preserves explicit gpt-image-2 pixel defaults', () => {
    const normalized = normalizeWorkbenchSettings({
      imageDefaults: {
        ...DEFAULT_WORKBENCH_SETTINGS.imageDefaults,
        model: 'gpt-image-2',
        aspectRatio: '21:9',
        imageSize: '1344x576',
      },
    });

    expect(normalized.imageDefaults.aspectRatio).toBe('21:9');
    expect(normalized.imageDefaults.imageSize).toBe('1344x576');
  });

  it('replaces invalid legacy gpt-image-2 pixel defaults with a legal preset', () => {
    const normalized = normalizeWorkbenchSettings({
      imageDefaults: {
        ...DEFAULT_WORKBENCH_SETTINGS.imageDefaults,
        model: 'gpt-image-2',
        aspectRatio: '21:9',
        imageSize: '1915x821',
      },
    });

    expect(normalized.imageDefaults.aspectRatio).toBe('21:9');
    expect(normalized.imageDefaults.imageSize).toBe('2240x960');
  });

  it('maps legacy gpt-image-2 21:9 defaults to the remaining stable size', () => {
    const normalized = normalizeWorkbenchSettings({
      imageDefaults: {
        ...DEFAULT_WORKBENCH_SETTINGS.imageDefaults,
        model: 'gpt-image-2',
        aspectRatio: '21:9',
        imageSize: '4K',
      },
    });

    expect(normalized.imageDefaults.aspectRatio).toBe('21:9');
    expect(normalized.imageDefaults.imageSize).toBe('2240x960');
  });

  it('normalizes invalid gpt-image-2 quality defaults back to auto', () => {
    const normalized = normalizeWorkbenchSettings({
      imageDefaults: {
        ...DEFAULT_WORKBENCH_SETTINGS.imageDefaults,
        model: 'gpt-image-2',
        quality: 'ultra',
      },
    });

    expect(normalized.imageDefaults.model).toBe('gpt-image-2');
    expect(normalized.imageDefaults.quality).toBe('auto');
  });

  it('preserves documented gpt-image-2 auto size defaults', () => {
    const normalized = normalizeWorkbenchSettings({
      imageDefaults: {
        ...DEFAULT_WORKBENCH_SETTINGS.imageDefaults,
        model: 'gpt-image-2',
        aspectRatio: '16:9',
        imageSize: 'auto',
        quality: 'high',
      },
    });

    expect(normalized.imageDefaults.model).toBe('gpt-image-2');
    expect(normalized.imageDefaults.imageSize).toBe('auto');
    expect(normalized.imageDefaults.aspectRatio).toBe('auto');
    expect(normalized.imageDefaults.quality).toBe('high');
  });

  it('preserves JieKou GPT image defaults with documented size and quality options', () => {
    const normalized = normalizeWorkbenchSettings({
      imageProviderDefaults: {
        jiekou: {
          model: 'gpt-image-2',
          aspectRatio: '9:16',
          imageSize: '2160x3840',
          quality: 'high',
          generateCount: 2,
        },
      },
    });

    expect(getImageDefaultsForProvider(normalized, 'jiekou')).toEqual({
      model: 'gpt-image-2',
      aspectRatio: '9:16',
      imageSize: '2160x3840',
      quality: 'high',
      generateCount: 2,
    });
  });
});
