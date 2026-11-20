import React, { useState } from 'react';
import { Check, ChevronDown, ChevronUp, ImagePlus, MousePointerClick, Upload, X } from 'lucide-react';
import type { StoryboardPlannerSourceImage } from './storyboard-planner-storage';
import { WorkbenchImage } from './WorkbenchImage';

type PlannerCanvasImage = {
    id: string;
    content: string;
    displayName?: string;
};

function SectionLabel({ children, step }: { children: React.ReactNode; step?: number }) {
    return (
        <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {step && <span className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-800 text-[9px] font-bold text-white">{step}</span>}
            <span>{children}</span>
        </div>
    );
}

interface StoryboardPlannerSourcePickerProps {
    compact?: boolean;
    sourceImages: StoryboardPlannerSourceImage[];
    canvasImages: PlannerCanvasImage[];
    showCanvasPicker: boolean;
    maxSourceImages: number;
    onUploadClick: () => void;
    onToggleCanvasPicker: () => void;
    onRequestCanvasSelect?: () => void;
    onRemoveSourceImage: (content: string) => void;
    onToggleSourceImage: (content: string, label: string) => void;
}

export function StoryboardPlannerSourcePicker({
    compact = false,
    sourceImages,
    canvasImages,
    showCanvasPicker,
    maxSourceImages,
    onUploadClick,
    onToggleCanvasPicker,
    onRequestCanvasSelect,
    onRemoveSourceImage,
    onToggleSourceImage,
}: StoryboardPlannerSourcePickerProps) {
    const [showSourceActions, setShowSourceActions] = useState(false);
    const actionClass = compact
        ? 'canvas-settings-action'
        : 'inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-50';
    return (
        <section>
            {compact ? (
                <div className="mb-2 flex justify-between gap-2 text-xs">
                    <h3 className="font-semibold">参考图</h3>
                    <span className="text-[var(--canvas-text-secondary)]">{sourceImages.length} / {maxSourceImages}</span>
                </div>
            ) : (
                <SectionLabel step={1}>选择参考图 <span className="font-normal text-slate-400">（最多 {maxSourceImages} 张）</span></SectionLabel>
            )}
            <div className={`flex flex-wrap gap-2 ${compact ? 'items-center' : 'items-start'}`}>
                {sourceImages.map((image, imageIndex) => (
                    <div key={imageIndex} className={`relative h-10 w-10 shrink-0 overflow-hidden rounded-lg border ${compact ? 'border-[var(--canvas-border)]' : 'border-sky-400 shadow-sm'}`}>
                        <WorkbenchImage content={image.content} alt={image.label} containerClassName="h-full w-full" imageClassName="h-full w-full" fit="cover" />
                        <button type="button" onClick={() => onRemoveSourceImage(image.content)} className="absolute right-0.5 top-0.5 z-10 grid size-4 place-items-center rounded-full bg-slate-900/80 text-white hover:bg-slate-900" title="移除" aria-label={`移除 ${image.label}`}>
                            <X size={10} strokeWidth={2.5} />
                        </button>
                    </div>
                ))}
                {compact ? (
                    <button type="button" className="canvas-settings-action" onClick={() => setShowSourceActions(!showSourceActions)} aria-expanded={showSourceActions}>
                        <ImagePlus size={13} />
                        添加参考图
                        <ChevronDown size={12} />
                    </button>
                ) : sourceImages.length < maxSourceImages && (
                    <button type="button" onClick={onUploadClick} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-slate-400 transition-colors hover:border-sky-300 hover:text-sky-400" title="添加图片">
                        <ImagePlus size={14} />
                    </button>
                )}
            </div>
            {(!compact || showSourceActions) && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => { setShowSourceActions(false); onUploadClick(); }} disabled={compact && sourceImages.length >= maxSourceImages} className={actionClass}>
                        <Upload size={12} />
                        上传图片
                    </button>
                    {canvasImages.length > 0 && (
                        <button type="button" onClick={onToggleCanvasPicker} aria-expanded={showCanvasPicker} className={actionClass}>
                            <ImagePlus size={12} />
                            从画布选取
                            {showCanvasPicker ? <ChevronUp size={11} className="ml-auto" /> : <ChevronDown size={11} className="ml-auto" />}
                        </button>
                    )}
                    {onRequestCanvasSelect && (
                        <button type="button" onClick={() => { setShowSourceActions(false); onRequestCanvasSelect(); }} disabled={compact && sourceImages.length >= maxSourceImages} className={actionClass}>
                            <MousePointerClick size={12} />
                            从画布点选
                        </button>
                    )}
                </div>
            )}
            {showCanvasPicker && canvasImages.length > 0 && (
                <div className="mt-2 rounded-md border border-slate-200 bg-slate-50/80 p-2">
                    <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[10px] font-medium text-slate-400">画布图片 ({canvasImages.length})</span>
                        <span className="text-[10px] text-slate-400">已选 {sourceImages.filter((source) => canvasImages.some((canvasImage) => canvasImage.content === source.content)).length}/{maxSourceImages}</span>
                    </div>
                    <div className="grid grid-cols-6 gap-1.5 max-h-[120px] overflow-y-auto">
                        {canvasImages.map((image) => {
                            const isSelected = sourceImages.some((source) => source.content === image.content);
                            return (
                                <button key={image.id} type="button" onClick={() => onToggleSourceImage(image.content, image.displayName || image.id.slice(0, 6))} className={`relative aspect-square overflow-hidden rounded-md border transition-all hover:scale-105 ${isSelected ? 'border-sky-500 ring-1 ring-sky-200' : 'border-transparent hover:border-slate-300'}`} title={image.displayName || image.id}>
                                    <WorkbenchImage content={image.content} alt={image.displayName || ''} containerClassName="h-full w-full" imageClassName="h-full w-full" fit="cover" loading="lazy" deferFinalUpgrade />
                                    {isSelected && (
                                        <div className="absolute inset-0 flex items-center justify-center bg-sky-500/20">
                                            <Check size={14} className="text-sky-600" />
                                        </div>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
        </section>
    );
}
