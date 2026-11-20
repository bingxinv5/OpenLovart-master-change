"use client";

import React from 'react';
import { Ellipsis, Pin, PinOff, X } from 'lucide-react';

export interface PanelComparison {
    pinned: boolean;
    available: boolean;
    onToggle: () => void;
}

interface PanelShellProps {
    ref?: React.Ref<HTMLDivElement>;
    icon: React.ReactNode;
    title: string;
    badge?: React.ReactNode;
    actions?: React.ReactNode;
    onClose?: () => void;
    comparison?: PanelComparison;
    children: React.ReactNode;
    className?: string;
    'data-testid'?: string;
}

export function PanelShell({
    ref,
    icon,
    title,
    badge,
    actions,
    onClose,
    comparison,
    children,
    className,
    'data-testid': testId,
}: PanelShellProps) {
    return (
        <div
            ref={ref}
            data-testid={testId}
            className={`canvas-theme-panel canvas-dock-panel pointer-events-auto flex h-full min-h-0 w-full flex-col overflow-hidden ${className ?? ''}`}
        >
            <div className="canvas-panel-header flex h-10 shrink-0 items-center justify-between gap-1.5 px-3">
                <div className="flex items-center gap-1.5 min-w-0">
                    <div className="canvas-panel-icon flex h-5 w-5 shrink-0 items-center justify-center rounded-md">
                        {icon}
                    </div>
                    <span className="canvas-panel-title truncate text-[13px] font-semibold">{title}</span>
                    {badge}
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                    {actions}
                    {comparison && (comparison.available || comparison.pinned) && (
                        <button
                            type="button"
                            onClick={comparison.onToggle}
                            aria-pressed={comparison.pinned}
                            aria-label={comparison.pinned ? '取消固定' + title : '固定' + title + '用于并排查看'}
                            title={comparison.pinned ? '取消固定' : '固定此栏，切页时并排显示'}
                            className="canvas-dock-icon-button"
                        >
                            {comparison.pinned ? <PinOff size={14} aria-hidden="true" /> : <Pin size={14} aria-hidden="true" />}
                        </button>
                    )}
                    {onClose && (
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label={`关闭${title}`}
                            className="canvas-dock-icon-button"
                        >
                            <X size={14} />
                        </button>
                    )}
                </div>
            </div>
            {children}
        </div>
    );
}

export function PanelBadge({ children }: { children: React.ReactNode }) {
    return (
        <span className="canvas-panel-badge rounded px-1 py-px text-[10px] font-semibold tabular-nums">
            {children}
        </span>
    );
}

export function PanelCleanupMenu({ label, onClear }: { label: string; onClear: () => void }) {
    return (
        <details
            className="canvas-dock-menu"
            onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
            }}
            onKeyDown={(event) => {
                if (event.key !== 'Escape' || !event.currentTarget.open) return;
                event.stopPropagation();
                event.currentTarget.open = false;
                event.currentTarget.querySelector('summary')?.focus();
            }}
        >
            <summary aria-label="更多操作" title="更多操作" className="canvas-dock-icon-button">
                <Ellipsis size={15} aria-hidden="true" />
            </summary>
            <div className="canvas-popover canvas-dock-menu-popup">
                <button
                    type="button"
                    title={label}
                    className="canvas-dock-control canvas-dock-danger"
                    onClick={(event) => {
                        const menu = event.currentTarget.closest('details');
                        if (menu) {
                            menu.open = false;
                            menu.querySelector('summary')?.focus();
                        }
                        onClear();
                    }}
                >
                    {label}
                </button>
            </div>
        </details>
    );
}
