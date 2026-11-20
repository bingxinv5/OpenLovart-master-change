import { useId } from 'react';
import { AlertCircle } from 'lucide-react';
import type { StoryboardExportOptions } from '@/lib/storyboard-export';
import {
    type StoryboardExportPreviewItem,
    type StoryboardFieldValidation,
    getCaptionByMode,
    getStoryboardMetaTitle,
    getStoryboardMetaNote,
    resolvePreviewTheme,
} from './storyboard-export-panel-utils';

const PREVIEW_ITEM_LIMIT = 8;

function sanitizePreviewCssColor(value: string | undefined, fallback: string) {
    const color = value?.trim();
    if (!color) return fallback;
    if (/^#[0-9a-f]{3,8}$/i.test(color)) return color;
    if (/^rgba?\([0-9.,%\s]+\)$/i.test(color)) return color;
    if (/^hsla?\([0-9.,%\s]+\)$/i.test(color)) return color;
    return fallback;
}

interface StoryboardExportPreviewSectionProps {
    options: StoryboardExportOptions;
    orderedItems: StoryboardExportPreviewItem[];
    previewUrls: Record<string, string>;
    resolvedActiveItemId: string | null;
    validationById: Map<string, StoryboardFieldValidation>;
    onActiveItemChange: (id: string) => void;
}

export function StoryboardExportPreviewSection({
    options,
    orderedItems,
    previewUrls,
    resolvedActiveItemId,
    validationById,
    onActiveItemChange,
}: StoryboardExportPreviewSectionProps) {
    const headingId = useId();
    const backgroundColor = sanitizePreviewCssColor(options.backgroundColor, '#ffffff');
    const textColor = sanitizePreviewCssColor(options.textColor, '#111827');
    const theme = resolvePreviewTheme(options.exportStyle, backgroundColor);
    const previewItems = orderedItems.slice(0, PREVIEW_ITEM_LIMIT);
    const columns = Math.max(1, Math.min(Math.round(options.columns) || 1, previewItems.length));
    const gap = Math.min(14, Math.max(0, options.gap / 3));
    const padding = Math.min(18, Math.max(0, options.padding / 3));
    const structured = options.captionMode === 'storyboard-meta';

    return (
        <section className="space-y-1.5" aria-labelledby={headingId} data-testid="storyboard-export-preview">
            <div className="flex items-center justify-between gap-2">
                <h3 id={headingId} className="text-xs font-semibold">导出预览</h3>
                {previewItems.length < orderedItems.length && (
                    <span className="text-[11px] tabular-nums text-[var(--canvas-text-secondary)]">预览 {previewItems.length} / {orderedItems.length} 张</span>
                )}
            </div>
            <div
                className="rounded-lg border border-[var(--canvas-border)]"
                data-export-style={options.exportStyle ?? 'classic'}
                style={{ backgroundColor: theme.panelBg, padding }}
            >
                {options.showHeader && (options.headerTitle?.trim() || options.headerSubtitle?.trim()) && (
                    <div className="mb-1.5 min-w-0 rounded-lg px-2 py-1.5" style={{ backgroundColor: theme.headerBg }}>
                        <div className={`break-words text-xs font-semibold ${theme.headerText}`}>{options.headerTitle || options.suggestedFileName || '分镜表'}</div>
                        {options.headerSubtitle?.trim() && <div className={`break-words text-[11px] ${theme.headerSubtle}`}>{options.headerSubtitle}</div>}
                    </div>
                )}
                <div
                    className="grid items-start"
                    style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap }}
                    data-testid="storyboard-export-preview-grid"
                >
                    {previewItems.map((item, index) => {
                        const name = item.displayName || item.annotationTitle || '未命名分镜';
                        const active = resolvedActiveItemId === item.id;
                        const invalid = validationById.has(item.id);
                        const caption = !structured && options.captionMode !== 'none' ? getCaptionByMode(item, options.captionMode).trim() || '无文案' : '';
                        const metadata = structured ? [item.storyboardSceneType, item.storyboardCameraMove, item.storyboardDuration] : [];
                        const note = structured ? getStoryboardMetaNote(item) : '';

                        return (
                            <button
                                key={item.id}
                                type="button"
                                aria-label={`编辑镜头 ${name}`}
                                title={caption || name}
                                data-shot-id={item.id}
                                data-active={active}
                                className="block min-w-0 overflow-hidden rounded-md border text-left outline-offset-2 hover:outline-1 hover:outline-[var(--canvas-border-strong)] focus-visible:outline-2 focus-visible:outline-sky-400/80"
                                style={{ backgroundColor: theme.cardBg, borderColor: invalid ? 'var(--canvas-danger-text)' : active ? '#60a5fa' : theme.cardBorder }}
                                onClick={() => onActiveItemChange(item.id)}
                            >
                                {structured && (
                                    <span className="flex items-center gap-1 px-1.5 py-1" style={{ backgroundColor: theme.headerBg }}>
                                        <span className={`min-w-0 flex-1 truncate text-[11px] font-medium ${theme.headerText}`}>
                                            {item.storyboardShotCode || `SHOT ${index + 1}`} · {getStoryboardMetaTitle(item)}
                                        </span>
                                        {invalid && <AlertCircle size={12} className="shrink-0 text-[var(--canvas-danger-text)]" aria-label="需校验" />}
                                    </span>
                                )}
                                <span className="relative block aspect-video max-h-[88px] w-full overflow-hidden bg-slate-900/10">
                                    {previewUrls[item.id] ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={previewUrls[item.id]} alt="" decoding="async" className="h-full w-full object-contain" />
                                    ) : (
                                        <span className="grid h-full place-items-center text-[11px] text-[var(--canvas-text-secondary)]">载入中</span>
                                    )}
                                    {options.showNumbers && (
                                        <span className="absolute left-0.5 top-0.5 min-w-4 rounded bg-slate-900/85 px-0.5 text-center text-[10px] leading-4 text-white">{index + 1}</span>
                                    )}
                                </span>
                                {structured && (
                                    <span className="block space-y-0.5 px-1.5 py-1.5 text-[11px]">
                                        {metadata.map((value, fieldIndex) => {
                                            const label = ['景别', '运镜', '时长'][fieldIndex];
                                            const text = `${label} ${value || '未填写'}`;
                                            return <span key={label} title={text} className={`block truncate ${theme.fieldText}`}>{text}</span>;
                                        })}
                                        <span title={note} className={`block truncate ${theme.fieldText}`}>{note}</span>
                                    </span>
                                )}
                                {caption && (
                                    <span className="line-clamp-2 break-all px-1.5 py-1 text-[11px]" style={{ color: textColor }}>{caption}</span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </div>
        </section>
    );
}
