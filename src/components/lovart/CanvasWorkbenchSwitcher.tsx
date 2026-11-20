"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Bookmark, Ellipsis, History, Images, Layers3, Settings, Sparkles } from 'lucide-react';
import { ApiSettingsDialog } from './ApiSettingsDialog';
import type { CanvasCommandAction } from './CanvasCommandPalette';

export interface CanvasWorkbenchSwitcherProps {
    showLayers: boolean;
    showHistory: boolean;
    showMedia: boolean;
    showReferences: boolean;
    showChat: boolean;
    commandActions: CanvasCommandAction[];
    onToggleLayers: () => void;
    onToggleHistory: () => void;
    onToggleMedia: () => void;
    onToggleReferences: () => void;
    onToggleChat: () => void;
}

const wideToolbarQuery = '(min-width: 900px)';

function subscribeToToolbarWidth(onChange: () => void) {
    const viewport = window.matchMedia(wideToolbarQuery);
    viewport.addEventListener('change', onChange);
    return () => viewport.removeEventListener('change', onChange);
}

interface DockButtonProps {
    icon: ReactNode;
    label: string;
    title?: string;
    active?: boolean;
    compactLabel?: boolean;
    testId?: string;
    opensDialog?: boolean;
    onClick: () => void;
}

function DockButton({
    icon,
    label,
    title = label,
    active,
    compactLabel,
    testId,
    opensDialog,
    onClick,
}: DockButtonProps) {
    return (
        <button
            type="button"
            className={`canvas-header-control tool-btn ${active ? 'active' : ''}`}
            title={title}
            aria-label={label}
            aria-pressed={active}
            aria-haspopup={opensDialog ? 'dialog' : undefined}
            data-testid={testId}
            onClick={onClick}
        >
            {icon}
            <span className={compactLabel ? 'hidden sm:inline' : undefined}>{label}</span>
        </button>
    );
}

function CanvasWorkbenchMoreMenu({
    panels,
    active,
    onOpenSettings,
}: {
    panels: DockButtonProps[];
    active: boolean;
    onOpenSettings: () => void;
}) {
    const [moreOpen, setMoreOpen] = useState(false);
    const moreId = useId();
    const moreRef = useRef<HTMLDivElement>(null);
    const moreButtonRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!moreOpen) return;

        const handleOutside = (event: Event) => {
            if (event.target instanceof Node && !moreRef.current?.contains(event.target)) setMoreOpen(false);
        };
        const handleEscape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            setMoreOpen(false);
            moreButtonRef.current?.focus();
        };

        document.addEventListener('pointerdown', handleOutside);
        document.addEventListener('focusin', handleOutside);
        document.addEventListener('keydown', handleEscape, true);
        return () => {
            document.removeEventListener('pointerdown', handleOutside);
            document.removeEventListener('focusin', handleOutside);
            document.removeEventListener('keydown', handleEscape, true);
        };
    }, [moreOpen]);

    const runMenuAction = (action: () => void) => {
        setMoreOpen(false);
        moreButtonRef.current?.focus();
        action();
    };

    return (
        <div ref={moreRef}>
            <button
                ref={moreButtonRef}
                type="button"
                title="更多操作"
                aria-label="更多操作"
                aria-expanded={moreOpen}
                aria-controls={moreId}
                data-testid="canvas-header-more-toggle"
                className={`canvas-header-control tool-btn ${moreOpen || active ? 'active' : ''}`}
                onClick={() => setMoreOpen(value => !value)}
            >
                <Ellipsis size={16} aria-hidden="true" />
            </button>
            <div
                id={moreId}
                role="group"
                aria-label="更多操作"
                hidden={!moreOpen}
                className="canvas-header-menu canvas-popover absolute right-0 top-full mt-2 w-52 rounded-2xl p-1"
            >
                {panels.map(({ onClick, ...panel }) => (
                    <DockButton key={panel.testId} {...panel} onClick={() => runMenuAction(onClick)} />
                ))}
                <DockButton
                    icon={<Settings size={16} aria-hidden="true" />}
                    label="设置中心"
                    testId="settings-open-button"
                    opensDialog
                    onClick={() => runMenuAction(onOpenSettings)}
                />
            </div>
        </div>
    );
}

export function CanvasWorkbenchSwitcher({
    showLayers,
    showHistory,
    showMedia,
    showReferences,
    showChat,
    commandActions,
    onToggleLayers,
    onToggleHistory,
    onToggleMedia,
    onToggleReferences,
    onToggleChat,
}: CanvasWorkbenchSwitcherProps) {
    const isWide = useSyncExternalStore(subscribeToToolbarWidth, () => window.matchMedia(wideToolbarQuery).matches, () => false);
    const [settingsOpen, setSettingsOpen] = useState(false);

    const secondaryPanels: DockButtonProps[] = [
        { icon: <History size={16} aria-hidden="true" />, label: '历史', title: showHistory ? '关闭历史侧栏' : '打开历史侧栏', active: showHistory, testId: 'canvas-history-toggle', onClick: onToggleHistory },
        { icon: <Images size={16} aria-hidden="true" />, label: '媒体', title: showMedia ? '关闭媒体历史' : '打开媒体历史', active: showMedia, testId: 'canvas-media-toggle', onClick: onToggleMedia },
        { icon: <Bookmark size={16} aria-hidden="true" />, label: '参考', title: showReferences ? '关闭参考库' : '打开参考库', active: showReferences, testId: 'canvas-reference-toggle', onClick: onToggleReferences },
    ];

    return (
        <>
            <div
                role="group"
                aria-label="面板"
                data-testid="canvas-header-panels"
                className="canvas-header-group canvas-floating-toolbar-surface workbench-panel-elevated pointer-events-auto relative flex shrink-0 items-center gap-0.5 p-[3px]"
            >
                <DockButton
                    icon={<Layers3 size={16} aria-hidden="true" />}
                    label="图层"
                    title={showLayers ? '关闭图层面板' : '打开图层面板'}
                    active={showLayers}
                    compactLabel={!isWide}
                    testId="canvas-layers-toggle"
                    onClick={onToggleLayers}
                />
                {isWide && secondaryPanels.map(panel => <DockButton key={panel.testId} {...panel} />)}
                <DockButton
                    icon={<Sparkles size={16} aria-hidden="true" />}
                    label="AI"
                    title={showChat ? '关闭 AI 设计师' : '打开 AI 设计师'}
                    active={showChat}
                    compactLabel={!isWide}
                    testId="canvas-chat-toggle"
                    onClick={onToggleChat}
                />

                {isWide ? (
                    <button
                        type="button"
                        title="设置中心"
                        aria-label="设置中心"
                        aria-haspopup="dialog"
                        data-testid="settings-open-button"
                        className={`canvas-header-control tool-btn ${settingsOpen ? 'active' : ''}`}
                        onClick={() => setSettingsOpen(true)}
                    >
                        <Settings size={16} aria-hidden="true" />
                    </button>
                ) : (
                    <CanvasWorkbenchMoreMenu
                        panels={secondaryPanels}
                        active={showHistory || showMedia || showReferences || settingsOpen}
                        onOpenSettings={() => setSettingsOpen(true)}
                    />
                )}
            </div>
            {settingsOpen && <ApiSettingsDialog commandActions={commandActions} onClose={() => setSettingsOpen(false)} />}
        </>
    );
}
