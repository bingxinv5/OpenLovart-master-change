import {
    GEEKNOW_IMAGE_RESOLUTION_OPTIONS,
    describeGeekNowImageAspectRatio,
    resolveGeekNowImagePreset,
    resolveGeekNowImageSize,
    type ImageOutputSettings,
} from '@/lib/geeknow-image';
import { ChevronDown, MousePointerClick, Settings2, Upload } from 'lucide-react';
import {
    describeImageSizeAspectRatio,
    IMAGE_QUALITY_LABELS,
    type GenerateCount,
    type ImageAspectRatio as AspectRatio,
    type ImageQuality,
    type ImageSize,
} from './generator-model-options';

interface ImageAddReferenceMenuProps {
    isOpen: boolean;
    canAddMoreImages: boolean;
    onUploadImage: () => void;
    onSelectFromCanvas?: () => void;
}

export function ImageAddReferenceMenu({
    isOpen,
    canAddMoreImages,
    onUploadImage,
    onSelectFromCanvas,
}: ImageAddReferenceMenuProps) {
    if (!isOpen) {
        return null;
    }

    return (
        <div className="absolute bottom-[48px] left-3 bg-white/96 backdrop-blur-xl rounded-[14px] shadow-lg border border-slate-200/60 py-1 z-50 min-w-[160px]" data-popover-menu>
            <button type="button" onClick={onUploadImage} disabled={!canAddMoreImages} className={`flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm transition-colors mx-1 ${canAddMoreImages ? 'cursor-pointer text-slate-700 hover:bg-slate-50' : 'cursor-not-allowed text-slate-300'}`}>
                <Upload size={14} className="text-slate-400" /><span>上传图片</span>
            </button>
            <button type="button" onClick={onSelectFromCanvas} className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm transition-colors mx-1 cursor-pointer text-slate-700 hover:bg-slate-50">
                <MousePointerClick size={14} className="text-slate-400" /><span>从画布选择</span>
            </button>
        </div>
    );
}

interface ImageGeneratorSettingsPanelProps {
    isOpen: boolean;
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
    onToggle: () => void;
    onImageSizeChange: (size: ImageSize) => void;
    onAspectRatioChange: (ratio: AspectRatio) => void;
    onQualityChange: (quality: ImageQuality) => void;
    onGenerateCountChange: (count: GenerateCount) => void;
}

const RATIO_SHAPE_CLASSES: Record<string, string> = {
    '16:9': 'w-[14px] h-2',
    '9:16': 'w-2 h-[14px]',
    '1:1': 'h-2.5 w-2.5',
    '4:3': 'w-3 h-[9px]',
    '3:4': 'w-[9px] h-3',
    '2:3': 'w-2 h-3',
    '3:2': 'w-3 h-2',
    '4:5': 'w-[9px] h-[11px]',
    '5:4': 'w-[11px] h-[9px]',
    '21:9': 'w-4 h-[7px]',
    '9:21': 'w-[7px] h-4',
    auto: 'h-2.5 w-2.5',
};

export function ImageGeneratorSettingsPanel({
    isOpen,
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
    onToggle,
    onImageSizeChange,
    onAspectRatioChange,
    onQualityChange,
    onGenerateCountChange,
}: ImageGeneratorSettingsPanelProps) {
    const geekNowPreset = resolveGeekNowImagePreset(imageSize, aspectRatio);
    const settingsRowClassName = 'grid grid-cols-[60px_minmax(0,1fr)] items-center gap-3';
    const binaryOptionsClassName = 'grid grid-cols-2 gap-1.5';
    const settingsLabelClassName = `${supportsOutputFormats ? 'text-xs' : 'text-[11px]'} font-medium text-slate-500`;
    return (
        <div className="relative shrink-0" data-popover-menu>
            <button
                type="button"
                aria-label="生成设置"
                onClick={onToggle}
                className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200/60 bg-slate-50/80 px-2 py-1 text-[11px] text-slate-500 transition-colors hover:bg-white hover:text-slate-700 hover:border-slate-300"
            >
                <Settings2 size={12} />
                {supportsOutputFormats && <span>{outputSettings.outputFormat.toUpperCase()}</span>}
                {isOpenAiGptImageModel ? (
                    <>
                        <span>{supportsOutputFormats && outputSettings.outputFormat === 'gif' ? '自动画幅' : imageSize}</span>
                        <span className="text-slate-300">·</span>
                        <span>{IMAGE_QUALITY_LABELS[quality]}</span>
                        <span className="text-slate-300">·</span>
                        <span>{displayedAspectRatio}</span>
                        {!singleImageOnly && <><span className="text-slate-300">·</span><span>×{generateCount}</span></>}
                    </>
                ) : (
                    <>
                        <span>{displayedAspectRatio}</span>
                        <span className="text-slate-300">·</span>
                        <span>{imageSize}</span>
                        {!singleImageOnly && <><span className="text-slate-300">·</span><span>×{generateCount}</span></>}
                    </>
                )}
                <ChevronDown size={11} className="text-slate-400 ml-0.5" />
            </button>

            {isOpen && (
                <div className={`absolute bottom-full mb-1 left-0 backdrop-blur-xl rounded-2xl shadow-xl border border-slate-200/60 z-30 overflow-hidden ${supportsOutputFormats ? 'w-[340px] bg-white' : 'w-[280px] bg-white/96'}`}>
                    <div className={`flex items-center justify-between border-b border-slate-100 ${supportsOutputFormats ? 'px-3.5 py-2.5' : 'px-4 py-3'}`}>
                        <span className="text-xs font-medium text-slate-700">生成设置</span>
                        <span className={`${supportsOutputFormats ? 'text-[11px]' : 'text-[10px]'} text-slate-400`}>{supportsOutputFormats
                            ? outputSettings.outputFormat === 'gif' ? `${outputSettings.frameCount} 帧 · ${outputSettings.frameDurationMs}ms` : imageSize.replace('x', '×')
                            : settingsSummary}</span>
                    </div>
                    <div className={`max-h-[min(60vh,var(--canvas-popover-body-max-height,60vh))] overflow-y-auto ${supportsOutputFormats ? 'p-3.5 space-y-3' : 'p-4 space-y-0'}`}>
                        {supportsOutputFormats && <div className={settingsRowClassName}>
                            <div className={settingsLabelClassName}>输出格式</div>
                            <div className={binaryOptionsClassName}>{(['png', 'gif'] as const).map(format => (
                                <button key={format} type="button" aria-pressed={outputSettings.outputFormat === format}
                                    onClick={() => onOutputSettingsChange({ outputFormat: format })}
                                    className={`min-h-8 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${outputSettings.outputFormat === format ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                                    {format === 'gif' ? 'GIF 动图' : 'PNG 图片'}
                                </button>
                            ))}</div>
                            {outputSettings.outputFormat === 'gif' && <>
                                <div className="col-span-2 grid grid-cols-2 gap-3 text-xs text-slate-500">
                                    <label>帧数<input aria-label="GIF 帧数" type="number" min={2} max={64} step={1} value={outputSettings.frameCount}
                                        onChange={event => onOutputSettingsChange({ frameCount: Number(event.target.value) })}
                                        className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-slate-800" /></label>
                                    <label>每帧毫秒<input aria-label="GIF 每帧时长" type="number" min={20} max={2000} step={10} value={outputSettings.frameDurationMs}
                                        onChange={event => onOutputSettingsChange({ frameDurationMs: Number(event.target.value) })}
                                        className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-slate-800" /></label>
                                </div>
                                <p className="col-span-2 text-[10px] text-slate-400">自动画幅；尺寸、帧数与时长以生成文件为准。</p>
                            </>}
                        </div>}
                        {isOpenAiGptImageModel ? (
                            <>
                                {!(supportsOutputFormats && outputSettings.outputFormat === 'gif') && <div className={supportsOutputFormats ? 'space-y-3' : 'py-3'}>
                                    {supportsOutputFormats ? <>
                                        <div>
                                        <div className={`mb-1.5 ${settingsLabelClassName}`}>画面比例</div>
                                        <div className="grid grid-cols-5 gap-1.5">
                                            {availableAspectRatios.map(ratio => {
                                                const size = resolveGeekNowImageSize(geekNowPreset.resolution, ratio);
                                                return <button key={ratio} type="button"
                                                    aria-pressed={geekNowPreset.aspectRatio === ratio}
                                                    onClick={() => onImageSizeChange(size)}
                                                    className={`min-h-8 rounded-lg px-1 py-1.5 text-center text-xs font-medium whitespace-nowrap transition-colors ${geekNowPreset.aspectRatio === ratio ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                                                    {describeGeekNowImageAspectRatio(size, ratio)}
                                                </button>;
                                            })}
                                        </div>
                                        </div>
                                        <div className={settingsRowClassName}>
                                        <div className={settingsLabelClassName}>分辨率</div>
                                        <div className={binaryOptionsClassName}>
                                            {GEEKNOW_IMAGE_RESOLUTION_OPTIONS.map(resolution => {
                                                const size = resolveGeekNowImageSize(resolution, geekNowPreset.aspectRatio);
                                                return <button key={resolution} type="button"
                                                    aria-pressed={geekNowPreset.resolution === resolution}
                                                    onClick={() => onImageSizeChange(size)}
                                                    className={`min-h-8 rounded-lg px-4 py-1.5 text-center text-xs font-medium transition-colors ${geekNowPreset.resolution === resolution ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                                                    {resolution}
                                                </button>;
                                            })}
                                        </div>
                                        </div>
                                    </> : <>
                                    <div className="mb-2 text-[11px] font-medium text-slate-500">尺寸</div>
                                    <div className="max-h-60 overflow-y-auto pr-1">
                                        <div className="grid grid-cols-2 gap-1.5">
                                            {availableImageSizes.map((size) => (
                                                <button
                                                    key={size}
                                                    type="button"
                                                    onClick={() => onImageSizeChange(size)}
                                                    className={`rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors ${imageSize === size ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                                                >
                                                    <div>{size}</div>
                                                    <div className={`mt-0.5 text-[10px] ${imageSize === size ? 'text-white/70' : 'text-slate-400'}`}>{describeImageSizeAspectRatio(size, aspectRatio)}</div>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    </>}
                                </div>}
                                <div className={supportsOutputFormats ? '' : 'py-3 border-t border-slate-100/80'}>
                                    <div className={`${supportsOutputFormats ? 'mb-1.5' : 'mb-2'} ${settingsLabelClassName}`}>质量</div>
                                    <div className={availableImageQualities.length > 4 ? 'grid grid-cols-3 gap-1.5' : 'flex gap-1.5'}>
                                        {availableImageQualities.map((value) => (
                                            <button
                                                key={value}
                                                type="button"
                                                aria-pressed={quality === value}
                                                onClick={() => onQualityChange(value)}
                                                className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${supportsOutputFormats ? 'min-h-8' : ''} ${quality === value ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                                            >
                                                {IMAGE_QUALITY_LABELS[value]}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="py-3">
                                    <div className="mb-2 text-[11px] font-medium text-slate-500">画面比例</div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {availableAspectRatios.map((ratio) => (
                                            <button key={ratio} type="button" onClick={() => onAspectRatioChange(ratio)} disabled={grokUsesReferenceAspectRatio} className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${grokUsesReferenceAspectRatio ? 'cursor-not-allowed opacity-50' : ''} ${aspectRatio === ratio ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                                                <span className={`inline-block rounded-[2px] border ${RATIO_SHAPE_CLASSES[ratio] || 'h-2.5 w-2.5'} ${aspectRatio === ratio ? 'border-white/50' : 'border-slate-400/50'}`} />
                                                {ratio === 'auto' ? '自动' : ratio}
                                            </button>
                                        ))}
                                    </div>
                                    {grokUsesReferenceAspectRatio && (
                                        <div className="mt-1.5 text-[10px] text-amber-600">Grok 携带参考图时按参考图比例生成</div>
                                    )}
                                </div>

                                <div className="py-3 border-t border-slate-100/80">
                                    <div className="mb-2 text-[11px] font-medium text-slate-500">分辨率</div>
                                    <div className="flex gap-1.5">
                                        {availableImageSizes.map((size) => (
                                            <button key={size} type="button" onClick={() => onImageSizeChange(size)} className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${imageSize === size ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{size}</button>
                                        ))}
                                    </div>
                                </div>
                            </>
                        )}

                        {!singleImageOnly && <div className={supportsOutputFormats ? '' : 'py-3 border-t border-slate-100/80'}>
                            <div className={`${supportsOutputFormats ? 'mb-1.5' : 'mb-2'} ${settingsLabelClassName}`}>生成数量</div>
                            <div className={supportsOutputFormats ? 'grid grid-cols-4 gap-1.5' : 'flex gap-1.5'}>
                                {([1, 2, 3, 4] as GenerateCount[]).map((count) => (
                                    <button key={count} type="button" aria-pressed={generateCount === count} onClick={() => onGenerateCountChange(count)} className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition-colors ${supportsOutputFormats ? 'min-h-8 px-2' : 'px-3'} ${generateCount === count ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{count} 张</button>
                                ))}
                            </div>
                        </div>}
                    </div>
                </div>
            )}
        </div>
    );
}
