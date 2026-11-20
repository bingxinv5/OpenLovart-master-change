"use client";

import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { acquireImageStaticPreview, acquireOriginalImagePreview, isImageRef, type ImagePreviewResource } from '@/lib/editor-kernel';
import styles from './ImageToolPanel.module.css';

export interface ImageToolPreviewSize {
  width: number;
  height: number;
}

export function ImageToolPreview({ content = '', alt, original = false, frameRef, onImageLoad, children }: {
  content?: string;
  alt: string;
  original?: boolean;
  frameRef?: RefObject<HTMLDivElement | null>;
  onImageLoad?: (size: ImageToolPreviewSize) => void;
  children?: ReactNode;
}) {
  const [resolved, setResolved] = useState<{ content: string; original: boolean; url: string }>();
  const [loaded, setLoaded] = useState<{ url: string; size: ImageToolPreviewSize }>();
  const [failedUrl, setFailedUrl] = useState('');
  const reference = isImageRef(content);
  const resolvedForSource = resolved?.content === content && resolved.original === original ? resolved : undefined;
  const url = reference ? resolvedForSource?.url || '' : content;
  const size = loaded?.url === url ? loaded.size : undefined;
  const failed = !content || (reference && resolvedForSource && !url) || (!!url && failedUrl === url);
  const ratio = size && size.width / size.height;

  useEffect(() => {
    if (!reference) return;
    let cancelled = false;
    let resource: ImagePreviewResource | null = null;
    const request = original ? acquireOriginalImagePreview(content) : acquireImageStaticPreview(content, 1024);
    void request.then((next) => {
      if (cancelled) {
        next?.release();
        return;
      }
      resource = next;
      setResolved({ content, original, url: next?.url || '' });
    }).catch(() => {
      if (!cancelled) setResolved({ content, original, url: '' });
    });

    return () => {
      cancelled = true;
      resource?.release();
    };
  }, [content, original, reference]);

  return (
    <div className={styles.previewStage}>
      {url && !failed && (
        <div
          ref={frameRef}
          className={styles.previewFrame}
          style={ratio ? { aspectRatio: ratio, width: `min(100%, ${ratio * 100}cqh)` } : undefined}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- preview sources include retained blob URLs. */}
          <img
            key={url}
            src={url}
            alt={alt}
            draggable={false}
            onLoad={(event) => {
              const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
              if (!width || !height) return;
              const imageSize = { width, height };
              setLoaded({ url, size: imageSize });
              onImageLoad?.(imageSize);
            }}
            onError={() => setFailedUrl(url)}
          />
          {size && children}
        </div>
      )}
      {(failed || !size) && (
        <span className={styles.previewMessage} role="status">{failed ? '当前图片不可预览' : '正在载入预览…'}</span>
      )}
    </div>
  );
}
