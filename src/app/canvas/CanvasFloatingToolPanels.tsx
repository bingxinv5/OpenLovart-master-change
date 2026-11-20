import React, { type CSSProperties, type RefObject } from 'react';
import { AnnotateImagePanel } from '@/components/lovart/AnnotateImagePanel';
import { CropImagePanel } from '@/components/lovart/CropImagePanel';
import { FloatingToolbar } from '@/components/lovart/FloatingToolbar';
import { ImageGeneratorPanel } from '@/components/lovart/ImageGeneratorPanel';
import { SplitStoryboardPanel } from '@/components/lovart/SplitStoryboardPanel';
import { StoryboardPlannerPanel } from '@/components/lovart/StoryboardPlannerPanel';
import { VideoGeneratorPanel } from '@/components/lovart/VideoGeneratorPanel';
import type { CanvasElement } from '@/components/lovart/canvas-types';
import { isCanvasImageGenerationPanelElement, isCanvasVideoGenerationPanelElement } from '@/components/lovart/canvas-types';
import type { CanvasVisualViewport } from '@/components/lovart/floating-panel-position';
import { StoryboardExportSelection } from './StoryboardExportSelection';
import { ZoomControl } from './ZoomControl';

type FloatingToolbarProps = React.ComponentProps<typeof FloatingToolbar>;
type StoryboardPlannerPanelProps = React.ComponentProps<typeof StoryboardPlannerPanel>;
type ImageGeneratorPanelProps = React.ComponentProps<typeof ImageGeneratorPanel>;
type VideoGeneratorPanelProps = React.ComponentProps<typeof VideoGeneratorPanel>;
type StoryboardExportSelectionProps = React.ComponentProps<typeof StoryboardExportSelection>;
type AnnotateImagePanelProps = React.ComponentProps<typeof AnnotateImagePanel>;
type CropImagePanelProps = React.ComponentProps<typeof CropImagePanel>;
type SplitStoryboardPanelProps = React.ComponentProps<typeof SplitStoryboardPanel>;
type ZoomControlProps = React.ComponentProps<typeof ZoomControl>;

interface CanvasFloatingToolPanelsProps {
    visualViewportRef: RefObject<CanvasVisualViewport>;
    toolbarProps: FloatingToolbarProps;
    selectedGeneratorElement: CanvasElement | null;
    selectedGeneratorPanelStyle: CSSProperties | null | undefined;
    storyboardPlannerSourceElement: CanvasElement | null;
    storyboardPlannerDock: NonNullable<StoryboardPlannerPanelProps['dock']>;
    selectedModel: StoryboardPlannerPanelProps['selectedModel'];
    projectReferenceItems: StoryboardPlannerPanelProps['projectReferenceImages'];
    generatorPanelCanvasImages: StoryboardPlannerPanelProps['canvasImages'];
    selectedCanvasImageIds: StoryboardPlannerPanelProps['selectedCanvasImageIds'];
    canvasElements: ImageGeneratorPanelProps['canvasElements'];
    generatorSubmittingMap: Record<string, boolean>;
    projectMediaItems: VideoGeneratorPanelProps['projectMediaItems'];
    onUseProjectReferenceImage: StoryboardPlannerPanelProps['onUseProjectReferenceImage'];
    onRequestCanvasSelectImage: (overrideGeneratorId?: string) => void;
    onRequestCanvasSelectVideo: VideoGeneratorPanelProps['onRequestCanvasSelect'];
    onElementChange: ImageGeneratorPanelProps['onElementChange'];
    onGeneratorSubmittingChange: ImageGeneratorPanelProps['onSubmittingChange'];
    onCreateStoryboardDraft: StoryboardPlannerPanelProps['onCreateDraft'];
    onGenerateImage: ImageGeneratorPanelProps['onGenerate'];
    onRecoverImageTask: ImageGeneratorPanelProps['onRecoverTask'];
    onAddGeneratedBatchImageElement: ImageGeneratorPanelProps['onAddElement'];
    onDeleteReferenceConnector: NonNullable<ImageGeneratorPanelProps['onDeleteReferenceConnector']>;
    onCreateReferenceConnectorFromCanvasSelection: NonNullable<ImageGeneratorPanelProps['onCreateReferenceConnectorFromCanvasSelection']>;
    onGenerateVideo: VideoGeneratorPanelProps['onGenerate'];
    onRecoverVideoTask: VideoGeneratorPanelProps['onRecoverTask'];
    onRecordProjectMediaItem: VideoGeneratorPanelProps['onRecordProjectMediaItem'];
    onClearSelection: () => void;
    onRequestStoryboardReference: (sourceElementId: string) => void;
    onCloseStoryboardPlannerSource: () => void;
    storyboardExportProps: StoryboardExportSelectionProps;
    selectedAnnotateImageElement: CanvasElement | null;
    selectedAnnotateImagePanelStyle: CSSProperties | null | undefined;
    isAnnotateImageSubmitting: boolean;
    annotateImageSubmitStatus: string;
    onCloseAnnotateImage: () => void;
    onAnnotateImage: (element: CanvasElement, options: Parameters<AnnotateImagePanelProps['onSubmit']>[0]) => void | Promise<void>;
    selectedCropImageElement: CanvasElement | null;
    selectedCropImagePanelStyle: CSSProperties | null | undefined;
    isCropImageSubmitting: boolean;
    cropImageSubmitStatus: string;
    onCloseCropImage: () => void;
    onCropImage: (element: CanvasElement, options: Parameters<CropImagePanelProps['onSubmit']>[0]) => void | Promise<void>;
    selectedSplitStoryboardElement: CanvasElement | null;
    selectedSplitStoryboardPanelStyle: CSSProperties | null | undefined;
    isSplitStoryboardSubmitting: boolean;
    splitStoryboardSubmitStatus: string;
    onCloseSplitStoryboard: () => void;
    onSplitStoryboard: (element: CanvasElement, options: Parameters<SplitStoryboardPanelProps['onSubmit']>[0]) => void | Promise<void>;
    onCancelImageWorkerTask: (label: string) => void;
    zoomProps: ZoomControlProps;
}

export function CanvasFloatingToolPanels({
    visualViewportRef,
    toolbarProps,
    selectedGeneratorElement,
    selectedGeneratorPanelStyle,
    storyboardPlannerSourceElement,
    storyboardPlannerDock,
    selectedModel,
    projectReferenceItems,
    generatorPanelCanvasImages,
    selectedCanvasImageIds,
    canvasElements,
    generatorSubmittingMap,
    projectMediaItems,
    onUseProjectReferenceImage,
    onRequestCanvasSelectImage,
    onRequestCanvasSelectVideo,
    onElementChange,
    onGeneratorSubmittingChange,
    onCreateStoryboardDraft,
    onGenerateImage,
    onRecoverImageTask,
    onAddGeneratedBatchImageElement,
    onDeleteReferenceConnector,
    onCreateReferenceConnectorFromCanvasSelection,
    onGenerateVideo,
    onRecoverVideoTask,
    onRecordProjectMediaItem,
    onClearSelection,
    onRequestStoryboardReference,
    onCloseStoryboardPlannerSource,
    storyboardExportProps,
    selectedAnnotateImageElement,
    selectedAnnotateImagePanelStyle,
    isAnnotateImageSubmitting,
    annotateImageSubmitStatus,
    onCloseAnnotateImage,
    onAnnotateImage,
    selectedCropImageElement,
    selectedCropImagePanelStyle,
    isCropImageSubmitting,
    cropImageSubmitStatus,
    onCloseCropImage,
    onCropImage,
    selectedSplitStoryboardElement,
    selectedSplitStoryboardPanelStyle,
    isSplitStoryboardSubmitting,
    splitStoryboardSubmitStatus,
    onCloseSplitStoryboard,
    onSplitStoryboard,
    onCancelImageWorkerTask,
    zoomProps,
}: CanvasFloatingToolPanelsProps) {
    return (
        <>
            <FloatingToolbar {...toolbarProps} />

            {selectedGeneratorElement?.type === 'storyboard-planner' && selectedGeneratorPanelStyle && (
                <StoryboardPlannerPanel
                    key={`generator-storyboard:${selectedGeneratorElement.id}`}
                    elementId={selectedGeneratorElement.id}
                    anchorElement={selectedGeneratorElement}
                    visualViewportRef={visualViewportRef}
                    style={selectedGeneratorPanelStyle}
                    selectedModel={selectedModel}
                    projectReferenceImages={projectReferenceItems}
                    onUseProjectReferenceImage={onUseProjectReferenceImage}
                    canvasImages={generatorPanelCanvasImages}
                    selectedCanvasImageIds={selectedCanvasImageIds}
                    onRequestCanvasSelect={onRequestCanvasSelectImage}
                    onElementChange={onElementChange}
                    onSubmittingChange={onGeneratorSubmittingChange}
                    onClose={onClearSelection}
                    onCreateDraft={onCreateStoryboardDraft}
                />
            )}

            {storyboardPlannerSourceElement && (
                <StoryboardPlannerPanel
                    key={`source-storyboard:${storyboardPlannerSourceElement.id}`}
                    elementId={storyboardPlannerSourceElement.id}
                    anchorElement={storyboardPlannerSourceElement}
                    visualViewportRef={visualViewportRef}
                    dock={storyboardPlannerDock}
                    selectedModel={selectedModel}
                    projectReferenceImages={projectReferenceItems}
                    onUseProjectReferenceImage={onUseProjectReferenceImage}
                    canvasImages={generatorPanelCanvasImages}
                    selectedCanvasImageIds={[storyboardPlannerSourceElement.id]}
                    onRequestCanvasSelect={() => onRequestStoryboardReference(storyboardPlannerSourceElement.id)}
                    onClose={onCloseStoryboardPlannerSource}
                    onCreateDraft={onCreateStoryboardDraft}
                />
            )}

            {isCanvasImageGenerationPanelElement(selectedGeneratorElement) && selectedGeneratorPanelStyle && (
                <ImageGeneratorPanel
                    key={`image-generator:${selectedGeneratorElement.id}`}
                    elementId={selectedGeneratorElement.id}
                    anchorElement={selectedGeneratorElement}
                    visualViewportRef={visualViewportRef}
                    onGenerate={onGenerateImage}
                    onRecoverTask={onRecoverImageTask}
                    isGenerating={!!generatorSubmittingMap[selectedGeneratorElement.id]}
                    projectReferenceImages={projectReferenceItems}
                    onUseProjectReferenceImage={onUseProjectReferenceImage}
                    canvasElements={canvasElements}
                    onElementChange={onElementChange}
                    onSubmittingChange={onGeneratorSubmittingChange}
                    onAddElement={onAddGeneratedBatchImageElement}
                    onRequestCanvasSelect={onRequestCanvasSelectImage}
                    onDeleteReferenceConnector={onDeleteReferenceConnector}
                    onCreateReferenceConnectorFromCanvasSelection={onCreateReferenceConnectorFromCanvasSelection}
                    style={selectedGeneratorPanelStyle}
                />
            )}

            {isCanvasVideoGenerationPanelElement(selectedGeneratorElement) && selectedGeneratorPanelStyle && (
                <VideoGeneratorPanel
                    key={`video-generator:${selectedGeneratorElement.id}`}
                    elementId={selectedGeneratorElement.id}
                    anchorElement={selectedGeneratorElement}
                    visualViewportRef={visualViewportRef}
                    onGenerate={onGenerateVideo}
                    onRecoverTask={onRecoverVideoTask}
                    isGenerating={!!generatorSubmittingMap[selectedGeneratorElement.id]}
                    projectReferenceImages={projectReferenceItems}
                    onUseProjectReferenceImage={onUseProjectReferenceImage}
                    projectMediaItems={projectMediaItems}
                    onRecordProjectMediaItem={onRecordProjectMediaItem}
                    canvasElements={canvasElements}
                    onElementChange={onElementChange}
                    onSubmittingChange={onGeneratorSubmittingChange}
                    onRequestCanvasSelect={onRequestCanvasSelectVideo}
                    onDeleteReferenceConnector={onDeleteReferenceConnector}
                    onCreateReferenceConnectorFromCanvasSelection={onCreateReferenceConnectorFromCanvasSelection}
                    style={selectedGeneratorPanelStyle}
                />
            )}

            <StoryboardExportSelection {...storyboardExportProps} />

            {selectedAnnotateImageElement && selectedAnnotateImagePanelStyle && (
                <AnnotateImagePanel
                    key={`annotate:${selectedAnnotateImageElement.id}`}
                    element={selectedAnnotateImageElement}
                    style={selectedAnnotateImagePanelStyle}
                    visualViewportRef={visualViewportRef}
                    isSubmitting={isAnnotateImageSubmitting}
                    submitStatusText={annotateImageSubmitStatus}
                    onCancelSubmit={() => onCancelImageWorkerTask('标注任务')}
                    onClose={onCloseAnnotateImage}
                    onSubmit={(options) => void onAnnotateImage(selectedAnnotateImageElement, options)}
                />
            )}

            {selectedCropImageElement && selectedCropImagePanelStyle && (
                <CropImagePanel
                    key={`crop:${selectedCropImageElement.id}`}
                    element={selectedCropImageElement}
                    style={selectedCropImagePanelStyle}
                    visualViewportRef={visualViewportRef}
                    isSubmitting={isCropImageSubmitting}
                    submitStatusText={cropImageSubmitStatus}
                    onCancelSubmit={() => onCancelImageWorkerTask('裁剪任务')}
                    onClose={onCloseCropImage}
                    onSubmit={(options) => void onCropImage(selectedCropImageElement, options)}
                />
            )}

            {selectedSplitStoryboardElement && selectedSplitStoryboardPanelStyle && (
                <SplitStoryboardPanel
                    key={`split-storyboard:${selectedSplitStoryboardElement.id}`}
                    element={selectedSplitStoryboardElement}
                    style={selectedSplitStoryboardPanelStyle}
                    visualViewportRef={visualViewportRef}
                    isSubmitting={isSplitStoryboardSubmitting}
                    submitStatusText={splitStoryboardSubmitStatus}
                    onCancelSubmit={() => onCancelImageWorkerTask('分镜切割任务')}
                    onClose={onCloseSplitStoryboard}
                    onSubmit={(options) => void onSplitStoryboard(selectedSplitStoryboardElement, options)}
                />
            )}

            <ZoomControl {...zoomProps} />
        </>
    );
}
