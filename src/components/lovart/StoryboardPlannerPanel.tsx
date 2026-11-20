"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Camera, ChevronDown, Clapperboard, Film, Loader2, PanelRightClose, PanelRightOpen, RotateCcw, X } from 'lucide-react';
import {
  requestStoryboardPlan,
  type StoryboardPlanMode,
  type StoryboardPlanResponse,
  type StoryboardPlanShot,
} from '@/lib/ai-client';
import { isDataUrl } from '@/lib/data-url';
import { isImageRef, getImageDataUrl } from '@/lib/editor-kernel';
import { useImageGenerationDefaults, type ImageGenerationDefaults } from '@/lib/generation-defaults';
import { getApiSettings, subscribeApiSettingsChange } from '@/lib/api-settings';
import {
  describeOpenAiGptImageAspectRatio,
  getOpenAiGptImagePixelSizeValidationError,
  isGrokImageModel as isKnownGrokImageModel,
  isOpenAiGptImageModel as isKnownOpenAiGptImageModel,
  isOpenAiGptImagePixelSize,
  isStandardImageSize,
  normalizeOpenAiGptImagePixelSize,
  resolveOpenAiGptImageAspectRatio,
  resolveOpenAiGptImageQuality,
  resolveOpenAiGptImageSize,
} from '@/lib/image-generation-models';
import {
  createGenerationIdlePatch,
  createGenerationTaskPatch,
} from '@/lib/generation-task-state';
import type { ProjectReferenceImageItem } from '@/lib/project-reference-library';
import { compressReferenceImageDataUrl } from '@/lib/reference-image-processing';
import type { CanvasElement } from './canvas-types';
import {
  buildFloatingPanelPositionClassName,
  buildFloatingPanelPositionCss,
  resolveFloatingPanelScale,
  type CanvasVisualViewport,
  type FloatingPanelScreenPosition,
} from './floating-panel-position';
import { useCanvasFloatingPanelFollower } from './use-canvas-floating-panel-follower';
import {
  STORYBOARD_PLANNER_SAVE_DEBOUNCE_MS,
  getStoryboardPlannerStorageKey,
  loadStoryboardPlannerState,
  loadStoryboardPlannerStateWithLegacyMigration,
  patchStoryboardPlannerState,
  removeStoryboardPlannerState,
  type PersistedStoryboardPlannerState,
  type StoryboardPlannerSourceImage as SourceImage,
} from './storyboard-planner-storage';
import { runImageGenerationFlow, waitForImageGenerationResult } from './image-generation-flow';
import { useCanvasImageSelectionEvent } from './generator-panel-shared';
import { StoryboardPlannerFooter, StoryboardPlannerOutputOptions } from './StoryboardPlannerFooter';
import { StoryboardPlannerSourcePicker } from './StoryboardPlannerSourcePicker';
import { StoryboardPlannerResultPanel } from './StoryboardPlannerResultPanel';
import {
  getImageModelOptionsForProvider,
  resolveImageGeneratorModelOptions,
  type ImageModel,
} from './generator-model-options';

type PlannerCanvasImage = {
  id: string;
  content: string;
  displayName?: string;
};

type FinalGenerationState = {
  status: 'idle' | 'rendering' | 'done' | 'error';
  progress: number;
  imageUrl: string | null;
  error: string | null;
};

type PlannerLiveGenerationParams = {
  prompt?: string;
  model?: string;
  aspectRatio?: string;
  imageSize?: string;
  quality?: string;
};

type AspectRatioOption = 'auto' | ImageGenerationDefaults['aspectRatio'];

interface StoryboardPlannerPanelProps {
  elementId: string;
  anchorElement?: Pick<CanvasElement, 'type' | 'x' | 'y' | 'width' | 'height'>;
  visualViewportRef?: React.RefObject<CanvasVisualViewport>;
  style?: CSSProperties;
  dock?: {
    collapsed: boolean;
    isPickingReference: boolean;
    anchorToImage: boolean;
    onPlacementChange: (placement: FloatingPanelScreenPosition['placement']) => void;
    onToggleCollapsed: () => void;
  };
  selectedModel: string;
  canvasImages: PlannerCanvasImage[];
  selectedCanvasImageIds?: string[];
  projectReferenceImages?: ProjectReferenceImageItem[];
  onUseProjectReferenceImage?: (id: string) => void;
  onRequestCanvasSelect?: () => void;
  onClose: () => void;
  onCreateDraft: (plan: StoryboardPlanResponse, referenceImages: string[], generatedStoryboardImage?: string | null, combinedPrompt?: string) => void;
  onElementChange?: (id: string, newAttrs: Partial<CanvasElement>) => void;
  onSubmittingChange?: (elementId: string, submitting: boolean, liveParams?: PlannerLiveGenerationParams) => void;
}

const SHOT_COUNT_OPTIONS = [4, 6, 9, 12, 16] as const;

const MAX_SOURCE_IMAGES = 5;

function getChineseCombinedPrompt(state: Partial<PersistedStoryboardPlannerState>) {
  const zhPrompt = state.bilingualPrompt?.zh?.trim();
  if (zhPrompt) {
    return state.bilingualPrompt?.zh || '';
  }

  if (state.promptLang !== 'en' && state.combinedPrompt?.trim()) {
    return state.combinedPrompt;
  }

  if (state.result) {
    return buildCombinedStoryboardPrompt(state.result);
  }

  return state.combinedPrompt || '';
}

function getStoryboardGridColumns(shotCount: number) {
  if (shotCount === 4) return 2;
  if (shotCount === 6) return 3;
  if (shotCount === 9) return 3;
  if (shotCount === 12) return 4;
  if (shotCount === 16) return 4;
  return shotCount <= 8 ? 3 : 4;
}

function getStoryboardCollageAspectRatio(shotCount: number): ImageGenerationDefaults['aspectRatio'] {
  const columns = getStoryboardGridColumns(shotCount);
  const rows = Math.ceil(shotCount / columns);

  if (columns === rows) return '1:1';
  if (columns === 3 && rows === 2) return '3:2';
  if (columns === 2 && rows === 3) return '2:3';
  if (columns === 4 && rows === 3) return '4:3';
  if (columns === 3 && rows === 4) return '3:4';
  return columns > rows ? '4:3' : '3:4';
}

/**
 * 提取各镜头间的共同风格/描述词，避免在每个镜头行中重复。
 * 例如所有镜头都含 "复古漫画风格"，则将其提取为统一风格行。
 */
function deduplicateShotPrompts(
  shots: StoryboardPlanShot[],
): { commonStyle: string; perShotPrompts: string[] } {
  const separator = '，';
  const splitRe = /[，,、]/;

  const prompts = shots.map((shot) => shot.promptZh?.trim() || shot.note.trim());

  if (shots.length < 2) return { commonStyle: '', perShotPrompts: prompts };

  const allSegments = prompts.map((p) =>
    p.split(splitRe).map((s: string) => s.trim()).filter(Boolean),
  );

  // 找出每个镜头都包含的片段
  const commonSegments = allSegments[0].filter((seg: string) =>
    allSegments.every((segs: string[]) => segs.includes(seg)),
  );

  if (commonSegments.length === 0) return { commonStyle: '', perShotPrompts: prompts };

  const perShotPrompts = allSegments.map((segs: string[]) =>
    segs.filter((s: string) => !commonSegments.includes(s)).join(separator),
  );

  return { commonStyle: commonSegments.join(separator), perShotPrompts };
}

function buildCombinedStoryboardPrompt(plan: StoryboardPlanResponse): string {
  const columns = getStoryboardGridColumns(plan.shotCount || plan.shots.length || 1);
  const rows = Math.ceil((plan.shotCount || plan.shots.length || 1) / columns);
  const total = plan.shots.length;

  // ── 提取各镜头间的共同风格，避免重复描述 ──
  const zhDedup = deduplicateShotPrompts(plan.shots);

  // ── 中文 ──
  const zhPanelLines = plan.shots.map((shot, index) => {
    const prompt = zhDedup.perShotPrompts[index];
    return `${shot.shotCode}：${prompt}`;
  });
  const zh = plan.mode === 'story'
    ? [
        `根据参考图，生成一张具有凝聚力的 [${rows}x${columns}] 网格图像，展示一个完整故事的[${total}]个连续关键画面，画面避免出现任何文字和台词，严格保持角色外观、服装和画风的一致性。`,
        plan.summary ? `故事概要：${plan.summary}` : '',
        zhDedup.commonStyle ? `统一风格：${zhDedup.commonStyle}` : '',
        '【故事画面】',
        ...zhPanelLines,
      ].filter(Boolean).join('\n')
    : [
        `根据参考图，生成一张具有凝聚力的 [${rows}x${columns}] 网格图像，包含在同一环境中的[${total}]个不同摄像机镜头，镜头画面避免出现任何文字和台词，严格保持人物/物体、服装和光线的一致性。`,
        plan.summary ? `分镜概要：${plan.summary}` : '',
        zhDedup.commonStyle ? `统一风格：${zhDedup.commonStyle}` : '',
        '',
        ...zhPanelLines,
      ].filter(Boolean).join('\n');

  return zh;
}

async function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function compressStoryboardReferenceDataUrl(dataUrl: string): Promise<string> {
  return await compressReferenceImageDataUrl(dataUrl);
}

/** Grid layout description for each shot count option */
const SHOT_COUNT_GRID_LABELS: Record<number, string> = {
  4: '2×2',
  6: '3×2',
  9: '3×3',
  12: '4×3',
  16: '4×4',
};

function SectionLabel({ children, step }: { children: React.ReactNode; step?: number }) {
  return (
    <div className="mb-1.5 flex items-center gap-1.5">
      {step != null && (
        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-800 text-[9px] font-bold leading-none text-white">
          {step}
        </span>
      )}
      <span className="text-[11px] font-semibold text-slate-600">{children}</span>
    </div>
  );
}



export function StoryboardPlannerPanel({
  elementId,
  anchorElement,
  visualViewportRef,
  style,
  dock,
  selectedModel,
  canvasImages,
  selectedCanvasImageIds = [],
  onRequestCanvasSelect,
  onClose,
  onCreateDraft,
  onElementChange,
  onSubmittingChange,
}: StoryboardPlannerPanelProps) {
  const isDocked = !!dock;
  const selectedCanvasImage = useMemo(
    () => canvasImages.find((image) => selectedCanvasImageIds.includes(image.id)) ?? null,
    [canvasImages, selectedCanvasImageIds],
  );

  // ── 按元素隔离的持久化 key ──
  const storageKey = useMemo(() => getStoryboardPlannerStorageKey(elementId), [elementId]);

  // ── 从 localStorage 恢复持久化状态（含旧全局 key 一次性迁移） ──
  const persisted = useMemo(() => loadStoryboardPlannerStateWithLegacyMigration(storageKey), [storageKey]);

  const [mode, setMode] = useState<StoryboardPlanMode>(persisted.mode || 'shot');
  const [shotCount, setShotCount] = useState<number>(persisted.shotCount || 9);
  const [sceneDescription, setSceneDescription] = useState(persisted.sceneDescription || '');
  const [storyContext, setStoryContext] = useState(persisted.storyContext || '');

  // 优先使用持久化的图片（如果画布中还存在），再 fallback 到当前选中
  const initialSources = useMemo((): SourceImage[] => {
    const out: SourceImage[] = [];
    if (persisted.sourceImages?.length) {
      for (const img of persisted.sourceImages) {
        const inCanvas = canvasImages.find((c) => c.content === img.content);
        if (inCanvas) out.push({ content: img.content, label: img.label || inCanvas.displayName || '恢复的图片' });
        else if (isImageRef(img.content) || isDataUrl(img.content)) out.push(img);
      }
    }
    // 兼容旧版单图持久化字段
    if (out.length === 0) {
      const legacy = persisted as Record<string, unknown>;
      if (typeof legacy.sourceImageContent === 'string') {
        const c = legacy.sourceImageContent;
        const l = (typeof legacy.sourceLabel === 'string' ? legacy.sourceLabel : '') || '恢复的图片';
        if (canvasImages.find((img) => img.content === c) || isImageRef(c)) out.push({ content: c, label: l });
      }
    }
    if (out.length === 0 && selectedCanvasImage?.content) {
      out.push({ content: selectedCanvasImage.content, label: selectedCanvasImage.displayName || '当前图片' });
    }
    return out;
  }, [persisted, canvasImages, selectedCanvasImage]);

  const [sourceImages, setSourceImages] = useState<SourceImage[]>(initialSources);
  const [result, setResult] = useState<StoryboardPlanResponse | null>(persisted.result || null);
  const [generationState, setGenerationState] = useState<FinalGenerationState>(() => {
    if (persisted.generationImageUrl) return { status: 'done', progress: 100, imageUrl: persisted.generationImageUrl, error: null };
    return { status: 'idle', progress: 0, imageUrl: null, error: null };
  });
  const [combinedPrompt, setCombinedPrompt] = useState(() => getChineseCombinedPrompt(persisted));
  const imageDefaults = useImageGenerationDefaults();
  const [apiProviderId, setApiProviderId] = useState(() => getApiSettings().featureProviders.image);

  // ── 用户可选的生成参数（对齐图片生成器） ──
  const hasPersistedAspectRatioOverride = persisted.userAspectRatioOverride === true
    || (typeof persisted.userAspectRatio === 'string' && persisted.userAspectRatio !== 'auto');

  const [userModelOverride, setUserModelOverride] = useState(persisted.userModelOverride === true);
  const [userModel, setUserModel] = useState<ImageGenerationDefaults['model']>(
    persisted.userModelOverride === true && persisted.userModel ? persisted.userModel : imageDefaults.model,
  );
  const [userAspectRatioOverride, setUserAspectRatioOverride] = useState(hasPersistedAspectRatioOverride);
  const [userAspectRatio, setUserAspectRatio] = useState<AspectRatioOption>(
    hasPersistedAspectRatioOverride && persisted.userAspectRatio ? persisted.userAspectRatio : imageDefaults.aspectRatio,
  );
  const [userImageSizeOverride, setUserImageSizeOverride] = useState(persisted.userImageSizeOverride === true);
  const [userImageSize, setUserImageSize] = useState<string>(
    persisted.userImageSizeOverride === true && persisted.userImageSize ? persisted.userImageSize : imageDefaults.imageSize,
  );
  const [userQualityOverride, setUserQualityOverride] = useState(persisted.userQualityOverride === true);
  const [userQuality, setUserQuality] = useState<ImageGenerationDefaults['quality']>(
    persisted.userQualityOverride === true && persisted.userQuality ? resolveOpenAiGptImageQuality(persisted.userQuality) : resolveOpenAiGptImageQuality(imageDefaults.quality),
  );
  const [experimentalUserImageSizeInput, setExperimentalUserImageSizeInput] = useState('');
  const [experimentalUserImageSizeError, setExperimentalUserImageSizeError] = useState<string | null>(null);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [showAspectRatioMenu, setShowAspectRatioMenu] = useState(false);
  const [showSizeMenu, setShowSizeMenu] = useState(false);
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const modelOptions = useMemo(() => getImageModelOptionsForProvider(apiProviderId), [apiProviderId]);
  const resolvedGenerationOptions = resolveImageGeneratorModelOptions({
    providerId: apiProviderId,
    model: userModel as ImageModel,
    imageSize: userImageSize,
    aspectRatio: userAspectRatio === 'auto' ? imageDefaults.aspectRatio : userAspectRatio,
    quality: userQuality,
    generateCount: imageDefaults.generateCount,
    referenceImageCount: sourceImages.length,
  });
  const isGrokImageModel = isKnownGrokImageModel(userModel);
  const isOpenAiGptImageModel = isKnownOpenAiGptImageModel(userModel);
  const usesMagicApiProvider = apiProviderId === 'magicapi';
  const supportsOpenAiGptExperimentalSize = isOpenAiGptImageModel && !usesMagicApiProvider;
  const availableAspectRatioOptions = resolvedGenerationOptions.availableAspectRatios as AspectRatioOption[];
  const availableImageSizeOptions = resolvedGenerationOptions.availableImageSizes;
  const availableImageQualityOptions = resolvedGenerationOptions.availableImageQualities;
  const derivedOpenAiGptAspectRatio = describeOpenAiGptImageAspectRatio(userImageSize, userAspectRatio);
  const isOpenAiGptImageExperimentalSize = supportsOpenAiGptExperimentalSize && !!normalizeOpenAiGptImagePixelSize(userImageSize) && !isOpenAiGptImagePixelSize(userImageSize);
  const fallbackImageSize = availableImageSizeOptions.includes(imageDefaults.imageSize)
    ? imageDefaults.imageSize
    : availableImageSizeOptions[0] || imageDefaults.imageSize;

  useEffect(() => {
    return subscribeApiSettingsChange(() => {
      setApiProviderId(getApiSettings().featureProviders.image);
    });
  }, []);

  const [isPlanning, setIsPlanning] = useState(false);
  const [isGeneratingBoard, setIsGeneratingBoard] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showCanvasPicker, setShowCanvasPicker] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const resultSectionRef = useRef<HTMLElement>(null);
  const lastPresentedOutput = useRef({ result, imageUrl: generationState.imageUrl });
  const activeRunRef = useRef(0);
  const pendingDraftSaveRef = useRef<(() => void) | null>(null);
  const storyboardAspectRatio = useMemo(() => getStoryboardCollageAspectRatio(shotCount), [shotCount]);
  const defaultAspectRatioSeed = imageDefaults.aspectRatio === 'auto' ? storyboardAspectRatio : imageDefaults.aspectRatio;
  const effectiveDefaultAspectRatio: AspectRatioOption = isOpenAiGptImageModel && !usesMagicApiProvider
    ? resolveOpenAiGptImageAspectRatio(
      resolveOpenAiGptImageSize(imageDefaults.imageSize, defaultAspectRatioSeed),
      defaultAspectRatioSeed,
    )
    : isGrokImageModel && !availableAspectRatioOptions.includes(imageDefaults.aspectRatio as AspectRatioOption)
      ? '1:1'
      : imageDefaults.aspectRatio === '9:21'
        ? '9:16'
        : imageDefaults.aspectRatio;
  const effectiveDefaultImageSize = isOpenAiGptImageModel && !usesMagicApiProvider
    ? resolveOpenAiGptImageSize(
      imageDefaults.imageSize,
      effectiveDefaultAspectRatio === 'auto' ? storyboardAspectRatio : effectiveDefaultAspectRatio,
    )
    : fallbackImageSize;
  const effectiveDefaultQuality: ImageGenerationDefaults['quality'] = isOpenAiGptImageModel
    ? availableImageQualityOptions.includes(imageDefaults.quality)
      ? imageDefaults.quality
      : availableImageQualityOptions[0] || 'high'
    : 'auto';

  useEffect(() => {
    if (availableAspectRatioOptions.includes(userAspectRatio)) {
      return;
    }

    setUserAspectRatio(effectiveDefaultAspectRatio);
    setUserAspectRatioOverride(false);
  }, [availableAspectRatioOptions, effectiveDefaultAspectRatio, userAspectRatio]);

  useEffect(() => {
    if (availableImageSizeOptions.includes(userImageSize)) {
      return;
    }

    setUserImageSize(effectiveDefaultImageSize);
    setUserImageSizeOverride(false);
  }, [availableImageSizeOptions, effectiveDefaultImageSize, userImageSize]);

  useEffect(() => {
    if (availableImageQualityOptions.includes(userQuality)) {
      return;
    }

    setUserQuality(effectiveDefaultQuality);
    setUserQualityOverride(false);
  }, [availableImageQualityOptions, effectiveDefaultQuality, userQuality]);

  useEffect(() => {
    if (!userModelOverride && userModel !== imageDefaults.model) {
      setUserModel(imageDefaults.model);
    }
  }, [imageDefaults.model, userModel, userModelOverride]);

  useEffect(() => {
    if (modelOptions.includes(userModel as ImageModel)) {
      return;
    }

    setUserModel(imageDefaults.model);
    setUserModelOverride(false);
  }, [imageDefaults.model, modelOptions, userModel]);

  useEffect(() => {
    if (!userImageSizeOverride && userImageSize !== effectiveDefaultImageSize) {
      setUserImageSize(effectiveDefaultImageSize);
    }
  }, [effectiveDefaultImageSize, userImageSize, userImageSizeOverride]);

  useEffect(() => {
    if (!userAspectRatioOverride && userAspectRatio !== effectiveDefaultAspectRatio) {
      setUserAspectRatio(effectiveDefaultAspectRatio);
    }
  }, [effectiveDefaultAspectRatio, userAspectRatio, userAspectRatioOverride]);

  useEffect(() => {
    if (!userQualityOverride && userQuality !== effectiveDefaultQuality) {
      setUserQuality(effectiveDefaultQuality);
    }
  }, [effectiveDefaultQuality, userQuality, userQualityOverride]);

  useEffect(() => {
    if (usesMagicApiProvider) {
      return;
    }

    if (isGrokImageModel && !availableAspectRatioOptions.includes(userAspectRatio)) {
      setUserAspectRatio('1:1');
      return;
    }

    if (isOpenAiGptImageModel) {
      const aspectRatioSeed = userAspectRatio === 'auto' ? storyboardAspectRatio : userAspectRatio;
      const nextImageSize = resolveOpenAiGptImageSize(userImageSize, aspectRatioSeed);
      if (userImageSize !== nextImageSize) {
        setUserImageSize(nextImageSize);
        return;
      }

      const nextAspectRatio = resolveOpenAiGptImageAspectRatio(nextImageSize, aspectRatioSeed);
      if (userAspectRatio !== nextAspectRatio) {
        setUserAspectRatio(nextAspectRatio);
      }
      return;
    }

    if (userAspectRatio === '9:21') {
      setUserAspectRatio('9:16');
    }
  }, [availableAspectRatioOptions, isGrokImageModel, isOpenAiGptImageModel, storyboardAspectRatio, userAspectRatio, userImageSize, usesMagicApiProvider]);

  useEffect(() => {
    if (usesMagicApiProvider) {
      return;
    }

    if (!isOpenAiGptImageModel && !isStandardImageSize(userImageSize)) {
      setUserImageSize(fallbackImageSize);
    }
  }, [fallbackImageSize, isOpenAiGptImageModel, userImageSize, usesMagicApiProvider]);

  useEffect(() => {
    if (!supportsOpenAiGptExperimentalSize) {
      return;
    }

    const normalizedImageSize = normalizeOpenAiGptImagePixelSize(userImageSize);
    if (normalizedImageSize && !isOpenAiGptImagePixelSize(normalizedImageSize) && normalizedImageSize !== experimentalUserImageSizeInput) {
      setExperimentalUserImageSizeInput(normalizedImageSize);
      setExperimentalUserImageSizeError(null);
    }
  }, [experimentalUserImageSizeInput, supportsOpenAiGptExperimentalSize, userImageSize]);

  const handleApplyExperimentalUserImageSize = useCallback(() => {
    const validationError = getOpenAiGptImagePixelSizeValidationError(experimentalUserImageSizeInput);
    if (validationError) {
      setExperimentalUserImageSizeError(validationError);
      return;
    }

    const normalizedImageSize = normalizeOpenAiGptImagePixelSize(experimentalUserImageSizeInput);
    if (!normalizedImageSize) {
      setExperimentalUserImageSizeError('请输入合法像素尺寸，例如 2048x1152');
      return;
    }

    setUserImageSize(normalizedImageSize);
    setUserImageSizeOverride(true);
    setUserAspectRatio(resolveOpenAiGptImageAspectRatio(normalizedImageSize, userAspectRatio));
    setUserAspectRatioOverride(false);
    setExperimentalUserImageSizeInput(normalizedImageSize);
    setExperimentalUserImageSizeError(null);
    setShowSizeMenu(false);
  }, [experimentalUserImageSizeInput, userAspectRatio]);

  useEffect(() => {
    if (usesMagicApiProvider) {
      return;
    }

    if (isGrokImageModel && userImageSize === '4K') {
      setUserImageSize('2K');
    }
  }, [isGrokImageModel, userImageSize, usesMagicApiProvider]);

  const syncPlannerElement = useCallback((newAttrs: Partial<CanvasElement>) => {
    onElementChange?.(elementId, newAttrs);
  }, [elementId, onElementChange]);

  const clearPlannerGenerationState = useCallback((generatingError?: string) => {
    onSubmittingChange?.(elementId, false);
    syncPlannerElement(createGenerationIdlePatch({ progress: 0, error: generatingError }));
  }, [elementId, onSubmittingChange, syncPlannerElement]);

  const resumePendingBoardTask = useCallback((taskId: string, runId: number) => {
    onSubmittingChange?.(elementId, false);
    syncPlannerElement(createGenerationTaskPatch(taskId, 'image', 8));
    setIsGeneratingBoard(true);
    setGenerationState({ status: 'rendering', progress: 8, imageUrl: null, error: null });

    void waitForImageGenerationResult(taskId, {
      missingResultMessage: '宫格图片未返回可用结果',
      onProgress: (progress) => {
        syncPlannerElement({ generatingProgress: Math.max(progress || 0, 8) });
        if (activeRunRef.current !== runId) return;
        setGenerationState((current) => ({
          ...current,
          status: 'rendering',
          progress: Math.max(current.progress, progress || 0),
        }));
      },
    }).then((resultUrl) => {
      patchStoryboardPlannerState(storageKey, { generationImageUrl: resultUrl, pendingTaskId: null });
      clearPlannerGenerationState();
      if (activeRunRef.current !== runId) return;
      setGenerationState({ status: 'done', progress: 100, imageUrl: resultUrl, error: null });
    }).catch((error: unknown) => {
      patchStoryboardPlannerState(storageKey, { pendingTaskId: null });
      const message = error instanceof Error ? error.message : '宫格图片恢复失败';
      clearPlannerGenerationState(message);
      if (activeRunRef.current !== runId) return;
      setGenerationState({ status: 'error', progress: 0, imageUrl: null, error: message });
    }).finally(() => {
      if (activeRunRef.current === runId) setIsGeneratingBoard(false);
    });
  }, [clearPlannerGenerationState, elementId, onSubmittingChange, storageKey, syncPlannerElement]);

  // 实际传给 API 的比例：auto 时按镜头数自动计算，否则用用户选择
  const effectiveAspectRatio = useMemo(
    () => isOpenAiGptImageModel
      ? resolveOpenAiGptImageAspectRatio(userImageSize, userAspectRatio === 'auto' ? storyboardAspectRatio : userAspectRatio)
      : userAspectRatio === 'auto'
        ? storyboardAspectRatio
        : userAspectRatio,
    [isOpenAiGptImageModel, storyboardAspectRatio, userAspectRatio, userImageSize],
  );

  const saveDraft = useCallback(() => {
    patchStoryboardPlannerState(storageKey, {
      mode,
      shotCount,
      sceneDescription,
      storyContext,
      sourceImages,
      ...(isPlanning ? {} : { combinedPrompt, result }),
      ...(generationState.status === 'rendering' ? {} : { generationImageUrl: generationState.imageUrl }),
      userModel,
      userModelOverride,
      userAspectRatio,
      userAspectRatioOverride,
      userImageSize,
      userImageSizeOverride,
      userQuality,
      userQualityOverride,
    });
  }, [mode, shotCount, sceneDescription, storyContext, sourceImages, combinedPrompt, result, isPlanning, generationState.imageUrl, generationState.status, storageKey, userModel, userModelOverride, userAspectRatio, userAspectRatioOverride, userImageSize, userImageSizeOverride, userQuality, userQualityOverride]);

  useEffect(() => {
    pendingDraftSaveRef.current = saveDraft;
    const timer = setTimeout(() => {
      pendingDraftSaveRef.current = null;
      saveDraft();
    }, STORYBOARD_PLANNER_SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [saveDraft]);

  useEffect(() => () => {
    activeRunRef.current += 1;
    pendingDraftSaveRef.current?.();
    pendingDraftSaveRef.current = null;
  }, []);

  // ── 挂载时恢复未完成的「生成提示词」任务 ──
  useEffect(() => {
    if (!persisted.isPlanningPending) return;
    // 后台闭包可能仍在运行，轮询 localStorage 等待其完成
    setIsPlanning(true);
    const interval = setInterval(() => {
      const current = loadStoryboardPlannerState(storageKey);
      if (!current.isPlanningPending) {
        clearInterval(interval);
        clearTimeout(timeout);
        if (current.result) {
          setResult(current.result);
          setCombinedPrompt(getChineseCombinedPrompt(current));
        }
        setIsPlanning(false);
      }
    }, 500);
    // 30 秒超时保护
    const timeout = setTimeout(() => {
      clearInterval(interval);
      patchStoryboardPlannerState(storageKey, { isPlanningPending: false });
      setIsPlanning(false);
      setErrorMsg('提示词生成超时，请重新生成。');
    }, 30_000);
    return () => { clearInterval(interval); clearTimeout(timeout); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── 挂载时恢复未完成的「生成宫格图」任务 ──
  useEffect(() => {
    // 已有 taskId 的情况由下方 pendingTaskId 逻辑处理
    if (!persisted.isGeneratingBoardPending || persisted.pendingTaskId) return;
    if (persisted.generationImageUrl) {
      patchStoryboardPlannerState(storageKey, { isGeneratingBoardPending: false });
      clearPlannerGenerationState();
      return;
    }
    onSubmittingChange?.(elementId, true, {
      prompt: combinedPrompt.trim(),
      model: userModel,
      aspectRatio: effectiveAspectRatio,
      imageSize: userImageSize,
      quality: userQuality,
    });
    syncPlannerElement(createGenerationIdlePatch({ progress: 5 }));
    setIsGeneratingBoard(true);
    setGenerationState({ status: 'rendering', progress: 5, imageUrl: null, error: null });
    const interval = setInterval(() => {
      const current = loadStoryboardPlannerState(storageKey);
      if (!current.isGeneratingBoardPending) {
        clearInterval(interval);
        clearTimeout(timeout);
        if (current.generationImageUrl) {
          setGenerationState({ status: 'done', progress: 100, imageUrl: current.generationImageUrl, error: null });
        } else {
          setGenerationState({ status: 'idle', progress: 0, imageUrl: null, error: null });
        }
        setIsGeneratingBoard(false);
        return;
      }
      // 如果后台已获取到 taskId，转交给 pendingTaskId 恢复逻辑
      if (current.pendingTaskId) {
        clearInterval(interval);
        clearTimeout(timeout);
        // 触发重新挂载 pendingTaskId 恢复（通过手动启动轮询）
        patchStoryboardPlannerState(storageKey, { isGeneratingBoardPending: false });
        const runId = activeRunRef.current + 1;
        activeRunRef.current = runId;
        resumePendingBoardTask(current.pendingTaskId, runId);
      }
    }, 500);
    const timeout = setTimeout(() => {
      clearInterval(interval);
      patchStoryboardPlannerState(storageKey, { isGeneratingBoardPending: false });
      clearPlannerGenerationState('宫格图生成超时，请重新生成。');
      setIsGeneratingBoard(false);
      setGenerationState({ status: 'error', progress: 0, imageUrl: null, error: '宫格图生成超时，请重新生成。' });
    }, 30_000);
    return () => { clearInterval(interval); clearTimeout(timeout); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearPlannerGenerationState, combinedPrompt, effectiveAspectRatio, persisted.generationImageUrl, persisted.isGeneratingBoardPending, persisted.pendingTaskId, resumePendingBoardTask, storageKey, syncPlannerElement, userImageSize, userModel, userQuality]);

  // ── 挂载时恢复未完成的生成任务（已有 taskId 的轮询） ──
  useEffect(() => {
    const taskId = persisted.pendingTaskId;
    if (!taskId || persisted.generationImageUrl) return;

    const runId = activeRunRef.current + 1;
    activeRunRef.current = runId;
    resumePendingBoardTask(taskId, runId);
  }, [persisted.generationImageUrl, persisted.pendingTaskId, resumePendingBoardTask]);

  // 如果当前没有参考图且有画布选中图片，自动添加
  useEffect(() => {
    if (sourceImages.length === 0 && selectedCanvasImage?.content) {
      setSourceImages([{ content: selectedCanvasImage.content, label: selectedCanvasImage.displayName || '当前图片' }]);
    }
  }, [selectedCanvasImage, sourceImages.length]);

  const addSourceImage = useCallback((content: string, label: string) => {
    setSourceImages((prev) => {
      if (prev.length >= MAX_SOURCE_IMAGES || prev.some((img) => img.content === content)) return prev;
      return [...prev, { content, label }];
    });
    setErrorMsg(null);
  }, []);

  // ── 画布点选事件：用户在画布上点选图片后自动添加为参考图 ──
  const handleCanvasSelectionEvent = useCallback((detail: { imageContent?: string }) => {
    if (detail.imageContent) {
      addSourceImage(detail.imageContent, '画布点选');
    }
  }, [addSourceImage]);
  useCanvasImageSelectionEvent(elementId, handleCanvasSelectionEvent);

  const removeSourceImage = useCallback((content: string) => {
    setSourceImages((prev) => prev.filter((img) => img.content !== content));
  }, []);

  const toggleSourceImage = useCallback((content: string, label: string) => {
    setSourceImages((prev) => {
      if (prev.some((img) => img.content === content)) return prev.filter((img) => img.content !== content);
      if (prev.length >= MAX_SOURCE_IMAGES) return prev;
      return [...prev, { content, label }];
    });
    setErrorMsg(null);
  }, []);

  const handleUploadClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    for (const file of Array.from(files)) {
      const dataUrl = await readFileAsDataUrl(file)
        .then((value) => compressStoryboardReferenceDataUrl(value))
        .catch(() => null);

      if (dataUrl) {
        addSourceImage(dataUrl, file.name);
      }
    }

    event.target.value = '';
  }, [addSourceImage]);

  const resolveReferenceImage = useCallback(async (value: string) => {
    if (isImageRef(value)) {
      const resolved = await getImageDataUrl(value);
      if (!resolved) {
        throw new Error('参考图读取失败，请重新选择图片后再试。');
      }
      return compressStoryboardReferenceDataUrl(resolved);
    }
    if (isDataUrl(value)) {
      return compressStoryboardReferenceDataUrl(value);
    }
    return value;
  }, []);

  const handleCopyPrompt = useCallback(() => {
    if (!combinedPrompt.trim()) return;
    void navigator.clipboard.writeText(combinedPrompt);
    setCopyFeedback(true);
    setTimeout(() => setCopyFeedback(false), 1500);
  }, [combinedPrompt]);

  const handleReset = useCallback(() => {
    if (!window.confirm('确定要重置所有分镜规划数据吗？此操作不可撤销。')) return;
    setMode('shot');
    setShotCount(9);
    setSceneDescription('');
    setStoryContext('');
    setSourceImages([]);
    setResult(null);
    setCombinedPrompt('');
    setUserModelOverride(false);
    setUserModel(imageDefaults.model);
    setUserAspectRatioOverride(false);
    setUserAspectRatio(imageDefaults.aspectRatio);
    setUserImageSizeOverride(false);
    setUserImageSize(imageDefaults.imageSize);
    setUserQualityOverride(false);
    setUserQuality(resolveOpenAiGptImageQuality(imageDefaults.quality));
    setGenerationState({ status: 'idle', progress: 0, imageUrl: null, error: null });
    setErrorMsg(null);
    clearPlannerGenerationState();
    removeStoryboardPlannerState(storageKey);
  }, [clearPlannerGenerationState, imageDefaults.aspectRatio, imageDefaults.imageSize, imageDefaults.model, imageDefaults.quality, storageKey]);

  const handleBuildStoryboardPrompt = useCallback(async () => {
    if (sourceImages.length === 0) {
      setErrorMsg('请先选择至少一张参考图。');
      return;
    }

    if (result && combinedPrompt.trim() && !window.confirm('重新生成将覆盖当前的提示词方案，是否继续？')) {
      return;
    }

    const imageSeeds = sourceImages.map((img) => img.content);
    const runId = activeRunRef.current + 1;
    activeRunRef.current = runId;
    setIsPlanning(true);
    setErrorMsg(null);
    setResult(null);
    setCombinedPrompt('');
    setGenerationState({ status: 'idle', progress: 0, imageUrl: null, error: null });

    // 立即标记「提示词生成中」，面板卸载后重新打开可恢复 spinner
    patchStoryboardPlannerState(storageKey, { isPlanningPending: true, result: null, combinedPrompt: '', generationImageUrl: null });

    try {
      const resolvedImages = await Promise.all(imageSeeds.map((s) => resolveReferenceImage(s)));
      const plan = await requestStoryboardPlan({
        mode,
        shotCount,
        referenceImages: resolvedImages,
        sceneDescription: sceneDescription.trim(),
        storyContext: storyContext.trim(),
        model: selectedModel,
      });

      const nextCombinedPrompt = buildCombinedStoryboardPrompt(plan);

      // 无论面板是否卸载，都持久化结果
      patchStoryboardPlannerState(storageKey, {
        isPlanningPending: false,
        result: plan,
        combinedPrompt: nextCombinedPrompt,
      });

      if (activeRunRef.current !== runId) return;

      setResult(plan);
      setCombinedPrompt(nextCombinedPrompt);
    } catch (error) {
      patchStoryboardPlannerState(storageKey, { isPlanningPending: false });
      if (activeRunRef.current === runId) {
        setErrorMsg(error instanceof Error ? error.message : '分镜生成失败');
      }
    } finally {
      if (activeRunRef.current === runId) {
        setIsPlanning(false);
      }
    }
  }, [mode, resolveReferenceImage, sceneDescription, selectedModel, shotCount, sourceImages, storyContext, combinedPrompt, result, storageKey]);

  const handleGenerateStoryboardBoard = useCallback(async () => {
    if (sourceImages.length === 0) {
      setErrorMsg('请先选择至少一张参考图。');
      return;
    }

    if (!result) {
      setErrorMsg('请先生成分镜提示词和总提示词。');
      return;
    }

    const finalPrompt = combinedPrompt.trim();
    if (!finalPrompt) {
      setErrorMsg('请先填写总提示词，再生成宫格图。');
      return;
    }

    const imageSeeds = sourceImages.map((img) => img.content);
    const runId = activeRunRef.current + 1;
    activeRunRef.current = runId;
    setIsGeneratingBoard(true);
    setErrorMsg(null);
    setGenerationState({ status: 'rendering', progress: 8, imageUrl: null, error: null });
    onSubmittingChange?.(elementId, true, {
      prompt: finalPrompt,
      model: userModel,
      aspectRatio: effectiveAspectRatio,
      imageSize: userImageSize,
      quality: userQuality,
    });
    syncPlannerElement(createGenerationIdlePatch({ progress: 0 }));

    // 立即标记「宫格图生成中」，面板卸载后重新打开可恢复 spinner
    patchStoryboardPlannerState(storageKey, { isGeneratingBoardPending: true, generationImageUrl: null });

    try {
      const resolvedImages = await Promise.all(imageSeeds.map((s) => resolveReferenceImage(s)));
      const generation = await runImageGenerationFlow({
        prompt: finalPrompt,
        model: userModel,
        aspectRatio: effectiveAspectRatio,
        imageSize: userImageSize,
        quality: userQuality,
        referenceImages: resolvedImages,
        preferDirect: false,
        forceAsync: true,
      }, {
        awaitResult: true,
        missingResultMessage: '宫格图片未返回可用结果',
        onTaskCreated: (taskId) => {
          patchStoryboardPlannerState(storageKey, { pendingTaskId: taskId, isGeneratingBoardPending: false });
          onSubmittingChange?.(elementId, false);
          syncPlannerElement(createGenerationTaskPatch(taskId, 'image'));
        },
        onProgress: (progress) => {
          syncPlannerElement({ generatingProgress: Math.max(progress || 0, 8) });
          if (activeRunRef.current !== runId) {
            return;
          }

          setGenerationState((current) => ({
            ...current,
            status: 'rendering',
            progress: Math.max(current.progress, progress || 0),
          }));
        },
      });

      if (generation.status !== 'completed') {
        throw new Error('宫格图片未返回可用结果');
      }

      const finalImageUrl = generation.imageUrl;

      // 始终立即持久化结果（即使面板已卸载也不丢失）
      patchStoryboardPlannerState(storageKey, { generationImageUrl: finalImageUrl, pendingTaskId: null, isGeneratingBoardPending: false });
      clearPlannerGenerationState();

      if (activeRunRef.current !== runId) {
        return;
      }

      setGenerationState({ status: 'done', progress: 100, imageUrl: finalImageUrl, error: null });
      if (!isDocked) onCreateDraft(result, imageSeeds, finalImageUrl, finalPrompt);
    } catch (error) {
      // 清除 pendingTaskId（即使面板已卸载）
      patchStoryboardPlannerState(storageKey, { pendingTaskId: null, isGeneratingBoardPending: false });
      const message = error instanceof Error ? error.message : '宫格图片生成失败';
      clearPlannerGenerationState(message);

      if (activeRunRef.current !== runId) {
        return;
      }

      setGenerationState({ status: 'error', progress: 0, imageUrl: null, error: message });
    } finally {
      if (activeRunRef.current === runId) {
        setIsGeneratingBoard(false);
      }
    }
  }, [clearPlannerGenerationState, combinedPrompt, effectiveAspectRatio, elementId, isDocked, onCreateDraft, onSubmittingChange, resolveReferenceImage, result, sourceImages, storageKey, syncPlannerElement, userImageSize, userModel, userQuality]);

  const handleImportStoryboardBoardToCanvas = useCallback(() => {
    if (!result || !generationState.imageUrl) {
      return;
    }

    onCreateDraft(
      result,
      sourceImages.map((image) => image.content),
      generationState.imageUrl,
      combinedPrompt.trim() || undefined,
    );
  }, [combinedPrompt, generationState.imageUrl, onCreateDraft, result, sourceImages]);
  const panelPositionClassName = useMemo(() => buildFloatingPanelPositionClassName('storyboard-planner-panel-position', elementId), [elementId]);
  const panelPositionCss = useMemo(() => buildFloatingPanelPositionCss(panelPositionClassName, style), [panelPositionClassName, style]);
  const dockCollapsed = !!(dock?.collapsed || dock?.isPickingReference);
  useCanvasFloatingPanelFollower({
    panelRef,
    anchorElement,
    visualViewportRef,
    enabled: !dock || (dock.anchorToImage && !dockCollapsed),
    panelScale: dock ? 1 : resolveFloatingPanelScale(style?.transform),
    fallbackPanelWidth: dock ? 420 : 560,
    gap: dock ? 16 : undefined,
    marginLeft: dock ? 76 : undefined,
    marginTop: dock ? 64 : undefined,
    sidePlacement: dock ? 'right-or-dock' : undefined,
    avoidPanelSelector: dock ? '[data-testid="image-generator-panel"], [data-testid="video-generator-panel"]' : undefined,
    onPlacementChange: dock?.onPlacementChange,
  });

  useLayoutEffect(() => {
    if (!isDocked || dockCollapsed) return;

    const imageUrl = generationState.imageUrl;
    const previous = lastPresentedOutput.current;
    lastPresentedOutput.current = { result, imageUrl };
    if (!result || (previous.result === result && previous.imageUrl === imageUrl)) return;

    const section = resultSectionRef.current;
    const body = section?.parentElement;
    if (section && body) {
      body.scrollTop += section.getBoundingClientRect().top - body.getBoundingClientRect().top - 12;
    }
  }, [dockCollapsed, generationState.imageUrl, isDocked, result]);

  const outputOptions = (
      <StoryboardPlannerOutputOptions
        compact={!!dock}
        imageDefaults={imageDefaults}
        isOpenAiGptImageModel={isOpenAiGptImageModel}
        supportsOpenAiGptExperimentalSize={supportsOpenAiGptExperimentalSize}
        derivedOpenAiGptAspectRatio={derivedOpenAiGptAspectRatio}
        isOpenAiGptImageExperimentalSize={isOpenAiGptImageExperimentalSize}
        storyboardAspectRatio={storyboardAspectRatio}
        userAspectRatio={userAspectRatio}
        userImageSize={userImageSize}
        userQuality={userQuality}
        userModel={userModel}
        userQualityOverride={userQualityOverride}
        experimentalUserImageSizeInput={experimentalUserImageSizeInput}
        experimentalUserImageSizeError={experimentalUserImageSizeError}
        showAspectRatioMenu={showAspectRatioMenu}
        showSizeMenu={showSizeMenu}
        showQualityMenu={showQualityMenu}
        showModelMenu={showModelMenu}
        availableAspectRatioOptions={availableAspectRatioOptions}
        availableImageSizeOptions={availableImageSizeOptions}
        availableImageQualityOptions={availableImageQualityOptions}
        modelOptions={modelOptions as ImageGenerationDefaults['model'][]}
        onApplyExperimentalUserImageSize={handleApplyExperimentalUserImageSize}
        setUserAspectRatio={setUserAspectRatio}
        setUserAspectRatioOverride={setUserAspectRatioOverride}
        setUserImageSize={setUserImageSize}
        setUserImageSizeOverride={setUserImageSizeOverride}
        setUserQuality={setUserQuality}
        setUserQualityOverride={setUserQualityOverride}
        setUserModel={setUserModel}
        setUserModelOverride={setUserModelOverride}
        setExperimentalUserImageSizeInput={setExperimentalUserImageSizeInput}
        setExperimentalUserImageSizeError={setExperimentalUserImageSizeError}
        setShowAspectRatioMenu={setShowAspectRatioMenu}
        setShowSizeMenu={setShowSizeMenu}
        setShowQualityMenu={setShowQualityMenu}
        setShowModelMenu={setShowModelMenu}
      />
  );
  const outputSummary = [userModel, effectiveAspectRatio, userImageSize, isOpenAiGptImageModel ? userQuality : null].filter(Boolean).join(' · ');

  return (
    <>
    {!dock && <style>{panelPositionCss}</style>}
    <div
      ref={panelRef}
      data-testid="storyboard-planner-panel"
      data-presentation={dock ? 'dock' : 'floating'}
      data-collapsed={dock ? dockCollapsed : undefined}
      role={dock ? 'complementary' : undefined}
      aria-label={dock ? '分镜规划' : undefined}
      className={dock
        ? 'canvas-storyboard-dock canvas-context-glass canvas-theme-panel-elevated'
        : `${panelPositionClassName} canvas-theme-panel-elevated absolute z-[140] flex w-[min(560px,calc(100vw-40px))] max-h-[min(92vh,960px)] flex-col overflow-hidden rounded-xl`}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" aria-label="上传分镜参考图" onChange={handleFileChange} />

      {/* ─── 头部 ─── */}
      <div className={dock ? 'canvas-storyboard-dock-header' : 'flex shrink-0 items-center justify-between gap-2 px-4 py-2.5'}>
        <div className="flex items-center gap-2">
          <div className={dock ? 'text-[var(--canvas-text-secondary)]' : 'flex h-6 w-6 items-center justify-center rounded-md bg-slate-800 text-white'}>
            <Clapperboard size={13} />
          </div>
          <div>
            <div className="text-[13px] font-semibold text-slate-800">分镜规划</div>
            {!dock && <div className="text-[10px] text-slate-400">{mode === 'shot' ? '分镜模式' : '故事模式'} · {shotCount} 格</div>}
          </div>
          {dock?.isPickingReference && <span className="text-[11px] text-[var(--canvas-text-secondary)]">点选参考图</span>}
          {dockCollapsed && (isPlanning || isGeneratingBoard) && (
            <span className="flex items-center gap-1 text-[11px] text-[var(--canvas-text-secondary)]" role="status">
              <Loader2 size={12} className="animate-spin" /> 生成中
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          {!dockCollapsed && <button type="button" onClick={handleReset} className="canvas-context-icon-action" title="重置所有数据">
            <RotateCcw size={12} />
          </button>}
          {dock && !dock.isPickingReference && (
            <button type="button" onClick={dock.onToggleCollapsed} className="canvas-context-icon-action" aria-expanded={!dockCollapsed} title={dockCollapsed ? '展开分镜规划' : '收起分镜规划'}>
              {dockCollapsed ? <PanelRightOpen size={14} /> : <PanelRightClose size={14} />}
            </button>
          )}
          <button type="button" onClick={onClose} className="canvas-context-icon-action" title="关闭" aria-label={dock ? '关闭分镜规划' : undefined}>
            <X size={13} />
          </button>
        </div>
      </div>

      {/* ─── 可滚动主体 ─── */}
      <div hidden={dockCollapsed} className={dock ? 'canvas-storyboard-dock-body space-y-2.5 p-3' : 'flex-1 overflow-y-auto px-4 py-3 space-y-4'}>

        <StoryboardPlannerSourcePicker
          compact={!!dock}
          sourceImages={sourceImages}
          canvasImages={canvasImages}
          showCanvasPicker={showCanvasPicker}
          maxSourceImages={MAX_SOURCE_IMAGES}
          onUploadClick={handleUploadClick}
          onToggleCanvasPicker={() => setShowCanvasPicker((value) => !value)}
          onRequestCanvasSelect={onRequestCanvasSelect}
          onRemoveSourceImage={removeSourceImage}
          onToggleSourceImage={toggleSourceImage}
        />

        {/* ② 分镜方式 + 格数 */}
        <section className={dock ? 'canvas-storyboard-dock-mode' : undefined}>
          {!dock && <SectionLabel step={2}>分镜方式与格数</SectionLabel>}
          {/* 分段式模式切换 */}
          <div className="canvas-segmented-control flex overflow-hidden rounded-md p-0.5">
            <button type="button" onClick={() => setMode('shot')} aria-pressed={mode === 'shot'} className={`canvas-segmented-option flex flex-1 items-center justify-center gap-1.5 rounded py-1.5 text-[12px] font-semibold transition-all ${mode === 'shot' ? 'is-active' : ''}`}>
              <Camera size={13} />
              分镜模式
            </button>
            <button type="button" onClick={() => setMode('story')} aria-pressed={mode === 'story'} className={`canvas-segmented-option flex flex-1 items-center justify-center gap-1.5 rounded py-1.5 text-[12px] font-semibold transition-all ${mode === 'story' ? 'is-active' : ''}`}>
              <Film size={13} />
              故事模式
            </button>
          </div>
          {/* 格数选择（下拉选择器） */}
          <div className={dock ? 'relative' : 'mt-2 relative'}>
            <select
              value={shotCount}
              onChange={(event) => setShotCount(Number(event.target.value))}
              title="选择分镜格数"
              aria-label="选择分镜格数"
              className="canvas-settings-input h-full min-h-8 w-full appearance-none rounded-md px-2.5 py-1.5 pr-6 text-[12px] font-semibold outline-none transition-all cursor-pointer"
            >
              {SHOT_COUNT_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option} 格 ({SHOT_COUNT_GRID_LABELS[option]})
                </option>
              ))}
            </select>
            <ChevronDown size={12} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          </div>
        </section>

        {/* ③ 补充说明 */}
        <section>
          {!dock && <SectionLabel step={3}>补充说明（选填）</SectionLabel>}
          <textarea
            value={sceneDescription}
            onChange={(event) => setSceneDescription(event.target.value)}
            aria-label="补充说明（选填）"
            placeholder={dock ? '补充场景、风格或构图（选填）' : '描述画面场景、风格或构图要求，例如：现代都市夜景、古风庭院月色...'}
            className="canvas-settings-input block h-14 w-full resize-none rounded-md px-3 py-2 text-[12px] leading-5 outline-none placeholder:text-[var(--canvas-text-tertiary)] transition-all"
          />
          {mode === 'story' && (
            <textarea
              value={storyContext}
              onChange={(event) => setStoryContext(event.target.value)}
              aria-label="故事设定"
              placeholder={dock ? '补充故事设定（选填）' : '故事设定，例如：两个青梅竹马重逢的故事，女主角是画家，男主角是归国音乐家...'}
              className="canvas-settings-input mt-1.5 h-14 w-full resize-none rounded-md px-3 py-2 text-[12px] leading-5 outline-none placeholder:text-[var(--canvas-text-tertiary)] transition-all"
            />
          )}
        </section>

        {dock && (
          <details className="canvas-storyboard-dock-output">
            <summary>
              <ChevronDown size={12} aria-hidden="true" />
              <span className="shrink-0 font-semibold">输出参数</span>
              <span className="min-w-0 flex-1 truncate text-right text-[var(--canvas-text-secondary)]" title={outputSummary}>{outputSummary}</span>
            </summary>
            <div className="p-2.5 pt-1">{outputOptions}</div>
          </details>
        )}

        {/* 错误提示 */}
        {errorMsg && (
          <div role="alert" className="canvas-danger-soft flex items-start gap-2 rounded-md px-3 py-2 text-[12px]">
            <X size={12} className="mt-0.5 shrink-0 text-rose-400" />
            <span>{errorMsg}</span>
          </div>
        )}
        {generationState.error && (
          <div role="alert" className="canvas-warning-surface flex items-start gap-2 rounded-md px-3 py-2 text-[12px]">
            <Loader2 size={12} className="mt-0.5 shrink-0 text-amber-400" />
            <span>{generationState.error}</span>
          </div>
        )}

        {result && (
          <StoryboardPlannerResultPanel
            sectionRef={resultSectionRef}
            result={result}
            generationState={generationState}
            combinedPrompt={combinedPrompt}
            copyFeedback={copyFeedback}
            onCombinedPromptChange={setCombinedPrompt}
            onCopyPrompt={handleCopyPrompt}
            onImportStoryboardBoardToCanvas={dock ? undefined : handleImportStoryboardBoardToCanvas}
          />
        )}
      </div>

      {!dockCollapsed && (
        <StoryboardPlannerFooter
          compact={!!dock}
          hasResult={!!result}
          combinedPrompt={combinedPrompt}
          isPlanning={isPlanning}
          isGeneratingBoard={isGeneratingBoard}
          outputOptions={outputOptions}
          onClose={onClose}
          onBuildStoryboardPrompt={() => void handleBuildStoryboardPrompt()}
          onGenerateStoryboardBoard={() => void handleGenerateStoryboardBoard()}
          onImport={dock && result && generationState.imageUrl ? handleImportStoryboardBoardToCanvas : undefined}
        />
      )}
    </div>
    </>
  );
}
