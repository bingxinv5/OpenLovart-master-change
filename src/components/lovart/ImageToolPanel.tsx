"use client";

import { useRef, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { ChevronDown, Loader2, X, type LucideIcon } from 'lucide-react';
import type { CanvasElement } from './canvas-types';
import { buildFloatingPanelPositionClassName, buildFloatingPanelPositionCss, type CanvasVisualViewport } from './floating-panel-position';
import { useCanvasFloatingPanelFollower } from './use-canvas-floating-panel-follower';
import styles from './ImageToolPanel.module.css';

const WIDTH = 392;
const FLOATING_MEDIA = '(min-width: 720px)';

function watchFloatingLayout(onChange: () => void) {
  const media = window.matchMedia(FLOATING_MEDIA);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

export interface ImageToolPanelPosition {
  style: CSSProperties;
  visualViewportRef: RefObject<CanvasVisualViewport>;
}

interface ImageToolPanelProps extends ImageToolPanelPosition {
  element: CanvasElement;
  testId: string;
  title: string;
  icon: LucideIcon;
  submitLabel: string;
  submittingLabel: string;
  isSubmitting?: boolean;
  submitDisabled?: boolean;
  submitStatusText?: string;
  summary?: ReactNode;
  onSubmit: () => void;
  onClose: () => void;
  onCancelSubmit?: () => void;
  children: ReactNode;
}

export const imageToolInputClass = `canvas-settings-input ${styles.input}`;

export function ImageToolPanel({
  element, style, visualViewportRef, testId, title, icon: Icon,
  submitLabel, submittingLabel, isSubmitting = false, submitDisabled, submitStatusText,
  summary, onSubmit, onClose, onCancelSubmit, children,
}: ImageToolPanelProps) {
  const floating = useSyncExternalStore(watchFloatingLayout, () => window.matchMedia(FLOATING_MEDIA).matches, () => false);
  const panelRef = useRef<HTMLDivElement>(null);
  const positionClass = buildFloatingPanelPositionClassName(`${testId}-position`, element.id);
  const cancel = isSubmitting && onCancelSubmit ? onCancelSubmit : onClose;

  useCanvasFloatingPanelFollower({
    panelRef,
    anchorElement: element,
    visualViewportRef,
    enabled: floating,
    fallbackPanelWidth: WIDTH,
    marginTop: 64,
    marginLeft: 76,
    aboveGap: 54,
    sidePlacement: 'either',
  });

  return (
    <>
      {floating && <style>{buildFloatingPanelPositionCss(positionClass, style)}</style>}
      <div
        ref={panelRef}
        data-testid={testId}
        role="region"
        aria-label={title}
        className={`${positionClass} ${styles.panel} canvas-context-glass`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className={styles.header}>
          <Icon size={15} className="shrink-0 text-[var(--canvas-text-secondary)]" aria-hidden="true" />
          <h2>{title}</h2>
          <button type="button" onClick={cancel} className="canvas-context-icon-action" title={isSubmitting ? '取消任务' : '关闭'}>
            <X size={15} />
          </button>
        </div>

        <div className={styles.body}>{children}</div>

        <div className={styles.footer}>
          <div className={styles.status} data-busy={isSubmitting} aria-live="polite">
            {isSubmitting ? submitStatusText || submittingLabel : summary}
          </div>
          <button type="button" onClick={cancel} className="canvas-settings-action">
            {isSubmitting ? '取消任务' : '取消'}
          </button>
          <button type="button" onClick={onSubmit} disabled={isSubmitting || submitDisabled} className="canvas-settings-action canvas-settings-primary">
            {isSubmitting ? <Loader2 size={14} className="animate-spin" /> : <Icon size={14} />}
            {isSubmitting ? submittingLabel : submitLabel}
          </button>
        </div>
      </div>
    </>
  );
}

export function ImageToolDisclosure({ label, summary, children }: {
  label: string;
  summary?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details className={styles.disclosure}>
      <summary>
        <ChevronDown size={12} aria-hidden="true" />
        <span>{label}</span>
        {summary && <span className="ml-auto truncate text-[11px] font-normal text-[var(--canvas-text-secondary)]">{summary}</span>}
      </summary>
      <div className={styles.disclosureBody}>{children}</div>
    </details>
  );
}
