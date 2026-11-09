import React, { useEffect, useRef } from 'react';
import { Download } from 'lucide-react';
import type { CanvasElementExportFormat, CanvasMediaSaveMode } from './canvas-types';
import { getMediaExportOptions } from './export-format-options';

interface ExportMenuProps {
    kind: 'image' | 'video';
    onSelect: (format: CanvasElementExportFormat, mode?: CanvasMediaSaveMode) => void;
    auxiliaryCount?: number;
    onSelectAuxiliary?: (index: number) => void;
    onClose?: () => void;
    requestedSizeLabel?: string;
    className?: string;
}

export function ExportMenu({ kind, onSelect, auxiliaryCount = 0, onSelectAuxiliary, onClose, requestedSizeLabel, className = 'w-48' }: ExportMenuProps) {
    const options = getMediaExportOptions(kind);
    const menuRef = useRef<HTMLDivElement>(null);
    const closeRef = useRef(onClose);
    useEffect(() => { closeRef.current = onClose; }, [onClose]);
    useEffect(() => {
        const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        menuRef.current?.querySelector('button')?.focus();
        const handleEscape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopImmediatePropagation();
            closeRef.current?.();
            trigger?.focus();
        };
        document.addEventListener('keydown', handleEscape, true);
        return () => document.removeEventListener('keydown', handleEscape, true);
    }, []);

    return (
        <div ref={menuRef} role="group" aria-label="媒体导出" className={`whitespace-normal rounded-[14px] border border-slate-200/60 bg-white/96 backdrop-blur-xl p-2 shadow-xl ${className}`.trim()}>
            <div className="px-1 pb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                {kind === 'video' ? '下载视频' : '下载格式'}
            </div>
            <div className={`grid gap-1.5 ${options.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
                {options.map((item) => (
                    <button
                        key={`${kind}-${item.format}-${item.label}`}
                        onClick={() => onSelect(item.format, 'download')}
                        className="flex items-center justify-center gap-1 rounded-xl border border-slate-200/60 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-all hover:border-slate-300 hover:bg-slate-50"
                    >
                        <Download size={12} className="text-slate-400" />
                        {item.label}
                    </button>
                ))}
            </div>
            {requestedSizeLabel && (
                <button type="button" onClick={() => onSelect('png-requested', 'download')}
                    title="按请求尺寸等比适配，留白部分透明"
                    className="mt-1.5 block w-full rounded-lg px-2 py-2 text-xs text-slate-700 hover:bg-slate-50">
                    {requestedSizeLabel}
                </button>
            )}
            {onSelectAuxiliary && Array.from({ length: auxiliaryCount }, (_, index) => (
                <button key={index} type="button" onClick={() => onSelectAuxiliary(index)}
                    className="mt-1.5 block w-full rounded-lg px-2 py-2 text-xs text-slate-700 hover:bg-slate-50">
                    下载附带分镜 PNG{auxiliaryCount > 1 ? ` ${index + 1}` : ''}
                </button>
            ))}
            <button type="button" onClick={() => onSelect('original', 'save-as')}
                className="mt-1.5 block w-full rounded-lg px-2 py-2 text-xs text-slate-500 hover:bg-slate-50">
                原格式另存为…
            </button>
        </div>
    );
}
