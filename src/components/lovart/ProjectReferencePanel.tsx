'use client';

import { useMemo, useState } from 'react';
import { Bookmark, CheckSquare, Copy, Image as ImageIcon, LocateFixed, Square, Trash2 } from 'lucide-react';
import type { ProjectReferenceImageItem } from '@/lib/project-reference-library';
import { PanelShell, PanelBadge, PanelCleanupMenu, type PanelComparison } from './PanelShell';
import { PanelAssetAction, PanelAssetRow, copyPanelAssetText, formatPanelAssetTime } from './PanelAssetRow';
import { WorkbenchImage } from './WorkbenchImage';

interface ProjectReferencePanelProps {
    items: ProjectReferenceImageItem[];
    onClose?: () => void;
    comparison?: PanelComparison;
    onInsertItem: (item: ProjectReferenceImageItem) => void;
    onInsertItems?: (items: ProjectReferenceImageItem[]) => void;
    onLocateSource?: (item: ProjectReferenceImageItem) => void;
    onDeleteItem?: (item: ProjectReferenceImageItem) => void;
    onDeleteItems?: (items: ProjectReferenceImageItem[]) => void;
    onClearAll?: () => void;
}

export function ProjectReferencePanel({
    items,
    onClose,
    comparison,
    onInsertItem,
    onInsertItems,
    onLocateSource,
    onDeleteItem,
    onDeleteItems,
    onClearAll,
}: ProjectReferencePanelProps) {
    const [selectMode, setSelectMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
    const selectedItems = useMemo(() => items.filter((item) => selectedIdSet.has(item.id)), [items, selectedIdSet]);
    const allSelected = items.length > 0 && selectedItems.length === items.length;

    const toggleItem = (id: string) => {
        setSelectedIds((previous) => previous.includes(id) ? previous.filter((itemId) => itemId !== id) : [...previous, id]);
    };

    const exitSelectMode = () => {
        setSelectMode(false);
        setSelectedIds([]);
    };

    const handleBatchInsert = () => {
        if (selectedItems.length === 0) return;
        if (onInsertItems) {
            onInsertItems(selectedItems);
        } else {
            selectedItems.forEach(onInsertItem);
        }
        exitSelectMode();
    };

    const handleBatchDelete = () => {
        if (selectedItems.length === 0 || !onDeleteItems) return;
        onDeleteItems(selectedItems);
        exitSelectMode();
    };

    return (
        <PanelShell
            data-testid="project-reference-panel"
            icon={<Bookmark size={12} />}
            title="项目参考库"
            badge={<PanelBadge>{items.length}</PanelBadge>}
            onClose={onClose}
            comparison={comparison}
            actions={items.length > 0 ? (
                <>
                    <button
                        type="button"
                        aria-pressed={selectMode}
                        onClick={() => selectMode ? exitSelectMode() : setSelectMode(true)}
                        className="canvas-dock-control"
                    >
                        {selectMode ? '完成' : '选择'}
                    </button>
                    {!selectMode && onClearAll && <PanelCleanupMenu label="清空项目参考库" onClear={onClearAll} />}
                </>
            ) : undefined}
        >
            {selectMode && items.length > 0 && (
                <div className="canvas-dock-controls flex flex-wrap items-center justify-between gap-1" data-testid="project-reference-batch-toolbar">
                    <button
                        type="button"
                        onClick={() => setSelectedIds(allSelected ? [] : items.map((item) => item.id))}
                        data-testid="project-reference-select-all"
                        aria-pressed={allSelected}
                        className="canvas-dock-control"
                    >
                        {allSelected ? <CheckSquare size={13} aria-hidden="true" /> : <Square size={13} aria-hidden="true" />}
                        {allSelected ? '取消全选' : '全选'}
                    </button>
                    <div className="flex items-center gap-1">
                        <span className="canvas-dock-asset-meta tabular-nums" role="status">已选 {selectedItems.length} 项</span>
                        {selectedItems.length > 0 && (
                            <>
                                {onDeleteItems && (
                                    <button type="button" onClick={handleBatchDelete} data-testid="project-reference-batch-delete" className="canvas-dock-control canvas-dock-danger">
                                        移出
                                    </button>
                                )}
                                <button type="button" onClick={handleBatchInsert} className="canvas-dock-control bg-[var(--canvas-hover-strong)]">
                                    回流
                                </button>
                            </>
                        )}
                    </div>
                </div>
            )}

            <div className="canvas-dock-list" data-testid="project-reference-scroll">
                {items.length === 0 ? (
                    <p className="canvas-dock-empty">暂无参考图</p>
                ) : items.map((item) => {
                    const prompt = item.prompt?.trim();
                    const title = item.label?.trim() || prompt || '参考图';
                    const selected = selectedIdSet.has(item.id);
                    const canLocate = onLocateSource && item.sourceElementId;
                    return (
                        <PanelAssetRow
                            key={item.id}
                            title={title}
                            caption={formatPanelAssetTime(item.lastUsedAt || item.createdAt)}
                            thumbnail={<WorkbenchImage content={item.image} alt={title} containerClassName="canvas-dock-asset-thumbnail" fit="cover" showSurface={false} />}
                            selected={selectMode && selected}
                            selection={selectMode ? (
                                <button
                                    type="button"
                                    onClick={() => toggleItem(item.id)}
                                    data-testid={'project-reference-select-' + item.id}
                                    aria-label={'选择' + title}
                                    aria-pressed={selected}
                                    className="canvas-dock-icon-button"
                                >
                                    {selected ? <CheckSquare size={15} aria-hidden="true" /> : <Square size={15} aria-hidden="true" />}
                                </button>
                            ) : undefined}
                            actions={!selectMode ? (
                                <PanelAssetAction title="回流画布" onClick={() => onInsertItem(item)}>
                                    <ImageIcon size={14} aria-hidden="true" />
                                </PanelAssetAction>
                            ) : undefined}
                            details={!selectMode && (prompt || canLocate || onDeleteItem) ? (
                                <>
                                    {prompt && prompt !== title && <p className="canvas-dock-asset-meta whitespace-pre-wrap">{prompt}</p>}
                                    <div className="canvas-dock-filter-row">
                                        {prompt && <button type="button" title="复制提示词" onClick={() => copyPanelAssetText(prompt)} className="canvas-dock-control"><Copy size={12} aria-hidden="true" />复制提示词</button>}
                                        {canLocate && <button type="button" title="定位来源" onClick={() => onLocateSource(item)} className="canvas-dock-control"><LocateFixed size={12} aria-hidden="true" />定位来源</button>}
                                        {onDeleteItem && <button type="button" title="移出参考库" onClick={() => onDeleteItem(item)} className="canvas-dock-control canvas-dock-danger"><Trash2 size={12} aria-hidden="true" />移出</button>}
                                    </div>
                                </>
                            ) : undefined}
                        />
                    );
                })}
            </div>
        </PanelShell>
    );
}
