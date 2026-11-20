'use client';

import { useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { Check, Command, Search, X } from 'lucide-react';
import { CanvasUtilityDialog } from './CanvasUtilityDialog';

export interface CanvasCommandAction {
    id: string;
    label: string;
    description?: string;
    shortcut?: string;
    section: string;
    keywords?: string[];
    active?: boolean;
    perform?: () => void;
}

interface CanvasCommandPaletteProps {
    actions: CanvasCommandAction[];
    onClose: () => void;
}

interface CanvasCommandContentProps {
    actions: CanvasCommandAction[];
    searchRef?: RefObject<HTMLInputElement | null>;
    onExecuted?: () => void;
}

function matchesAction(action: CanvasCommandAction, query: string) {
    if (!query) return true;
    return [
        action.label,
        action.description,
        action.section,
        ...(action.keywords ?? []),
        action.shortcut,
    ].join(' ').toLowerCase().includes(query);
}

export function CanvasCommandPalette({ actions, onClose }: CanvasCommandPaletteProps) {
    const inputRef = useRef<HTMLInputElement>(null);
    return (
        <CanvasUtilityDialog variant="commands" title="命令面板" icon={Command} initialFocusRef={inputRef} onClose={onClose}>
            <CanvasCommandContent actions={actions} searchRef={inputRef} onExecuted={onClose} />
        </CanvasUtilityDialog>
    );
}

export function CanvasCommandContent({ actions, searchRef, onExecuted }: CanvasCommandContentProps) {
    const [query, setQuery] = useState('');
    const [activeActionId, setActiveActionId] = useState<string | null>(null);
    const [executedLabel, setExecutedLabel] = useState('');
    const localInputRef = useRef<HTMLInputElement>(null);
    const inputRef = searchRef ?? localInputRef;
    const resultsRef = useRef<HTMLDivElement>(null);
    const resultsId = useId();
    const canExecute = actions.some((action) => action.perform);

    const normalizedQuery = query.trim().toLowerCase();
    const groups = useMemo(() => {
        const matching = new Map<string, CanvasCommandAction[]>();
        for (const action of actions) {
            if (!matchesAction(action, normalizedQuery)) continue;
            const group = matching.get(action.section);
            if (group) group.push(action);
            else matching.set(action.section, [action]);
        }
        return Array.from(matching.entries());
    }, [actions, normalizedQuery]);

    const orderedActions = groups.flatMap(([, sectionActions]) => sectionActions);
    const activeIndex = Math.max(0, orderedActions.findIndex((action) => action.id === activeActionId));
    const activeAction = orderedActions[activeIndex];
    const optionId = (id: string) => `${resultsId}-${id}`;

    function updateQuery(nextQuery: string) {
        setQuery(nextQuery);
        setActiveActionId(null);
        setExecutedLabel('');
        if (resultsRef.current) resultsRef.current.scrollTop = 0;
    }

    function selectAction(action: CanvasCommandAction) {
        setActiveActionId(action.id);
        if (!action.perform) return;

        action.perform();
        if (onExecuted) onExecuted();
        else setExecutedLabel(action.label);
    }

    function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
        if (event.nativeEvent.isComposing) return;

        if (event.key === 'Enter') {
            event.preventDefault();
            if (activeAction) selectAction(activeAction);
            return;
        }

        if (!activeAction || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const nextIndex = (activeIndex + step + orderedActions.length) % orderedActions.length;
        const nextAction = orderedActions[nextIndex];
        setActiveActionId(nextAction.id);
        document.getElementById(optionId(nextAction.id))?.scrollIntoView({ block: 'nearest' });
    }

    return (
        <div className="canvas-command-content">
            <div className="canvas-command-search-area">
                <div className="canvas-command-search">
                    <Search size={17} className="shrink-0" aria-hidden="true" />
                    <input
                        ref={inputRef}
                        role="combobox"
                        aria-label="搜索命令"
                        aria-controls={resultsId}
                        aria-expanded={orderedActions.length > 0}
                        aria-autocomplete="list"
                        aria-activedescendant={activeAction ? optionId(activeAction.id) : undefined}
                        autoComplete="off"
                        spellCheck={false}
                        value={query}
                        placeholder="搜索命令或快捷键"
                        onChange={(event) => updateQuery(event.target.value)}
                        onKeyDown={handleSearchKeyDown}
                    />
                    {query && (
                        <button
                            type="button"
                            aria-label="清空搜索"
                            title="清空搜索"
                            className="canvas-dock-icon-button"
                            onClick={() => {
                                updateQuery('');
                                inputRef.current?.focus();
                            }}
                        >
                            <X size={14} aria-hidden="true" />
                        </button>
                    )}
                </div>
            </div>

            <div ref={resultsRef} className="canvas-utility-scroll canvas-command-scroll">
                <div id={resultsId} role="listbox" aria-label="命令">
                    {groups.map(([section, sectionActions], groupIndex) => {
                        const headingId = `${resultsId}-group-${groupIndex}`;
                        return (
                            <section key={section} className="canvas-command-group" role="group" aria-labelledby={headingId}>
                                <h3 id={headingId} className="canvas-command-group-title">{section}</h3>
                                {sectionActions.map((action) => (
                                    <button
                                        key={action.id}
                                        id={optionId(action.id)}
                                        type="button"
                                        role="option"
                                        tabIndex={-1}
                                        aria-selected={action.id === activeAction?.id}
                                        title={action.description}
                                        className="canvas-command-option"
                                        onMouseDown={(event) => event.preventDefault()}
                                        onMouseMove={() => setActiveActionId(action.id)}
                                        onClick={() => selectAction(action)}
                                    >
                                        <span className="min-w-0 flex-1 truncate">{action.label}</span>
                                        {action.active && (
                                            <span title="当前启用" className="canvas-command-enabled">
                                                <Check size={14} aria-hidden="true" />
                                                <span className="sr-only">当前启用</span>
                                            </span>
                                        )}
                                        {action.shortcut && <kbd className="canvas-utility-key">{action.shortcut}</kbd>}
                                    </button>
                                ))}
                            </section>
                        );
                    })}
                </div>
                {!activeAction && <p role="status" className="canvas-command-empty">没有匹配的命令</p>}
            </div>

            <footer className="canvas-command-footer">
                {activeAction?.description && <p className="canvas-command-description">{activeAction.description}</p>}
                <div className="canvas-command-keys">
                    <span><kbd className="canvas-utility-key">↑</kbd><kbd className="canvas-utility-key">↓</kbd>选择</span>
                    {canExecute && <span><kbd className="canvas-utility-key">Enter</kbd>执行</span>}
                    {onExecuted && <span><kbd className="canvas-utility-key">Esc</kbd>关闭</span>}
                    {executedLabel && <span className="canvas-command-feedback" role="status">已执行「{executedLabel}」</span>}
                </div>
            </footer>
        </div>
    );
}
