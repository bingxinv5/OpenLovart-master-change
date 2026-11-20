"use client";

import { X } from 'lucide-react';
import type { CanvasToolPresetKey } from '@/lib/tool-presets';
import { ImageToolDisclosure, imageToolInputClass } from './ImageToolPanel';
import { useToolPresets } from './useToolPresets';
import styles from './ImageToolPanel.module.css';

export function ImageToolPresets<T extends { namePrefix?: string }>({
  tool, defaultPresetName, options, onNamePrefixChange, onApply,
}: {
  tool: CanvasToolPresetKey;
  defaultPresetName: string;
  options: T;
  onNamePrefixChange: (name: string) => void;
  onApply: (values: Partial<T>) => void;
}) {
  const { presetHint, presetName, presets, setPresetName, saveNamedPreset, rememberPreset, loadLastPreset, applyPreset, removePreset } =
    useToolPresets<T>(tool, defaultPresetName);

  return (
    <ImageToolDisclosure label="命名与预设" summary={presetHint || options.namePrefix?.trim()}>
      <label className={styles.field}>
        <span>命名前缀</span>
        <input
          type="text"
          value={options.namePrefix || ''}
          onChange={(event) => onNamePrefixChange(event.target.value)}
          placeholder="如：镜头A"
          className={imageToolInputClass}
        />
      </label>
      <div className="flex gap-2">
        <input aria-label="预设名称" value={presetName} onChange={(event) => setPresetName(event.target.value)} placeholder="预设名称" className={imageToolInputClass} />
        <button type="button" onClick={() => saveNamedPreset(options)} className="canvas-settings-action shrink-0">保存预设</button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => rememberPreset(options)} className="canvas-context-quiet-action">记住当前设置</button>
        <button type="button" onClick={() => loadLastPreset(onApply)} className="canvas-context-quiet-action">载入上次设置</button>
      </div>
      {presets.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((preset) => (
            <div key={preset.id} className="inline-flex max-w-full items-center rounded-lg border border-[var(--canvas-border)]">
              <button type="button" onClick={() => applyPreset(preset, onApply)} title={preset.name} className="max-w-[180px] truncate rounded-l-lg px-2 py-1 text-xs hover:bg-[var(--canvas-hover)]">{preset.name}</button>
              <button type="button" onClick={() => removePreset(preset)} title={`删除预设 ${preset.name}`} className="canvas-context-icon-action">
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </ImageToolDisclosure>
  );
}
