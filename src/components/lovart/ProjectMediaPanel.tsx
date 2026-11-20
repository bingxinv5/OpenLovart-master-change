'use client';

import { useMemo, useState } from 'react';
import { BookmarkPlus, Copy, Film, Hash, Image as ImageIcon, Images, LocateFixed, Volume2 } from 'lucide-react';
import type { ProjectMediaHistoryItem } from '@/lib/project-media-history';
import { PanelShell, PanelBadge, PanelCleanupMenu, type PanelComparison } from './PanelShell';
import { PanelAssetAction, PanelAssetRow, copyPanelAssetText, formatPanelAssetTime } from './PanelAssetRow';
import { WorkbenchImage } from './WorkbenchImage';

const mediaFilters = [
    { id: 'all', label: '全部' },
    { id: 'image', label: '图片' },
    { id: 'video', label: '视频' },
    { id: 'audio', label: '音频' },
] as const;
const mediaKindLabel = { image: '图片', video: '视频', audio: '音频' } as const;

type MediaFilter = (typeof mediaFilters)[number]['id'];

interface ProjectMediaPanelProps {
    items: ProjectMediaHistoryItem[];
    referenceImages?: string[];
    onClose?: () => void;
    comparison?: PanelComparison;
    onInsertItem: (item: ProjectMediaHistoryItem) => void;
    onLocateSource?: (item: ProjectMediaHistoryItem) => void;
    onSaveAsReference?: (item: ProjectMediaHistoryItem) => void;
    onClearAll?: () => void;
}

export function ProjectMediaPanel({
    items,
    referenceImages = [],
    onClose,
    comparison,
    onInsertItem,
    onLocateSource,
    onSaveAsReference,
    onClearAll,
}: ProjectMediaPanelProps) {
    const [filter, setFilter] = useState<MediaFilter>('all');
    const itemsByType = useMemo(() => ({
        all: items,
        image: items.filter((item) => item.kind === 'image'),
        video: items.filter((item) => item.kind === 'video'),
        audio: items.filter((item) => item.kind === 'audio'),
    }), [items]);
    const referenceImageSet = useMemo(() => new Set(referenceImages), [referenceImages]);
    const filteredItems = itemsByType[filter];

    return (
        <PanelShell
            data-testid="project-media-panel"
            icon={<Images size={12} />}
            title="媒体历史"
            badge={<PanelBadge>{filter === 'all' ? items.length : filteredItems.length + ' / ' + items.length}</PanelBadge>}
            onClose={onClose}
            comparison={comparison}
            actions={onClearAll && items.length > 0 ? <PanelCleanupMenu label="清空项目媒体历史" onClear={onClearAll} /> : undefined}
        >
            <div className="canvas-dock-controls canvas-dock-filter-row" role="group" aria-label="媒体类型">
                {mediaFilters.map(({ id, label }) => (
                    <button
                        key={id}
                        type="button"
                        title={label + ' · ' + itemsByType[id].length + ' 项'}
                        aria-pressed={filter === id}
                        onClick={() => setFilter(id)}
                        className="canvas-dock-control"
                    >
                        {label}
                    </button>
                ))}
            </div>

            <div className="canvas-dock-list" data-testid="project-media-scroll">
                {filteredItems.length === 0 ? (
                    <p className="canvas-dock-empty">{filter === 'all' ? '暂无媒体记录' : '暂无' + mediaKindLabel[filter] + '记录'}</p>
                ) : filteredItems.map((item) => {
                    const { kind, prompt, taskId } = item;
                    const title = prompt?.trim() || '未记录提示词';
                    const savedReference = kind === 'image' && referenceImageSet.has(item.content);
                    const metadata = [item.model, item.aspectRatio, item.imageSize, item.duration].filter(Boolean).join(' · ');
                    const canLocate = onLocateSource && item.sourceElementId;
                    return (
                        <PanelAssetRow
                            key={item.id}
                            title={title}
                            caption={mediaKindLabel[kind] + ' · ' + formatPanelAssetTime(item.createdAt)}
                            badge={savedReference ? <span className="shrink-0 text-[10px] text-[var(--canvas-success-text)]">参考库</span> : undefined}
                            thumbnail={kind === 'image' ? (
                                <WorkbenchImage content={item.content} alt={title} containerClassName="canvas-dock-asset-thumbnail" fit="cover" showSurface={false} />
                            ) : (
                                <div className="canvas-dock-asset-thumbnail">
                                    {kind === 'audio' ? <Volume2 size={16} aria-hidden="true" /> : <Film size={16} aria-hidden="true" />}
                                </div>
                            )}
                            actions={
                                <>
                                    {kind === 'image' && onSaveAsReference && !savedReference && (
                                        <PanelAssetAction title="加入参考库" onClick={() => onSaveAsReference(item)}>
                                            <BookmarkPlus size={14} aria-hidden="true" />
                                        </PanelAssetAction>
                                    )}
                                    <PanelAssetAction title={kind === 'audio' ? '复制素材地址' : '回流画布'} onClick={() => onInsertItem(item)}>
                                        {kind === 'audio' ? <Copy size={14} aria-hidden="true" /> : <ImageIcon size={14} aria-hidden="true" />}
                                    </PanelAssetAction>
                                </>
                            }
                            details={metadata || taskId || prompt || canLocate ? (
                                <>
                                    {metadata && <p className="canvas-dock-asset-meta">{metadata}</p>}
                                    {(taskId || prompt || canLocate) && (
                                        <div className="canvas-dock-filter-row">
                                            {taskId && <button type="button" title="复制 task_id" onClick={() => copyPanelAssetText(taskId)} className="canvas-dock-control"><Hash size={12} aria-hidden="true" />复制 ID</button>}
                                            {prompt && <button type="button" title="复制提示词" onClick={() => copyPanelAssetText(prompt)} className="canvas-dock-control"><Copy size={12} aria-hidden="true" />复制提示词</button>}
                                            {canLocate && <button type="button" title="定位来源" onClick={() => onLocateSource(item)} className="canvas-dock-control"><LocateFixed size={12} aria-hidden="true" />定位来源</button>}
                                        </div>
                                    )}
                                </>
                            ) : undefined}
                        />
                    );
                })}
            </div>
        </PanelShell>
    );
}
