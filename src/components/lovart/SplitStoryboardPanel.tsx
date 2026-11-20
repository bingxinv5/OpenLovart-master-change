"use client";

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Grid3X3, Loader2, Sparkles } from 'lucide-react';
import type { StoryboardSplitOptions } from '@/lib/storyboard-split';
import { resolveStoryboardSplitCells } from '@/lib/storyboard-split-geometry';
import { clampInt } from '@/lib/number-utils';
import { checkUpscaleApiHealth, UPSCALE_MODELS } from '@/lib/upscale-api';
import type { CanvasElement } from './canvas-types';
import { ImageToolDisclosure, ImageToolPanel, imageToolInputClass, type ImageToolPanelPosition } from './ImageToolPanel';
import { ImageToolPreview, type ImageToolPreviewSize } from './ImageToolPreview';
import { buildDefaultNamePrefix } from './panel-defaults';
import styles from './ImageToolPanel.module.css';

interface SplitStoryboardPanelProps extends ImageToolPanelPosition {
  element: CanvasElement;
  isSubmitting?: boolean;
  submitStatusText?: string;
  onSubmit: (options: StoryboardSplitOptions) => void;
  onClose: () => void;
  onCancelSubmit?: () => void;
}

const DEFAULT_OPTIONS: StoryboardSplitOptions = {
  rows: 2,
  cols: 2,
  gap: 0,
  padding: 0,
  namePrefix: '',
  upscaleEnabled: false,
  upscaleModel: 'upscayl-standard-4x',
  upscaleScale: 4,
};

const layoutFields = [{ key: 'rows', label: '行数' }, { key: 'cols', label: '列数' }] as const;
const spacingFields = [{ key: 'gap', label: '间距 (px)' }, { key: 'padding', label: '边距 (px)' }] as const;

export function SplitStoryboardPanel({
  element, style, visualViewportRef, isSubmitting, submitStatusText, onSubmit, onClose, onCancelSubmit,
}: SplitStoryboardPanelProps) {
  const [options, setOptions] = useState<StoryboardSplitOptions>(() => ({
    ...DEFAULT_OPTIONS,
    namePrefix: buildDefaultNamePrefix(element),
  }));
  const [imageSize, setImageSize] = useState<ImageToolPreviewSize | null>(null);
  const [apiStatus, setApiStatus] = useState<'checking' | 'ok' | 'fail'>('checking');
  const [apiGpu, setApiGpu] = useState('');

  const checkApi = useCallback(async () => {
    setApiStatus('checking');
    const result = await checkUpscaleApiHealth();
    setApiStatus(result.ok ? 'ok' : 'fail');
    setApiGpu(result.gpu || '');
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (options.upscaleEnabled) {
      queueMicrotask(() => {
        if (!cancelled) void checkApi();
      });
    }
    return () => { cancelled = true; };
  }, [options.upscaleEnabled, checkApi]);

  const updateField = <K extends keyof StoryboardSplitOptions>(key: K, value: StoryboardSplitOptions[K]) => {
    setOptions((previous) => ({
      ...previous,
      [key]: typeof value === 'number' && !Number.isFinite(value) ? 0 : value,
    }));
  };

  const rows = clampInt(options.rows, 1, 12);
  const cols = clampInt(options.cols, 1, 12);
  const { gap, padding } = options;
  const preview = useMemo(() => {
    if (!imageSize) return null;
    try {
      const cells = resolveStoryboardSplitCells({ sourceWidth: imageSize.width, sourceHeight: imageSize.height, rows, cols, gap, padding });
      return { cells, error: '' };
    } catch (error) {
      return { cells: [], error: error instanceof Error ? error.message : '切割范围无效' };
    }
  }, [cols, gap, imageSize, padding, rows]);

  return (
    <ImageToolPanel
      element={element}
      style={style}
      visualViewportRef={visualViewportRef}
      testId="split-storyboard-panel"
      title="分镜切割"
      icon={Grid3X3}
      isSubmitting={isSubmitting}
      submitStatusText={submitStatusText}
      submitLabel="开始切割"
      submittingLabel="切割中…"
      submitDisabled={!!preview?.error}
      summary={<span className="tabular-nums">预计输出 {rows * cols} 张{options.upscaleEnabled && ` · ${options.upscaleScale || 4}×`}</span>}
      onSubmit={() => onSubmit({ ...options, rows, cols })}
      onClose={onClose}
      onCancelSubmit={onCancelSubmit}
    >
      <div>
        <ImageToolPreview content={element.content} alt="分镜切割预览" original onImageLoad={setImageSize}>
          {imageSize && preview?.cells.length ? (
            <div data-testid="storyboard-split-preview-grid" className="pointer-events-none absolute inset-0" aria-hidden="true">
              {preview.cells.map((cell, index) => (
                <div
                  key={`${cell.row}-${cell.col}`}
                  className="absolute border border-white/85 shadow-[inset_0_0_0_1px_rgb(15_23_42/22%)]"
                  style={{
                    left: `${cell.sourceX / imageSize.width * 100}%`,
                    top: `${cell.sourceY / imageSize.height * 100}%`,
                    width: `${cell.width / imageSize.width * 100}%`,
                    height: `${cell.height / imageSize.height * 100}%`,
                  }}
                >
                  {preview.cells.length <= 9 && (
                    <span className="absolute left-1 top-1 rounded bg-slate-950/70 px-1 text-[10px] leading-4 tabular-nums text-white">{String(index + 1).padStart(2, '0')}</span>
                  )}
                </div>
              ))}
            </div>
          ) : null}
        </ImageToolPreview>
        {preview?.error && <p role="alert" className="mt-1.5 text-xs text-[var(--canvas-danger-text)]">{preview.error}</p>}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        {layoutFields.map(({ key, label }) => (
          <label key={key} className={styles.field}>
            <span>{label}</span>
            <input
              type="number"
              min={1}
              max={12}
              value={options[key]}
              onChange={(event) => updateField(key, Number(event.target.value))}
              onBlur={() => updateField(key, clampInt(options[key], 1, 12))}
              className={`${imageToolInputClass} tabular-nums`}
            />
          </label>
        ))}
      </div>

      <ImageToolDisclosure label="间距与边距" summary={`${gap} / ${padding} px`}>
        <div className="grid grid-cols-2 gap-2.5">
          {spacingFields.map(({ key, label }) => (
            <label key={key} className={styles.field}>
              <span>{label}</span>
              <input
                type="number"
                min={0}
                max={200}
                value={options[key]}
                onChange={(event) => updateField(key, Number(event.target.value))}
                className={`${imageToolInputClass} tabular-nums`}
              />
            </label>
          ))}
        </div>
      </ImageToolDisclosure>

      <ImageToolDisclosure label="输出命名" summary={options.namePrefix?.trim()}>
        <label className={styles.field}>
          <span>命名前缀</span>
          <input type="text" value={options.namePrefix || ''} onChange={(event) => updateField('namePrefix', event.target.value)} placeholder="如：镜头A" className={imageToolInputClass} />
        </label>
      </ImageToolDisclosure>

      <section className={styles.disclosure} aria-label="AI 放大">
        <div className="flex min-h-8 items-center gap-2 px-2.5 py-1">
          <Sparkles size={13} className="text-[var(--canvas-text-secondary)]" />
          <span className="flex-1 text-xs font-medium">AI 放大</span>
          <button
            type="button"
            role="switch"
            aria-checked={!!options.upscaleEnabled}
            aria-label="AI 放大"
            title={options.upscaleEnabled ? '关闭 AI 放大' : '开启 AI 放大'}
            onClick={() => updateField('upscaleEnabled', !options.upscaleEnabled)}
            className="canvas-settings-switch"
          />
        </div>

        {options.upscaleEnabled && (
          <div className={styles.disclosureBody}>
            <div className="flex flex-wrap items-center gap-2 text-[11px]" aria-live="polite">
              {apiStatus === 'checking' && (
                <><Loader2 size={12} className="animate-spin" /><span>检测服务中…</span></>
              )}
              {apiStatus === 'ok' && (
                <span className="break-all text-[var(--canvas-success-text)]">服务可用{apiGpu ? ` · ${apiGpu}` : ''}</span>
              )}
              {apiStatus === 'fail' && (
                <><span className="text-[var(--canvas-danger-text)]">服务不可用</span>
                  <button type="button" onClick={() => void checkApi()} className="canvas-context-quiet-action">重试</button>
                </>
              )}
            </div>

            <label className={styles.field}>
              <span>放大模型</span>
              <select
                aria-label="放大模型"
                value={options.upscaleModel || 'upscayl-standard-4x'}
                onChange={(event) => updateField('upscaleModel', event.target.value)}
                className={imageToolInputClass}
              >
                {UPSCALE_MODELS.map((model) => (
                  <option key={model.id} value={model.id}>{model.label} ({model.id.replace('-4x', '')})</option>
                ))}
              </select>
            </label>

            <div role="group" aria-label="放大倍率" className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-[var(--canvas-text-secondary)]">放大倍率</span>
              <div className="canvas-segmented-control flex rounded-lg p-0.5">
                {[2, 4].map((scale) => {
                  const selected = (options.upscaleScale || 4) === scale;
                  return (
                    <button
                      key={scale}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => updateField('upscaleScale', scale)}
                      className={`canvas-segmented-option min-h-7 rounded-md px-3 text-xs ${selected ? 'is-active' : ''}`}
                    >
                      {scale}×
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>
    </ImageToolPanel>
  );
}
