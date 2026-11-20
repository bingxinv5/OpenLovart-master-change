import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Check, FolderOpen, Pencil, Star, Trash2, X } from 'lucide-react';
import type { ProjectReferenceImageItem } from '@/lib/project-reference-library';
import { WorkbenchImage } from './WorkbenchImage';
import type { FavoriteReferenceImageItem, ImageGenerationHistoryItem, RecentReferenceImageItem } from './image-generation-history';

type LibraryTab = 'project' | 'favorite' | 'library' | 'history';
type PanelRef = RefObject<HTMLDivElement | null>;

interface ImageGeneratorResourceLibraryProps {
    isOpen: boolean;
    generatorRef: PanelRef;
    panelRef: PanelRef;
    projectReferenceImages: ProjectReferenceImageItem[];
    favoriteReferences: FavoriteReferenceImageItem[];
    recentHistory: ImageGenerationHistoryItem[];
    referenceLibrary: RecentReferenceImageItem[];
    referenceImages: Array<File | string>;
    maxReferenceImages: number;
    editingFavoriteId: string | null;
    favoriteLabelDraft: string;
    isGenerating: boolean;
    onToggle: () => void;
    onFavoriteLabelDraftChange: (value: string) => void;
    onApplyProjectReference: (item: ProjectReferenceImageItem) => void;
    onApplyFavoriteReference: (item: FavoriteReferenceImageItem) => void;
    onStartRenameFavorite: (item: FavoriteReferenceImageItem) => void;
    onCommitFavoriteRename: (id: string) => void;
    onDeleteFavorite: (id: string) => void;
    onApplyHistoryItem: (item: ImageGenerationHistoryItem) => void;
    onClearHistory: () => void;
    onApplyReferenceLibraryImage: (image: string) => void;
    onSaveReferenceFavorite: (value: string, seedLabel?: string) => void;
    formatHistoryTime: (timestamp: number) => string;
}

const PANEL_WIDTH = 384;
const PANEL_MAX_HEIGHT = 368;
const EDGE = 12;
const GAP = 12;
const CORNER_CLEARANCE = 52;
const MIN_PANEL_HEIGHT = 88;
const MIN_BELOW_HEIGHT = 100;

function useResourceLibraryPosition(isOpen: boolean, generatorRef: PanelRef, panelRef: PanelRef) {
    useLayoutEffect(() => {
        const generator = generatorRef.current;
        const panel = panelRef.current;
        if (!isOpen || !generator || !panel) return;

        const shell = generator.closest('.canvas-page-shell');
        const header = shell?.querySelector('.canvas-header');
        const dock = shell?.querySelector('[data-testid="canvas-side-dock"]');
        let frame: number | null = null;

        const position = () => {
            const anchor = generator.getBoundingClientRect();
            const viewport = shell?.getBoundingClientRect();
            const left = Math.max(0, viewport?.left ?? 0) + ((viewport?.width ?? window.innerWidth) >= 768 ? 76 : EDGE);
            const viewportRight = Math.min(window.innerWidth, viewport?.right ?? window.innerWidth);
            const rightEdge = viewportRight - EDGE;
            const top = Math.max(EDGE, (header?.getBoundingClientRect().bottom ?? 0) + EDGE);
            const width = Math.min(PANEL_WIDTH, rightEdge - left);
            const dockBounds = dock?.getBoundingClientRect();
            const right = dockBounds && dockBounds.width > 0 && dockBounds.left - GAP - left >= width
                ? Math.min(rightEdge, dockBounds.left - GAP)
                : rightEdge;

            const rightOfGenerator = Math.max(left, anchor.right + GAP);
            const leftOfGenerator = Math.min(anchor.left - GAP, right) - width;
            const fitsRight = rightOfGenerator + width <= right;
            const fitsLeft = leftOfGenerator >= left;
            const x = fitsRight ? rightOfGenerator : fitsLeft ? leftOfGenerator
                : Math.max(left, Math.min(anchor.right - width, right - width));
            const bottomMargin = x + width > viewportRight - CORNER_CLEARANCE ? CORNER_CLEARANCE : EDGE;
            const bottom = Math.min(window.innerHeight, viewport?.bottom ?? window.innerHeight) - bottomMargin;
            const sideTop = Math.max(top, Math.min(anchor.top, bottom - PANEL_MAX_HEIGHT));
            let y = sideTop;
            let height = bottom - sideTop;
            let placement = fitsRight ? 'right' : 'left';
            let bottomAnchor: number | undefined;

            if (!fitsRight && !fitsLeft) {
                const belowTop = Math.max(top, anchor.bottom + GAP);
                const aboveBottom = Math.min(bottom, anchor.top - GAP);
                const belowHeight = bottom - belowTop;
                const aboveHeight = aboveBottom - top;
                if (belowHeight >= MIN_BELOW_HEIGHT || (belowHeight >= MIN_PANEL_HEIGHT && belowHeight >= aboveHeight)) {
                    placement = 'below';
                    y = belowTop;
                    height = belowHeight;
                } else if (aboveHeight >= MIN_PANEL_HEIGHT) {
                    placement = 'above';
                    bottomAnchor = window.innerHeight - aboveBottom;
                    height = aboveHeight;
                } else {
                    placement = 'viewport';
                    y = top;
                    height = bottom - top;
                }
            }

            panel.style.width = `${Math.max(0, width)}px`;
            panel.style.left = `${x}px`;
            panel.style.top = bottomAnchor === undefined ? `${y}px` : 'auto';
            panel.style.bottom = bottomAnchor === undefined ? 'auto' : `${bottomAnchor}px`;
            const maxHeight = Math.max(0, Math.min(PANEL_MAX_HEIGHT, height));
            panel.style.maxHeight = `${maxHeight}px`;
            panel.dataset.placement = placement;
            panel.dataset.compact = String(maxHeight < 156);
        };

        const schedule = () => {
            if (frame !== null) return;
            frame = requestAnimationFrame(() => {
                frame = null;
                position();
            });
        };

        position();
        panel.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
        const resize = new ResizeObserver(schedule);
        for (const element of [generator, shell, header, dock]) {
            if (element) resize.observe(element);
        }
        const movement = new MutationObserver(schedule);
        movement.observe(generator, { attributes: true, attributeFilter: ['style', 'class'] });
        if (dock) movement.observe(dock, { attributes: true, attributeFilter: ['style', 'hidden'] });
        window.addEventListener('resize', schedule);
        return () => {
            if (frame !== null) cancelAnimationFrame(frame);
            resize.disconnect();
            movement.disconnect();
            window.removeEventListener('resize', schedule);
        };
    }, [isOpen, generatorRef, panelRef]);
}

function ReferenceRow({
    image, label, selected, atLimit, onApply, editor, children,
}: {
    image: string;
    label: string;
    selected: boolean;
    atLimit: boolean;
    onApply: () => void;
    editor?: ReactNode;
    children: ReactNode;
}) {
    const thumbnail = (
        <WorkbenchImage
            content={image}
            alt=""
            displayPixels={64}
            loading="lazy"
            deferFinalUpgrade
            fit="cover"
            showSurface={false}
            containerClassName="h-10 w-16 shrink-0 overflow-hidden rounded-md border border-[var(--canvas-border)]"
        />
    );
    return (
        <div className="flex min-h-12 items-center gap-1 py-1">
            {editor ? (
                <div className="flex min-w-0 flex-1 items-center gap-2">{thumbnail}{editor}</div>
            ) : (
                <button
                    type="button"
                    onClick={onApply}
                    disabled={selected || atLimit}
                    aria-pressed={selected}
                    title={label}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-lg text-left enabled:hover:bg-[var(--canvas-hover)]"
                >
                    {thumbnail}
                    <span className="min-w-0 flex-1 truncate text-xs">{label}</span>
                    <span className="canvas-context-quiet-action whitespace-nowrap">
                        {selected ? <><Check size={12} />已添加</> : '加入'}
                    </span>
                </button>
            )}
            <div className="flex shrink-0 items-center">{children}</div>
        </div>
    );
}

export function ImageGeneratorResourceLibrary({
    isOpen,
    generatorRef,
    panelRef,
    projectReferenceImages,
    favoriteReferences,
    recentHistory,
    referenceLibrary,
    referenceImages,
    maxReferenceImages,
    editingFavoriteId,
    favoriteLabelDraft,
    isGenerating,
    onToggle,
    onFavoriteLabelDraftChange,
    onApplyProjectReference,
    onApplyFavoriteReference,
    onStartRenameFavorite,
    onCommitFavoriteRename,
    onDeleteFavorite,
    onApplyHistoryItem,
    onClearHistory,
    onApplyReferenceLibraryImage,
    onSaveReferenceFavorite,
    formatHistoryTime,
}: ImageGeneratorResourceLibraryProps) {
    const id = useId();
    const triggerRef = useRef<HTMLButtonElement>(null);
    const [lastTab, setLastTab] = useState<LibraryTab>('project');
    const tabOptions = [
        { key: 'project' as const, label: '项目', count: projectReferenceImages.length },
        { key: 'favorite' as const, label: '收藏', count: favoriteReferences.length },
        { key: 'library' as const, label: '图库', count: referenceLibrary.length },
        { key: 'history' as const, label: '历史', count: recentHistory.length },
    ].filter(tab => tab.count > 0);
    const activeTab = tabOptions.find(tab => tab.key === lastTab)?.key ?? tabOptions[0]?.key;
    const visible = isOpen && !!activeTab;
    useResourceLibraryPosition(visible, generatorRef, panelRef);

    if (!activeTab) return null;

    const selectedImages = new Set(referenceImages);
    const favoriteImages = new Set(favoriteReferences.map(item => item.image));
    const atLimit = referenceImages.length >= maxReferenceImages;
    const close = () => {
        onToggle();
        triggerRef.current?.focus({ preventScroll: true });
    };
    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            close();
            return;
        }
        if (!(event.target instanceof HTMLButtonElement) || event.target.getAttribute('role') !== 'tab') return;
        const current = tabOptions.findIndex(tab => tab.key === activeTab);
        const count = tabOptions.length;
        const targets: Partial<Record<string, number>> = {
            ArrowLeft: (current + count - 1) % count,
            ArrowRight: (current + 1) % count,
            Home: 0,
            End: count - 1,
        };
        const next = targets[event.key];
        if (next === undefined) return;
        event.preventDefault();
        const key = tabOptions[next].key;
        setLastTab(key);
        document.getElementById(`${id}-${key}`)?.focus({ preventScroll: true });
    };

    return (
        <div className="shrink-0" data-popover-menu>
            <button
                ref={triggerRef}
                type="button"
                data-testid="image-generator-resource-button"
                title="资源库"
                aria-expanded={visible}
                aria-controls={visible ? id : undefined}
                onClick={onToggle}
                className="canvas-context-quiet-action gap-1.5 whitespace-nowrap"
            >
                <FolderOpen size={14} />资源库
            </button>
            {visible && createPortal(
                <div
                    ref={panelRef}
                    id={id}
                    data-popover-menu
                    data-testid="image-generator-resource-library"
                    role="region"
                    aria-label="资源库"
                    className="canvas-context-glass group/resource-library fixed z-[225] flex flex-col overflow-hidden"
                    onKeyDown={handleKeyDown}
                >
                    <div className="canvas-context-popover-header !min-h-10 !px-2 !py-1">
                        <div className="flex flex-wrap items-center gap-0.5" role="tablist" aria-label="资源来源">
                            {tabOptions.map(tab => (
                                <button
                                    key={tab.key}
                                    id={`${id}-${tab.key}`}
                                    type="button"
                                    role="tab"
                                    aria-controls={`${id}-items`}
                                    aria-selected={activeTab === tab.key}
                                    tabIndex={activeTab === tab.key ? 0 : -1}
                                    onClick={() => setLastTab(tab.key)}
                                    className="canvas-context-quiet-action whitespace-nowrap !text-xs aria-selected:bg-[var(--canvas-hover-strong)] aria-selected:font-semibold"
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                            {activeTab === 'history' ? (
                                <button type="button" onClick={onClearHistory} title="清空历史和图库" className="canvas-context-quiet-action whitespace-nowrap">清空历史</button>
                            ) : (
                                <span aria-live="polite" className="whitespace-nowrap text-[11px] tabular-nums text-[var(--canvas-text-secondary)]">
                                    已添加 {referenceImages.length} / {maxReferenceImages}
                                </span>
                            )}
                            <button type="button" title="关闭资源库" aria-label="关闭资源库" className="canvas-context-icon-action" onClick={close}><X size={14} /></button>
                        </div>
                    </div>
                    <div
                        key={activeTab}
                        id={`${id}-items`}
                        role="tabpanel"
                        tabIndex={0}
                        aria-labelledby={`${id}-${activeTab}`}
                        className="canvas-context-popover-body p-2.5 group-data-[compact=true]/resource-library:py-1"
                    >
                        {activeTab === 'project' && (
                            <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
                                {projectReferenceImages.map(item => {
                                    const selected = selectedImages.has(item.image);
                                    return (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onClick={() => onApplyProjectReference(item)}
                                            disabled={selected || atLimit}
                                            aria-pressed={selected}
                                            title={item.label}
                                            className="canvas-context-reference-card disabled:cursor-default"
                                        >
                                            <WorkbenchImage content={item.image} alt="" displayPixels={120} loading="lazy" deferFinalUpgrade fit="cover" showSurface={false}
                                                containerClassName="h-[72px] w-full group-data-[compact=true]/resource-library:h-9" />
                                            {selected && <span className="canvas-context-reference-check"><Check size={11} aria-hidden="true" /></span>}
                                            <span className="block truncate px-2 leading-5">{item.label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                        {activeTab === 'favorite' && (
                            <div className="divide-y divide-[var(--divider)]">
                                {favoriteReferences.map(item => {
                                    const editing = editingFavoriteId === item.id;
                                    return (
                                        <ReferenceRow
                                            key={item.id}
                                            image={item.image}
                                            label={item.label}
                                            selected={selectedImages.has(item.image)}
                                            atLimit={atLimit}
                                            onApply={() => onApplyFavoriteReference(item)}
                                            editor={editing && (
                                                <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={event => {
                                                    event.preventDefault();
                                                    onCommitFavoriteRename(item.id);
                                                }}>
                                                    <input autoFocus value={favoriteLabelDraft} aria-label="常用参考名称" onChange={event => onFavoriteLabelDraftChange(event.target.value)}
                                                        className="canvas-settings-input h-7 min-w-0 flex-1 rounded-md px-2 text-xs" />
                                                    <button type="submit" className="canvas-context-icon-action" title="保存常用参考名称" aria-label="保存常用参考名称"><Check size={14} /></button>
                                                </form>
                                            )}
                                        >
                                            {!editing && <button type="button" className="canvas-context-icon-action" onClick={() => onStartRenameFavorite(item)} title="重命名常用参考" aria-label="重命名常用参考"><Pencil size={14} /></button>}
                                            <button type="button" className="canvas-context-icon-action" onClick={() => onDeleteFavorite(item.id)} title="删除常用参考" aria-label="删除常用参考"><Trash2 size={14} /></button>
                                        </ReferenceRow>
                                    );
                                })}
                            </div>
                        )}
                        {activeTab === 'library' && (
                            <div className="divide-y divide-[var(--divider)]">
                                {referenceLibrary.map((item, index) => {
                                    const favorited = favoriteImages.has(item.image);
                                    return (
                                        <ReferenceRow
                                            key={item.image}
                                            image={item.image}
                                            label={item.prompt || `参考图 ${index + 1}`}
                                            selected={selectedImages.has(item.image)}
                                            atLimit={atLimit}
                                            onApply={() => onApplyReferenceLibraryImage(item.image)}
                                        >
                                            <button
                                                type="button"
                                                className="canvas-context-icon-action"
                                                onClick={() => onSaveReferenceFavorite(item.image, item.prompt)}
                                                aria-pressed={favorited}
                                                title={favorited ? '已收藏' : '收藏图片'}
                                                aria-label={favorited ? '已收藏' : '收藏图片'}
                                            >
                                                <Star size={15} className={favorited ? 'fill-current' : undefined} />
                                            </button>
                                        </ReferenceRow>
                                    );
                                })}
                            </div>
                        )}
                        {activeTab === 'history' && (
                            <div className="divide-y divide-[var(--divider)]">
                                {recentHistory.map(item => {
                                    const details = [item.aspectRatio, item.imageSize, `${item.generateCount} 张`];
                                    if (item.referenceImages.length) details.push(`${item.referenceImages.length} 张参考图`);
                                    details.push(formatHistoryTime(item.createdAt));
                                    return (
                                        <div key={item.id} className="flex min-h-12 items-center gap-2 px-0.5 py-1.5">
                                            <div className="min-w-0 flex-1">
                                                <div className="truncate text-xs font-medium" title={item.prompt}>{item.prompt}</div>
                                                <div className="mt-0.5 text-[11px] text-[var(--canvas-text-secondary)]">{details.join(' · ')}</div>
                                            </div>
                                            <button
                                                type="button"
                                                className="canvas-context-quiet-action whitespace-nowrap bg-[var(--canvas-hover)] disabled:opacity-50"
                                                onClick={() => onApplyHistoryItem(item)}
                                                disabled={isGenerating}
                                            >
                                                回填
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>,
                document.body,
            )}
        </div>
    );
}
