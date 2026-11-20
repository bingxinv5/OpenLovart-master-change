import React, { type ReactNode } from 'react';
import { ChevronDown, Film, Loader2, Wand2, Clapperboard } from 'lucide-react';
import type { ImageGenerationDefaults } from '@/lib/generation-defaults';
import {
    describeOpenAiGptImageAspectRatio,
    isOpenAiGptImageModel as isKnownOpenAiGptImageModel,
    resolveOpenAiGptImageAspectRatio,
    resolveOpenAiGptImageQuality,
} from '@/lib/image-generation-models';

type AspectRatioOption = 'auto' | ImageGenerationDefaults['aspectRatio'];

interface StoryboardPlannerOutputOptionsProps {
    compact?: boolean;
    imageDefaults: ImageGenerationDefaults;
    isOpenAiGptImageModel: boolean;
    supportsOpenAiGptExperimentalSize: boolean;
    derivedOpenAiGptAspectRatio: string;
    isOpenAiGptImageExperimentalSize: boolean;
    storyboardAspectRatio: ImageGenerationDefaults['aspectRatio'];
    userAspectRatio: AspectRatioOption;
    userImageSize: string;
    userQuality: ImageGenerationDefaults['quality'];
    userModel: ImageGenerationDefaults['model'];
    userQualityOverride: boolean;
    experimentalUserImageSizeInput: string;
    experimentalUserImageSizeError: string | null;
    showAspectRatioMenu: boolean;
    showSizeMenu: boolean;
    showQualityMenu: boolean;
    showModelMenu: boolean;
    availableAspectRatioOptions: AspectRatioOption[];
    availableImageSizeOptions: string[];
    availableImageQualityOptions: ImageGenerationDefaults['quality'][];
    modelOptions: ImageGenerationDefaults['model'][];
    onApplyExperimentalUserImageSize: () => void;
    setUserAspectRatio: (value: AspectRatioOption) => void;
    setUserAspectRatioOverride: (value: boolean) => void;
    setUserImageSize: (value: string) => void;
    setUserImageSizeOverride: (value: boolean) => void;
    setUserQuality: (value: ImageGenerationDefaults['quality']) => void;
    setUserQualityOverride: (value: boolean) => void;
    setUserModel: (value: ImageGenerationDefaults['model']) => void;
    setUserModelOverride: (value: boolean) => void;
    setExperimentalUserImageSizeInput: (value: string) => void;
    setExperimentalUserImageSizeError: (value: string | null) => void;
    setShowAspectRatioMenu: (value: boolean) => void;
    setShowSizeMenu: (value: boolean) => void;
    setShowQualityMenu: (value: boolean) => void;
    setShowModelMenu: (value: boolean) => void;
}

export function StoryboardPlannerOutputOptions({
    compact = false,
    imageDefaults,
    isOpenAiGptImageModel,
    supportsOpenAiGptExperimentalSize,
    derivedOpenAiGptAspectRatio,
    isOpenAiGptImageExperimentalSize,
    storyboardAspectRatio,
    userAspectRatio,
    userImageSize,
    userQuality,
    userModel,
    userQualityOverride,
    experimentalUserImageSizeInput,
    experimentalUserImageSizeError,
    showAspectRatioMenu,
    showSizeMenu,
    showQualityMenu,
    showModelMenu,
    availableAspectRatioOptions,
    availableImageSizeOptions,
    availableImageQualityOptions,
    modelOptions,
    onApplyExperimentalUserImageSize,
    setUserAspectRatio,
    setUserAspectRatioOverride,
    setUserImageSize,
    setUserImageSizeOverride,
    setUserQuality,
    setUserQualityOverride,
    setUserModel,
    setUserModelOverride,
    setExperimentalUserImageSizeInput,
    setExperimentalUserImageSizeError,
    setShowAspectRatioMenu,
    setShowSizeMenu,
    setShowQualityMenu,
    setShowModelMenu,
}: StoryboardPlannerOutputOptionsProps) {
    const selectAspectRatio = (ratio: AspectRatioOption) => {
        setUserAspectRatio(ratio);
        setUserAspectRatioOverride(ratio !== imageDefaults.aspectRatio);
        setShowAspectRatioMenu(false);
    };

    const selectSize = (size: string) => {
        setUserImageSize(size);
        setUserImageSizeOverride(size !== imageDefaults.imageSize);
        if (isOpenAiGptImageModel) {
            setUserAspectRatio(resolveOpenAiGptImageAspectRatio(size, userAspectRatio));
            setUserAspectRatioOverride(false);
        }
        if (supportsOpenAiGptExperimentalSize) setExperimentalUserImageSizeError(null);
        setShowSizeMenu(false);
    };

    const selectQuality = (value: ImageGenerationDefaults['quality']) => {
        setUserQuality(value);
        setUserQualityOverride(value !== resolveOpenAiGptImageQuality(imageDefaults.quality));
        setShowQualityMenu(false);
    };

    const selectModel = (model: ImageGenerationDefaults['model']) => {
        setUserModel(model);
        setUserModelOverride(model !== imageDefaults.model);
        if (isKnownOpenAiGptImageModel(model)) {
            if (!userQualityOverride) setUserQuality(resolveOpenAiGptImageQuality(imageDefaults.quality));
        } else {
            setUserQuality('auto');
            setUserQualityOverride(false);
        }
        setShowModelMenu(false);
    };

    const ratioLabel = (ratio: AspectRatioOption) => ratio === 'auto' ? `自动 (${storyboardAspectRatio})` : ratio;
    const experimentalSizeEditor = supportsOpenAiGptExperimentalSize && (
        <div className="border-t border-[var(--divider)] pt-2">
            <div className="mb-1 text-xs text-[var(--canvas-text-secondary)]">
                <span>自定义尺寸</span>
                <div className="mt-1 flex gap-1.5">
                    <input
                        type="text"
                        aria-label="自定义尺寸"
                        value={experimentalUserImageSizeInput}
                        onChange={(event) => {
                            setExperimentalUserImageSizeInput(event.target.value);
                            if (experimentalUserImageSizeError) setExperimentalUserImageSizeError(null);
                        }}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                                event.preventDefault();
                                onApplyExperimentalUserImageSize();
                            }
                        }}
                        placeholder="2048x1152"
                        className="canvas-settings-input min-w-0 flex-1 rounded-md px-2 text-xs outline-none"
                    />
                    <button type="button" onClick={onApplyExperimentalUserImageSize} className="canvas-settings-action">应用</button>
                </div>
            </div>
            <p className="mt-1 text-[11px] leading-4 text-[var(--canvas-text-secondary)]">最长边 ≤ 3840，宽高均为 16 的倍数，长短边比 ≤ 3:1，总像素 655,360 至 8,294,400。</p>
            {experimentalUserImageSizeError && <p role="alert" className="mt-1 text-[11px] text-[var(--canvas-danger-text)]">{experimentalUserImageSizeError}</p>}
        </div>
    );

    if (compact) {
        const selectClassName = 'canvas-settings-input h-8 w-full min-w-0 rounded-md px-2 text-[12px] outline-none';
        return (
            <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                    <label className="col-span-2 grid min-w-0 gap-1 text-xs">
                        <span>模型</span>
                        <select value={userModel} onChange={(event) => selectModel(event.target.value as ImageGenerationDefaults['model'])} className={selectClassName}>
                            {!modelOptions.includes(userModel) && <option value={userModel}>{userModel}</option>}
                            {modelOptions.map((model) => <option key={model} value={model}>{model}</option>)}
                        </select>
                    </label>
                    {isOpenAiGptImageModel ? (
                        <div className="grid min-w-0 gap-1 text-xs">
                            <span>比例</span>
                            <output className="canvas-settings-input flex h-8 items-center rounded-md px-2">{derivedOpenAiGptAspectRatio}</output>
                        </div>
                    ) : (
                        <label className="grid min-w-0 gap-1 text-xs">
                            <span>比例</span>
                            <select value={userAspectRatio} onChange={(event) => selectAspectRatio(event.target.value as AspectRatioOption)} className={selectClassName}>
                                {availableAspectRatioOptions.map((ratio) => <option key={ratio} value={ratio}>{ratioLabel(ratio)}</option>)}
                            </select>
                        </label>
                    )}
                    <label className="grid min-w-0 gap-1 text-xs">
                        <span>尺寸</span>
                        <select value={userImageSize} onChange={(event) => selectSize(event.target.value)} className={selectClassName}>
                            {!availableImageSizeOptions.includes(userImageSize) && <option value={userImageSize}>{userImageSize}</option>}
                            {availableImageSizeOptions.map((size) => (
                                <option key={size} value={size}>
                                    {isOpenAiGptImageModel ? `${size} · ${describeOpenAiGptImageAspectRatio(size, userAspectRatio)}` : size}
                                </option>
                            ))}
                        </select>
                    </label>
                    {isOpenAiGptImageModel && (
                        <label className="col-span-2 grid min-w-0 gap-1 text-xs">
                            <span>质量</span>
                            <select value={userQuality} onChange={(event) => selectQuality(event.target.value as ImageGenerationDefaults['quality'])} className={selectClassName}>
                                {availableImageQualityOptions.map((value) => <option key={value} value={value}>{value}</option>)}
                            </select>
                        </label>
                    )}
                </div>
                {experimentalSizeEditor}
            </div>
        );
    }

    return (
        <div className="mb-2 flex flex-wrap items-center gap-1">
            {isOpenAiGptImageModel ? (
                <div className="flex items-center gap-1 text-[10px] text-slate-500 pl-2 pr-1.5 py-1 rounded-md border border-slate-200/60 bg-slate-50/80">
                    <span className="text-slate-400">比例</span>
                    <span className="text-slate-700 font-medium">{derivedOpenAiGptAspectRatio}</span>
                </div>
            ) : (
                <div className="relative">
                    <button type="button" onClick={() => { setShowAspectRatioMenu(!showAspectRatioMenu); setShowModelMenu(false); setShowSizeMenu(false); setShowQualityMenu(false); }} className="flex items-center gap-1 text-[10px] text-slate-500 cursor-pointer hover:bg-slate-100/80 pl-2 pr-1.5 py-1 rounded-md transition-all border border-slate-200/60">
                        <span className="text-slate-400">比例</span>
                        <span className="text-slate-700 font-medium">{userAspectRatio === 'auto' ? `自动(${storyboardAspectRatio})` : userAspectRatio}</span>
                        <ChevronDown size={10} className="text-slate-400" />
                    </button>
                    {showAspectRatioMenu && (
                        <div className="absolute bottom-full mb-1 rounded-md border border-slate-200 bg-white py-1 shadow-lg z-10 min-w-[70px] max-h-[200px] overflow-y-auto">
                            {availableAspectRatioOptions.map((ratio) => (
                                <div key={ratio} onClick={() => selectAspectRatio(ratio)} className={`px-2.5 py-1 text-[11px] cursor-pointer hover:bg-slate-50 rounded mx-0.5 transition-colors ${userAspectRatio === ratio ? 'text-sky-600 font-semibold bg-sky-50/60' : 'text-slate-700'}`}>
                                    {ratio === 'auto' ? `自动(${storyboardAspectRatio})` : ratio}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            <div className="relative">
                <button type="button" onClick={() => { setShowSizeMenu(!showSizeMenu); setShowModelMenu(false); setShowAspectRatioMenu(false); setShowQualityMenu(false); }} className="flex items-center gap-1 text-[10px] text-slate-500 cursor-pointer hover:bg-slate-100/80 pl-2 pr-1.5 py-1 rounded-md transition-all border border-slate-200/60">
                    <span className="text-slate-400">尺寸</span>
                    <span className="text-slate-700 font-medium">{userImageSize}</span>
                    <ChevronDown size={10} className="text-slate-400" />
                </button>
                {showSizeMenu && (
                    <div className={`absolute bottom-full mb-1 rounded-md border border-slate-200 bg-white py-1 shadow-lg z-10 ${isOpenAiGptImageModel ? 'min-w-[220px]' : 'min-w-[50px]'}`}>
                        {supportsOpenAiGptExperimentalSize && (
                            <div className="border-b border-slate-100 px-2.5 py-2">
                                <div className="mb-1 flex items-center justify-between text-[10px] font-medium text-slate-500">
                                    <span>尺寸</span>
                                    {isOpenAiGptImageExperimentalSize && <span className="text-amber-600">当前为自定义尺寸</span>}
                                </div>
                                <div className="text-[10px] text-slate-400">支持 auto、官方推荐 preset，也支持输入任意满足约束的尺寸</div>
                            </div>
                        )}
                        <div className={isOpenAiGptImageModel ? 'max-h-[180px] overflow-y-auto' : undefined}>
                            {availableImageSizeOptions.map((size) => (
                                <div key={size} onClick={() => selectSize(size)} className={`px-2.5 py-1 text-[11px] cursor-pointer hover:bg-slate-50 rounded mx-0.5 transition-colors ${userImageSize === size ? 'text-sky-600 font-semibold bg-sky-50/60' : 'text-slate-700'}`}>
                                    <div>{size}</div>
                                    {isOpenAiGptImageModel && <div className="text-[10px] text-slate-400">{describeOpenAiGptImageAspectRatio(size, userAspectRatio)}</div>}
                                </div>
                            ))}
                        </div>
                        {supportsOpenAiGptExperimentalSize && <div className="px-2.5 py-2">{experimentalSizeEditor}</div>}
                    </div>
                )}
            </div>

            {isOpenAiGptImageModel && (
                <div className="relative">
                    <button type="button" onClick={() => { setShowQualityMenu(!showQualityMenu); setShowModelMenu(false); setShowAspectRatioMenu(false); setShowSizeMenu(false); }} className="flex items-center gap-1 text-[10px] text-slate-500 cursor-pointer hover:bg-slate-100/80 pl-2 pr-1.5 py-1 rounded-md transition-all border border-slate-200/60">
                        <span className="text-slate-400">质量</span>
                        <span className="text-slate-700 font-medium">{userQuality}</span>
                        <ChevronDown size={10} className="text-slate-400" />
                    </button>
                    {showQualityMenu && (
                        <div className="absolute bottom-full mb-1 rounded-md border border-slate-200 bg-white py-1 shadow-lg z-10 min-w-[72px]">
                            {availableImageQualityOptions.map((value) => (
                                <div
                                    key={value}
                                    onClick={() => selectQuality(value)}
                                    className={`px-2.5 py-1 text-[11px] cursor-pointer hover:bg-slate-50 rounded mx-0.5 transition-colors ${userQuality === value ? 'text-sky-600 font-semibold bg-sky-50/60' : 'text-slate-700'}`}
                                >
                                    {value}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            <div className="relative">
                <button type="button" onClick={() => { setShowModelMenu(!showModelMenu); setShowAspectRatioMenu(false); setShowSizeMenu(false); setShowQualityMenu(false); }} className="flex items-center gap-1 text-[10px] text-slate-500 cursor-pointer hover:bg-slate-100/80 pl-2 pr-1.5 py-1 rounded-md transition-all border border-slate-200/60">
                    <span className="text-slate-400">模型</span>
                    <span className="text-slate-700 font-medium truncate max-w-[120px]">{userModel}</span>
                    <ChevronDown size={10} className="text-slate-400" />
                </button>
                {showModelMenu && (
                    <div className="absolute bottom-full mb-1 rounded-md border border-slate-200 bg-white py-1 shadow-lg z-10 min-w-[140px]">
                        {modelOptions.map((model) => (
                            <div key={model} onClick={() => selectModel(model)} className={`px-2.5 py-1 text-[11px] cursor-pointer hover:bg-slate-50 rounded mx-0.5 transition-colors ${userModel === model ? 'text-sky-600 font-semibold bg-sky-50/60' : 'text-slate-700'}`}>
                                {model}
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

interface StoryboardPlannerFooterProps {
    compact?: boolean;
    hasResult: boolean;
    combinedPrompt: string;
    isPlanning: boolean;
    isGeneratingBoard: boolean;
    outputOptions: ReactNode;
    onClose: () => void;
    onBuildStoryboardPrompt: () => void;
    onGenerateStoryboardBoard: () => void;
    onImport?: () => void;
}

export function StoryboardPlannerFooter({
    compact = false,
    hasResult,
    combinedPrompt,
    isPlanning,
    isGeneratingBoard,
    outputOptions,
    onClose,
    onBuildStoryboardPrompt,
    onGenerateStoryboardBoard,
    onImport,
}: StoryboardPlannerFooterProps) {
    if (compact) {
        const busy = isPlanning || isGeneratingBoard;
        return (
            <div className="canvas-storyboard-dock-footer">
                <button
                    type="button"
                    className={`canvas-settings-action ${hasResult ? '' : 'canvas-settings-primary'}`}
                    onClick={onBuildStoryboardPrompt}
                    disabled={busy}
                >
                    {isPlanning ? <Loader2 size={14} className="animate-spin" /> : !hasResult && <Wand2 size={14} />}
                    {isPlanning ? '生成提示词中…' : hasResult ? '重新生成提示词' : '生成提示词'}
                </button>
                {hasResult && (
                    <button
                        type="button"
                        className={`canvas-settings-action ${onImport ? '' : 'canvas-settings-primary'}`}
                        onClick={onGenerateStoryboardBoard}
                        disabled={busy || !combinedPrompt.trim()}
                    >
                        {isGeneratingBoard ? <Loader2 size={14} className="animate-spin" /> : !onImport && <Film size={14} />}
                        {isGeneratingBoard ? '生成宫格图中…' : onImport ? '重新生成宫格图' : '生成宫格图'}
                    </button>
                )}
                {onImport && (
                    <button type="button" onClick={onImport} disabled={busy} className="canvas-settings-action canvas-settings-primary">
                        <Clapperboard size={14} />
                        导入到画布
                    </button>
                )}
            </div>
        );
    }

    return (
        <div className="shrink-0 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5">
            {!hasResult && (
                <div className="mb-2 flex items-center justify-center gap-3 text-[10px] text-slate-400">
                    <span className="flex items-center gap-1"><span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-slate-800 text-[8px] font-bold text-white">1</span> 生成提示词</span>
                    <span className="text-slate-300">→</span>
                    <span className="flex items-center gap-1"><span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-slate-200 text-[8px] font-bold text-slate-500">2</span> 生成宫格图</span>
                </div>
            )}

            {outputOptions}

            <div className="flex items-center justify-end gap-2">
                <button type="button" onClick={onClose} className="rounded-md border border-slate-200/60 px-3 py-1.5 text-[13px] font-medium text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700">
                    关闭
                </button>
                <button type="button" onClick={onBuildStoryboardPrompt} disabled={isPlanning || isGeneratingBoard} className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
                    {isPlanning ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />}
                    <span>{isPlanning ? '生成中...' : '生成提示词'}</span>
                </button>
                <button type="button" onClick={onGenerateStoryboardBoard} disabled={isPlanning || isGeneratingBoard || !hasResult || !combinedPrompt.trim()} className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-3 py-1.5 text-[13px] font-medium text-white transition-colors hover:bg-slate-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40">
                    {isGeneratingBoard ? <Loader2 size={14} className="animate-spin" /> : <Film size={14} />}
                    <span>{isGeneratingBoard ? '生成中...' : '生成宫格图'}</span>
                </button>
            </div>
        </div>
    );
}
