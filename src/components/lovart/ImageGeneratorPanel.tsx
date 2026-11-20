"use client";

import { isGeekNowImage26Model, supportsGeekNowImage26, resolveGeekNowImagePreset, resolveGeekNowImageQuality, normalizeImageOutputSettings, type ImageOutputSettings } from '@/lib/geeknow-image';
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { debugLog } from '@/lib/debug-log';
import { CANVAS_LEGACY_MIGRATION_VERSION, hasCurrentCanvasLegacyMigration, type CanvasElement } from './canvas-types';
import { findIncomingReferenceConnectorForImage, getIncomingReferenceConnectors, resolveReferenceConnectorImages } from './canvas-reference-connectors';
import { getGeneratorStatusState } from './GeneratorStatusCard';
import { GeneratorStatusSection } from './generator-panel-sections';
import { classifyGenerationError, isRecoverableGenerationSubmissionError, withSubmissionRecoveryHint } from './generator-error-utils';
import { createGeneratorTaskUpdate, useClearGeneratorError } from './generator-panel-hooks';
import { useImageGeneratorPanelPersistence } from './useGeneratorPanelPersistence';
import {
    appendImageGenerationHistory,
    getRecentReferenceLibrary,
    migrateImageGenerationStorage,
    readFavoriteReferenceImages,
    clearImageGenerationHistory,
    readImageGenerationHistory,
    removeFavoriteReferenceImage,
    renameFavoriteReferenceImage,
    saveFavoriteReferenceImage,
    subscribeFavoriteReferenceImages,
    subscribeImageGenerationHistory,
    touchFavoriteReferenceImage,
    type FavoriteReferenceImageItem,
    type ImageGenerationHistoryItem,
    type RecentReferenceImageItem,
} from './image-generation-history';
import {
    findGeneratorElement,
    readFileAsDataUrl,
    useCanvasImageSelectionEvent,
    type GeneratorCanvasElement,
} from './generator-panel-shared';
import {
    insertTextAtSelection,
    removeMentionTokens,
    resolveTextareaMentionQuery,
    type TextareaMentionQuery,
    type TextareaSelection,
} from './textarea-mention-utils';
import {
    buildPromptReferenceMentions,
    clampPromptReferenceTokens,
    getPromptMentionSuggestions,
    remapPromptReferenceTokensAfterRemoval,
    resolvePromptReferenceMentions,
    stripPromptMentionInlinePadding,
    type PromptReferenceMention,
} from './generator-mention-view-model';
import { runImageGenerationFlow } from './image-generation-flow';
import { requestImageGeneration } from '@/lib/ai-client';
import { getApiSettings, saveApiSettings, subscribeApiSettingsChange } from '@/lib/api-settings';
import { isLocalImageProvider, type AiProviderId } from '@/lib/ai-providers';
import { getLocalImageModel, LOCAL_IMAGE_PROVIDER_ID } from '@/lib/local-image-models';
import { isDataUrl } from '@/lib/data-url';
import { isImageRef, getImageBlob, getImageDataUrl } from '@/lib/editor-kernel';
import {
    isStandardImageSize,
    resolveOpenAiGptImageAspectRatio,
    resolveOpenAiGptImageQuality,
    resolveOpenAiGptImageSize,
} from '@/lib/image-generation-models';
import type { ProjectReferenceImageItem } from '@/lib/project-reference-library';
import { compressReferenceImageDataUrl } from '@/lib/reference-image-processing';
import { getImageGenerationDefaults, useImageGenerationDefaults } from '@/lib/generation-defaults';
import {
    GROK_IMAGE_ASPECT_RATIOS,
    getCanvasImageModelMenuOptions,
    getImageModelOptionsForProvider,
    isImageModel,
    resolveImageGeneratorFallbackSize,
    resolveImageGeneratorModelOptions,
    type GenerateCount,
    type ImageAspectRatio as AspectRatio,
    type ImageModel,
    type ImageQuality,
    type ImageSize,
} from './generator-model-options';
import { buildImageReferencePreviewItems } from './generator-reference-view-model';
import { ImageGeneratorResourceLibrary } from './ImageGeneratorResourceLibrary';
import { ImageGeneratorPromptComposer } from './ImageGeneratorPromptComposer';
import { ImageGeneratorFooterControls } from './ImageGeneratorFooterControls';
import {
    buildFloatingPanelPositionClassName,
    buildFloatingPanelPositionCss,
    resolveFloatingPanelScale,
    type CanvasVisualViewport,
} from './floating-panel-position';
import { useCanvasFloatingPanelFollower } from './use-canvas-floating-panel-follower';
import { useCanvasPopoverBounds } from './use-canvas-popover-bounds';
import { buildGeneratorAspectRatioPatch, resolveGeneratorAspectRatioBounds } from './generator-aspect-ratio-layout';
import type { PromptMentionEditorContext, PromptMentionEditorHandle } from './GeneratorPromptMentionEditor';

const IMAGE_REFERENCE_TARGET_BYTES = 2 * 1024 * 1024;
const PROMPT_REFERENCE_TOKEN_SCAN_REGEX = /@图\d+/g;
const GENERATOR_LEFT_MARGIN = 80;
const GENERATOR_VIEWPORT_MARGIN = 16;
const GENERATOR_WIDE_BREAKPOINT = 768;

function getGeneratorLeftMargin(viewportWidth: number) {
    return viewportWidth >= GENERATOR_WIDE_BREAKPOINT ? GENERATOR_LEFT_MARGIN : GENERATOR_VIEWPORT_MARGIN;
}

function areMentionQueriesEqual(left: TextareaMentionQuery | null, right: TextareaMentionQuery | null) {
    return left === right || (!!left && !!right && left.start === right.start && left.end === right.end && left.query === right.query);
}

function extractPromptReferenceTokens(value: string) {
    const tokens: string[] = [];
    const seen = new Set<string>();
    for (const match of value.matchAll(PROMPT_REFERENCE_TOKEN_SCAN_REGEX)) {
        const token = match[0];
        if (!seen.has(token)) {
            seen.add(token);
            tokens.push(token);
        }
    }

    return tokens;
}

interface ImageGeneratorPanelProps {
    elementId: string;
    anchorElement?: Pick<CanvasElement, 'type' | 'x' | 'y' | 'width' | 'height'>;
    visualViewportRef?: React.RefObject<CanvasVisualViewport>;
    onGenerate: (result: { imageUrl: string; taskId?: string | null }) => void;
    onRecoverTask?: (elementId: string, taskId: string) => Promise<void>;
    isGenerating: boolean;
    style?: React.CSSProperties;
    canvasElements?: GeneratorCanvasElement[];
    onElementChange?: (id: string, attrs: Record<string, unknown>) => void;
    onSubmittingChange?: (id: string, isSubmitting: boolean, liveParams?: { prompt?: string; model?: string; aspectRatio?: string; imageSize?: string; quality?: string; generateCount?: number; resolution?: string; outputFormat?: ImageOutputSettings['outputFormat']; frameCount?: number; frameDurationMs?: number }, completion?: { outcome: 'succeeded' | 'failed' | 'interrupted' }) => void;
    onAddElement?: (element: { id: string; type: string; x: number; y: number; width: number; height: number; content?: string; generatingTaskId?: string; generatingTaskType?: string; generatingProgress?: number; savedPrompt?: string; selectedModel?: string; selectedAspectRatio?: string; selectedImageSize?: string; selectedImageQuality?: string; selectedGenerateCount?: number; generationResultIndex?: number; savedReferenceImages?: string; sourceGenerationTaskId?: string; sourceGenerationTaskType?: 'image' | 'video' }) => void;
    onRequestCanvasSelect?: () => void;
    projectReferenceImages?: ProjectReferenceImageItem[];
    onUseProjectReferenceImage?: (id: string) => void;
    onDeleteReferenceConnector?: (connectorId: string) => void;
    onCreateReferenceConnectorFromCanvasSelection?: (sourceElementId: string, targetElementId: string) => void;
}

export function ImageGeneratorPanel(props: ImageGeneratorPanelProps) {
    const { elementId, anchorElement, visualViewportRef, onGenerate, onRecoverTask, isGenerating: isGeneratingFromParent, style, canvasElements, onElementChange, onSubmittingChange, onAddElement, onRequestCanvasSelect, projectReferenceImages = [], onUseProjectReferenceImage, onDeleteReferenceConnector, onCreateReferenceConnectorFromCanvasSelection } = props;
    const imageDefaults = useImageGenerationDefaults();
    const [apiProviderId, setApiProviderId] = useState(() => getApiSettings().featureProviders.image);
    const canvasElementList = useMemo(() => (canvasElements || []) as unknown as CanvasElement[], [canvasElements]);
    const canvasElementMap = useMemo(() => new Map(canvasElementList.map((element) => [element.id, element])), [canvasElementList]);

    // Read initial values from element
    const currentElement = useMemo(() => findGeneratorElement(canvasElements, elementId), [canvasElements, elementId]);
    const [prompt, setPrompt] = useState(currentElement?.savedPrompt || '');
    const [model, setModel] = useState<ImageModel>(isImageModel(currentElement?.selectedModel) ? currentElement.selectedModel : imageDefaults.model);
    const [aspectRatio, setAspectRatio] = useState<AspectRatio>((currentElement?.selectedAspectRatio as AspectRatio) || imageDefaults.aspectRatio);
    const [generateCount, setGenerateCount] = useState<GenerateCount>((currentElement?.selectedGenerateCount as GenerateCount) || imageDefaults.generateCount);
    const [imageSize, setImageSize] = useState<ImageSize>((currentElement?.selectedImageSize as ImageSize) || imageDefaults.imageSize);
    const [quality, setQuality] = useState<ImageQuality>(isGeekNowImage26Model(model) ? resolveGeekNowImageQuality(currentElement?.selectedImageQuality || imageDefaults.quality) : resolveOpenAiGptImageQuality(currentElement?.selectedImageQuality || imageDefaults.quality));

    const [outputSettings, setOutputSettings] = useState(() => normalizeImageOutputSettings({
        outputFormat: currentElement?.selectedOutputFormat ?? imageDefaults.outputFormat,
        frameCount: currentElement?.selectedFrameCount ?? imageDefaults.frameCount,
        frameDurationMs: currentElement?.selectedFrameDurationMs ?? imageDefaults.frameDurationMs,
    }));
    const supportsOutputFormats = supportsGeekNowImage26(apiProviderId, model);
    const isGifOutput = supportsOutputFormats && outputSettings.outputFormat === 'gif';
    const effectiveGenerateCount = isGifOutput ? 1 : generateCount;

    // Read generation status from element (polling is done by parent)
    const isGeneratingFromElement = !!currentElement?.generatingTaskId;
    const progressFromElement = currentElement?.generatingProgress || 0;
    const errorFromElement = currentElement?.generatingError || null;
    const [referenceImages, setReferenceImages] = useState<(File | string)[]>(() => {
        if (currentElement?.savedReferenceImages) {
            try { return JSON.parse(currentElement.savedReferenceImages) as string[]; } catch { return []; }
        }
        // Migrate from legacy single referenceImage
        if (currentElement?.savedReferenceImage) {
            return [currentElement.savedReferenceImage];
        }
        if (currentElement?.flowReferenceImages) {
            try { return JSON.parse(currentElement.flowReferenceImages) as string[]; } catch { return []; }
        }
        return [];
    });
    const [recentHistory, setRecentHistory] = useState<ImageGenerationHistoryItem[]>([]);
    const [referenceLibrary, setReferenceLibrary] = useState<RecentReferenceImageItem[]>([]);
    const [favoriteReferences, setFavoriteReferences] = useState<FavoriteReferenceImageItem[]>([]);
    const [editingFavoriteId, setEditingFavoriteId] = useState<string | null>(null);
    const [favoriteLabelDraft, setFavoriteLabelDraft] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isRecovering, setIsRecovering] = useState(false);
    const [recoveryTaskId, setRecoveryTaskId] = useState(currentElement?.generatingTaskId || currentElement?.sourceGenerationTaskId || '');
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const isSubmittingToApi = isSubmitting || isGeneratingFromParent;
    const isGenerating = isGeneratingFromElement || isSubmittingToApi;
    const progress = progressFromElement;
    const statusState = getGeneratorStatusState({
        kind: 'image',
        isSubmitting: isGeneratingFromParent,
        isGeneratingTask: isGeneratingFromElement,
        progress,
        error: errorFromElement || errorMsg,
        indeterminate: supportsOutputFormats,
    });

    // Dropdown states
    const [showModelMenu, setShowModelMenu] = useState(false);
    const [showAspectRatioMenu, setShowAspectRatioMenu] = useState(false);
    const [showResourceLibrary, setShowResourceLibrary] = useState(false);
    const [showSettingsPanel, setShowSettingsPanel] = useState(false);
    const [showRecoveryPanel, setShowRecoveryPanel] = useState(false);
    const [showAddImageMenu, setShowAddImageMenu] = useState(false);
    const [showExpandedPromptEditor, setShowExpandedPromptEditor] = useState(false);
    const [confirmClear, setConfirmClear] = useState(false);
    const [mentionQuery, setMentionQuery] = useState<TextareaMentionQuery | null>(null);
    const [mentionActiveIndex, setMentionActiveIndex] = useState(0);
    const [hasPromptContent, setHasPromptContent] = useState(() => prompt.trim().length > 0);

    const fileInputRef = useRef<HTMLInputElement>(null);
    const promptInputRef = useRef<PromptMentionEditorHandle>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const resourceLibraryRef = useRef<HTMLDivElement>(null);
    const promptSelectionRef = useRef<TextareaSelection>({
        start: prompt.length,
        end: prompt.length,
    });
    const promptDraftRef = useRef(prompt);
    const persistedPromptRef = useRef(currentElement?.savedPrompt || '');
    const dismissedMentionQueryRef = useRef<string | null>(null);
    const hasPromptContentRef = useRef(prompt.trim().length > 0);
    const previousImageDefaultsRef = useRef(imageDefaults);
    const pendingMenuModelRef = useRef<ImageModel | null>(null);
    const legacyReferenceMigratedRef = useRef(false);
    const isPromptComposingRef = useRef(false);
    const dismissedCanvasReferenceSourceIdsRef = useRef<Set<string>>(new Set());

    const updateHasPromptContent = useCallback((nextPrompt: string) => {
        const nextHasContent = nextPrompt.trim().length > 0;
        if (hasPromptContentRef.current === nextHasContent) {
            return;
        }

        hasPromptContentRef.current = nextHasContent;
        setHasPromptContent(nextHasContent);
    }, []);

    const commitPromptState = useCallback((nextPrompt: string) => {
        setPrompt((current) => (current === nextPrompt ? current : nextPrompt));
    }, []);

    const syncPromptState = useCallback((nextPrompt: string) => {
        promptDraftRef.current = nextPrompt;
        updateHasPromptContent(nextPrompt);
        commitPromptState(nextPrompt);
    }, [commitPromptState, updateHasPromptContent]);

    const setMentionQueryIfChanged = useCallback((nextQuery: TextareaMentionQuery | null) => {
        setMentionQuery((current) => (areMentionQueriesEqual(current, nextQuery) ? current : nextQuery));
    }, []);

    const promptReferenceMentions = useMemo(() => buildPromptReferenceMentions(referenceImages), [referenceImages]);
    const promptReferenceTokens = useMemo(() => promptReferenceMentions.map((mention) => mention.token), [promptReferenceMentions]);
    const promptReferenceMentionByToken = useMemo(() => new Map(promptReferenceMentions.map((mention) => [mention.token, mention])), [promptReferenceMentions]);
    const mentionSuggestions = useMemo(
        () => getPromptMentionSuggestions(promptReferenceMentions, mentionQuery),
        [mentionQuery, promptReferenceMentions],
    );
    const referencedMentions = useMemo(() => extractPromptReferenceTokens(prompt).flatMap((token) => {
        const mention = promptReferenceMentionByToken.get(token);
        return mention ? [mention] : [];
    }), [prompt, promptReferenceMentionByToken]);

    useEffect(() => {
        setMentionActiveIndex(0);
    }, [mentionQuery?.start, mentionQuery?.query, mentionSuggestions.length]);

    useEffect(() => {
        const normalizedPrompt = stripPromptMentionInlinePadding(prompt, promptReferenceTokens);
        if (normalizedPrompt === prompt) {
            return;
        }

        const nextSelection = {
            start: Math.min(promptSelectionRef.current.start, normalizedPrompt.length),
            end: Math.min(promptSelectionRef.current.end, normalizedPrompt.length),
        };
        promptSelectionRef.current = nextSelection;
        syncPromptState(normalizedPrompt);
    }, [prompt, promptReferenceTokens, syncPromptState]);

    const closeAllMenus = useCallback(() => {
        setShowModelMenu(false);
        setShowAspectRatioMenu(false);
        setShowResourceLibrary(false);
        setShowSettingsPanel(false);
        setShowRecoveryPanel(false);
        setShowAddImageMenu(false);
    }, []);

    useEffect(() => {
        return subscribeApiSettingsChange(() => {
            setApiProviderId(getApiSettings().featureProviders.image);
        });
    }, []);

    useEffect(() => {
        promptDraftRef.current = prompt;
        updateHasPromptContent(prompt);
    }, [prompt, updateHasPromptContent]);

    useEffect(() => {
        persistedPromptRef.current = currentElement?.savedPrompt || '';
    }, [currentElement?.savedPrompt, elementId]);

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            const target = e.target;
            if (target instanceof Node && panelRef.current && !panelRef.current.contains(target) && !resourceLibraryRef.current?.contains(target)) {
                closeAllMenus();
            }
        };
        document.addEventListener('mousedown', handleClickOutside, true);
        return () => document.removeEventListener('mousedown', handleClickOutside, true);
    }, [closeAllMenus]);

    const models = useMemo(() => getImageModelOptionsForProvider(apiProviderId), [apiProviderId]);
    const modelMenuOptions = useMemo(() => getCanvasImageModelMenuOptions(apiProviderId), [apiProviderId]);

    const selectModelAndProvider = (nextProviderId: AiProviderId, nextModel: ImageModel) => {
        if (nextProviderId !== apiProviderId) {
            pendingMenuModelRef.current = nextModel;
            setApiProviderId(nextProviderId);
            saveApiSettings({ featureProviders: { image: nextProviderId } });
        }
        setModel(nextModel);
        setShowModelMenu(false);
    };

    useEffect(() => {
        if (!models.includes(model)) {
            setModel(models[0] || 'gemini-3.1-flash-image-preview');
        }
    }, [model, models]);
    const generatorModelOptions = useMemo(() => resolveImageGeneratorModelOptions({
        model,
        imageSize,
        aspectRatio,
        quality,
        generateCount,
        referenceImageCount: referenceImages.length,
        providerId: apiProviderId,
    }), [apiProviderId, aspectRatio, generateCount, imageSize, model, quality, referenceImages.length]);
    const {
        maxReferenceImages,
        isGrokImageModel,
        isOpenAiGptImageModel,
        usesDomesticImageBatching,
        grokUsesReferenceAspectRatio,
        availableAspectRatios,
        availableImageSizes,
        availableImageQualities,
        displayedAspectRatio,
        settingsSummary,
    } = generatorModelOptions;
    const fallbackStandardImageSize = isStandardImageSize(imageDefaults.imageSize) ? imageDefaults.imageSize : '4K';

    useEffect(() => {
        const nextAspectRatio = supportsOutputFormats
            ? resolveGeekNowImagePreset(imageSize, aspectRatio).aspectRatio : aspectRatio;
        if (!availableAspectRatios.includes(nextAspectRatio)) {
            setAspectRatio(availableAspectRatios[0] || '1:1');
        } else if (nextAspectRatio !== aspectRatio) {
            setAspectRatio(nextAspectRatio);
        }
    }, [aspectRatio, availableAspectRatios, imageSize, supportsOutputFormats]);

    useEffect(() => {
        if (!availableImageSizes.includes(imageSize)) {
            const fallbackImageSize = availableImageSizes.includes(fallbackStandardImageSize)
                ? fallbackStandardImageSize
                : (availableImageSizes[0] || '1K');
            const nextImageSize = resolveImageGeneratorFallbackSize({
                providerId: apiProviderId,
                model,
                imageSize,
                aspectRatio,
                preferredStandardImageSize: fallbackImageSize,
            });
            setImageSize(availableImageSizes.includes(nextImageSize) ? nextImageSize : fallbackImageSize);
        }
    }, [apiProviderId, aspectRatio, availableImageSizes, fallbackStandardImageSize, imageSize, model]);

    useEffect(() => {
        if (!availableImageQualities.includes(quality)) {
            setQuality(availableImageQualities[0] || 'auto');
        }
    }, [availableImageQualities, quality]);

    useEffect(() => {
        if (apiProviderId === 'magicapi') {
            return;
        }

        if (isGrokImageModel && !GROK_IMAGE_ASPECT_RATIOS.includes(aspectRatio)) {
            setAspectRatio('1:1');
            return;
        }

        if (isOpenAiGptImageModel) {
            const nextImageSize = resolveOpenAiGptImageSize(imageSize, aspectRatio);
            if (imageSize !== nextImageSize) {
                setImageSize(nextImageSize);
                return;
            }

            const nextAspectRatio = resolveOpenAiGptImageAspectRatio(nextImageSize, aspectRatio);
            if (aspectRatio !== nextAspectRatio) {
                setAspectRatio(nextAspectRatio);
            }
            return;
        }

        if (aspectRatio === '9:21') {
            setAspectRatio('9:16');
        }
    }, [apiProviderId, aspectRatio, imageSize, isGrokImageModel, isOpenAiGptImageModel]);

    useEffect(() => {
        if (apiProviderId === 'magicapi' || isLocalImageProvider(apiProviderId)) {
            return;
        }

        if (!isOpenAiGptImageModel && !isStandardImageSize(imageSize)) {
            setImageSize(isGrokImageModel && fallbackStandardImageSize === '4K' ? '2K' : fallbackStandardImageSize);
        }
    }, [apiProviderId, fallbackStandardImageSize, imageSize, isGrokImageModel, isOpenAiGptImageModel]);

    useEffect(() => {
        if (isLocalImageProvider(apiProviderId) && generateCount !== 1) setGenerateCount(1);
    }, [apiProviderId, generateCount]);

    useEffect(() => {
        if (apiProviderId === 'magicapi') {
            return;
        }

        if (isGrokImageModel && imageSize === '4K') {
            setImageSize('2K');
        }
    }, [apiProviderId, imageSize, isGrokImageModel]);

    useEffect(() => {
        if (grokUsesReferenceAspectRatio && showAspectRatioMenu) {
            setShowAspectRatioMenu(false);
        }
    }, [grokUsesReferenceAspectRatio, showAspectRatioMenu]);

    useEffect(() => {
        if (referenceImages.length <= maxReferenceImages) {
            return;
        }

        setReferenceImages((prev) => prev.slice(0, maxReferenceImages));
        syncPromptState(clampPromptReferenceTokens(promptInputRef.current?.getValue() ?? promptDraftRef.current, maxReferenceImages));
        setMentionQueryIfChanged(null);
    }, [maxReferenceImages, referenceImages.length, setMentionQueryIfChanged, syncPromptState]);

    const refreshRecentHistory = useCallback(() => {
        setRecentHistory(readImageGenerationHistory());
        setReferenceLibrary(getRecentReferenceLibrary());
    }, []);

    const refreshFavoriteReferences = useCallback(() => {
        setFavoriteReferences(readFavoriteReferenceImages());
    }, []);

    const incomingReferenceConnectors = useMemo(
        () => getIncomingReferenceConnectors(elementId, canvasElementList, canvasElementMap),
        [canvasElementList, canvasElementMap, elementId],
    );
    const connectorReferenceImages = useMemo(() => (
        resolveReferenceConnectorImages(elementId, canvasElementList, canvasElementMap)
    ), [canvasElementList, canvasElementMap, elementId]);
    const connectorReferenceConnectorIds = useMemo(() => incomingReferenceConnectors.map((connector) => connector.id), [incomingReferenceConnectors]);

    const mergeReferenceImages = useCallback((current: (File | string)[], incoming: (File | string)[]) => {
        const next = [...current];
        for (const candidate of incoming) {
            const duplicate = next.some((existing) => {
                if (typeof existing === 'string' && typeof candidate === 'string') {
                    return existing === candidate;
                }
                if (existing instanceof File && candidate instanceof File) {
                    return existing.name === candidate.name
                        && existing.size === candidate.size
                        && existing.lastModified === candidate.lastModified;
                }
                return false;
            });

            if (!duplicate) {
                next.push(candidate);
            }

            if (next.length >= maxReferenceImages) {
                break;
            }
        }

        return next.slice(0, maxReferenceImages);
    }, [maxReferenceImages]);

    useEffect(() => {
        if (connectorReferenceImages.length === 0) {
            return;
        }

        setReferenceImages((prev) => {
            const next = mergeReferenceImages(prev, connectorReferenceImages);
            if (next.length === prev.length && next.every((item, index) => item === prev[index])) {
                return prev;
            }
            return next;
        });
    }, [connectorReferenceImages, mergeReferenceImages]);

    const syncPromptMentionQuery = useCallback((nextPrompt: string, caretIndex: number) => {
        const queryKey = `${caretIndex}\u0000${nextPrompt}`;
        if (dismissedMentionQueryRef.current === queryKey) {
            setMentionQueryIfChanged(null);
            return;
        }
        dismissedMentionQueryRef.current = null;
        setMentionQueryIfChanged(resolveTextareaMentionQuery(nextPrompt, caretIndex, '@', { requireWhitespacePrefix: false, ignoredTokens: promptReferenceTokens }));
    }, [promptReferenceTokens, setMentionQueryIfChanged]);

    const syncPromptSelectionFromEditor = useCallback((selection: TextareaSelection, nextPrompt = promptDraftRef.current) => {
        promptSelectionRef.current = selection;
        if (!isPromptComposingRef.current) {
            syncPromptMentionQuery(nextPrompt, selection.start);
        }
    }, [syncPromptMentionQuery]);

    const handleImageSizeChange = useCallback((nextImageSize: ImageSize) => {
        setImageSize(nextImageSize);

        if (supportsOutputFormats) {
            setAspectRatio(resolveGeekNowImagePreset(nextImageSize, aspectRatio).aspectRatio);
        } else if (isOpenAiGptImageModel) {
            setAspectRatio(resolveOpenAiGptImageAspectRatio(nextImageSize, aspectRatio) as AspectRatio);
        }
    }, [aspectRatio, isOpenAiGptImageModel, supportsOutputFormats]);

    const flushPromptToElement = useCallback((nextPrompt?: string) => {
        const promptToPersist = nextPrompt ?? promptDraftRef.current;
        if (persistedPromptRef.current === promptToPersist) {
            return;
        }

        persistedPromptRef.current = promptToPersist;
        onElementChange?.(elementId, { savedPrompt: promptToPersist });
    }, [elementId, onElementChange]);

    useEffect(() => {
        return () => {
            flushPromptToElement();
        };
    }, [flushPromptToElement]);

    const handleInsertPromptReferenceToken = useCallback((mention: PromptReferenceMention) => {
        const editor = promptInputRef.current;
        const basePrompt = editor?.getValue() ?? promptDraftRef.current;
        const selection = editor?.getSelection() ?? promptSelectionRef.current;
        const activeQuery = selection.start === selection.end
            ? resolveTextareaMentionQuery(basePrompt, selection.start, '@', { requireWhitespacePrefix: false, ignoredTokens: promptReferenceTokens })
            : null;
        const insertedPrompt = insertTextAtSelection({
            value: basePrompt,
            selection,
            insertText: `${mention.token} `,
            replaceRange: activeQuery ? { start: activeQuery.start, end: activeQuery.end } : undefined,
            ensureSpacing: true,
        });
        const nextValue = insertedPrompt.nextValue;
        const nextSelection = insertedPrompt.nextSelection;

        promptSelectionRef.current = nextSelection;
        editor?.commitValue(nextValue, nextSelection);
        syncPromptState(nextValue);
        setMentionQueryIfChanged(null);
    }, [promptReferenceTokens, setMentionQueryIfChanged, syncPromptState]);

    const handlePromptChange = useCallback((nextPrompt: string, selection: TextareaSelection) => {
        promptSelectionRef.current = selection;
        syncPromptState(nextPrompt);
        if (!isPromptComposingRef.current) {
            syncPromptMentionQuery(nextPrompt, selection.start);
        }
    }, [syncPromptMentionQuery, syncPromptState]);

    const handlePromptSelectionChange = useCallback((selection: TextareaSelection) => {
        syncPromptSelectionFromEditor(selection, promptInputRef.current?.getValue() ?? promptDraftRef.current);
    }, [syncPromptSelectionFromEditor]);

    const handlePromptCompositionEnd = useCallback((_event: React.CompositionEvent<HTMLDivElement>, context: PromptMentionEditorContext) => {
        isPromptComposingRef.current = false;
        promptSelectionRef.current = context.selection;
        syncPromptState(context.value);
        syncPromptMentionQuery(context.value, context.selection.start);
    }, [syncPromptMentionQuery, syncPromptState]);

    const clearCanvasReferenceBinding = useCallback(() => {
        const sourceId = currentElement?.referenceImageId;
        if (sourceId) {
            dismissedCanvasReferenceSourceIdsRef.current.add(sourceId);
        }

        onElementChange?.(elementId, {
            referenceImageId: undefined,
            savedReferenceImage: undefined,
            savedReferenceImages: undefined,
            flowReferenceImages: undefined,
        });
    }, [currentElement?.referenceImageId, elementId, onElementChange]);

    const handleClearReferenceImages = useCallback(() => {
        connectorReferenceConnectorIds.forEach((connectorId) => onDeleteReferenceConnector?.(connectorId));
        syncPromptState(removeMentionTokens(promptInputRef.current?.getValue() ?? promptDraftRef.current, promptReferenceMentions.map((mention) => mention.token)));
        setReferenceImages([]);
        setMentionQueryIfChanged(null);
        clearCanvasReferenceBinding();
    }, [clearCanvasReferenceBinding, connectorReferenceConnectorIds, onDeleteReferenceConnector, promptReferenceMentions, setMentionQueryIfChanged, syncPromptState]);

    const handleRemoveReferenceImage = useCallback((index: number) => {
        const imageToRemove = referenceImages[index];
        if (typeof imageToRemove === 'string') {
            const connector = findIncomingReferenceConnectorForImage(elementId, canvasElementList, imageToRemove, canvasElementMap);
            if (connector) {
                onDeleteReferenceConnector?.(connector.id);
            }
        }
        syncPromptState(remapPromptReferenceTokensAfterRemoval(promptInputRef.current?.getValue() ?? promptDraftRef.current, index + 1));
        setReferenceImages((prev) => {
            const next = prev.filter((_, itemIndex) => itemIndex !== index);
            if (next.length === 0) {
                clearCanvasReferenceBinding();
            }
            return next;
        });
        setMentionQueryIfChanged(null);
    }, [canvasElementList, canvasElementMap, clearCanvasReferenceBinding, elementId, onDeleteReferenceConnector, referenceImages, setMentionQueryIfChanged, syncPromptState]);

    useImageGeneratorPanelPersistence({
        elementId,
        model,
        aspectRatio,
        generateCount,
        imageSize,
        quality,
        outputSettings: supportsOutputFormats ? outputSettings : undefined,
        referenceImages,
        onElementChange,
    });

    useEffect(() => {
        if (legacyReferenceMigratedRef.current || !currentElement) {
            return;
        }

        if (hasCurrentCanvasLegacyMigration(currentElement) || currentElement.savedReferenceImages || !currentElement.savedReferenceImage?.trim()) {
            legacyReferenceMigratedRef.current = true;
            return;
        }

        legacyReferenceMigratedRef.current = true;
        onElementChange?.(elementId, {
            savedReferenceImages: JSON.stringify([currentElement.savedReferenceImage.trim()]),
            savedReferenceImage: undefined,
            legacyMigrationVersion: CANVAS_LEGACY_MIGRATION_VERSION,
        });
    }, [currentElement, elementId, onElementChange]);

    useEffect(() => {
        const serializedReferences = currentElement?.savedReferenceImages
            ?? (currentElement?.savedReferenceImage ? JSON.stringify([currentElement.savedReferenceImage]) : undefined)
            ?? currentElement?.flowReferenceImages;
        if (!serializedReferences) {
            return;
        }

        try {
            const parsed = JSON.parse(serializedReferences);
            if (!Array.isArray(parsed)) {
                return;
            }

            const normalized = parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
            setReferenceImages((prev) => {
                if (
                    prev.length === normalized.length
                    && prev.every((item, index) => typeof item === 'string' && item === normalized[index])
                ) {
                    return prev;
                }

                return normalized;
            });
        } catch {
            // Ignore malformed persisted reference payloads.
        }
    }, [currentElement?.flowReferenceImages, currentElement?.savedReferenceImage, currentElement?.savedReferenceImages]);

    // Sync with workbench settings changes (reactive via useImageGenerationDefaults)
    useEffect(() => {
        const defaultsChanged = previousImageDefaultsRef.current !== imageDefaults;
        previousImageDefaultsRef.current = imageDefaults;
        if (!defaultsChanged) {
            return;
        }

        const menuModel = pendingMenuModelRef.current;
        pendingMenuModelRef.current = null;
        if (!currentElement?.selectedModel && !menuModel) {
            setModel(imageDefaults.model);
        }
        if (!currentElement?.selectedAspectRatio) {
            setAspectRatio(imageDefaults.aspectRatio);
        }
        if (typeof currentElement?.selectedGenerateCount !== 'number') {
            setGenerateCount(imageDefaults.generateCount);
        }
        if (!currentElement?.selectedImageSize) {
            setImageSize(imageDefaults.imageSize);
        }
        if (!currentElement?.selectedImageQuality) {
            setQuality(imageDefaults.quality);
        }
    }, [imageDefaults, currentElement?.selectedAspectRatio, currentElement?.selectedGenerateCount, currentElement?.selectedImageQuality, currentElement?.selectedImageSize, currentElement?.selectedModel]);

    useEffect(() => {
        if (!isRecovering) {
            setRecoveryTaskId(currentElement?.generatingTaskId || currentElement?.sourceGenerationTaskId || '');
        }
    }, [currentElement?.generatingTaskId, currentElement?.sourceGenerationTaskId, isRecovering]);

    useEffect(() => {
        refreshRecentHistory();
        return subscribeImageGenerationHistory(refreshRecentHistory);
    }, [refreshRecentHistory]);

    useEffect(() => {
        void migrateImageGenerationStorage();
    }, []);

    useEffect(() => {
        refreshFavoriteReferences();
        return subscribeFavoriteReferenceImages(refreshFavoriteReferences);
    }, [refreshFavoriteReferences]);

    // Auto-fill reference image from source
    useEffect(() => {
        const sourceId = currentElement?.referenceImageId;
        if (
            sourceId
            && !currentElement?.savedReferenceImages
            && !currentElement?.savedReferenceImage
            && !dismissedCanvasReferenceSourceIdsRef.current.has(sourceId)
        ) {
            const sourceImage = canvasElementMap.get(sourceId);
            if (sourceImage?.content) {
                setReferenceImages((prev) => (prev.length === 0 ? [sourceImage.content!] : prev));
            }
        }
    }, [canvasElementMap, currentElement?.referenceImageId, currentElement?.savedReferenceImage, currentElement?.savedReferenceImages]);

    useEffect(() => {
        if (currentElement?.type !== 'image-generator') {
            return;
        }

        const patch = buildGeneratorAspectRatioPatch(aspectRatio, currentElement, {
            fallbackWidth: 400,
            fallbackHeight: 400,
        });
        if (patch) {
            onElementChange?.(elementId, patch);
        }
    }, [aspectRatio, currentElement, elementId, onElementChange]);

    useClearGeneratorError(elementId, errorFromElement, onElementChange);

    const handleCanvasSelectionEvent = useCallback((detail: { imageContent?: string; sourceElementId?: string }) => {
        if (detail.imageContent) {
            setReferenceImages((prev) => mergeReferenceImages(prev, [detail.imageContent!]));
            const hasSameSourceConnector = detail.sourceElementId
                ? incomingReferenceConnectors.some((connector) => connector.connectorFrom === detail.sourceElementId)
                : false;
            if (detail.sourceElementId && !hasSameSourceConnector) {
                onCreateReferenceConnectorFromCanvasSelection?.(detail.sourceElementId, elementId);
            }
        }
    }, [elementId, incomingReferenceConnectors, mergeReferenceImages, onCreateReferenceConnectorFromCanvasSelection]);

    useCanvasImageSelectionEvent(elementId, handleCanvasSelectionEvent);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, context: PromptMentionEditorContext) => {
        const nativeEvent = e.nativeEvent as KeyboardEvent & { isComposing?: boolean };
        if (isPromptComposingRef.current || nativeEvent.isComposing || e.key === 'Process' || e.keyCode === 229) {
            return;
        }

        const livePrompt = context.value;
        const liveSelection = context.selection;
        promptSelectionRef.current = liveSelection;
        const liveMentionQuery = resolveTextareaMentionQuery(livePrompt, liveSelection.start, '@', { requireWhitespacePrefix: false, ignoredTokens: promptReferenceTokens });
        const liveMentionSuggestions = getPromptMentionSuggestions(promptReferenceMentions, liveMentionQuery);

        if (liveMentionQuery) {
            if (e.key === 'ArrowDown' && liveMentionSuggestions.length > 0) {
                e.preventDefault();
                setMentionActiveIndex((prev) => (prev + 1) % liveMentionSuggestions.length);
                return;
            }

            if (e.key === 'ArrowUp' && liveMentionSuggestions.length > 0) {
                e.preventDefault();
                setMentionActiveIndex((prev) => (prev - 1 + liveMentionSuggestions.length) % liveMentionSuggestions.length);
                return;
            }

            if (e.key === 'Escape') {
                e.preventDefault();
                dismissedMentionQueryRef.current = `${liveSelection.start}\u0000${livePrompt}`;
                setMentionQueryIfChanged(null);
                return;
            }

            if (e.key === 'Enter' && !e.shiftKey && liveMentionSuggestions.length > 0) {
                e.preventDefault();
                handleInsertPromptReferenceToken(liveMentionSuggestions[Math.max(0, Math.min(mentionActiveIndex, liveMentionSuggestions.length - 1))]);
                return;
            }
        }
    };

    const applyHistoryItem = useCallback((item: ImageGenerationHistoryItem) => {
        syncPromptState(item.prompt);
        setModel(item.model);
        setAspectRatio(item.aspectRatio);
        setImageSize(item.imageSize);
        setQuality(item.quality);
        setOutputSettings(normalizeImageOutputSettings(item));
        setGenerateCount(item.generateCount);
        setReferenceImages(item.referenceImages);
        setMentionQueryIfChanged(null);
        setErrorMsg(null);
    }, [setMentionQueryIfChanged, syncPromptState]);

    const handleApplyReferenceLibraryImage = useCallback((image: string) => {
        setReferenceImages((prev) => mergeReferenceImages(prev, [image]));
    }, [mergeReferenceImages]);

    const handleApplyProjectReference = useCallback((item: ProjectReferenceImageItem) => {
        setReferenceImages((prev) => mergeReferenceImages(prev, [item.image]));
        onUseProjectReferenceImage?.(item.id);
    }, [mergeReferenceImages, onUseProjectReferenceImage]);

    const buildFavoriteLabel = useCallback((seed?: string) => {
        const trimmed = seed?.trim();
        if (!trimmed) {
            return `常用参考 ${favoriteReferences.length + 1}`;
        }
        return trimmed.length > 18 ? `${trimmed.slice(0, 18)}...` : trimmed;
    }, [favoriteReferences.length]);

    const resolveReferenceImageValue = useCallback(async (value: File | string) => {
        if (typeof value === 'string') {
            if (isImageRef(value)) {
                const resolved = await getImageDataUrl(value);
                if (!resolved) {
                    throw new Error('参考图读取失败，请重新选择图片后再试。');
                }

                return await compressReferenceImageDataUrl(resolved, {
                    targetBytes: IMAGE_REFERENCE_TARGET_BYTES,
                });
            }

            if (isDataUrl(value)) {
                return await compressReferenceImageDataUrl(value, {
                    targetBytes: IMAGE_REFERENCE_TARGET_BYTES,
                });
            }

            return value;
        }

        return await compressReferenceImageDataUrl(await readFileAsDataUrl(value), {
            targetBytes: IMAGE_REFERENCE_TARGET_BYTES,
        });
    }, []);

    const handleSaveReferenceFavorite = useCallback(async (value: string, seedLabel?: string) => {
        try {
            const stored = isImageRef(value);
            // Keep the history and favorite entries linked to the same stored image.
            const image = stored ? value : await resolveReferenceImageValue(value);
            if (!image || (stored && !await getImageBlob(image))) {
                setErrorMsg('参考图读取失败');
                return;
            }
            const nextFavorites = await saveFavoriteReferenceImage(image, buildFavoriteLabel(seedLabel || promptInputRef.current?.getValue() || promptDraftRef.current));
            setFavoriteReferences(nextFavorites);
        } catch {
            setErrorMsg('收藏参考图失败');
        }
    }, [buildFavoriteLabel, resolveReferenceImageValue]);

    const handleApplyFavoriteReference = useCallback((item: FavoriteReferenceImageItem) => {
        setReferenceImages((prev) => mergeReferenceImages(prev, [item.image]));
        setFavoriteReferences(touchFavoriteReferenceImage(item.id));
    }, [mergeReferenceImages]);

    const handleStartRenameFavorite = useCallback((item: FavoriteReferenceImageItem) => {
        setEditingFavoriteId(item.id);
        setFavoriteLabelDraft(item.label);
    }, []);

    const handleCommitFavoriteRename = useCallback((id: string) => {
        setFavoriteReferences(renameFavoriteReferenceImage(id, favoriteLabelDraft));
        setEditingFavoriteId(null);
        setFavoriteLabelDraft('');
    }, [favoriteLabelDraft]);

    const handleDeleteFavorite = useCallback((id: string) => {
        setFavoriteReferences(removeFavoriteReferenceImage(id));
        if (editingFavoriteId === id) {
            setEditingFavoriteId(null);
            setFavoriteLabelDraft('');
        }
    }, [editingFavoriteId]);

    const formatHistoryTime = useCallback((timestamp: number) => {
        const deltaMs = Date.now() - timestamp;
        const deltaMinutes = Math.max(1, Math.round(deltaMs / 60000));
        if (deltaMinutes < 60) return `${deltaMinutes} 分钟前`;
        const deltaHours = Math.round(deltaMinutes / 60);
        if (deltaHours < 24) return `${deltaHours} 小时前`;
        const deltaDays = Math.round(deltaHours / 24);
        return `${deltaDays} 天前`;
    }, []);

    const handleGenerate = async () => {
        const livePrompt = promptInputRef.current?.getValue() ?? promptDraftRef.current;
        syncPromptState(livePrompt);
        const { materializedPrompt, invalidTokens } = resolvePromptReferenceMentions(livePrompt, promptReferenceMentions);
        if (invalidTokens.length > 0) {
            setErrorMsg(`提示词引用了不存在的参考图：${invalidTokens.join('、')}。请先上传对应参考图，或修改提示词。`);
            return;
        }

        setIsSubmitting(true);
        onSubmittingChange?.(elementId, true, { prompt: materializedPrompt, model, aspectRatio, imageSize, quality, generateCount: effectiveGenerateCount, ...(supportsOutputFormats ? outputSettings : {}) });
        setErrorMsg(null);
        let submissionAccepted = false;
        let submissionOutcome: 'succeeded' | 'failed' | 'interrupted' = 'failed';

        try {
            const referenceImageDataList: string[] = [];
            if (referenceImages.length > 0) {
                for (const img of referenceImages) {
                    const resolved = await resolveReferenceImageValue(img);
                    if (resolved) {
                        referenceImageDataList.push(resolved);
                    }
                }
            }

            const nextHistory = await appendImageGenerationHistory({
                prompt: livePrompt,
                model,
                aspectRatio,
                imageSize,
                quality,
                generateCount,
                referenceImages: referenceImageDataList,
                ...(supportsOutputFormats ? outputSettings : {}),
            });
            setRecentHistory(nextHistory);

            const baseBounds = {
                x: currentElement?.x ?? 200,
                y: currentElement?.y ?? 200,
                width: currentElement?.width ?? 400,
                height: currentElement?.height ?? 400,
            };
            const outputBounds = resolveGeneratorAspectRatioBounds(aspectRatio, baseBounds, {
                fallbackWidth: 400,
                fallbackHeight: 400,
            }) ?? baseBounds;
            const elX = outputBounds.x;
            const elY = outputBounds.y;
            const elW = outputBounds.width;
            const elH = outputBounds.height;
            const offsetX = elW + 20;
            const sharedElementState = {
                savedPrompt: livePrompt,
                selectedModel: model,
                selectedAspectRatio: aspectRatio,
                selectedImageSize: imageSize,
                selectedImageQuality: quality,
                selectedOutputFormat: supportsOutputFormats ? outputSettings.outputFormat : undefined,
                selectedFrameCount: outputSettings.frameCount,
                selectedFrameDurationMs: outputSettings.frameDurationMs,
                mediaWarning: undefined,
                selectedGenerateCount: generateCount,
                savedReferenceImages: referenceImageDataList.length > 0 ? JSON.stringify(referenceImageDataList) : undefined,
            };

            if (usesDomesticImageBatching) {
                const data = await requestImageGeneration({
                    prompt: materializedPrompt,
                    model,
                    aspectRatio,
                    imageSize,
                    quality,
                    generateCount,
                    referenceImages: referenceImageDataList.length > 0 ? referenceImageDataList : undefined,
                    ...(supportsOutputFormats ? outputSettings : {}),
                    preferDirect: true,
                    forceAsync: true,
                });

                submissionAccepted = true;

                if (data.status === 'pending' && data.taskId) {
                    onElementChange?.(elementId, {
                        ...createGeneratorTaskUpdate(data.taskId, 'image'),
                        generationResultIndex: 0,
                    });

                    for (let index = 1; index < generateCount; index += 1) {
                        onAddElement?.({
                            id: uuidv4(),
                            type: 'image-generator',
                            x: elX + offsetX * index,
                            y: elY,
                            width: elW,
                            height: elH,
                            ...createGeneratorTaskUpdate(data.taskId, 'image'),
                            generationResultIndex: index,
                            ...sharedElementState,
                        });
                    }

                    submissionOutcome = 'succeeded';
                    return;
                }

                const batchResults = (data.images && data.images.length > 0)
                    ? data.images
                    : [data.imageUrl, data.imageData].filter((value): value is string => typeof value === 'string' && value.trim().length > 0);

                if (batchResults.length === 0) {
                    throw new Error('图片生成未返回可用结果');
                }

                onGenerate({
                    imageUrl: batchResults[0],
                    taskId: typeof data.taskId === 'string' ? data.taskId : undefined,
                });

                for (let index = 1; index < batchResults.length; index += 1) {
                    onAddElement?.({
                        id: uuidv4(),
                        type: 'image',
                        x: elX + offsetX * index,
                        y: elY,
                        width: elW,
                        height: elH,
                        content: batchResults[index],
                        generationResultIndex: index,
                        sourceGenerationTaskId: typeof data.taskId === 'string' ? data.taskId : undefined,
                        sourceGenerationTaskType: typeof data.taskId === 'string' ? 'image' : undefined,
                        ...sharedElementState,
                    });
                }

                if (batchResults.length < generateCount) {
                    setErrorMsg(`${batchResults.length}/${generateCount} 张生成成功，部分结果未返回`);
                }

                submissionOutcome = 'succeeded';
                return;
            }

            const requests = Array.from({ length: effectiveGenerateCount }, async () => {
                return await runImageGenerationFlow({
                    prompt: materializedPrompt,
                    model,
                    aspectRatio,
                    imageSize,
                    quality,
                    referenceImages: referenceImageDataList.length > 0 ? referenceImageDataList : undefined,
                    ...(supportsOutputFormats ? outputSettings : {}),
                    preferDirect: true,
                    forceAsync: true,
                });
            });

            const results = await Promise.allSettled(requests);
            debugLog('[ImageGen] All responses:', results);

            let firstHandled = false;
            let errorCount = 0;
            for (let i = 0; i < results.length; i++) {
                const result = results[i];
                if (result.status === 'rejected') {
                    errorCount++;
                    console.error(`[ImageGen] Request ${i + 1} failed:`, result.reason);
                    continue;
                }

                const data = result.value;

                if (!firstHandled) {
                    // 第一张：替换当前生成器元素
                    firstHandled = true;
                    submissionAccepted = true;
                    if (data.status === 'completed') {
                        onGenerate({ imageUrl: data.imageUrl, taskId: data.taskId });
                    } else {
                        onElementChange?.(elementId, createGeneratorTaskUpdate(data.taskId, 'image'));
                    }
                } else {
                    // 第 2~N 张：在旁边创建新元素
                    const newId = uuidv4();
                    if (data.status === 'completed') {
                        onAddElement?.({
                            id: newId,
                            type: 'image',
                            x: elX + offsetX * i,
                            y: elY,
                            width: elW,
                            height: elH,
                            content: data.imageUrl,
                            sourceGenerationTaskId: typeof data.taskId === 'string' ? data.taskId : undefined,
                            sourceGenerationTaskType: typeof data.taskId === 'string' ? 'image' : undefined,
                            ...sharedElementState,
                        });
                    } else {
                        onAddElement?.({
                            id: newId,
                            type: 'image-generator',
                            x: elX + offsetX * i,
                            y: elY,
                            width: elW,
                            height: elH,
                            ...createGeneratorTaskUpdate(data.taskId, 'image'),
                            ...sharedElementState,
                        });
                    }
                }
            }

            if (errorCount === effectiveGenerateCount) {
                const firstErr = results.find(r => r.status === 'rejected') as PromiseRejectedResult;
                throw firstErr.reason instanceof Error ? firstErr.reason : new Error('全部生成失败');
            } else if (errorCount > 0) {
                setErrorMsg(`${effectiveGenerateCount - errorCount}/${effectiveGenerateCount} 张生成成功，${errorCount} 张失败`);
            }

            submissionOutcome = 'succeeded';
        } catch (error) {
            const isInterrupted = !submissionAccepted && isRecoverableGenerationSubmissionError(error);
            const classifiedMessage = classifyGenerationError('image', error);
            submissionOutcome = isInterrupted ? 'interrupted' : 'failed';
            (isInterrupted ? console.warn : console.error)('[ImageGen] Error:', error);
            setErrorMsg(isInterrupted ? withSubmissionRecoveryHint(classifiedMessage) : classifiedMessage);
        } finally {
            setIsSubmitting(false);
            onSubmittingChange?.(elementId, false, undefined, { outcome: submissionOutcome });
        }
    };

    const handleRecoverTask = async () => {
        const taskId = recoveryTaskId.trim();
        if (!taskId || !onRecoverTask) {
            setErrorMsg('请输入有效的 task_id');
            return;
        }

        setIsRecovering(true);
        setErrorMsg(null);
        try {
            await onRecoverTask(elementId, taskId);
        } catch (error) {
            setErrorMsg(error instanceof Error ? error.message : '任务恢复失败');
        } finally {
            setIsRecovering(false);
        }
    };

    const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            const newFiles = Array.from(e.target.files).slice(0, Math.max(0, maxReferenceImages - referenceImages.length));
            if (newFiles.length > 0) {
                setReferenceImages((prev) => mergeReferenceImages(prev, newFiles));
            }
            e.target.value = '';
        }
    };

    const hasResources = projectReferenceImages.length + favoriteReferences.length + recentHistory.length + referenceLibrary.length > 0;
    const canAddMoreImages = referenceImages.length < maxReferenceImages;
    const referencePreviewItems = useMemo(() => buildImageReferencePreviewItems(referenceImages), [referenceImages]);
    const panelScale = resolveFloatingPanelScale(style?.transform);
    useCanvasFloatingPanelFollower({
        panelRef,
        anchorElement,
        visualViewportRef,
        enabled: !showExpandedPromptEditor,
        panelScale,
        fallbackPanelWidth: 620,
        aboveGap: 64,
        margin: GENERATOR_VIEWPORT_MARGIN,
        marginLeft: getGeneratorLeftMargin,
        marginTop: 64,
    });
    const panelPositionClassName = useMemo(() => buildFloatingPanelPositionClassName('image-generator-panel-position', elementId), [elementId]);
    const panelPositionCss = useMemo(() => showExpandedPromptEditor
        ? `
.${panelPositionClassName} {
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    transform-origin: center center;
}
`
        : `${buildFloatingPanelPositionCss(panelPositionClassName, style)}
.${panelPositionClassName} {
    max-width: calc((100vw - ${GENERATOR_VIEWPORT_MARGIN * 2}px) / ${panelScale});
}
@media (min-width: ${GENERATOR_WIDE_BREAKPOINT}px) {
    .${panelPositionClassName} {
        max-width: calc((100vw - ${GENERATOR_LEFT_MARGIN + GENERATOR_VIEWPORT_MARGIN}px) / ${panelScale});
    }
}
`, [panelPositionClassName, panelScale, showExpandedPromptEditor, style]);

    // Transforms isolate child menus, so raise the whole panel while an overlay is open.
    const hasOpenOverlay = showModelMenu || showAspectRatioMenu || (showResourceLibrary && hasResources)
        || showSettingsPanel || showRecoveryPanel || showAddImageMenu || !!mentionQuery;
    const panelLayerClassName = showExpandedPromptEditor ? 'z-[220]' : hasOpenOverlay ? 'z-[210]' : 'z-[130]';
    useCanvasPopoverBounds(panelRef, hasOpenOverlay && !showExpandedPromptEditor);

    return (
        <>
        <style>{panelPositionCss}</style>
        <div
            className={`${panelPositionClassName} canvas-theme-panel-elevated ${panelLayerClassName} ${showExpandedPromptEditor ? 'generator-panel-expanded fixed !w-[calc(100vw-24px)] max-w-[940px] !max-h-[calc(100vh-24px)] overflow-y-auto rounded-[22px]' : 'absolute w-[620px] rounded-[20px]'}`}
            data-testid="image-generator-panel"
            data-overlay-open={hasOpenOverlay ? 'true' : 'false'}
            ref={panelRef}
            onKeyDown={(e) => {
                e.stopPropagation();
            }}
            onMouseDown={(e) => {
                e.stopPropagation();
                const target = e.target as HTMLElement;
                const isInsidePopover = target.closest('[data-popover-menu]');
                if (!isInsidePopover) {
                    closeAllMenus();
                }
            }}
        >
            {/* Hidden file input */}
            <input
                type="file"
                ref={fileInputRef}
                className="hidden"
                accept="image/*"
                multiple
                aria-label="上传参考图片"
                onChange={handleFileSelect}
            />

            <ImageGeneratorPromptComposer
                promptInputRef={promptInputRef}
                prompt={prompt}
                isGenerating={isGenerating}
                referencePreviewItems={referencePreviewItems}
                canAddMoreImages={canAddMoreImages}
                confirmClear={confirmClear}
                showAddImageMenu={showAddImageMenu}
                mentionQuery={mentionQuery}
                mentionSuggestions={mentionSuggestions}
                mentionActiveIndex={mentionActiveIndex}
                referencedMentions={referencedMentions}
                hasPromptReferenceMentions={promptReferenceMentions.length > 0}
                onPromptChange={handlePromptChange}
                onPromptKeyDown={handleKeyDown}
                onPromptSelectionChange={handlePromptSelectionChange}
                onPromptCompositionStart={() => { isPromptComposingRef.current = true; }}
                onPromptCompositionEnd={handlePromptCompositionEnd}
                onPromptBlur={() => {
                    const latestPrompt = promptInputRef.current?.getValue() ?? promptDraftRef.current;
                    syncPromptState(latestPrompt);
                    flushPromptToElement(latestPrompt);
                    window.setTimeout(() => setMentionQueryIfChanged(null), 120);
                }}
                onToggleAddImageMenu={() => {
                    const next = !showAddImageMenu;
                    closeAllMenus();
                    setShowAddImageMenu(next);
                }}
                onClearReferences={() => {
                    if (confirmClear) {
                        handleClearReferenceImages();
                        setConfirmClear(false);
                    } else {
                        setConfirmClear(true);
                        setTimeout(() => setConfirmClear(false), 2000);
                    }
                }}
                onRemoveReferenceImage={handleRemoveReferenceImage}
                onUploadImage={() => { fileInputRef.current?.click(); setShowAddImageMenu(false); }}
                onSelectFromCanvas={() => { setShowAddImageMenu(false); onRequestCanvasSelect?.(); }}
                onApplyMention={handleInsertPromptReferenceToken}
                isPromptExpanded={showExpandedPromptEditor}
                onExpandPrompt={() => {
                    closeAllMenus();
                    setShowExpandedPromptEditor((value) => !value);
                }}
            />

            {isGrokImageModel && (
                <div className="px-3 pb-2">
                    <div className="canvas-warning-surface rounded-xl px-3 py-2 text-[11px] leading-relaxed">
                        {grokUsesReferenceAspectRatio
                            ? 'Grok 携带参考图时会按参考图原始比例生成；当前请求只发送官方字段 aspect_ratio + resolution。'
                            : 'Grok 当前只发送官方字段 aspect_ratio + resolution；resolution 仅支持 1K/2K，最终仍以上游实际返回为准。'}
                    </div>
                </div>
            )}

            <GeneratorStatusSection
                kind="image"
                state={statusState}
                error={errorFromElement || errorMsg}
                onClearError={() => setErrorMsg(null)}
            />

            <ImageGeneratorFooterControls
                models={modelMenuOptions}
                model={model}
                providerId={apiProviderId}
                showModelMenu={showModelMenu}
                showSettingsPanel={showSettingsPanel}
                resourceLibrary={hasResources && (
                    <ImageGeneratorResourceLibrary
                        isOpen={showResourceLibrary}
                        generatorRef={panelRef}
                        panelRef={resourceLibraryRef}
                        projectReferenceImages={projectReferenceImages}
                        favoriteReferences={favoriteReferences}
                        recentHistory={recentHistory}
                        referenceLibrary={referenceLibrary}
                        referenceImages={referenceImages}
                        maxReferenceImages={maxReferenceImages}
                        editingFavoriteId={editingFavoriteId}
                        favoriteLabelDraft={favoriteLabelDraft}
                        isGenerating={isGenerating}
                        onToggle={() => {
                            const next = !showResourceLibrary;
                            closeAllMenus();
                            setShowResourceLibrary(next);
                        }}
                        onFavoriteLabelDraftChange={setFavoriteLabelDraft}
                        onApplyProjectReference={handleApplyProjectReference}
                        onApplyFavoriteReference={handleApplyFavoriteReference}
                        onStartRenameFavorite={handleStartRenameFavorite}
                        onCommitFavoriteRename={handleCommitFavoriteRename}
                        onDeleteFavorite={handleDeleteFavorite}
                        onApplyHistoryItem={item => {
                            applyHistoryItem(item);
                            setShowResourceLibrary(false);
                            promptInputRef.current?.focus();
                        }}
                        onClearHistory={() => {
                            clearImageGenerationHistory();
                            setRecentHistory([]);
                            setReferenceLibrary([]);
                            if (projectReferenceImages.length === 0 && favoriteReferences.length === 0) setShowResourceLibrary(false);
                        }}
                        onApplyReferenceLibraryImage={handleApplyReferenceLibraryImage}
                        onSaveReferenceFavorite={(value, seedLabel) => void handleSaveReferenceFavorite(value, seedLabel)}
                        formatHistoryTime={formatHistoryTime}
                    />
                )}
                showRecoveryPanel={showRecoveryPanel}
                canRecoverTask={!!onRecoverTask}
                recoveryTaskId={recoveryTaskId}
                isGenerating={isGenerating}
                isRecovering={isRecovering}
                submitDisabled={!hasPromptContent || isGenerating}
                submitLabel={statusState.buttonLabel}
                supportsOutputFormats={supportsOutputFormats}
                outputSettings={outputSettings}
                onOutputSettingsChange={(patch: ImageOutputSettings) => setOutputSettings(current => ({ ...current, ...patch }))}
                isOpenAiGptImageModel={isOpenAiGptImageModel}
                imageSize={imageSize}
                quality={quality}
                displayedAspectRatio={isGifOutput ? '自动' : displayedAspectRatio}
                generateCount={generateCount}
                singleImageOnly={isGifOutput || (getLocalImageModel(model)?.maxGenerateCount === 1 && isLocalImageProvider(apiProviderId))}
                aspectRatio={aspectRatio}
                settingsSummary={isGifOutput ? `GIF · ${outputSettings.frameCount} 帧 · ${outputSettings.frameDurationMs}ms` : settingsSummary}
                availableImageSizes={availableImageSizes}
                availableImageQualities={availableImageQualities}
                availableAspectRatios={availableAspectRatios}
                grokUsesReferenceAspectRatio={grokUsesReferenceAspectRatio}
                onToggleModelMenu={() => { const next = !showModelMenu; closeAllMenus(); setShowModelMenu(next); }}
                onModelChange={(nextModel) => selectModelAndProvider(getLocalImageModel(nextModel) ? LOCAL_IMAGE_PROVIDER_ID : apiProviderId, nextModel)}
                onProviderChange={(nextProviderId) => {
                    const providerModels = getImageModelOptionsForProvider(nextProviderId);
                    const preferredModel = getImageGenerationDefaults(nextProviderId).model;
                    const nextModel = providerModels.find((item) => item === preferredModel) || providerModels[0];
                    if (nextModel) selectModelAndProvider(nextProviderId, nextModel);
                }}
                onToggleSettings={() => { const next = !showSettingsPanel; closeAllMenus(); setShowSettingsPanel(next); }}
                onImageSizeChange={handleImageSizeChange}
                onAspectRatioChange={setAspectRatio}
                onQualityChange={setQuality}
                onGenerateCountChange={setGenerateCount}
                onToggleRecovery={() => { const next = !showRecoveryPanel; closeAllMenus(); setShowRecoveryPanel(next); }}
                onTaskIdChange={setRecoveryTaskId}
                onRecover={() => void handleRecoverTask()}
                onSubmit={() => {
                    const latestPrompt = promptInputRef.current?.getValue() ?? promptDraftRef.current;
                    if (latestPrompt.trim() && !isGenerating) {
                        void handleGenerate();
                    }
                }}
            />
        </div>
        </>
    );
}
