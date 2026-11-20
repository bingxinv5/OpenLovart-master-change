import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Download, Trash2, Wand2, Copy, X, Send, Eye, EyeOff, Lock, Unlock, Wrench, LayoutGrid, Check, LibraryBig, BookmarkPlus, Maximize2, Crop, PencilLine, Grid3X3 } from 'lucide-react';
import type { CanvasElement, CanvasElementExportFormat, CanvasMediaSaveMode } from './canvas-types';
import { ExportMenu } from './ExportMenu';
import { getAuxiliaryExportElement, getRequestedSizeExportLabel } from './export-format-options';
import { WorkbenchImage } from './WorkbenchImage';
import { getCanvasImageTool } from '@/lib/canvas-tools';
import type { ProjectReferenceImageItem } from '@/lib/project-reference-library';
import { validateStoryboardDuration, validateStoryboardShotCode } from '@/lib/storyboard-utils';
import { getMediaToolbarDimensions } from '@/lib/canvas-media-dimensions';
import { mockupTemplates, bgOptions, parseSavedReferenceImages } from './toolbar-actions';
import { StableColorInput } from './canvas-ui-utils';
import { buildFloatingPanelPositionClassName } from './floating-panel-position';
import { ExpandedPromptEditorDialog } from './ExpandedPromptEditorDialog';
import { ContextImagePopover, type ContextImageAction } from './ContextImagePopover';
import {
    ReferenceMediaLightbox,
    ReferenceThumbnailHoverPreview,
    useReferenceThumbnailHoverPreview,
    type ReferenceMediaPreviewSource,
} from './ReferenceMediaPreview';

// mockupTemplates, bgOptions, parseSavedReferenceImages — imported from toolbar-actions

const splitStoryboardTool = getCanvasImageTool('split-storyboard');
const cropImageTool = getCanvasImageTool('crop-image');
const annotateImageTool = getCanvasImageTool('annotate-image');

const PRESET_GROUPS = [
    { id: 'background', label: '背景', options: bgOptions },
    { id: 'mockup', label: '样机', options: mockupTemplates },
    { id: 'common', label: '常用', options: ['加上墨镜', '变成水彩画风格', '添加文字水印', '增强画质'].map((prompt) => ({ id: prompt, label: prompt, prompt })) },
] as const;
const EMPTY_PROJECT_REFERENCES: ProjectReferenceImageItem[] = [];
const MAX_PROJECT_REFERENCES = 8;

function sanitizeToolbarCssColor(value: string) {
    const color = value.trim();
    return /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : '#9CA3AF';
}

interface ContextToolbarProps {
    element: CanvasElement;
    onUpdate: (id: string, updates: Partial<CanvasElement>) => void;
    onStoryboardSaved?: (id: string) => void;
    storyboardAutoAdvanceEnabled?: boolean;
    onDelete: (id: string) => void;
    onCopy?: (element: CanvasElement) => void;
    onDownload?: (element: CanvasElement, format?: CanvasElementExportFormat, mode?: CanvasMediaSaveMode) => void;
    projectReferenceImages?: ProjectReferenceImageItem[];
    onUseProjectReferenceImage?: (id: string) => void;
    onSaveAsProjectReference?: (element: CanvasElement) => void;
    onAiEdit?: (element: CanvasElement, prompt: string) => void;
    onRecoverTask?: (elementId: string, taskId: string) => Promise<void>;
    onReplaceBackground?: (element: CanvasElement, prompt: string) => void;
    onMockup?: (element: CanvasElement, templateId: string) => void;
    onAnnotateImage?: (element: CanvasElement) => void;
    onCropImage?: (element: CanvasElement) => void;
    onSplitStoryboard?: (element: CanvasElement) => void;
    onStoryboardPlanFromImage?: (element: CanvasElement) => void;
    onConnectFlow?: (element: CanvasElement) => void;
    onSendToChat?: (element: CanvasElement) => void;
    onToggleHidden?: (element: CanvasElement) => void;
    onToggleLocked?: (element: CanvasElement) => void;
    onOverlayVisibilityChange?: (visible: boolean) => void;
    rightWorkbenchOffset?: number;
}

// parseSavedReferenceImages — imported from toolbar-actions

export function ContextToolbar({ element, onUpdate, onStoryboardSaved, storyboardAutoAdvanceEnabled = false, onDelete, onCopy, onDownload, projectReferenceImages, onUseProjectReferenceImage, onSaveAsProjectReference, onAiEdit, onRecoverTask, onAnnotateImage, onCropImage, onSplitStoryboard, onStoryboardPlanFromImage, onConnectFlow, onSendToChat, onToggleHidden, onToggleLocked, onOverlayVisibilityChange, rightWorkbenchOffset }: ContextToolbarProps) {
    const stateKey = [
        element.id,
        element.savedPrompt || '',
        element.generatingTaskId || '',
        element.sourceGenerationTaskId || '',
        element.generatingError || '',
        element.storyboardShotCode || '',
        element.storyboardSceneType || '',
        element.storyboardCameraMove || '',
        element.storyboardDuration || '',
        element.storyboardNote || '',
    ].join('::');

    return (
        <ContextToolbarContent
            key={stateKey}
            element={element}
            onUpdate={onUpdate}
            onStoryboardSaved={onStoryboardSaved}
            storyboardAutoAdvanceEnabled={storyboardAutoAdvanceEnabled}
            onDelete={onDelete}
            onCopy={onCopy}
            onDownload={onDownload}
            projectReferenceImages={projectReferenceImages}
            onUseProjectReferenceImage={onUseProjectReferenceImage}
            onSaveAsProjectReference={onSaveAsProjectReference}
            onAiEdit={onAiEdit}
            onRecoverTask={onRecoverTask}
            onAnnotateImage={onAnnotateImage}
            onCropImage={onCropImage}
            onSplitStoryboard={onSplitStoryboard}
            onStoryboardPlanFromImage={onStoryboardPlanFromImage}
            onConnectFlow={onConnectFlow}
            onSendToChat={onSendToChat}
            onToggleHidden={onToggleHidden}
            onToggleLocked={onToggleLocked}
            onOverlayVisibilityChange={onOverlayVisibilityChange}
            rightWorkbenchOffset={rightWorkbenchOffset}
        />
    );
}

function ContextToolbarContent({ element, onUpdate, onStoryboardSaved, storyboardAutoAdvanceEnabled = false, onDelete, onCopy, onDownload, projectReferenceImages = EMPTY_PROJECT_REFERENCES, onUseProjectReferenceImage, onSaveAsProjectReference, onAiEdit, onRecoverTask, onAnnotateImage, onCropImage, onSplitStoryboard, onStoryboardPlanFromImage, onSendToChat, onToggleHidden, onToggleLocked, onOverlayVisibilityChange, rightWorkbenchOffset = 0 }: ContextToolbarProps) {
    const [imagePopover, setImagePopover] = useState<ContextImageAction | null>(null);
    const [showDownloadMenu, setShowDownloadMenu] = useState(false);
    const [editDetails, setEditDetails] = useState<'presets' | 'recovery' | null>(null);
    const [presetGroup, setPresetGroup] = useState<(typeof PRESET_GROUPS)[number]>(PRESET_GROUPS[0]);
    const [showExpandedEditPrompt, setShowExpandedEditPrompt] = useState(false);
    const [editPrompt, setEditPrompt] = useState(() => element.savedPrompt || '');
    const [referenceLightboxId, setReferenceLightboxId] = useState<string | null>(null);
    const [recoveryTaskId, setRecoveryTaskId] = useState(() => element.generatingTaskId || element.sourceGenerationTaskId || '');
    const [recoverError, setRecoverError] = useState<string | null>(null);
    const [isRecovering, setIsRecovering] = useState(false);
    const [storyboardFields, setStoryboardFields] = useState(() => ({
        shotCode: element.storyboardShotCode || '',
        sceneType: element.storyboardSceneType || '',
        cameraMove: element.storyboardCameraMove || '',
        duration: element.storyboardDuration || '',
        note: element.storyboardNote || '',
    }));
    const [storyboardHint, setStoryboardHint] = useState('');
    const hasOpenOverlay = imagePopover !== null || showDownloadMenu;
    const showEditInput = imagePopover === 'edit';
    const showReferenceMenu = imagePopover === 'references';
    const canRecoverTask = element.type === 'image' && !!onRecoverTask;
    const mediaToolbarRef = useRef<HTMLDivElement>(null);
    const downloadMenuRef = useRef<HTMLDivElement>(null);
    const editInputRef = useRef<HTMLTextAreaElement>(null);
    const referenceClickTimerRef = useRef<number | null>(null);
    const {
        preview: referenceHoverPreview,
        schedulePreviewOpen: scheduleReferencePreviewOpen,
        schedulePreviewClose: scheduleReferencePreviewClose,
        closePreview: closeReferenceHoverPreview,
    } = useReferenceThumbnailHoverPreview();

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (!(event.target instanceof Element)) return;
            const target = event.target;
            if (imagePopover && imagePopover !== 'edit') {
                const control = target.closest(`[data-context-action="${imagePopover}"], [data-context-popover="${imagePopover}"]`);
                if (!control || !mediaToolbarRef.current?.contains(control)) setImagePopover(null);
            }
            if (downloadMenuRef.current && !downloadMenuRef.current.contains(target)) setShowDownloadMenu(false);
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [imagePopover]);

    const toggleImagePopover = (action: ContextImageAction) => {
        if (action === 'edit' && !showEditInput) {
            setEditPrompt(element.savedPrompt || '');
            setEditDetails(null);
        }
        setShowDownloadMenu(false);
        setImagePopover(imagePopover === action ? null : action);
    };

    // Focus edit input when shown.
    useEffect(() => {
        if (showEditInput) {
            requestAnimationFrame(() => {
                if (editInputRef.current) {
                    editInputRef.current.focus();
                    // Place cursor at end
                    const len = editInputRef.current.value.length;
                    editInputRef.current.setSelectionRange(len, len);
                }
            });
        }
    }, [showEditInput]);

    useEffect(() => {
        if (!isRecovering) {
            setRecoveryTaskId(element.generatingTaskId || element.sourceGenerationTaskId || '');
        }
    }, [element.generatingTaskId, element.sourceGenerationTaskId, isRecovering]);

    useEffect(() => {
        onOverlayVisibilityChange?.(hasOpenOverlay);
        return () => {
            if (hasOpenOverlay) onOverlayVisibilityChange?.(false);
        };
    }, [hasOpenOverlay, onOverlayVisibilityChange]);

    // ========== Handlers ==========
    const handleCopy = () => {
        onCopy?.(element);
    };

    const handleDownload = (format: CanvasElementExportFormat = 'original', mode: CanvasMediaSaveMode = 'download') => {
        onDownload?.(element, format, mode);
        setShowDownloadMenu(false);
    };
    const handleDownloadAuxiliary = (index: number) => {
        const auxiliary = getAuxiliaryExportElement(element, index);
        if (auxiliary) onDownload?.(auxiliary, 'original', 'download');
        setShowDownloadMenu(false);
    };

    const [selectedReferenceImages, setSelectedReferenceImages] = useState<string[]>(() => parseSavedReferenceImages(element.savedReferenceImages));
    const selectedReferenceCount = selectedReferenceImages.length;
    const canOpenReferenceMenu = projectReferenceImages.length > 0 || selectedReferenceCount > 0;
    const projectReferencePreviewItems = useMemo<ReferenceMediaPreviewSource[]>(() => projectReferenceImages.map((item) => ({
        id: item.id,
        title: item.label,
        content: item.image,
        kind: 'image' as const,
    })), [projectReferenceImages]);
    const referenceLightboxIndex = referenceLightboxId === null ? -1 : projectReferencePreviewItems.findIndex((item) => item.id === referenceLightboxId);
    const isSavedAsProjectReference = element.type === 'image' && !!element.content && projectReferenceImages.some((item) => item.image === element.content);

    useEffect(() => {
        setSelectedReferenceImages(parseSavedReferenceImages(element.savedReferenceImages));
    }, [element.id, element.savedReferenceImages]);

    useEffect(() => {
        if (!showReferenceMenu) {
            closeReferenceHoverPreview();
            return;
        }
        return () => {
            if (referenceClickTimerRef.current !== null) {
                window.clearTimeout(referenceClickTimerRef.current);
                referenceClickTimerRef.current = null;
            }
        };
    }, [closeReferenceHoverPreview, showReferenceMenu]);

    const handleToggleProjectReference = (item: ProjectReferenceImageItem) => {
        const alreadySelected = selectedReferenceImages.includes(item.image);
        if (!alreadySelected && selectedReferenceCount >= MAX_PROJECT_REFERENCES) return;

        const nextReferenceImages = alreadySelected
            ? selectedReferenceImages.filter((image) => image !== item.image)
            : [...selectedReferenceImages, item.image];
        setSelectedReferenceImages(nextReferenceImages);

        const references = nextReferenceImages.length > 0 ? JSON.stringify(nextReferenceImages) : undefined;
        onUpdate(element.id, { savedReferenceImages: references, flowReferenceImages: references });
        if (!alreadySelected) onUseProjectReferenceImage?.(item.id);
    };

    const clearReferenceClickTimer = () => {
        if (referenceClickTimerRef.current !== null) {
            window.clearTimeout(referenceClickTimerRef.current);
            referenceClickTimerRef.current = null;
        }
    };

    const scheduleToggleProjectReference = (item: ProjectReferenceImageItem) => {
        clearReferenceClickTimer();
        referenceClickTimerRef.current = window.setTimeout(() => {
            handleToggleProjectReference(item);
            referenceClickTimerRef.current = null;
        }, 180);
    };

    const openProjectReferenceLightbox = (item: ProjectReferenceImageItem) => {
        clearReferenceClickTimer();
        closeReferenceHoverPreview();
        setReferenceLightboxId(item.id);
    };

    const handleClearProjectReferences = () => {
        clearReferenceClickTimer();
        setSelectedReferenceImages([]);
        onUpdate(element.id, { savedReferenceImages: undefined, flowReferenceImages: undefined });
    };

    const getElementWithCurrentProjectReferences = () => {
        const savedReferenceImages = selectedReferenceImages.length > 0 ? JSON.stringify(selectedReferenceImages) : undefined;
        onUpdate(element.id, { savedReferenceImages });
        return {
            ...element,
            savedReferenceImages,
        };
    };

    const isLocked = !!element.locked;
    const isHidden = !!element.hidden;
    const canSendToChat = element.type === 'image' && !!element.content;
    const canOpenExportMenu = (element.type === 'image' || element.type === 'video') && !!element.content;
    const exportMenuKind = element.type === 'video' ? 'video' : 'image';

    const handleAiEditSubmit = () => {
        if (!editPrompt.trim()) return;
        onAiEdit?.(getElementWithCurrentProjectReferences(), editPrompt.trim());
        setRecoverError(null);
        setImagePopover(null);
    };

    const handleAiPresetSelect = (prompt: string) => {
        setEditPrompt(prompt);
        setRecoverError(null);
        requestAnimationFrame(() => {
            editInputRef.current?.focus();
        });
    };

    const handleRecoverTask = async () => {
        const taskId = recoveryTaskId.trim();
        if (!taskId || !onRecoverTask || isRecovering) {
            return;
        }

        setIsRecovering(true);
        setRecoverError(null);
        try {
            await onRecoverTask(element.id, taskId);
            setImagePopover((active) => active === 'edit' ? null : active);
        } catch (error) {
            setRecoverError(error instanceof Error ? error.message : '任务恢复失败');
        } finally {
            setIsRecovering(false);
        }
    };

    const storyboardShotCodeError = validateStoryboardShotCode(storyboardFields.shotCode);
    const storyboardDurationError = validateStoryboardDuration(storyboardFields.duration);
    const hasStoryboardValues = !!(
        element.storyboardShotCode?.trim()
        || element.storyboardSceneType?.trim()
        || element.storyboardCameraMove?.trim()
        || element.storyboardDuration?.trim()
        || element.storyboardNote?.trim()
    );

    const applyStoryboardFields = () => {
        if (storyboardShotCodeError || storyboardDurationError) {
            setStoryboardHint('请先修正镜头号或时长格式。');
            return;
        }

        onUpdate(element.id, {
            storyboardShotCode: storyboardFields.shotCode.trim() || undefined,
            storyboardSceneType: storyboardFields.sceneType.trim() || undefined,
            storyboardCameraMove: storyboardFields.cameraMove.trim() || undefined,
            storyboardDuration: storyboardFields.duration.trim() || undefined,
            storyboardNote: storyboardFields.note.trim() || undefined,
        });
        onStoryboardSaved?.(element.id);
        setStoryboardHint('已写入当前图片的分镜字段。');
    };

    const availableImageTools: Array<{ key: string; tool: ReturnType<typeof getCanvasImageTool>; Icon: typeof Crop; run: () => void }> = [];
    if (element.type === 'image') {
        if (onCropImage) {
            availableImageTools.push({ key: cropImageTool.id, tool: cropImageTool, Icon: Crop, run: () => onCropImage(element) });
        }
        if (onAnnotateImage) {
            availableImageTools.push({ key: annotateImageTool.id, tool: annotateImageTool, Icon: PencilLine, run: () => onAnnotateImage(element) });
        }
        if (onSplitStoryboard) {
            availableImageTools.push({ key: splitStoryboardTool.id, tool: splitStoryboardTool, Icon: Grid3X3, run: () => onSplitStoryboard(element) });
        }
    }

    // Frame elements have their own inline toolbar in CanvasArea, skip here
    if (element.type === 'frame') return null;

    // 针对图片和视频元素显示特殊的工具栏
    if (element.type === 'image' || element.type === 'video') {
        const mediaToolbarDimensions = getMediaToolbarDimensions(element);
        return (
            <div ref={mediaToolbarRef} className="relative pointer-events-none">
                <div
                    data-context-actions
                    className="canvas-context-actions pointer-events-none workbench-panel rounded-[16px] p-1.5 flex items-center gap-1 whitespace-nowrap"
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    {/* 图片尺寸显示 */}
                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-slate-700">{mediaToolbarDimensions.width}<span className="text-slate-400">×</span>{mediaToolbarDimensions.height}</span>
                    </div>

                    <div className="w-px h-5 bg-slate-200/60" />

                    {canOpenReferenceMenu && (
                        <button
                            type="button"
                            data-testid="context-project-reference-button"
                            data-context-action="references"
                            data-filled={selectedReferenceCount > 0}
                            aria-expanded={showReferenceMenu}
                            onClick={() => toggleImagePopover('references')}
                            className="canvas-context-action relative"
                            title="项目参考库"
                        >
                            <LibraryBig size={16} />
                            {selectedReferenceCount > 0 && <span className="canvas-context-count">{selectedReferenceCount}</span>}
                        </button>
                    )}

                    <button type="button" data-context-action="edit" aria-expanded={showEditInput} onClick={() => toggleImagePopover('edit')} className="canvas-context-action" title="AI 智能编辑">
                        <Wand2 size={16} />
                    </button>

                    {availableImageTools.length > 0 && (
                        <button type="button" data-context-action="tools" aria-expanded={imagePopover === 'tools'} onClick={() => toggleImagePopover('tools')} className="canvas-context-action" title="图片工具">
                            <Wrench size={16} />
                        </button>
                    )}

                    {element.type === 'image' && (
                        <button type="button" data-context-action="fields" data-filled={hasStoryboardValues} aria-expanded={imagePopover === 'fields'} onClick={() => toggleImagePopover('fields')} className="canvas-context-action" title="分镜字段">
                            <LayoutGrid size={16} />
                        </button>
                    )}

                    {element.type === 'image' && element.content && onStoryboardPlanFromImage && (
                        <button
                            onClick={() => {
                                setImagePopover(null);
                                onStoryboardPlanFromImage(getElementWithCurrentProjectReferences());
                            }}
                            className="pointer-events-auto shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-sky-50/90 px-3 py-2 text-sky-700 transition-all hover:bg-sky-100"
                            title="基于当前图片生成分镜宫格"
                        >
                            <LayoutGrid size={14} />
                            <span className="text-xs font-semibold">分镜</span>
                        </button>
                    )}

                    {element.type === 'image' && element.content && onSaveAsProjectReference && (
                        <button
                            onClick={() => onSaveAsProjectReference(element)}
                            disabled={isSavedAsProjectReference}
                            className={`pointer-events-auto shrink-0 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 transition-all ${isSavedAsProjectReference ? 'cursor-default bg-emerald-50 text-emerald-700' : 'bg-violet-50/80 text-violet-700 hover:bg-violet-100'}`}
                            title={isSavedAsProjectReference ? '已加入项目参考库' : '加入项目参考库'}
                        >
                            <BookmarkPlus size={14} />
                            <span className="text-xs font-semibold">参考</span>
                        </button>
                    )}

                    <div className="w-px h-5 bg-slate-200/60" />

                    {/* 复制 */}
                    <button
                        onClick={handleCopy}
                        className="pointer-events-auto p-2 hover:bg-slate-50 rounded-lg text-slate-500 transition-all"
                        title="复制元素"
                    >
                        <Copy size={16} />
                    </button>

                    {/* 下载 */}
                    {element.content && (
                        <div className="pointer-events-auto relative" ref={downloadMenuRef}>
                            <button
                                onClick={() => {
                                    if (canOpenExportMenu) {
                                        setImagePopover(null);
                                        setShowDownloadMenu((value) => !value);
                                        return;
                                    }
                                    handleDownload();
                                }}
                                className={`p-2 rounded-lg text-slate-500 transition-all ${showDownloadMenu ? 'bg-slate-100' : 'hover:bg-slate-50'}`}
                                title={canOpenExportMenu ? '导出媒体' : '下载'}
                            >
                                <Download size={16} />
                            </button>
                            {canOpenExportMenu && showDownloadMenu && (
                                <div data-testid="context-download-menu" data-popover-menu className="absolute top-full left-1/2 z-50 mt-2 -translate-x-1/2">
                                    <ExportMenu kind={exportMenuKind} onSelect={handleDownload} onClose={() => setShowDownloadMenu(false)}
                                        requestedSizeLabel={getRequestedSizeExportLabel(element)}
                                        auxiliaryCount={element.mediaAuxiliary?.length} onSelectAuxiliary={handleDownloadAuxiliary} />
                                </div>
                            )}
                        </div>
                    )}

                    {canSendToChat && (
                        <button
                            onClick={() => onSendToChat?.(element)}
                            className="pointer-events-auto p-2 hover:bg-slate-50 rounded-lg text-slate-500 transition-all"
                            title="发送至对话"
                        >
                            <Send size={16} />
                        </button>
                    )}

                    <button
                        onClick={() => onToggleHidden?.(element)}
                        className={`pointer-events-auto p-2 rounded-lg transition-all ${isHidden ? 'bg-blue-50 text-blue-600' : 'hover:bg-slate-50 text-slate-500'}`}
                        title={isHidden ? '显示元素' : '隐藏元素'}
                    >
                        {isHidden ? <Eye size={16} /> : <EyeOff size={16} />}
                    </button>

                    <button
                        onClick={() => onToggleLocked?.(element)}
                        className={`pointer-events-auto p-2 rounded-lg transition-all ${isLocked ? 'bg-amber-50 text-amber-600' : 'hover:bg-slate-50 text-slate-500'}`}
                        title={isLocked ? '解锁元素' : '锁定元素'}
                    >
                        {isLocked ? <Unlock size={16} /> : <Lock size={16} />}
                    </button>

                    {/* 删除 */}
                    <button
                        onClick={() => onDelete(element.id)}
                        className="pointer-events-auto p-2 hover:bg-red-50 text-red-400 rounded-lg transition-all hover:text-red-500"
                        title="删除"
                    >
                        <Trash2 size={16} />
                    </button>
                </div>
                {showReferenceMenu && (
                    <ContextImagePopover
                        action="references"
                        elementId={element.id}
                        rightInset={rightWorkbenchOffset}
                        testId="context-reference-menu"
                        title="项目参考库"
                        headingActions={
                            <div className="flex flex-wrap items-center justify-end gap-x-2 text-xs text-[var(--canvas-text-secondary)]">
                                <span aria-live="polite">已选 {selectedReferenceCount} / {MAX_PROJECT_REFERENCES}</span>
                                {selectedReferenceCount > 0 && (
                                    <button type="button" onClick={handleClearProjectReferences} className="canvas-context-quiet-action">清空已选</button>
                                )}
                            </div>
                        }
                    >
                        {projectReferenceImages.length > 0 ? (
                            <div className="grid grid-cols-3 gap-2">
                                {projectReferenceImages.map((item, index) => {
                                    const selected = selectedReferenceImages.includes(item.image);
                                    return (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onMouseEnter={(event) => scheduleReferencePreviewOpen(projectReferencePreviewItems[index], event.currentTarget)}
                                            onMouseLeave={scheduleReferencePreviewClose}
                                            onClick={() => scheduleToggleProjectReference(item)}
                                            onDoubleClick={(event) => {
                                                event.preventDefault();
                                                openProjectReferenceLightbox(item);
                                            }}
                                            data-testid={`context-project-reference-${item.id}`}
                                            className="canvas-context-reference-card"
                                            aria-pressed={selected}
                                            title={item.label}
                                        >
                                            <WorkbenchImage content={item.image} alt="" containerClassName="h-[76px] w-full" loading="lazy" deferFinalUpgrade fit="cover" showSurface={false} />
                                            {selected && <span className="canvas-context-reference-check"><Check size={11} /></span>}
                                            <span className="block truncate px-2 leading-[22px]">{item.label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="text-xs text-[var(--canvas-text-secondary)]">可从媒体面板添加参考图</div>
                        )}
                    </ContextImagePopover>
                )}

                {showEditInput && (
                    <ContextImagePopover
                        action="edit"
                        elementId={element.id}
                        rightInset={rightWorkbenchOffset}
                        testId="context-ai-edit-panel"
                        title="AI 智能编辑"
                        headingActions={
                            <div className="flex items-center gap-1">
                                <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => setShowExpandedEditPrompt(true)} className="canvas-context-icon-action" title="放大编辑提示词">
                                    <Maximize2 size={13} />
                                </button>
                                <button type="button" onClick={() => setImagePopover(null)} className="canvas-context-icon-action" title="关闭 AI 智能编辑">
                                    <X size={15} />
                                </button>
                            </div>
                        }
                        footer={
                            <>
                                <div className="flex flex-1 flex-wrap gap-1">
                                    <button type="button" onClick={() => setEditDetails(editDetails === 'presets' ? null : 'presets')} aria-expanded={editDetails === 'presets'} className="canvas-context-quiet-action">编辑预设</button>
                                    {canRecoverTask && (
                                        <button type="button" onClick={() => setEditDetails(editDetails === 'recovery' ? null : 'recovery')} aria-expanded={editDetails === 'recovery'} className="canvas-context-quiet-action">任务恢复</button>
                                    )}
                                </div>
                                <button type="button" onClick={handleAiEditSubmit} disabled={!editPrompt.trim()} className="canvas-settings-action canvas-settings-primary">执行</button>
                            </>
                        }
                    >
                        <div className="space-y-2.5 p-3">
                            <textarea
                                ref={editInputRef}
                                value={editPrompt}
                                rows={2}
                                aria-label="编辑指令"
                                onChange={(event) => setEditPrompt(event.target.value)}
                                onKeyDown={(event) => {
                                    event.stopPropagation();
                                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                                        event.preventDefault();
                                        handleAiEditSubmit();
                                    }
                                }}
                                placeholder='输入编辑指令，如"把背景换成海边"'
                                className="canvas-settings-input block w-full resize-none rounded-lg px-3 py-2 text-[13px] leading-5 outline-none"
                            />
                            {editDetails === 'presets' && (
                                <div className="space-y-2 border-t border-[var(--divider)] pt-2.5">
                                    <div className="canvas-segmented-control grid grid-cols-3 rounded-lg p-0.5">
                                        {PRESET_GROUPS.map((group) => (
                                            <button key={group.id} type="button" onClick={() => setPresetGroup(group)} aria-pressed={presetGroup.id === group.id} className={`canvas-segmented-option rounded-md px-2 py-1.5 text-xs ${presetGroup.id === group.id ? 'is-active' : ''}`}>
                                                {group.label}
                                            </button>
                                        ))}
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {presetGroup.options.map((option) => (
                                            <button key={option.id} type="button" onClick={() => handleAiPresetSelect(option.prompt)} aria-pressed={editPrompt === option.prompt} className="canvas-context-quiet-action">
                                                {option.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                            {editDetails === 'recovery' && canRecoverTask && (
                                <div className="space-y-2 border-t border-[var(--divider)] pt-2.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <input
                                            type="text"
                                            value={recoveryTaskId}
                                            aria-label="task_id"
                                            onChange={(event) => { setRecoveryTaskId(event.target.value); setRecoverError(null); }}
                                            onKeyDown={(event) => {
                                                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                                                    event.preventDefault();
                                                    void handleRecoverTask();
                                                }
                                            }}
                                            placeholder="输入 task_id"
                                            className="canvas-settings-input h-[34px] min-w-[100px] flex-1 rounded-lg px-2.5 text-xs outline-none"
                                        />
                                        <button type="button" onClick={() => void handleRecoverTask()} disabled={!recoveryTaskId.trim() || isRecovering} className="canvas-settings-action">
                                            {isRecovering ? '查询中' : '查询 task_id'}
                                        </button>
                                    </div>
                                    {recoverError && <div role="alert" className="text-xs text-[var(--canvas-danger-text)]">{recoverError}</div>}
                                </div>
                            )}
                        </div>
                    </ContextImagePopover>
                )}

                {showEditInput && showExpandedEditPrompt && (
                    <ExpandedPromptEditorDialog
                        title="AI 智能编辑"
                        value={editPrompt}
                        mentions={[]}
                        ariaLabel="放大编辑 AI 智能编辑提示词"
                        placeholder='输入编辑指令，如"把背景换成海边"'
                        onApply={(nextPrompt) => {
                            setEditPrompt(nextPrompt);
                            setShowExpandedEditPrompt(false);
                            requestAnimationFrame(() => editInputRef.current?.focus());
                        }}
                        onClose={() => {
                            setShowExpandedEditPrompt(false);
                            requestAnimationFrame(() => editInputRef.current?.focus());
                        }}
                    />
                )}

                {imagePopover === 'tools' && (
                    <ContextImagePopover action="tools" elementId={element.id} rightInset={rightWorkbenchOffset} testId="context-image-tools-menu" title="图片工具">
                        <div className="p-1.5">
                            {availableImageTools.map(({ key, tool, Icon, run }) => (
                                <div key={key} className={key === splitStoryboardTool.id ? 'mt-1 border-t border-[var(--divider)] pt-1' : undefined}>
                                    <button type="button" onClick={() => { setImagePopover(null); run(); }} title={tool.description} className="canvas-context-tool-row">
                                        <Icon size={15} />
                                        <span>{tool.title}</span>
                                    </button>
                                </div>
                            ))}
                        </div>
                    </ContextImagePopover>
                )}

                {imagePopover === 'fields' && (
                    <ContextImagePopover
                        action="fields"
                        elementId={element.id}
                        rightInset={rightWorkbenchOffset}
                        testId="context-storyboard-menu"
                        title="分镜字段"
                        footer={
                            <>
                                <div aria-live="polite" className="mr-auto text-xs text-[var(--canvas-text-secondary)]">
                                    {storyboardHint || (storyboardAutoAdvanceEnabled && '写入后跳转下一项')}
                                </div>
                                <button type="button" onClick={applyStoryboardFields} className="canvas-settings-action canvas-settings-primary">
                                    <Check size={13} />
                                    写入
                                </button>
                            </>
                        }
                    >
                        <div className="grid grid-cols-2 gap-x-2.5 gap-y-2 p-3">
                            {([
                                { key: 'shotCode', label: '镜头号', placeholder: '如：A01', error: storyboardShotCodeError },
                                { key: 'duration', label: '时长', placeholder: '如：3s', error: storyboardDurationError },
                                { key: 'sceneType', label: '景别', placeholder: '如：中景' },
                                { key: 'cameraMove', label: '运镜', placeholder: '如：推镜' },
                                { key: 'note', label: '备注', placeholder: '如：角色转身看向镜头' },
                            ] as const).map((field) => {
                                const error = 'error' in field ? field.error : null;
                                return (
                                    <label key={field.key} className={field.key === 'note' ? 'col-span-2' : undefined}>
                                        <span className="canvas-context-storyboard-field">
                                            <span>{field.label}</span>
                                            <input
                                                type="text"
                                                value={storyboardFields[field.key]}
                                                onChange={(event) => {
                                                    setStoryboardFields((previous) => ({ ...previous, [field.key]: event.target.value }));
                                                    setStoryboardHint('');
                                                }}
                                                aria-invalid={!!error}
                                                placeholder={field.placeholder}
                                                className="canvas-settings-input"
                                            />
                                        </span>
                                        {error && <span className="mt-1 block text-[11px] text-[var(--canvas-danger-text)]">{error}</span>}
                                    </label>
                                );
                            })}
                        </div>
                    </ContextImagePopover>
                )}

                <ReferenceThumbnailHoverPreview preview={referenceHoverPreview} />
                {referenceLightboxIndex >= 0 && (
                    <ReferenceMediaLightbox
                        items={projectReferencePreviewItems}
                        activeIndex={referenceLightboxIndex}
                        onActiveIndexChange={(index) => setReferenceLightboxId(projectReferencePreviewItems[index]?.id ?? null)}
                        onClose={() => setReferenceLightboxId(null)}
                    />
                )}
            </div>
        );
    }

    // 其他元素类型的工具栏
    const resolvedElementColor = element.color || (element.type === 'text' ? '#000000' : '#9CA3AF');
    const colorSwatchClassName = buildFloatingPanelPositionClassName('context-toolbar-color-swatch', element.id);
    const colorSwatchCss = `.${colorSwatchClassName} { background-color: ${sanitizeToolbarCssColor(resolvedElementColor)}; }`;

    return (
        <>
        <style>{colorSwatchCss}</style>
        <div
            className="pointer-events-auto workbench-panel rounded-[16px] p-1.5 flex items-center gap-2.5"
            onMouseDown={(e) => e.stopPropagation()}
        >
            {/* Color Picker (for Shapes and Text) */}
            <div className="flex items-center gap-2">
                <div
                    className={`${colorSwatchClassName} w-7 h-7 rounded-full border-2 border-white shadow-sm cursor-pointer relative overflow-hidden ring-1 ring-slate-200`}
                >
                    <StableColorInput
                        value={element.color}
                        fallbackValue={element.type === 'text' ? '#000000' : '#9CA3AF'}
                        title={element.type === 'text' ? '文字颜色' : '元素颜色'}
                        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                        onChange={(value) => onUpdate(element.id, { color: value })}
                        onMouseDown={(e) => e.stopPropagation()}
                    />
                </div>
            </div>

            <div className="w-px h-5 bg-slate-200/60" />

            {/* Dimensions (Width/Height) - For Shapes */}
            {element.type === 'shape' && (
                <>
                    <div className="flex items-center gap-1.5">
                        <div className="flex items-center gap-1 bg-slate-50/80 px-2 py-1 rounded-lg border border-slate-200/60">
                            <span className="text-[10px] font-semibold text-slate-400">W</span>
                            <input
                                type="number"
                                className="w-12 bg-transparent text-sm font-medium text-slate-700 outline-none"
                                title="形状宽度"
                                aria-label="形状宽度"
                                value={Math.round(element.width || 0)}
                                onChange={(e) => onUpdate(element.id, { width: parseInt(e.target.value) })}
                            />
                        </div>
                        <div className="flex items-center gap-1 bg-slate-50/80 px-2 py-1 rounded-lg border border-slate-200/60">
                            <span className="text-[10px] font-semibold text-slate-400">H</span>
                            <input
                                type="number"
                                className="w-12 bg-transparent text-sm font-medium text-slate-700 outline-none"
                                title="形状高度"
                                aria-label="形状高度"
                                value={Math.round(element.height || 0)}
                                onChange={(e) => onUpdate(element.id, { height: parseInt(e.target.value) })}
                            />
                        </div>
                    </div>
                    <div className="w-px h-5 bg-slate-200/60" />
                </>
            )}

            {/* Text Properties */}
            {element.type === 'text' && (
                <>
                    <select
                        aria-label="选择字体"
                        className="bg-slate-50/80 text-sm font-medium text-slate-700 outline-none border border-slate-200/60 rounded-lg px-2 py-1.5"
                        value={element.fontFamily || 'Inter'}
                        onChange={(e) => onUpdate(element.id, { fontFamily: e.target.value })}
                    >
                        <option value="Inter">Inter</option>
                        <option value="Arial">Arial</option>
                        <option value="Times New Roman">Times New Roman</option>
                    </select>

                    <select
                        aria-label="选择字体大小"
                        className="bg-slate-50/80 text-sm font-medium text-slate-700 outline-none border border-slate-200/60 rounded-lg px-2 py-1.5"
                        value={element.fontSize || 24}
                        onChange={(e) => onUpdate(element.id, { fontSize: parseInt(e.target.value) })}
                    >
                        {[12, 14, 16, 18, 20, 24, 32, 48, 64, 80, 96].map(size => (
                            <option key={size} value={size}>{size}</option>
                        ))}
                    </select>
                    <div className="w-px h-5 bg-slate-200/60" />
                </>
            )}

            {/* Common Actions */}
            <div className="flex items-center gap-1">
                {onCopy && (
                    <button onClick={handleCopy} className="p-2 hover:bg-slate-50 rounded-xl text-slate-600 transition-all" title="复制">
                        <Copy size={17} />
                    </button>
                )}
                {element.content && (
                    <div className="relative" ref={downloadMenuRef}>
                        <button
                            onClick={() => canOpenExportMenu ? setShowDownloadMenu((value) => !value) : handleDownload()}
                            className={`p-2 rounded-xl text-slate-600 transition-all ${showDownloadMenu ? 'bg-slate-100' : 'hover:bg-slate-50'}`}
                            title={canOpenExportMenu ? '导出' : '下载'}
                        >
                            <Download size={17} />
                        </button>
                        {canOpenExportMenu && showDownloadMenu && (
                            <div data-testid="context-download-menu" data-popover-menu className="absolute top-full left-1/2 z-50 mt-2 -translate-x-1/2">
                                <ExportMenu kind={exportMenuKind} onSelect={handleDownload} onClose={() => setShowDownloadMenu(false)}
                                    requestedSizeLabel={getRequestedSizeExportLabel(element)}
                                    auxiliaryCount={element.mediaAuxiliary?.length} onSelectAuxiliary={handleDownloadAuxiliary} />
                            </div>
                        )}
                    </div>
                )}
                {canSendToChat && (
                    <button onClick={() => onSendToChat?.(element)} className="p-2 hover:bg-slate-50 rounded-xl text-slate-600 transition-all" title="发送至对话">
                        <Send size={17} />
                    </button>
                )}
                <button
                    onClick={() => onToggleHidden?.(element)}
                    className={`p-2 rounded-xl transition-all ${isHidden ? 'bg-indigo-50 text-indigo-600' : 'hover:bg-slate-50 text-slate-600'}`}
                    title={isHidden ? '显示' : '隐藏'}
                >
                    {isHidden ? <Eye size={17} /> : <EyeOff size={17} />}
                </button>
                <button
                    onClick={() => onToggleLocked?.(element)}
                    className={`p-2 rounded-xl transition-all ${isLocked ? 'bg-amber-50 text-amber-600' : 'hover:bg-slate-50 text-slate-600'}`}
                    title={isLocked ? '解锁' : '锁定'}
                >
                    {isLocked ? <Unlock size={17} /> : <Lock size={17} />}
                </button>
                <button onClick={() => onDelete(element.id)} className="p-2 hover:bg-red-50 text-red-500 rounded-xl transition-all" title="删除">
                    <Trash2 size={17} />
                </button>
            </div>
        </div>
        </>
    );
}
