"use client";

import { useState } from 'react';
import { PencilLine } from 'lucide-react';
import type { AnnotateImageOptions, AnnotateLabelPosition } from '@/lib/image-annotate';
import { clampMarkerNumber } from '@/lib/number-utils';
import type { CanvasElement } from './canvas-types';
import { ImageToolPanel, imageToolInputClass, type ImageToolPanelPosition } from './ImageToolPanel';
import { ImageToolPresets } from './ImageToolPresets';
import { buildDefaultNamePrefix } from './panel-defaults';
import { WorkbenchImage } from './WorkbenchImage';
import styles from './ImageToolPanel.module.css';

interface AnnotateImagePanelProps extends ImageToolPanelPosition {
  element: CanvasElement;
  isSubmitting?: boolean;
  submitStatusText?: string;
  onSubmit: (options: AnnotateImageOptions) => void;
  onClose: () => void;
  onCancelSubmit?: () => void;
}

const DEFAULT_OPTIONS: AnnotateImageOptions = {
  label: '',
  note: '',
  markerNumber: 1,
  position: 'bottom',
  accentColor: '#7c3aed',
  namePrefix: '',
};

const positions: Array<{ id: AnnotateLabelPosition; label: string }> = [
  { id: 'top', label: '顶部' },
  { id: 'bottom', label: '底部' },
];

const accentPresets = [
  { color: '#7c3aed', label: '紫色' },
  { color: '#ef4444', label: '红色' },
  { color: '#f59e0b', label: '琥珀色' },
  { color: '#10b981', label: '绿色' },
  { color: '#0ea5e9', label: '蓝色' },
];

export function AnnotateImagePanel({
  element, style, visualViewportRef, isSubmitting, submitStatusText, onSubmit, onClose, onCancelSubmit,
}: AnnotateImagePanelProps) {
  const [options, setOptions] = useState<AnnotateImageOptions>(() => ({
    ...DEFAULT_OPTIONS,
    namePrefix: buildDefaultNamePrefix(element),
  }));
  const [imageRatio, setImageRatio] = useState(2);

  const updateField = <K extends keyof AnnotateImageOptions>(key: K, value: AnnotateImageOptions[K]) => {
    setOptions((previous) => ({ ...previous, [key]: value }));
  };

  const label = options.label.trim();
  const note = options.note?.trim();
  const marker = clampMarkerNumber(options.markerNumber);
  const banner = (label || note) && (
    <div
      data-testid="annotation-preview-banner"
      className="flex items-center gap-2 border-l-4 bg-[#0f172a] px-2.5 py-1.5 text-white"
      style={{ borderLeftColor: options.accentColor }}
    >
      {marker !== undefined && (
        <span style={{ backgroundColor: options.accentColor }} className="grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-semibold tabular-nums">
          {marker}
        </span>
      )}
      <div className="min-w-0">
        {label && <div className="line-clamp-1 break-words text-[12px] font-semibold">{label}</div>}
        {note && <div className="line-clamp-2 break-words text-[10px] leading-4 text-slate-200">{note}</div>}
      </div>
    </div>
  );

  return (
    <ImageToolPanel
      element={element}
      style={style}
      visualViewportRef={visualViewportRef}
      testId="annotate-image-panel"
      title="标注图片"
      icon={PencilLine}
      isSubmitting={isSubmitting}
      submitStatusText={submitStatusText}
      submitLabel="生成标注图"
      submittingLabel="生成中…"
      submitDisabled={!label}
      onSubmit={() => onSubmit(options)}
      onClose={onClose}
      onCancelSubmit={onCancelSubmit}
    >
      <figure aria-label="标注样式预览" className={styles.annotationStage}>
        <div className="mx-auto" style={{ width: `min(100%, calc(var(--annotation-image-height) * ${imageRatio}))` }}>
          {options.position === 'top' && banner}
          <div style={{ aspectRatio: imageRatio }}>
            <WorkbenchImage
              content={element.content}
              alt="待标注图片"
              fit="contain"
              deferFinalUpgrade
              showSurface={false}
              containerClassName="h-full w-full"
              onLoad={(event) => {
                const { naturalWidth, naturalHeight } = event.currentTarget;
                if (naturalWidth && naturalHeight) setImageRatio(naturalWidth / naturalHeight);
              }}
            />
          </div>
          {options.position === 'bottom' && banner}
        </div>
      </figure>

      <label className={styles.field}>
        <span>标题</span>
        <input
          type="text"
          value={options.label}
          onChange={(event) => updateField('label', event.target.value)}
          placeholder="例如：镜头 01 / 主视觉 / 重点说明"
          className={imageToolInputClass}
        />
      </label>
      <label className={styles.field}>
        <span>备注</span>
        <textarea
          value={options.note || ''}
          onChange={(event) => updateField('note', event.target.value)}
          placeholder="补充信息（选填）"
          rows={2}
          className={`${imageToolInputClass} resize-none`}
        />
      </label>

      <div className="grid grid-cols-[76px_minmax(0,1fr)] gap-2.5">
        <label className={styles.field}>
          <span>序号</span>
          <input
            type="number"
            min={1}
            max={999}
            value={options.markerNumber ?? 1}
            onChange={(event) => updateField('markerNumber', Number(event.target.value))}
            className={`${imageToolInputClass} tabular-nums`}
          />
        </label>
        <div className={styles.field}>
          <span>标注位置</span>
          <div role="group" aria-label="标注位置" className="canvas-segmented-control grid grid-cols-2 rounded-lg p-0.5">
            {positions.map(({ id, label: positionLabel }) => (
              <button
                key={id}
                type="button"
                onClick={() => updateField('position', id)}
                aria-pressed={options.position === id}
                className={`canvas-segmented-option min-h-7 rounded-md px-2 text-xs ${options.position === id ? 'is-active' : ''}`}
              >
                {positionLabel}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div role="group" aria-label="强调色" className="flex flex-wrap items-center gap-2.5">
        <span className="mr-0.5 text-xs font-medium text-[var(--canvas-text-secondary)]">强调色</span>
        {accentPresets.map(({ color, label: colorLabel }) => (
          <button
            key={color}
            type="button"
            onClick={() => updateField('accentColor', color)}
            style={{ backgroundColor: color }}
            className={styles.swatch}
            title={colorLabel}
            aria-pressed={options.accentColor === color}
          />
        ))}
        <input
          type="color"
          value={options.accentColor}
          onChange={(event) => updateField('accentColor', event.target.value)}
          className="canvas-settings-input size-6 cursor-pointer rounded-md p-0.5"
          title="自定义颜色"
        />
      </div>

      <ImageToolPresets
        tool="annotate-image"
        defaultPresetName="标注预设"
        options={options}
        onNamePrefixChange={(namePrefix) => updateField('namePrefix', namePrefix)}
        onApply={(preset) => setOptions((previous) => ({ ...previous, ...preset }))}
      />
    </ImageToolPanel>
  );
}
