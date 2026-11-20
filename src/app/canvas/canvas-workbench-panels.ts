import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import type { CanvasElement } from '@/components/lovart/canvas-types';
import { loadCanvasSelectedModel, saveCanvasSelectedModel } from './canvas-selected-model-storage';

interface UseCanvasWorkbenchPanelsOptions {
    elements: CanvasElement[];
    storyboardDockMode: 'anchored' | 'docked' | 'collapsed' | null;
    onCloseStoryboardDock: () => void;
}

export type SideDockPanelId = 'layers' | 'history' | 'media' | 'references';

export interface CanvasSideDockLayout {
    primary: SideDockPanelId | null;
    companion: SideDockPanelId | null;
    pinned: SideDockPanelId | null;
    opened: SideDockPanelId[];
    canCompare: boolean;
    gap: number;
    width: number;
    right: number;
}

type SideDockSelection = Pick<CanvasSideDockLayout, 'primary' | 'pinned' | 'opened'>;

const DOCK_WIDTH = 352;
const DOCK_GAP = 12;
const DOCK_INSET = 16;
const MIN_CANVAS_WIDTH = 240;

function subscribeViewportWidth(listener: () => void) {
    window.addEventListener('resize', listener);
    return () => window.removeEventListener('resize', listener);
}

function getViewportWidth() {
    return window.innerWidth;
}

function closeDockPanel(selection: SideDockSelection, panel: SideDockPanelId, canCompare: boolean): SideDockSelection {
    if (selection.primary === panel) {
        const companion = canCompare && selection.pinned !== panel ? selection.pinned : null;
        return { ...selection, primary: companion, pinned: companion };
    }
    return selection.pinned === panel ? { ...selection, pinned: null } : selection;
}

export function useCanvasWorkbenchPanels({
    elements,
    storyboardDockMode,
    onCloseStoryboardDock,
}: UseCanvasWorkbenchPanelsOptions) {
    const [showChat, setShowChat] = useState(false);
    const [dockSelection, setDockSelection] = useState<SideDockSelection>({ primary: null, pinned: null, opened: [] });
    const viewportWidth = useSyncExternalStore(subscribeViewportWidth, getViewportWidth, () => 1024);
    const isWideViewport = viewportWidth >= 720;
    const [selectedModel, _setSelectedModel] = useState(loadCanvasSelectedModel);
    const setSelectedModel = useCallback((model: string) => {
        _setSelectedModel(model);
        saveCanvasSelectedModel(model);
    }, []);
    const [chatPanelMode, setChatPanelMode] = useState<'side' | 'bottom'>('side');
    const [chatExpanded, setChatExpanded] = useState(false);
    const [isQueuePanelCollapsed, setIsQueuePanelCollapsed] = useState(false);

    const openChat = useCallback(() => {
        if (storyboardDockMode) onCloseStoryboardDock();
        setShowChat(true);
    }, [onCloseStoryboardDock, storyboardDockMode]);
    const closeChat = useCallback(() => setShowChat(false), []);
    const toggleChat = useCallback(() => {
        if (storyboardDockMode) {
            openChat();
        } else {
            setShowChat((value) => !value);
        }
    }, [openChat, storyboardDockMode]);
    const toggleChatExpanded = useCallback(() => setChatExpanded((value) => !value), []);
    const toggleQueuePanelCollapsed = useCallback(() => setIsQueuePanelCollapsed((value) => !value), []);

    const sideChatWidth = showChat && chatPanelMode === 'side'
        ? (chatExpanded ? 720 : 420)
        : 0;
    const dockRight = sideChatWidth || DOCK_INSET;
    const enoughSpaceBesideChat = viewportWidth >= sideChatWidth + DOCK_WIDTH + MIN_CANVAS_WIDTH;
    const chatCoversDock = sideChatWidth > 0 && !enoughSpaceBesideChat;
    const comparisonWidth = DOCK_WIDTH * 2 + DOCK_GAP;
    const canCompare = viewportWidth >= dockRight + comparisonWidth + MIN_CANVAS_WIDTH;
    const primary = chatCoversDock || storyboardDockMode ? null : dockSelection.primary;
    const companion = primary && canCompare && dockSelection.pinned !== primary ? dockSelection.pinned : null;
    const dockWidth = primary ? Math.max(0, Math.min(companion ? comparisonWidth : DOCK_WIDTH, viewportWidth - dockRight - DOCK_INSET)) : 0;
    const sideDock: CanvasSideDockLayout = {
        primary,
        companion,
        pinned: dockSelection.pinned,
        opened: dockSelection.opened,
        canCompare,
        gap: DOCK_GAP,
        width: dockWidth,
        right: dockRight,
    };
    const isVisible = (panel: SideDockPanelId) => primary === panel || companion === panel;

    const toggleDockPanel = useCallback((panel: SideDockPanelId) => {
        if (storyboardDockMode) onCloseStoryboardDock();
        if (chatCoversDock) setShowChat(false);
        setDockSelection((previous) => {
            if (!storyboardDockMode && !chatCoversDock && (previous.primary === panel || (canCompare && previous.pinned === panel))) {
                return closeDockPanel(previous, panel, canCompare);
            }
            return {
                ...previous,
                primary: panel,
                opened: previous.opened.includes(panel) ? previous.opened : [...previous.opened, panel],
            };
        });
    }, [canCompare, chatCoversDock, onCloseStoryboardDock, storyboardDockMode]);
    const closeSidePanel = useCallback((panel: SideDockPanelId) => {
        setDockSelection((previous) => closeDockPanel(previous, panel, canCompare));
    }, [canCompare]);
    const toggleSidePanelPin = useCallback((panel: SideDockPanelId) => {
        setDockSelection((previous) => {
            if (previous.pinned === panel) return { ...previous, pinned: null };
            return canCompare ? { ...previous, pinned: panel } : previous;
        });
    }, [canCompare]);
    const toggleLayers = useCallback(() => toggleDockPanel('layers'), [toggleDockPanel]);
    const toggleHistory = useCallback(() => toggleDockPanel('history'), [toggleDockPanel]);
    const toggleMedia = useCallback(() => toggleDockPanel('media'), [toggleDockPanel]);
    const toggleReferences = useCallback(() => toggleDockPanel('references'), [toggleDockPanel]);

    const marks = useMemo(() =>
        elements.filter((element) => element.type === 'mark').map((element) => {
            const targetEl = element.markTargetId ? elements.find((target) => target.id === element.markTargetId) : undefined;
            return {
                id: element.id,
                markNumber: element.markNumber || 0,
                markText: element.markText,
                x: element.x,
                y: element.y,
                targetImageContent: targetEl?.content,
            };
        }),
    [elements]);

    const canvasImages = useMemo(() =>
        elements
            .filter((element) => element.type === 'image' && element.content)
            .map((element) => ({
                id: element.id,
                content: element.content!,
                width: element.width || 0,
                height: element.height || 0,
                x: element.x,
                y: element.y,
            })),
    [elements]);

    return {
        canvasImages,
        chatExpanded,
        chatPanelMode,
        closeChat,
        closeSidePanel,
        isChatMounted: showChat,
        isQueuePanelCollapsed,
        isWideViewport,
        marks,
        openChat,
        selectedModel,
        setChatPanelMode,
        setSelectedModel,
        showChat: showChat && !storyboardDockMode,
        showHistory: isVisible('history'),
        showLayers: isVisible('layers'),
        showMedia: isVisible('media'),
        showReferences: isVisible('references'),
        sideDock,
        rightWorkbenchOffset: storyboardDockMode
            ? (storyboardDockMode === 'docked' && isWideViewport ? 420 + DOCK_INSET : 0)
            : (primary ? dockRight + dockWidth : sideChatWidth),
        toggleChat,
        toggleChatExpanded,
        toggleHistory,
        toggleMedia,
        toggleLayers,
        toggleQueuePanelCollapsed,
        toggleReferences,
        toggleSidePanelPin,
    };
}
