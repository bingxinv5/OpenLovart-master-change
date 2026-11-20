import type React from 'react';
import { CanvasHistorySidebar } from '@/components/lovart/CanvasHistorySidebar';
import { LayersPanel } from '@/components/lovart/LayersPanel';
import { ProjectMediaPanel } from '@/components/lovart/ProjectMediaPanel';
import { ProjectReferencePanel } from '@/components/lovart/ProjectReferencePanel';
import type { CanvasSideDockLayout, SideDockPanelId } from './canvas-workbench-panels';

type LayersPanelProps = React.ComponentProps<typeof LayersPanel>;
type CanvasHistorySidebarProps = React.ComponentProps<typeof CanvasHistorySidebar>;
type ProjectMediaPanelProps = React.ComponentProps<typeof ProjectMediaPanel>;
type ProjectReferencePanelProps = React.ComponentProps<typeof ProjectReferencePanel>;

interface CanvasSideDockPanelsProps {
    dock: CanvasSideDockLayout;
    onClosePanel: (panel: SideDockPanelId) => void;
    onTogglePin: (panel: SideDockPanelId) => void;
    layersProps: LayersPanelProps;
    historyProps: CanvasHistorySidebarProps;
    mediaProps: ProjectMediaPanelProps;
    referenceProps: ProjectReferencePanelProps;
}

export function CanvasSideDockPanels({
    dock,
    onClosePanel,
    onTogglePin,
    layersProps,
    historyProps,
    mediaProps,
    referenceProps,
}: CanvasSideDockPanelsProps) {
    if (dock.opened.length === 0) return null;

    const controlsFor = (panel: SideDockPanelId) => ({
        onClose: () => onClosePanel(panel),
        comparison: {
            pinned: dock.pinned === panel,
            available: dock.canCompare,
            onToggle: () => onTogglePin(panel),
        },
    });
    const panels: Record<SideDockPanelId, React.ReactNode> = {
        layers: <LayersPanel {...layersProps} {...controlsFor('layers')} />,
        history: <CanvasHistorySidebar {...historyProps} {...controlsFor('history')} />,
        media: <ProjectMediaPanel {...mediaProps} {...controlsFor('media')} />,
        references: <ProjectReferencePanel {...referenceProps} {...controlsFor('references')} />,
    };

    return (
        <div
            className="canvas-side-panel canvas-side-dock absolute bottom-4 z-[135]"
            data-testid="canvas-side-dock"
            data-columns={dock.companion ? 2 : 1}
            hidden={!dock.primary}
            style={{ right: dock.right, width: dock.width, columnGap: dock.gap }}
        >
            {dock.opened.map((panel) => {
                const slot = dock.primary === panel ? 'primary' : dock.companion === panel ? 'companion' : null;
                return (
                    <div key={panel} className="canvas-side-dock-slot" data-slot={slot} hidden={!slot}>
                        {panels[panel]}
                    </div>
                );
            })}
        </div>
    );
}
