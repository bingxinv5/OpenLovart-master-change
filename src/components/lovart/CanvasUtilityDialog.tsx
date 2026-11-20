'use client';

import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { X, type LucideIcon } from 'lucide-react';

interface CanvasUtilityDialogProps {
    variant: 'commands' | 'shortcuts';
    title: string;
    icon: LucideIcon;
    initialFocusRef?: RefObject<HTMLElement | null>;
    onClose: () => void;
    children: ReactNode;
}

export function CanvasUtilityDialog({
    variant,
    title,
    icon: Icon,
    initialFocusRef,
    onClose,
    children,
}: CanvasUtilityDialogProps) {
    const titleId = useId();
    const dialogRef = useRef<HTMLDialogElement>(null);

    useLayoutEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        dialog.showModal();
        initialFocusRef?.current?.focus();
        return () => dialog.close();
    }, [initialFocusRef]);

    return (
        <dialog
            ref={dialogRef}
            className="canvas-utility-dialog"
            data-variant={variant}
            aria-labelledby={titleId}
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            onClick={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
            onKeyDown={(event) => event.stopPropagation()}
            onPaste={(event) => event.stopPropagation()}
        >
            <header className="canvas-utility-header">
                <Icon size={17} aria-hidden="true" />
                <h2 id={titleId} className="flex-1 text-base font-semibold">{title}</h2>
                <button
                    type="button"
                    aria-label={`关闭${title}`}
                    title={`关闭${title}`}
                    className="canvas-settings-action canvas-settings-icon"
                    onClick={onClose}
                >
                    <X size={16} aria-hidden="true" />
                </button>
            </header>
            {children}
        </dialog>
    );
}
