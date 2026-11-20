import { MAX_SPLIT_SOURCE_PIXELS } from './image-processing-constants';
import { resolveStoryboardSplitCells } from './storyboard-split-geometry';
import { decodeWorkerImage } from './image-worker-image-decode';

export { resolveStoryboardSplitCells, type SplitStoryboardCell } from './storyboard-split-geometry';

export interface SplitStoryboardOperationInput {
  buffer: ArrayBuffer;
  mime: string;
  rows: number;
  cols: number;
  gap: number;
  padding: number;
}

export interface SplitStoryboardFrameResult {
  row: number;
  col: number;
  width: number;
  height: number;
  sourceX: number;
  sourceY: number;
  buffer: ArrayBuffer;
  mime: string;
}

export interface SplitStoryboardOperationResult {
  results: SplitStoryboardFrameResult[];
  transfers: ArrayBuffer[];
}

export async function splitStoryboardInWorker(input: SplitStoryboardOperationInput): Promise<SplitStoryboardOperationResult> {
  const decoded = await decodeWorkerImage(input.buffer, input.mime);

  try {
    if (decoded.width * decoded.height > MAX_SPLIT_SOURCE_PIXELS) {
      throw new Error('原图尺寸过大，请先裁剪或缩小后再执行分镜切割');
    }

    const cells = resolveStoryboardSplitCells({
      sourceWidth: decoded.width,
      sourceHeight: decoded.height,
      rows: input.rows,
      cols: input.cols,
      gap: input.gap,
      padding: input.padding,
    });
    const results: SplitStoryboardFrameResult[] = [];
    const transfers: ArrayBuffer[] = [];

    for (const cell of cells) {
      const canvas = new OffscreenCanvas(cell.width, cell.height);
      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('无法创建切割画布上下文');
      }

      context.drawImage(decoded.source, cell.sourceX, cell.sourceY, cell.width, cell.height, 0, 0, cell.width, cell.height);
      const frameBlob = await canvas.convertToBlob({ type: 'image/png', quality: 0.92 });
      const frameBuffer = await frameBlob.arrayBuffer();

      results.push({
        ...cell,
        buffer: frameBuffer,
        mime: frameBlob.type || 'image/png',
      });
      transfers.push(frameBuffer);
    }

    return {
      results,
      transfers,
    };
  } finally {
    decoded.release();
  }
}
