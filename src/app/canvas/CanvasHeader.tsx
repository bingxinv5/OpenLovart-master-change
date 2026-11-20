import { Check, ChevronLeft, CircleAlert, LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import type { KeyboardEvent } from 'react';
import { CanvasWorkbenchSwitcher, type CanvasWorkbenchSwitcherProps } from '@/components/lovart/CanvasWorkbenchSwitcher';

export type CanvasSaveStatus = 'saved' | 'saving' | 'offline';

interface CanvasHeaderProps extends CanvasWorkbenchSwitcherProps {
    title: string;
    isLoading: boolean;
    isSignedIn: boolean;
    saveStatus: CanvasSaveStatus;
    onTitleChange: (title: string) => void;
}

function preserveButtonActivation(event: KeyboardEvent<HTMLElement>) {
    // The canvas also uses Space for temporary panning.
    if (event.code === 'Space' && event.target instanceof HTMLButtonElement) event.stopPropagation();
}

export function CanvasHeader({
    title,
    isLoading,
    isSignedIn,
    saveStatus,
    onTitleChange,
    ...panelProps
}: CanvasHeaderProps) {
    const isSaved = saveStatus === 'saved' && isSignedIn;
    const isSaving = saveStatus === 'saving' && isSignedIn;
    const saveLabel = isSaved ? '已保存到本机' : isSaving ? '保存中' : isSignedIn ? '保存失败' : '未登录';
    const SaveIcon = isSaved ? Check : isSaving ? LoaderCircle : CircleAlert;

    return (
        <header
            className="canvas-header pointer-events-none absolute z-50 flex items-start justify-between gap-2"
            onKeyDown={preserveButtonActivation}
            onKeyUp={preserveButtonActivation}
        >
            <div
                role="group"
                aria-label="项目"
                data-testid="canvas-header-project"
                className="canvas-header-group canvas-floating-toolbar-surface workbench-panel-elevated pointer-events-auto flex min-w-0 items-center gap-0.5 p-[3px]"
            >
                <Link
                    href="/projects"
                    aria-label="返回项目列表"
                    title="返回项目列表"
                    className="canvas-header-control tool-btn shrink-0"
                >
                    <ChevronLeft size={16} aria-hidden="true" />
                    <span className="hidden sm:inline">返回</span>
                </Link>
                <input
                    type="text"
                    aria-label="项目名称"
                    title={title || '未命名'}
                    value={title}
                    onChange={(event) => onTitleChange(event.target.value)}
                    className="canvas-title-input rounded-lg border-none bg-transparent px-1.5 text-[13px] font-semibold"
                    placeholder="未命名"
                    disabled={isLoading}
                    data-testid="canvas-title-input"
                />
                <span
                    role="status"
                    aria-atomic="true"
                    title={saveLabel}
                    className="canvas-header-save-status flex shrink-0 items-center gap-1 whitespace-nowrap px-1.5 text-xs"
                    data-testid="canvas-save-status"
                    data-status={saveStatus}
                    data-tone={isSaved ? 'neutral' : isSaving ? 'pending' : isSignedIn ? 'error' : 'warning'}
                >
                    <SaveIcon size={14} aria-hidden="true" className={isSaving ? 'motion-safe:animate-spin' : undefined} />
                    <span className={isSaved ? 'sr-only' : undefined}>{saveLabel}</span>
                </span>
            </div>

            <CanvasWorkbenchSwitcher {...panelProps} />
        </header>
    );
}
