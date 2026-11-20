"use client";

import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowDown, ArrowUp, ChevronDown, Download, Loader2, Trash2, X } from 'lucide-react';
import type { StoryboardExportOptions, StoryboardExportStyle } from '@/lib/storyboard-export';
import { getImageBlobUrlWithLOD, isImageRef } from '@/lib/editor-kernel';
import { deleteStoryboardExportTemplate, listStoryboardExportTemplates, saveStoryboardExportTemplate, type StoryboardExportTemplateEntry } from '@/lib/storyboard-export-presets';
import { loadStoryboardExportOptions, persistStoryboardExportOptions } from '@/lib/storyboard-export-settings';
import {
    type StoryboardExportPreviewItem,
    type StoryboardOrderStatus,
    type BatchMetadataFields,
    type BatchApplyMode,
    type BatchShotCodeFields,
    captionOptions,
    exportStyleOptions,
    DEFAULT_BATCH_METADATA_FIELDS,
    DEFAULT_BATCH_SHOT_CODE_FIELDS,
    getOrderStatusMeta,
    getTemplateSummary,
    sortByStoryboardShotCode,
    mergeWithSelectionOrder,
    autofillMissingShotCodes,
    applyBatchMetadataToItems,
    applyBatchShotCodesToItems,
    computeValidationById,
    computePreflightSummary,
    computePendingCanvasApplyCount,
    computeIssueItemIds,
} from './storyboard-export-panel-utils';
import { StoryboardExportPreviewSection } from './StoryboardExportPreviewSection';

interface StoryboardExportPanelProps {
  selectedCount: number;
  items: StoryboardExportPreviewItem[];
  defaultFileName?: string;
  isSubmitting?: boolean;
  submitStatusText?: string;
  onSubmit: (options: StoryboardExportOptions, orderedItems: StoryboardExportPreviewItem[]) => void;
  onClose: () => void;
  onApplyToCanvas?: (items: StoryboardExportPreviewItem[]) => void;
  onLocateItem?: (id: string) => void;
  onCancelSubmit?: () => void;
}

const exportTabs = [
  { id: 'layout', label: '版式' },
  { id: 'shots', label: '镜头' },
] as const;

const layoutFields = [
  { key: 'columns', label: '列数', min: 1, max: 8 },
  { key: 'gap', label: '间距（px）', min: 0, max: 120 },
  { key: 'padding', label: '边距（px）', min: 0, max: 200 },
] as const;

const shotFields = [
  { key: 'storyboardShotCode', label: '镜头号', placeholder: 'A01' },
  { key: 'storyboardDuration', label: '时长', placeholder: '3s' },
  { key: 'storyboardSceneType', label: '景别', placeholder: '中景' },
  { key: 'storyboardCameraMove', label: '运镜', placeholder: '固定' },
  { key: 'storyboardNote', label: '备注', placeholder: '角色抬头' },
] as const;

const batchFieldsConfig = shotFields.filter(field => field.key !== 'storyboardShotCode');
const batchNumberFields = [
  { key: 'startNumber', label: '起始编号', min: 1, max: 9999 },
  { key: 'digits', label: '位数', min: 2, max: 6 },
] as const;

const fieldLabel = 'grid min-w-0 content-start gap-1 text-xs text-[var(--canvas-text-secondary)]';
const fieldInput = 'canvas-settings-input h-8 w-full min-w-0 rounded-lg px-2 text-[13px] outline-none';
const checkboxLabel = 'inline-flex min-h-8 shrink-0 items-center gap-1.5 text-xs text-[var(--canvas-text-primary)]';
const checkInput = 'size-3.5 accent-[var(--canvas-active-surface)]';

export function StoryboardExportPanel({
  selectedCount,
  items,
  defaultFileName,
  isSubmitting = false,
  submitStatusText,
  onSubmit,
  onClose,
  onApplyToCanvas,
  onLocateItem,
  onCancelSubmit,
}: StoryboardExportPanelProps) {
  const id = useId();
  const bodyRef = useRef<HTMLDivElement>(null);
  const shotEditorRef = useRef<HTMLHeadingElement>(null);
  const sortRef = useRef<HTMLDetailsElement>(null);
  const [activeTab, setActiveTab] = useState<typeof exportTabs[number]['id']>('layout');
  const [editorFocusRequest, setEditorFocusRequest] = useState(0);
  const [options, setOptions] = useState<StoryboardExportOptions>(() => loadStoryboardExportOptions(defaultFileName));
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const [draftOrderedItems, setDraftOrderedItems] = useState(items);
  const [activeItemId, setActiveItemId] = useState<string | null>(items[0]?.id || null);
  const [templateName, setTemplateName] = useState('');
  const [templateHint, setTemplateHint] = useState('');
  const [applyHint, setApplyHint] = useState('');
  const [batchFields, setBatchFields] = useState<BatchMetadataFields>(DEFAULT_BATCH_METADATA_FIELDS);
  const [batchShotCodeFields, setBatchShotCodeFields] = useState<BatchShotCodeFields>(DEFAULT_BATCH_SHOT_CODE_FIELDS);
  const [batchApplyMode, setBatchApplyMode] = useState<BatchApplyMode>('empty-only');
  const [templates, setTemplates] = useState<StoryboardExportTemplateEntry[]>(() => listStoryboardExportTemplates());
  const [templateFilter, setTemplateFilter] = useState<'all' | StoryboardExportStyle>('all');
  const [orderStatusState, setOrderStatusState] = useState<{ status: StoryboardOrderStatus; itemIdsSignature: string }>(() => ({
    status: { source: 'selection' },
    itemIdsSignature: items.map((item) => item.id).join('|'),
  }));
  const itemIdsSignature = useMemo(() => items.map((item) => item.id).join('|'), [items]);
  const orderedItems = useMemo(() => {
    if (draftOrderedItems.length === 0) {
      return items;
    }

    const incomingMap = new Map(items.map((item) => [item.id, item] as const));
    const draftIds = new Set(draftOrderedItems.map((item) => item.id));
    const preservedItems = draftOrderedItems
      .filter((item) => incomingMap.has(item.id))
      .map((draftItem) => {
        const incomingItem = incomingMap.get(draftItem.id) || draftItem;
        return {
          ...incomingItem,
          storyboardShotCode: draftItem.storyboardShotCode,
          storyboardSceneType: draftItem.storyboardSceneType,
          storyboardCameraMove: draftItem.storyboardCameraMove,
          storyboardDuration: draftItem.storyboardDuration,
          storyboardNote: draftItem.storyboardNote,
        };
      });
    const appendedItems = items.filter((item) => !draftIds.has(item.id));

    return [...preservedItems, ...appendedItems];
  }, [draftOrderedItems, items]);

  const orderStatus = orderStatusState.itemIdsSignature === itemIdsSignature
    ? orderStatusState.status
    : { source: 'selection' as const };

  useEffect(() => {
    persistStoryboardExportOptions(options);
  }, [options]);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const entries = await Promise.all(items.map(async (item) => {
        if (!item.content) return [item.id, ''] as const;
        if (isImageRef(item.content)) {
          const url = await getImageBlobUrlWithLOD(item.content, 384);
          return [item.id, url || ''] as const;
        }
        return [item.id, item.content] as const;
      }));

      if (!cancelled) {
        setPreviewUrls(Object.fromEntries(entries));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [items]);

  useLayoutEffect(() => {
    if (editorFocusRequest === 0) return;
    const heading = shotEditorRef.current;
    heading?.parentElement?.scrollIntoView({ block: 'nearest' });
    heading?.focus({ preventScroll: true });
  }, [editorFocusRequest]);

  const updateField = <K extends keyof StoryboardExportOptions>(key: K, value: StoryboardExportOptions[K]) => {
    setOptions((prev) => ({ ...prev, [key]: value }));
  };

  const moveItem = (index: number, direction: -1 | 1) => {
    if (options.lockCurrentOrder) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= orderedItems.length) return;
    const next = [...orderedItems];
    const [item] = next.splice(index, 1);
    next.splice(targetIndex, 0, item);
    setDraftOrderedItems(next);
    setOrderStatusState({ status: { source: 'manual' }, itemIdsSignature });
  };

  const applyStoryboardShotOrder = () => {
    if (options.lockCurrentOrder) return;
    const nextItems = sortByStoryboardShotCode(orderedItems);
    setDraftOrderedItems(nextItems);
    setOrderStatusState({ status: { source: 'shot-code' }, itemIdsSignature });
  };

  const restoreSelectionOrder = () => {
    if (options.lockCurrentOrder) return;
    const nextItems = mergeWithSelectionOrder(orderedItems, items);
    setDraftOrderedItems(nextItems);
    setOrderStatusState({
      status: {
        source: 'selection',
        detail: '已恢复为当前画布选择顺序。',
      },
      itemIdsSignature,
    });
  };

  const handleAutofillMissingShotCodes = () => {
    if (options.lockCurrentOrder) return;
    const result = autofillMissingShotCodes(orderedItems);
    setDraftOrderedItems(result.items);

    if (result.filledCount > 0) {
      setApplyHint('当前补齐结果仅用于本次导出；如需写回画布，请点击"应用到画布"。');
    }

    setOrderStatusState({
      status: {
        source: 'autofill',
        detail: result.filledCount > 0
          ? `已自动补齐 ${result.filledCount} 个缺失镜头号，当前顺序保持不变。`
          : '当前镜头号已经完整，无需补齐。',
      },
      itemIdsSignature,
    });
  };

  const activeItem = orderedItems.find((item) => item.id === activeItemId) || orderedItems[0] || null;
  const resolvedActiveItemId = activeItem?.id || null;
  const orderStatusMeta = getOrderStatusMeta(orderStatus);
  const templateCountsByStyle = useMemo(() => {
    return exportStyleOptions.reduce((acc, item) => {
      acc[item.id] = templates.filter((template) => (template.value.exportStyle || 'classic') === item.id).length;
      return acc;
    }, {} as Record<StoryboardExportStyle, number>);
  }, [templates]);
  const filteredTemplates = useMemo(() => {
    if (templateFilter === 'all') return templates;
    return templates.filter((template) => (template.value.exportStyle || 'classic') === templateFilter);
  }, [templateFilter, templates]);
  const groupedTemplates = useMemo(() => {
    return exportStyleOptions
      .map((style) => ({
        style,
        templates: filteredTemplates.filter((template) => (template.value.exportStyle || 'classic') === style.id),
      }))
      .filter((group) => group.templates.length > 0);
  }, [filteredTemplates]);
  const validationById = useMemo(() => computeValidationById(orderedItems), [orderedItems]);
  const invalidItemCount = validationById.size;
  const activeItemValidation = activeItem ? validationById.get(activeItem.id) : undefined;
  const preflightSummary = useMemo(() => computePreflightSummary(orderedItems), [orderedItems]);
  const requiresStructuredStoryboardMeta = options.captionMode === 'storyboard-meta';
  const missingStructuredMetaCount = preflightSummary.missingShotCodeCount
    + preflightSummary.missingSceneTypeCount
    + preflightSummary.missingCameraMoveCount
    + preflightSummary.missingDurationCount;
  const issueItemIds = useMemo(() => computeIssueItemIds(orderedItems, validationById, requiresStructuredStoryboardMeta), [orderedItems, requiresStructuredStoryboardMeta, validationById]);
  const shouldBlockExport = invalidItemCount > 0 || (requiresStructuredStoryboardMeta && missingStructuredMetaCount > 0);
  const pendingCanvasApplyCount = useMemo(() => computePendingCanvasApplyCount(items, orderedItems), [items, orderedItems]);

  const updateActiveItemField = (
    key: typeof shotFields[number]['key'],
    value: string,
  ) => {
    if (!activeItem) return;
    setDraftOrderedItems(orderedItems.map(item => item.id === activeItem.id ? { ...item, [key]: value } : item));
    setApplyHint('当前编辑用于本次导出');
  };

  const updateBatchField = (key: keyof BatchMetadataFields, value: string) => {
    setBatchFields((prev) => ({ ...prev, [key]: value }));
  };

  const updateBatchShotCodeField = <K extends keyof BatchShotCodeFields>(key: K, value: BatchShotCodeFields[K]) => {
    setBatchShotCodeFields((prev) => ({ ...prev, [key]: value }));
  };

  const applyBatchMetadata = () => {
    const hasBatchValue = Object.values(batchFields).some((value) => value.trim());
    if (!hasBatchValue) {
      setApplyHint('请至少填写一个批量字段后再应用。');
      return;
    }

    const result = applyBatchMetadataToItems(orderedItems, batchFields, batchApplyMode);
    setDraftOrderedItems(result.items);

    setApplyHint(
      result.affectedCount > 0
        ? `已批量更新 ${result.affectedCount} 个分镜，可继续微调后再导出或写回画布。`
        : batchApplyMode === 'empty-only'
          ? '没有可补齐的空白字段。'
          : '当前分镜字段已经与批量值一致。',
    );
  };

  const applyBatchShotCodes = () => {
    const result = applyBatchShotCodesToItems(orderedItems, batchShotCodeFields, batchApplyMode);
    setDraftOrderedItems(result.items);

    setApplyHint(
      result.affectedCount > 0
        ? `已批量生成 ${result.affectedCount} 个镜头号，可继续检查后导出或写回画布。`
        : batchApplyMode === 'empty-only'
          ? '当前没有可补齐镜头号的分镜。'
          : '镜头号已经与当前规则一致。',
    );
  };

  const openShotEditor = (shotId: string) => {
    if (sortRef.current) sortRef.current.open = false;
    setActiveItemId(shotId);
    setActiveTab('shots');
    setEditorFocusRequest(count => count + 1);
  };

  const jumpToIssue = (mode: 'first' | 'next') => {
    if (issueItemIds.length === 0) {
      setApplyHint('当前没有待修正的分镜项。');
      return;
    }

    const currentIndex = resolvedActiveItemId ? issueItemIds.indexOf(resolvedActiveItemId) : -1;
    const nextIndex = mode === 'first'
      ? 0
      : currentIndex >= 0
        ? (currentIndex + 1) % issueItemIds.length
        : 0;

    const nextId = issueItemIds[nextIndex];
    openShotEditor(nextId);
    onLocateItem?.(nextId);
    setApplyHint(`已跳转到待修正分镜 ${nextIndex + 1} / ${issueItemIds.length}。`);
  };

  const [layoutTab, shotsTab] = exportTabs;
  const locked = Boolean(options.lockCurrentOrder);
  const issueIds = new Set(issueItemIds);
  const batchExampleNumber = Math.max(1, Math.round(batchShotCodeFields.startNumber || 1));
  const batchExampleDigits = Math.max(2, Math.min(6, Math.round(batchShotCodeFields.digits || 2)));
  const batchExample = (batchShotCodeFields.prefix || 'A').trim().toUpperCase()
    + String(batchExampleNumber).padStart(batchExampleDigits, '0');
  const missingFields = [
    { label: '镜头号', count: preflightSummary.missingShotCodeCount },
    { label: '景别', count: preflightSummary.missingSceneTypeCount },
    { label: '运镜', count: preflightSummary.missingCameraMoveCount },
    { label: '时长', count: preflightSummary.missingDurationCount },
  ].filter(field => field.count > 0);
  const checkLabel = shouldBlockExport
    ? `${issueItemIds.length} 个镜头待修正`
    : missingFields.length > 0 ? '可导出 · 有字段未填写' : '导出检查通过';
  const sortActions = [
    { label: '按镜头号排序', run: applyStoryboardShotOrder },
    { label: '恢复选择顺序', run: restoreSelectionOrder },
    { label: '补齐缺失镜头号', run: handleAutofillMissingShotCodes },
  ];
  const closeSortMenu = (restoreFocus = false) => {
    const menu = sortRef.current;
    if (!menu?.open) return;
    menu.open = false;
    if (restoreFocus) menu.querySelector('summary')?.focus();
  };
  const changeTab = (tab: typeof activeTab) => {
    if (tab === activeTab) return;
    closeSortMenu();
    setActiveTab(tab);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  };
  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    let tab: typeof activeTab;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
        tab = activeTab === 'layout' ? 'shots' : 'layout';
        break;
      case 'Home':
        tab = 'layout';
        break;
      case 'End':
        tab = 'shots';
        break;
      default:
        return;
    }
    event.preventDefault();
    changeTab(tab);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-export-tab="${tab}"]`)?.focus();
  };

  return (
    <div
      aria-labelledby={`${id}-title`}
      role="region"
      data-testid="storyboard-export-panel"
      className="canvas-storyboard-export-panel canvas-context-glass absolute z-[145] flex flex-col overflow-hidden"
      onMouseDown={event => event.stopPropagation()}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        if (sortRef.current?.open) closeSortMenu(true);
        else if (!isSubmitting) onClose();
      }}
    >
      <header className="flex min-h-[42px] shrink-0 items-center justify-between gap-2 border-b border-[var(--divider)] px-3 py-1.5">
        <h2 id={`${id}-title`} className="text-sm font-semibold">分镜表导出</h2>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-xs tabular-nums text-[var(--canvas-text-secondary)]">{selectedCount} 张 · PNG</span>
          <button type="button" onClick={onClose} className="canvas-context-icon-action" aria-label="关闭" title="关闭">
            <X size={14} />
          </button>
        </div>
      </header>
      <div className="flex min-h-[38px] shrink-0 items-center gap-1 border-b border-[var(--divider)] px-3 py-1" role="tablist" aria-label="分镜表" onKeyDown={handleTabKeyDown}>
        {exportTabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            id={`${id}-tab-${tab.id}`}
            data-export-tab={tab.id}
            role="tab"
            aria-selected={activeTab === tab.id}
            aria-controls={`${id}-page-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
            onClick={() => changeTab(tab.id)}
            className="canvas-context-quiet-action min-w-14 !text-xs aria-selected:bg-[var(--canvas-hover-strong)] aria-selected:font-semibold aria-selected:text-[var(--canvas-text-primary)]"
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div ref={bodyRef} className="canvas-context-popover-body flex-1 overflow-x-hidden p-3" data-testid="storyboard-export-body">
        <section
          id={`${id}-page-${layoutTab.id}`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${layoutTab.id}`}
          hidden={activeTab !== layoutTab.id}
          className="space-y-3"
        >
          <StoryboardExportPreviewSection
            options={options}
            orderedItems={orderedItems}
            previewUrls={previewUrls}
            resolvedActiveItemId={resolvedActiveItemId}
            validationById={validationById}
            onActiveItemChange={openShotEditor}
          />
          <div className="space-y-1">
            <h3 id={`${id}-style`} className="text-xs font-semibold">导出风格</h3>
            <div role="group" aria-labelledby={`${id}-style`} className="grid grid-cols-3 gap-0.5 rounded-lg border border-[var(--canvas-border)] p-0.5">
              {exportStyleOptions.map(style => (
                <button
                  key={style.id}
                  type="button"
                  aria-pressed={(options.exportStyle ?? 'classic') === style.id}
                  title={style.description}
                  onClick={() => updateField('exportStyle', style.id)}
                  className="canvas-context-quiet-action whitespace-nowrap !px-1 !text-xs aria-pressed:font-semibold"
                >
                  {style.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {layoutFields.map(({ key, label, min, max }) => (
              <label key={key} className={fieldLabel}>
                {label}
                <input type="number" min={min} max={max} value={options[key]} onChange={event => updateField(key, Number(event.target.value))} className={`${fieldInput} tabular-nums`} />
              </label>
            ))}
          </div>
          <div className="flex items-end gap-2.5">
            <label className={`${fieldLabel} flex-1`}>
              文案模式
              <select className={fieldInput} value={options.captionMode} onChange={event => updateField('captionMode', event.target.value as StoryboardExportOptions['captionMode'])}>
                {captionOptions.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
            <label className={checkboxLabel}>
              <input type="checkbox" className={checkInput} checked={options.showNumbers} onChange={event => updateField('showNumbers', event.target.checked)} />
              显示序号
            </label>
          </div>
          <label className={fieldLabel}>
            导出文件名
            <input
              type="text"
              value={options.suggestedFileName || ''}
              onChange={event => updateField('suggestedFileName', event.target.value)}
              placeholder={defaultFileName || '分镜表'}
              className={fieldInput}
            />
          </label>

          <div>
            <details className="canvas-storyboard-export-disclosure border-t border-[var(--divider)]">
              <summary><span>颜色与页眉</span><ChevronDown size={13} aria-hidden="true" /></summary>
              <div className="space-y-2 pb-2">
                <div className="grid grid-cols-2 gap-2">
                  <label className={fieldLabel}>背景色<input type="color" value={options.backgroundColor} onChange={event => updateField('backgroundColor', event.target.value)} className="canvas-settings-input h-8 w-full cursor-pointer rounded-lg p-1" /></label>
                  <label className={fieldLabel}>文字色<input type="color" value={options.textColor} onChange={event => updateField('textColor', event.target.value)} className="canvas-settings-input h-8 w-full cursor-pointer rounded-lg p-1" /></label>
                </div>
                <label className={checkboxLabel}>
                  <input
                    type="checkbox"
                    className={checkInput}
                    checked={options.showHeader ?? false}
                    onChange={event => {
                      const showHeader = event.target.checked;
                      setOptions(previous => ({
                        ...previous,
                        showHeader,
                        headerTitle: showHeader && !previous.headerTitle?.trim()
                          ? previous.suggestedFileName || '分镜表'
                          : previous.headerTitle,
                      }));
                    }}
                  />
                  显示页眉
                </label>
                {options.showHeader && (
                  <div className="grid gap-2">
                    <label className={fieldLabel}>页眉标题<input type="text" value={options.headerTitle || ''} onChange={event => updateField('headerTitle', event.target.value)} className={fieldInput} /></label>
                    <label className={fieldLabel}>页眉副标题<input type="text" value={options.headerSubtitle || ''} onChange={event => updateField('headerSubtitle', event.target.value)} className={fieldInput} /></label>
                  </div>
                )}
              </div>
            </details>
            <details className="canvas-storyboard-export-disclosure border-t border-[var(--divider)]">
              <summary><span>导出模板</span><ChevronDown size={13} aria-hidden="true" /></summary>
              <div className="space-y-2 pb-1">
                <form
                  className="flex items-center gap-2"
                  onSubmit={event => {
                    event.preventDefault();
                    setTemplates(saveStoryboardExportTemplate(templateName || '导出模板', options));
                    setTemplateHint('已保存导出模板');
                    setTemplateName('');
                  }}
                >
                  <input type="text" aria-label="模板名称" value={templateName} onChange={event => setTemplateName(event.target.value)} placeholder="模板名称" className={`${fieldInput} flex-1`} />
                  <button type="submit" className="canvas-settings-action">保存模板</button>
                </form>
                {templateHint && <p role="status" className="text-xs text-[var(--canvas-text-secondary)]">{templateHint}</p>}
                {templates.length > 0 && (
                  <>
                    <label className={fieldLabel}>
                      按风格筛选
                      <select className={fieldInput} value={templateFilter} onChange={event => setTemplateFilter(event.target.value as typeof templateFilter)}>
                        <option value="all">全部风格</option>
                        {exportStyleOptions.map(style => <option key={style.id} value={style.id}>{style.label}（{templateCountsByStyle[style.id]}）</option>)}
                      </select>
                    </label>
                    {groupedTemplates.length > 0 ? groupedTemplates.map(group => (
                      <section key={group.style.id}>
                        <h4 className="py-1 text-xs text-[var(--canvas-text-secondary)]">{group.style.label}</h4>
                        <div className="divide-y divide-[var(--divider)]">
                          {group.templates.map(template => (
                            <div key={template.id} className="flex items-center gap-1 py-1">
                              <button
                                type="button"
                                aria-label={`载入模板 ${template.name}`}
                                title={template.name}
                                className="min-w-0 flex-1 rounded-lg px-1.5 py-1 text-left hover:bg-[var(--canvas-hover)]"
                                onClick={() => {
                                  const values = Object.fromEntries(Object.entries(template.value).filter(([, value]) => value !== undefined));
                                  setOptions(previous => ({ ...previous, ...values, suggestedFileName: previous.suggestedFileName }));
                                  setTemplateHint(`已载入模板 ${template.name}`);
                                }}
                              >
                                <span className="block truncate text-xs font-medium">{template.name}</span>
                                <span className="block truncate text-[11px] text-[var(--canvas-text-secondary)]">{getTemplateSummary(template)}</span>
                              </button>
                              <button
                                type="button"
                                title={`删除模板 ${template.name}`}
                                aria-label={`删除模板 ${template.name}`}
                                className="canvas-context-icon-action hover:!text-[var(--canvas-danger-text)]"
                                onClick={() => {
                                  setTemplates(deleteStoryboardExportTemplate(template.id));
                                  setTemplateHint(`已删除模板 ${template.name}`);
                                }}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </section>
                    )) : <p className="text-xs text-[var(--canvas-text-secondary)]">此风格暂无模板</p>}
                  </>
                )}
              </div>
            </details>
          </div>
        </section>

        <section
          id={`${id}-page-${shotsTab.id}`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${shotsTab.id}`}
          hidden={activeTab !== shotsTab.id}
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <span className="text-xs text-[var(--canvas-text-secondary)]" title={orderStatusMeta.description} aria-live="polite">{orderStatusMeta.badge}</span>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <label className={checkboxLabel}>
                <input type="checkbox" className={checkInput} checked={locked} onChange={event => {
                  updateField('lockCurrentOrder', event.target.checked);
                  closeSortMenu();
                }} />
                锁定排序
              </label>
              <details className="canvas-storyboard-export-disclosure relative" ref={sortRef}>
                <summary
                  className="rounded-lg bg-[var(--canvas-hover)] !px-2"
                  aria-disabled={locked}
                  onClick={event => { if (locked) event.preventDefault(); }}
                >
                  <span>排序</span><ChevronDown size={13} aria-hidden="true" />
                </summary>
                <div className="absolute right-0 top-full z-10 mt-1 grid w-40 rounded-xl border border-[var(--canvas-border)] bg-[var(--canvas-surface-elevated)] p-1 shadow-md">
                  {sortActions.map(action => (
                    <button
                      key={action.label}
                      type="button"
                      disabled={locked}
                      className="canvas-context-quiet-action !justify-start !text-xs"
                      onClick={() => {
                        action.run();
                        closeSortMenu(true);
                      }}
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
              </details>
            </div>
          </div>
          <ol className="divide-y divide-[var(--divider)]" aria-label="导出顺序" data-testid="storyboard-export-shot-list">
            {orderedItems.map((item, index) => {
              const name = item.displayName || item.annotationTitle || '未命名分镜';
              return (
                <li key={item.id} className="flex min-h-11 items-center gap-1 py-1" data-shot-id={item.id}>
                  <button
                    type="button"
                    aria-pressed={resolvedActiveItemId === item.id}
                    onClick={() => openShotEditor(item.id)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-left text-xs hover:bg-[var(--canvas-hover)] aria-pressed:bg-[var(--canvas-hover-strong)]"
                    title={name}
                  >
                    <span className="w-4 shrink-0 tabular-nums text-[var(--canvas-text-secondary)]">{index + 1}</span>
                    <span className="h-8 w-14 shrink-0 overflow-hidden rounded-md bg-[var(--canvas-hover)]">
                      {previewUrls[item.id] && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={previewUrls[item.id]} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                      )}
                    </span>
                    {item.storyboardShotCode && <span className="max-w-[26%] truncate text-[11px] text-[var(--canvas-text-secondary)]" title={item.storyboardShotCode}>{item.storyboardShotCode}</span>}
                    <span className="min-w-0 flex-1 truncate">{name}</span>
                    {issueIds.has(item.id) && <AlertCircle size={13} className="shrink-0 text-[var(--canvas-danger-text)]" aria-label="待修正" />}
                  </button>
                  <button type="button" aria-label={`上移 ${name}`} title="上移" className="canvas-context-icon-action disabled:opacity-35" disabled={locked || index === 0} onClick={() => moveItem(index, -1)}><ArrowUp size={14} /></button>
                  <button type="button" aria-label={`下移 ${name}`} title="下移" className="canvas-context-icon-action disabled:opacity-35" disabled={locked || index === orderedItems.length - 1} onClick={() => moveItem(index, 1)}><ArrowDown size={14} /></button>
                </li>
              );
            })}
          </ol>

          {activeItem && (
            <div className="space-y-2">
              <h3 ref={shotEditorRef} tabIndex={-1} className="break-words text-sm font-semibold" data-testid="storyboard-export-active-shot">
                {activeItem.displayName || activeItem.annotationTitle || '未命名分镜'}
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {shotFields.map(({ key, label, placeholder }) => {
                  const value = activeItem[key] || '';
                  const required = requiresStructuredStoryboardMeta && key !== 'storyboardNote';
                  const formatError = key === 'storyboardShotCode' ? activeItemValidation?.shotCode
                    : key === 'storyboardDuration' ? activeItemValidation?.duration : undefined;
                  const error = formatError || (required && !value.trim() ? `请填写${label}` : undefined);
                  return (
                    <div key={key} className={`${fieldLabel}${key === 'storyboardNote' ? ' col-span-2' : ''}`}>
                      <label htmlFor={`${id}-field-${key}`}>{label}</label>
                      <input
                        id={`${id}-field-${key}`}
                        type="text"
                        value={value}
                        onChange={event => updateActiveItemField(key, event.target.value)}
                        placeholder={placeholder}
                        aria-required={required}
                        aria-invalid={!!error}
                        aria-describedby={error ? `${id}-error-${key}` : undefined}
                        className={`${fieldInput} aria-invalid:border-[var(--canvas-danger-border)]`}
                      />
                      {error && <span id={`${id}-error-${key}`} className="text-[11px] text-[var(--canvas-danger-text)]">{error}</span>}
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between gap-2">
                <span role="status" className="text-xs text-[var(--canvas-text-secondary)]">{applyHint || '字段编辑用于本次导出'}</span>
                {onApplyToCanvas && (
                  <button
                    type="button"
                    disabled={pendingCanvasApplyCount === 0 || invalidItemCount > 0 || isSubmitting}
                    className="canvas-settings-action shrink-0"
                    onClick={() => {
                      onApplyToCanvas(orderedItems);
                      setApplyHint('已将分镜字段写回画布');
                    }}
                  >
                    应用到画布{pendingCanvasApplyCount > 0 ? `（${pendingCanvasApplyCount}）` : ''}
                  </button>
                )}
              </div>
            </div>
          )}

          <details className="canvas-storyboard-export-disclosure border-t border-[var(--divider)]">
            <summary><span>批量编辑</span><ChevronDown size={13} aria-hidden="true" /></summary>
            <div className="space-y-3 pb-1">
              <label className={fieldLabel}>
                应用方式
                <select value={batchApplyMode} onChange={event => setBatchApplyMode(event.target.value as BatchApplyMode)} className={fieldInput}>
                  <option value="empty-only">仅填空缺</option>
                  <option value="all">覆盖全部</option>
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                {batchFieldsConfig.map(({ key, label, placeholder }) => (
                  <label key={key} className={fieldLabel}>
                    {label}
                    <input type="text" value={batchFields[key]} onChange={event => updateBatchField(key, event.target.value)} placeholder={placeholder} className={fieldInput} />
                  </label>
                ))}
              </div>
              <button type="button" disabled={isSubmitting} onClick={applyBatchMetadata} className="canvas-settings-action">应用批量字段</button>
              <div className="space-y-2 border-t border-[var(--divider)] pt-2">
                <div className="grid grid-cols-3 gap-2">
                  <label className={fieldLabel}>前缀<input type="text" value={batchShotCodeFields.prefix} onChange={event => updateBatchShotCodeField('prefix', event.target.value.toUpperCase())} className={fieldInput} /></label>
                  {batchNumberFields.map(({ key, label, min, max }) => (
                    <label key={key} className={fieldLabel}>
                      {label}
                      <input type="number" min={min} max={max} value={batchShotCodeFields[key]} onChange={event => updateBatchShotCodeField(key, Number(event.target.value))} className={fieldInput} />
                    </label>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-xs text-[var(--canvas-text-secondary)]">
                    示例 {batchExample}
                  </span>
                  <button type="button" disabled={isSubmitting} onClick={applyBatchShotCodes} className="canvas-settings-action shrink-0">生成镜头号</button>
                </div>
              </div>
            </div>
          </details>
        </section>
      </div>

      <footer className="shrink-0 space-y-1 border-t border-[var(--divider)] px-3 pb-2.5 pt-1" data-testid="storyboard-export-footer">
        {isSubmitting ? (
          <p role="status" className="flex min-h-7 items-center text-xs text-[var(--canvas-text-secondary)]">{submitStatusText || '正在导出分镜表…'}</p>
        ) : (
          <div className="flex items-start gap-1">
            <details className="canvas-storyboard-export-disclosure min-w-0 flex-1">
              <summary aria-label={`导出前检查，${checkLabel}`} className={`!min-h-7 ${shouldBlockExport ? 'text-[var(--canvas-danger-text)]' : 'text-[var(--canvas-text-secondary)]'}`}>
                {shouldBlockExport && <AlertCircle size={13} aria-hidden="true" />}
                <span className="min-w-0 truncate" role="status">{checkLabel}</span><ChevronDown size={12} aria-hidden="true" />
              </summary>
              <div className="space-y-1 pb-1 text-[11px] text-[var(--canvas-text-secondary)]">
                {missingFields.length > 0 && <p>{missingFields.map(field => `${field.label}缺 ${field.count} 项`).join(' · ')}</p>}
                {invalidItemCount > 0 && <p className="text-[var(--canvas-danger-text)]">{invalidItemCount} 个镜头的镜头号或时长格式有误</p>}
                {!shouldBlockExport && missingFields.length === 0 && <p>镜头字段完整</p>}
              </div>
            </details>
            {issueItemIds.length > 0 && (
              <div className="flex shrink-0 items-center">
                <button type="button" className="canvas-context-quiet-action" onClick={() => jumpToIssue('first')} aria-label="跳到第一个问题项">定位</button>
                <button type="button" className="canvas-context-quiet-action" onClick={() => jumpToIssue('next')} aria-label="跳到下一个问题项">下一项</button>
              </div>
            )}
          </div>
        )}
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={isSubmitting && onCancelSubmit ? onCancelSubmit : onClose} className="canvas-settings-action">{isSubmitting ? '取消任务' : '取消'}</button>
          <button type="button" onClick={() => onSubmit(options, orderedItems)} className="canvas-settings-action canvas-settings-primary" disabled={isSubmitting || shouldBlockExport}>
            {isSubmitting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            {isSubmitting ? '导出中…' : '导出分镜表'}
          </button>
        </div>
      </footer>
    </div>
  );
}
