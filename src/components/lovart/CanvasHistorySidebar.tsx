"use client";

import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Clock3, LocateFixed, MapPin } from 'lucide-react';
import { PanelShell, PanelBadge, type PanelComparison } from './PanelShell';

type HistorySummary = {
    lastAction: string;
    patchCount: number;
    currentIndex: number;
    canUndo: boolean;
    canRedo: boolean;
};

type HistoryTimelineEntry = {
    id: number;
    label: string;
    timestamp: number;
    active: boolean;
};

type HistorySidebarChunk = {
    id: string;
    label: string;
    elementCount: number;
    topFrameId?: string;
    isActive: boolean;
    isPinned: boolean;
    isResident: boolean;
};

type ChunkResidencySummary = {
    phase: 'idle' | 'hydrating' | 'releasing';
    residentChunkCount: number;
    residentElementCount: number;
    unloadedChunkCount: number;
    unloadedElementCount: number;
    lastActivatedChunkLabel?: string;
    lastReleasedChunkLabel?: string;
};

interface CanvasHistorySidebarProps {
    summary: HistorySummary;
    timeline: HistoryTimelineEntry[];
    chunks: HistorySidebarChunk[];
    residency: ChunkResidencySummary;
    onTogglePinnedChunk: (chunkId: string) => void;
    onLocateChunk?: (chunkId: string) => void;
    onClose?: () => void;
    comparison?: PanelComparison;
}

function toChunkTestId(chunkId: string) {
    return chunkId.replace(/[^a-z0-9_-]/gi, '-');
}

export function CanvasHistorySidebar({
    summary,
    timeline,
    chunks,
    residency,
    onTogglePinnedChunk,
    onLocateChunk,
    onClose,
    comparison,
}: CanvasHistorySidebarProps) {
    const pinnedCount = chunks.filter((chunk) => chunk.isPinned).length;
    const [chunksExpanded, setChunksExpanded] = useState(false);
    const isHydrating = residency.phase === 'hydrating';

    return (
        <PanelShell
            data-testid="history-sidebar"
            icon={<Clock3 size={12} />}
            title="历史"
            badge={<PanelBadge>{summary.patchCount} 步</PanelBadge>}
            onClose={onClose}
            comparison={comparison}
        >
            <div className="canvas-dock-controls flex items-center justify-between gap-2 text-[12px] text-[var(--canvas-text-secondary)]">
                <span>当前步 <strong className="tabular-nums text-[var(--canvas-text-primary)]">{Math.max(summary.currentIndex + 1, 0)} / {summary.patchCount}</strong></span>
                <span>{summary.canUndo ? '可撤销' : '起点'} · {summary.canRedo ? '可重做' : '最新'}</span>
            </div>

            <div className="canvas-dock-list">
                {residency.phase !== 'idle' && (
                    <div role="status" className="flex items-center gap-1.5 border-b border-[var(--divider)] px-2 py-1.5 text-[12px] text-[var(--canvas-text-secondary)]">
                        <span className={'size-1.5 shrink-0 animate-pulse rounded-full ' + (isHydrating ? 'bg-sky-500' : 'bg-amber-500')} />
                        <span className="shrink-0 font-medium">{isHydrating ? '回填中' : '释放中'}</span>
                        <span className="truncate">{isHydrating ? residency.lastActivatedChunkLabel : residency.lastReleasedChunkLabel}</span>
                    </div>
                )}

                <section className="py-1" aria-label="操作记录" data-testid="history-sidebar-timeline">
                    {timeline.length === 0 ? (
                        <p className="canvas-dock-empty">暂无操作记录</p>
                    ) : timeline.map((entry) => (
                        <div
                            key={entry.id}
                            aria-current={entry.active ? 'step' : undefined}
                            className={'flex min-h-8 items-center justify-between gap-2 rounded-lg px-2 ' + (entry.active ? 'bg-[var(--canvas-hover-strong)]' : 'hover:bg-[var(--canvas-hover)]')}
                        >
                            <span className="truncate text-[12px] font-medium">{entry.label}</span>
                            <span className="shrink-0 text-[11px] tabular-nums text-[var(--canvas-text-secondary)]">
                                {new Date(entry.timestamp).toLocaleTimeString('zh-CN', { hour12: false })}
                            </span>
                        </div>
                    ))}
                </section>

                <section className="border-t border-[var(--divider)] py-1" data-testid="history-sidebar-chunks">
                    <button
                        type="button"
                        onClick={() => setChunksExpanded((previous) => !previous)}
                        aria-expanded={chunksExpanded}
                        className="canvas-dock-control canvas-dock-disclosure w-full"
                    >
                        <span className="flex shrink-0 items-center gap-1 font-medium">
                            {chunksExpanded ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
                            分块管理
                        </span>
                        <span className="truncate text-[11px] tabular-nums">
                            {residency.residentChunkCount} 块驻留 · {residency.residentElementCount} 项
                        </span>
                    </button>
                    {chunksExpanded && (
                        <div>
                            <p className="px-2 py-1 text-[11px] text-[var(--canvas-text-secondary)]">
                                共 {chunks.length} 块
                                {pinnedCount > 0 && ' · ' + pinnedCount + ' 块固定'}
                                {residency.unloadedChunkCount > 0 && ' · ' + residency.unloadedChunkCount + ' 块已卸载'}
                            </p>
                            {chunks.length === 0 ? (
                                <p className="canvas-dock-empty">暂无分块</p>
                            ) : chunks.map((chunk) => (
                                <div key={chunk.id} className="flex min-h-9 items-center justify-between gap-2 rounded-lg px-2 hover:bg-[var(--canvas-hover)]">
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5 text-[12px]">
                                            <span className="truncate font-medium">{chunk.label}</span>
                                            <span className="shrink-0 tabular-nums text-[var(--canvas-text-secondary)]">{chunk.elementCount}</span>
                                        </div>
                                        <div className="flex gap-1.5 text-[11px] text-[var(--canvas-text-secondary)]">
                                            {chunk.isActive && <span className="text-[var(--canvas-success-text)]">激活</span>}
                                            {chunk.isPinned && <span>固定</span>}
                                            {!chunk.isResident && <span>已卸载</span>}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-0.5">
                                        <button
                                            type="button"
                                            data-testid={'history-sidebar-pin-' + toChunkTestId(chunk.id)}
                                            title={chunk.isPinned ? '取消固定' : '固定激活该分块'}
                                            aria-pressed={chunk.isPinned}
                                            onClick={() => onTogglePinnedChunk(chunk.id)}
                                            className="canvas-dock-icon-button"
                                        >
                                            <MapPin size={13} aria-hidden="true" />
                                        </button>
                                        {onLocateChunk && chunk.topFrameId && (
                                            <button type="button" title="定位" onClick={() => onLocateChunk(chunk.id)} className="canvas-dock-icon-button">
                                                <LocateFixed size={13} aria-hidden="true" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            </div>
        </PanelShell>
    );
}
