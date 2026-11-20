"use client";

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Crop } from 'lucide-react';
import type { CanvasElement } from './canvas-types';
import { buildDefaultNamePrefix } from './panel-defaults';
import { ImageToolDisclosure, ImageToolPanel, type ImageToolPanelPosition } from './ImageToolPanel';
import { ImageToolPresets } from './ImageToolPresets';
import { ImageToolPreview, type ImageToolPreviewSize } from './ImageToolPreview';
import styles from './ImageToolPanel.module.css';
import type { CropAspectRatioPreset, CropImageOptions, CropRect } from '@/lib/image-crop';
import { clamp } from '@/lib/number-utils';

interface CropImagePanelProps extends ImageToolPanelPosition {
  element: CanvasElement;
  isSubmitting?: boolean;
  submitStatusText?: string;
  onSubmit: (options: CropImageOptions) => void;
  onClose: () => void;
  onCancelSubmit?: () => void;
}

const DEFAULT_OPTIONS: CropImageOptions = {
  aspectRatio: 'free',
  zoom: 100,
  focusX: 0,
  focusY: 0,
  cropRect: undefined,
  namePrefix: '',
};

const MIN_RECT_SIZE = 0.08;

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

const cropCorners = {
  nw: '-left-px -top-px cursor-nwse-resize border-l-2 border-t-2 rounded-tl-sm',
  ne: '-right-px -top-px cursor-nesw-resize border-r-2 border-t-2 rounded-tr-sm',
  sw: '-bottom-px -left-px cursor-nesw-resize border-b-2 border-l-2 rounded-bl-sm',
  se: '-bottom-px -right-px cursor-nwse-resize border-b-2 border-r-2 rounded-br-sm',
} as const;

function getAspectRatioValue(preset: CropAspectRatioPreset, fallback: number) {
  switch (preset) {
    case '1:1':
      return 1;
    case '4:3':
      return 4 / 3;
    case '3:4':
      return 3 / 4;
    case '16:9':
      return 16 / 9;
    case '9:16':
      return 9 / 16;
    case 'free':
    default:
      return fallback;
  }
}

function sanitizeRect(rect: CropRect): CropRect {
  const x = clamp(rect.x, 0, 1);
  const y = clamp(rect.y, 0, 1);
  const width = clamp(rect.width, MIN_RECT_SIZE, 1);
  const height = clamp(rect.height, MIN_RECT_SIZE, 1);
  return {
    x,
    y,
    width: Math.min(width, 1 - x),
    height: Math.min(height, 1 - y),
  };
}

function buildCropRectFromControls(options: CropImageOptions, size: ImageToolPreviewSize): CropRect {
  const imageAspect = size.width / Math.max(1, size.height);
  const desiredAspect = getAspectRatioValue(options.aspectRatio, imageAspect);
  const normalizedAspect = desiredAspect / imageAspect;
  const coverage = clamp(options.zoom / 100, 0.1, 1);

  let width = coverage;
  let height = options.aspectRatio === 'free' && options.cropRect
    ? clamp(options.cropRect.height, MIN_RECT_SIZE, 1)
    : width / normalizedAspect;

  if (options.aspectRatio === 'free') {
    if (options.cropRect) {
      width = clamp(options.cropRect.width, MIN_RECT_SIZE, 1);
      height = clamp(options.cropRect.height, MIN_RECT_SIZE, 1);
    } else {
      width = coverage;
      height = coverage;
    }
  } else {
    if (height > 1) {
      height = 1;
      width = height * normalizedAspect;
    }
    if (width > 1) {
      width = 1;
      height = width / normalizedAspect;
    }
  }

  const remainingX = Math.max(0, 1 - width);
  const remainingY = Math.max(0, 1 - height);
  const x = clamp(((options.focusX + 100) / 200) * remainingX, 0, remainingX);
  const y = clamp(((options.focusY + 100) / 200) * remainingY, 0, remainingY);

  return sanitizeRect({ x, y, width, height });
}

function deriveControlsFromRect(rect: CropRect): Pick<CropImageOptions, 'zoom' | 'focusX' | 'focusY'> {
  const remainingX = Math.max(0, 1 - rect.width);
  const remainingY = Math.max(0, 1 - rect.height);

  const focusX = remainingX <= 0 ? 0 : ((rect.x / remainingX) * 200) - 100;
  const focusY = remainingY <= 0 ? 0 : ((rect.y / remainingY) * 200) - 100;
  const coverage = Math.max(rect.width, rect.height);

  return {
    zoom: Math.round(clamp(coverage * 100, 10, 100)),
    focusX: Math.round(clamp(focusX, -100, 100)),
    focusY: Math.round(clamp(focusY, -100, 100)),
  };
}

function normalizeRectForAspect(rect: CropRect, aspectRatio: CropAspectRatioPreset, size: ImageToolPreviewSize): CropRect {
  if (aspectRatio === 'free') {
    return sanitizeRect(rect);
  }

  const imageAspect = size.width / Math.max(1, size.height);
  const desiredAspect = getAspectRatioValue(aspectRatio, imageAspect);
  const normalizedAspect = desiredAspect / imageAspect;
  const centerX = rect.x + rect.width / 2;
  const centerY = rect.y + rect.height / 2;

  let width = rect.width;
  let height = width / normalizedAspect;
  if (height > 1) {
    height = 1;
    width = height * normalizedAspect;
  }
  if (width > 1) {
    width = 1;
    height = width / normalizedAspect;
  }
  if (height > rect.height) {
    height = rect.height;
    width = height * normalizedAspect;
  }

  let x = centerX - width / 2;
  let y = centerY - height / 2;
  x = clamp(x, 0, 1 - width);
  y = clamp(y, 0, 1 - height);
  return sanitizeRect({ x, y, width, height });
}

function describeAspect(options: CropImageOptions, cropRect: CropRect | null, size: ImageToolPreviewSize | null) {
  if (options.aspectRatio !== 'free') {
    return options.aspectRatio;
  }
  if (!cropRect || !size) return '自由';
  const ratio = ((cropRect.width * size.width) / Math.max(1, cropRect.height * size.height)).toFixed(2);
  return `自由 ${ratio}:1`;
}

const aspectPresets: Array<{ id: CropAspectRatioPreset; label: string }> = [
  { id: 'free', label: '自由' },
  { id: '1:1', label: '1:1' },
  { id: '4:3', label: '4:3' },
  { id: '3:4', label: '3:4' },
  { id: '16:9', label: '16:9' },
  { id: '9:16', label: '9:16' },
];

export function CropImagePanel({
  element,
  style,
  visualViewportRef,
  isSubmitting = false,
  submitStatusText,
  onSubmit,
  onClose,
  onCancelSubmit,
}: CropImagePanelProps) {
  const [options, setOptions] = useState<CropImageOptions>(() => ({
    ...DEFAULT_OPTIONS,
    namePrefix: buildDefaultNamePrefix(element),
  }));
  const [imageSize, setImageSize] = useState<ImageToolPreviewSize | null>(null);
  const [cropRect, setCropRect] = useState<CropRect | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    handle: DragHandle;
    startRect: CropRect;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    width: number;
    height: number;
  } | null>(null);

  const syncCropRect = (nextOptions: CropImageOptions, nextImageSize: ImageToolPreviewSize | null = imageSize) => {
    if (!nextImageSize) return;
    const nextRect = nextOptions.cropRect
      ? normalizeRectForAspect(nextOptions.cropRect, nextOptions.aspectRatio, nextImageSize)
      : buildCropRectFromControls(nextOptions, nextImageSize);
    setCropRect(nextRect);
  };

  const updateField = <K extends keyof CropImageOptions>(key: K, value: CropImageOptions[K]) => {
    const nextOptions: CropImageOptions = {
      ...options,
      [key]: value,
      ...(key === 'zoom' || key === 'focusX' || key === 'focusY' || key === 'aspectRatio' ? { cropRect: undefined } : {}),
    };
    setOptions(nextOptions);
    if (key === 'zoom' || key === 'focusX' || key === 'focusY' || key === 'aspectRatio') {
      syncCropRect(nextOptions);
    }
  };

  const commitRect = useCallback((nextRect: CropRect) => {
    const normalized = sanitizeRect(nextRect);
    const derived = deriveControlsFromRect(normalized);
    setCropRect(normalized);
    setOptions((prev) => ({
      ...prev,
      ...derived,
      cropRect: normalized,
    }));
  }, []);

  const resizeWithAspect = useCallback((handle: DragHandle, startRect: CropRect, dx: number, dy: number) => {
    if (!imageSize) return startRect;
    const imageAspect = imageSize.width / Math.max(1, imageSize.height);
    const desiredAspect = getAspectRatioValue(options.aspectRatio, imageAspect);
    const normalizedAspect = desiredAspect / imageAspect;

    const left = startRect.x;
    const right = startRect.x + startRect.width;
    const top = startRect.y;
    const bottom = startRect.y + startRect.height;

    const anchorX = handle === 'nw' || handle === 'sw' ? right : left;
    const anchorY = handle === 'nw' || handle === 'ne' ? bottom : top;
    const rawWidth = Math.abs((handle === 'nw' || handle === 'sw' ? anchorX - (left + dx) : (right + dx) - anchorX));
    const rawHeight = Math.abs((handle === 'nw' || handle === 'ne' ? anchorY - (top + dy) : (bottom + dy) - anchorY));

    let width = Math.max(MIN_RECT_SIZE, rawWidth);
    let height = width / normalizedAspect;
    if (height > rawHeight) {
      height = Math.max(MIN_RECT_SIZE, rawHeight);
      width = height * normalizedAspect;
    }

    width = Math.min(width, 1);
    height = Math.min(height, 1);

    let nextLeft = handle === 'nw' || handle === 'sw' ? anchorX - width : anchorX;
    let nextTop = handle === 'nw' || handle === 'ne' ? anchorY - height : anchorY;

    nextLeft = clamp(nextLeft, 0, 1 - width);
    nextTop = clamp(nextTop, 0, 1 - height);

    return sanitizeRect({ x: nextLeft, y: nextTop, width, height });
  }, [imageSize, options.aspectRatio]);

  const handlePointerDown = (handle: DragHandle, event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = frameRef.current?.getBoundingClientRect();
    if (!cropRect || !bounds?.width || !bounds.height || dragStateRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    dragStateRef.current = {
      handle,
      startRect: cropRect,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      width: bounds.width,
      height: bounds.height,
    };
  };

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const dragState = dragStateRef.current;
      if (!dragState || dragState.pointerId !== event.pointerId) return;

      const dx = (event.clientX - dragState.startClientX) / dragState.width;
      const dy = (event.clientY - dragState.startClientY) / dragState.height;

      if (dragState.handle === 'move') {
        commitRect({
          ...dragState.startRect,
          x: clamp(dragState.startRect.x + dx, 0, 1 - dragState.startRect.width),
          y: clamp(dragState.startRect.y + dy, 0, 1 - dragState.startRect.height),
        });
        return;
      }

      if (options.aspectRatio === 'free') {
        let nextRect = { ...dragState.startRect };
        switch (dragState.handle) {
          case 'nw':
            nextRect = {
              x: clamp(dragState.startRect.x + dx, 0, dragState.startRect.x + dragState.startRect.width - MIN_RECT_SIZE),
              y: clamp(dragState.startRect.y + dy, 0, dragState.startRect.y + dragState.startRect.height - MIN_RECT_SIZE),
              width: dragState.startRect.width - dx,
              height: dragState.startRect.height - dy,
            };
            break;
          case 'ne':
            nextRect = {
              x: dragState.startRect.x,
              y: clamp(dragState.startRect.y + dy, 0, dragState.startRect.y + dragState.startRect.height - MIN_RECT_SIZE),
              width: dragState.startRect.width + dx,
              height: dragState.startRect.height - dy,
            };
            break;
          case 'sw':
            nextRect = {
              x: clamp(dragState.startRect.x + dx, 0, dragState.startRect.x + dragState.startRect.width - MIN_RECT_SIZE),
              y: dragState.startRect.y,
              width: dragState.startRect.width - dx,
              height: dragState.startRect.height + dy,
            };
            break;
          case 'se':
            nextRect = {
              x: dragState.startRect.x,
              y: dragState.startRect.y,
              width: dragState.startRect.width + dx,
              height: dragState.startRect.height + dy,
            };
            break;
          default:
            break;
        }
        commitRect(sanitizeRect(nextRect));
        return;
      }

      commitRect(resizeWithAspect(dragState.handle, dragState.startRect, dx, dy));
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (dragStateRef.current?.pointerId === event.pointerId) {
        dragStateRef.current = null;
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [commitRect, options.aspectRatio, resizeWithAspect]);
  const selectAspect = (aspectRatio: CropAspectRatioPreset) => {
    if (!imageSize) {
      updateField('aspectRatio', aspectRatio);
      return;
    }

    const nextOptions = { ...options, aspectRatio };
    const rect = normalizeRectForAspect(cropRect || buildCropRectFromControls(nextOptions, imageSize), aspectRatio, imageSize);
    setCropRect(rect);
    setOptions({ ...nextOptions, ...deriveControlsFromRect(rect), cropRect: rect });
  };

  const applyPreset = (preset: Partial<CropImageOptions>) => {
    const nextOptions = { ...options, ...preset };
    setOptions(nextOptions);
    syncCropRect(nextOptions);
  };

  return (
    <ImageToolPanel
      element={element}
      style={style}
      visualViewportRef={visualViewportRef}
      testId="crop-image-panel"
      title="裁剪图片"
      icon={Crop}
      isSubmitting={isSubmitting}
      submitStatusText={submitStatusText}
      submitLabel="开始裁剪"
      submittingLabel="裁剪中…"
      summary={describeAspect(options, cropRect, imageSize)}
      onSubmit={() => onSubmit({ ...options, cropRect: cropRect || options.cropRect })}
      onClose={onClose}
      onCancelSubmit={onCancelSubmit}
    >
      <div>
        <ImageToolPreview
          content={element.content}
          alt="裁剪预览"
          frameRef={frameRef}
          onImageLoad={(size) => {
            setImageSize(size);
            syncCropRect(options, size);
          }}
        >
          {cropRect && (
            <div
              data-testid="crop-preview-rectangle"
              className="absolute border border-white/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.56)]"
              style={{
                left: `${cropRect.x * 100}%`,
                top: `${cropRect.y * 100}%`,
                width: `${cropRect.width * 100}%`,
                height: `${cropRect.height * 100}%`,
              }}
            >
              <div className="absolute inset-0 touch-none cursor-move" onPointerDown={(event) => handlePointerDown('move', event)} />
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                {Array.from({ length: 9 }, (_, index) => <div key={index} className="border border-white/15" />)}
              </div>
              {Object.entries(cropCorners).map(([handle, className]) => (
                <div
                  key={handle}
                  aria-hidden="true"
                  className={`absolute size-4 touch-none border-white ${className}`}
                  onPointerDown={(event) => handlePointerDown(handle as keyof typeof cropCorners, event)}
                />
              ))}
            </div>
          )}
        </ImageToolPreview>
        {cropRect && (
          <div className="mt-1.5 flex flex-wrap justify-between gap-x-2 text-[11px] text-[var(--canvas-text-secondary)]">
            <span>拖动框选区域，拉动四角调整大小</span>
            <span className="tabular-nums">{Math.round(cropRect.width * 100)}% × {Math.round(cropRect.height * 100)}%</span>
          </div>
        )}
      </div>

      <div role="group" aria-label="裁剪比例" className="canvas-segmented-control grid grid-cols-6 rounded-lg p-0.5">
        {aspectPresets.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => selectAspect(id)}
            aria-pressed={options.aspectRatio === id}
            className={`canvas-segmented-option min-h-8 rounded-md text-xs font-medium ${options.aspectRatio === id ? 'is-active' : ''}`}
          >
            {label}
          </button>
        ))}
      </div>

      <label className={styles.field}>
        <span className="flex justify-between gap-2">裁剪范围 <span className="tabular-nums">{options.zoom}%</span></span>
        <input type="range" min={10} max={100} step={1} value={options.zoom} onChange={(event) => updateField('zoom', Number(event.target.value))} className={styles.range} />
      </label>

      <ImageToolDisclosure label="精细调整">
        {([{ key: 'focusX', label: '水平焦点' }, { key: 'focusY', label: '垂直焦点' }] as const).map(({ key, label }) => (
          <label key={key} className={styles.field}>
            <span className="flex justify-between gap-2">{label} <span className="tabular-nums">{options[key]}</span></span>
            <input type="range" min={-100} max={100} step={1} value={options[key]} onChange={(event) => updateField(key, Number(event.target.value))} className={styles.range} />
          </label>
        ))}
      </ImageToolDisclosure>

      <ImageToolPresets
        tool="crop-image"
        defaultPresetName="裁剪预设"
        options={options}
        onNamePrefixChange={(namePrefix) => updateField('namePrefix', namePrefix)}
        onApply={applyPreset}
      />
    </ImageToolPanel>
  );
}
