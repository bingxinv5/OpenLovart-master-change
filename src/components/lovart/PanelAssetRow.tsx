'use client';

import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

interface PanelAssetRowProps {
    thumbnail: ReactNode;
    title: string;
    caption: string;
    badge?: ReactNode;
    actions?: ReactNode;
    details?: ReactNode;
    selection?: ReactNode;
    selected?: boolean;
}

export function PanelAssetRow({ thumbnail, title, caption, badge, actions, details, selection, selected }: PanelAssetRowProps) {
    const [expanded, setExpanded] = useState(false);

    return (
        <div className="canvas-dock-asset-row" data-selected={selected}>
            <div className="canvas-dock-asset-main">
                {selection}
                {thumbnail}
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                        <span title={title} className="min-w-0 truncate text-[12px] font-medium">{title}</span>
                        {badge}
                    </div>
                    <div className="canvas-dock-asset-meta truncate">{caption}</div>
                </div>
                {(actions || details) && (
                    <div className="flex shrink-0 items-center gap-0.5">
                        {actions}
                        {details && (
                            <button
                                type="button"
                                title={expanded ? '收起详情' : '查看详情'}
                                aria-expanded={expanded}
                                onClick={() => setExpanded((value) => !value)}
                                className="canvas-dock-icon-button"
                            >
                                {expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                            </button>
                        )}
                    </div>
                )}
            </div>
            {expanded && details && <div className="canvas-dock-asset-details">{details}</div>}
        </div>
    );
}

export function PanelAssetAction({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            title={title}
            aria-label={title}
            onClick={onClick}
            className="canvas-dock-icon-button"
        >
            {children}
        </button>
    );
}

export function formatPanelAssetTime(timestamp: number) {
    const minutes = Math.max(1, Math.round((Date.now() - timestamp) / 60000));
    if (minutes < 60) return minutes + ' 分钟前';
    const hours = Math.round(minutes / 60);
    if (hours < 24) return hours + ' 小时前';
    return Math.round(hours / 24) + ' 天前';
}

export function copyPanelAssetText(text: string) {
    void navigator.clipboard?.writeText(text).catch(() => {
        // Ignore clipboard rejection so browsing can continue.
    });
}
