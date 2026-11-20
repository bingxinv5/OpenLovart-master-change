import type { ImageOutputSettings } from '@/lib/geeknow-image';
import { ChevronDown, Sparkles } from 'lucide-react';
import { AI_PROVIDER_OPTIONS, type AiProviderId } from '@/lib/ai-providers';
import { getLocalImageModel } from '@/lib/local-image-models';
import type { ReactNode } from 'react';
import { GeneratorRecoveryTaskCard, GeneratorSubmitButton } from './generator-panel-sections';
import {
    IMAGE_MODEL_LABELS,
    type GenerateCount,
    type ImageAspectRatio as AspectRatio,
    type ImageModel,
    type ImageQuality,
    type ImageSize,
} from './generator-model-options';
import { ImageGeneratorSettingsPanel } from './ImageGeneratorPanelSettings';

interface ImageGeneratorFooterControlsProps {
    models: ImageModel[];
    model: ImageModel;
    providerId: AiProviderId;
    showModelMenu: boolean;
    showSettingsPanel: boolean;
    resourceLibrary: ReactNode;
    showRecoveryPanel: boolean;
    canRecoverTask: boolean;
    recoveryTaskId: string;
    isGenerating: boolean;
    isRecovering: boolean;
    submitDisabled: boolean;
    submitLabel: string;
    isOpenAiGptImageModel: boolean;
    supportsOutputFormats: boolean;
    outputSettings: Required<ImageOutputSettings>;
    onOutputSettingsChange: (patch: ImageOutputSettings) => void;
    imageSize: ImageSize;
    quality: ImageQuality;
    displayedAspectRatio: string;
    generateCount: GenerateCount;
    singleImageOnly: boolean;
    aspectRatio: AspectRatio;
    settingsSummary: string;
    availableImageSizes: ImageSize[];
    availableImageQualities: ImageQuality[];
    availableAspectRatios: AspectRatio[];
    grokUsesReferenceAspectRatio: boolean;
    onToggleModelMenu: () => void;
    onModelChange: (model: ImageModel) => void;
    onProviderChange: (providerId: AiProviderId) => void;
    onToggleSettings: () => void;
    onImageSizeChange: (size: ImageSize) => void;
    onAspectRatioChange: (ratio: AspectRatio) => void;
    onQualityChange: (quality: ImageQuality) => void;
    onGenerateCountChange: (count: GenerateCount) => void;
    onToggleRecovery: () => void;
    onTaskIdChange: (value: string) => void;
    onRecover: () => void;
    onSubmit: () => void;
}

export function ImageGeneratorFooterControls({
    models,
    model,
    providerId,
    showModelMenu,
    showSettingsPanel,
    resourceLibrary,
    showRecoveryPanel,
    canRecoverTask,
    recoveryTaskId,
    isGenerating,
    isRecovering,
    submitDisabled,
    submitLabel,
    isOpenAiGptImageModel,
    supportsOutputFormats,
    outputSettings,
    onOutputSettingsChange,
    imageSize,
    quality,
    displayedAspectRatio,
    generateCount,
    singleImageOnly,
    aspectRatio,
    settingsSummary,
    availableImageSizes,
    availableImageQualities,
    availableAspectRatios,
    grokUsesReferenceAspectRatio,
    onToggleModelMenu,
    onModelChange,
    onProviderChange,
    onToggleSettings,
    onImageSizeChange,
    onAspectRatioChange,
    onQualityChange,
    onGenerateCountChange,
    onToggleRecovery,
    onTaskIdChange,
    onRecover,
    onSubmit,
}: ImageGeneratorFooterControlsProps) {
    return (
        <div className="relative z-10 rounded-b-[20px] border-t border-slate-100 bg-slate-50/60 px-3 py-2 max-md:px-2 max-md:py-1.5">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 max-md:gap-1">
                <div className="relative min-w-0 max-w-full" data-popover-menu>
                    <button
                        data-testid="image-generator-model-button"
                        onClick={onToggleModelMenu}
                        className="flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-white"
                    >
                        <div className="w-3.5 h-3.5 rounded-full bg-gradient-to-br from-violet-600 to-indigo-700 flex items-center justify-center flex-shrink-0">
                            <Sparkles size={8} className="text-white" />
                        </div>
                        <span className="min-w-0 max-w-[140px] truncate max-md:max-w-[104px]">{IMAGE_MODEL_LABELS[model]}</span>
                        <ChevronDown size={11} className="shrink-0 text-slate-400" />
                    </button>
                    {showModelMenu && (
                        <div className="absolute bottom-full mb-1 left-0 bg-white/96 backdrop-blur-xl rounded-[14px] shadow-lg border border-slate-200/60 py-1 z-30 min-w-[200px] max-h-[70vh] overflow-y-auto">
                            <div className="border-b border-slate-100 px-2 pb-1.5 mb-1">
                                <select
                                    aria-label="生图平台"
                                    value={providerId}
                                    onChange={(event) => onProviderChange(event.target.value as AiProviderId)}
                                    className="w-full rounded-lg bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-700 outline-none"
                                >
                                    {AI_PROVIDER_OPTIONS.filter((provider) => provider.capabilities.image).map((provider) => (
                                        <option key={provider.id} value={provider.id}>{provider.label}</option>
                                    ))}
                                </select>
                            </div>
                            {models.map((item, index) => (
                                <button type="button" key={item} onClick={() => onModelChange(item)} className={`block w-full px-3 py-2 text-left cursor-pointer hover:bg-slate-50 rounded-lg transition-colors ${model === item ? 'bg-slate-50' : ''} ${!getLocalImageModel(item) && index > 0 && getLocalImageModel(models[index - 1]) ? 'border-t border-slate-100 mt-1 pt-2' : ''}`}>
                                    <div className={`text-xs font-medium ${model === item ? 'text-violet-600' : 'text-slate-700'}`}>{IMAGE_MODEL_LABELS[item]}</div>
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                <ImageGeneratorSettingsPanel
                    isOpen={showSettingsPanel}
                    supportsOutputFormats={supportsOutputFormats}
                    outputSettings={outputSettings}
                    onOutputSettingsChange={onOutputSettingsChange}
                    isOpenAiGptImageModel={isOpenAiGptImageModel}
                    imageSize={imageSize}
                    quality={quality}
                    displayedAspectRatio={displayedAspectRatio}
                    generateCount={generateCount}
                    singleImageOnly={singleImageOnly}
                    aspectRatio={aspectRatio}
                    settingsSummary={settingsSummary}
                    availableImageSizes={availableImageSizes}
                    availableImageQualities={availableImageQualities}
                    availableAspectRatios={availableAspectRatios}
                    grokUsesReferenceAspectRatio={grokUsesReferenceAspectRatio}
                    onToggle={onToggleSettings}
                    onImageSizeChange={onImageSizeChange}
                    onAspectRatioChange={onAspectRatioChange}
                    onQualityChange={onQualityChange}
                    onGenerateCountChange={onGenerateCountChange}
                />

                {resourceLibrary}

                {canRecoverTask && (
                    <GeneratorRecoveryTaskCard
                        isOpen={showRecoveryPanel}
                        taskId={recoveryTaskId}
                        isGenerating={isGenerating}
                        isRecovering={isRecovering}
                        onToggle={onToggleRecovery}
                        onTaskIdChange={onTaskIdChange}
                        onRecover={onRecover}
                    />
                )}

                <div className="flex-1" />

                <GeneratorSubmitButton
                    disabled={submitDisabled}
                    busy={isGenerating}
                    label={submitLabel}
                    onClick={onSubmit}
                />
            </div>
        </div>
    );
}
