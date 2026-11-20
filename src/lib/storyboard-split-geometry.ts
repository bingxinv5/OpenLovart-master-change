import { clampInt } from './number-utils';

export interface SplitStoryboardCell {
  row: number;
  col: number;
  width: number;
  height: number;
  sourceX: number;
  sourceY: number;
}

export function resolveStoryboardSplitCells(options: {
  sourceWidth: number;
  sourceHeight: number;
  rows: number;
  cols: number;
  gap: number;
  padding: number;
}): SplitStoryboardCell[] {
  const rows = clampInt(options.rows, 1, 12);
  const cols = clampInt(options.cols, 1, 12);
  const gap = Math.max(0, Math.round(options.gap));
  const padding = Math.max(0, Math.round(options.padding));
  const availableWidth = options.sourceWidth - (padding * 2) - (gap * (cols - 1));
  const availableHeight = options.sourceHeight - (padding * 2) - (gap * (rows - 1));

  if (availableWidth <= 0 || availableHeight <= 0) {
    throw new Error('切割参数无效，导致可用区域为 0');
  }

  const baseCellWidth = availableWidth / cols;
  const baseCellHeight = availableHeight / rows;
  const cells: SplitStoryboardCell[] = [];

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const sourceX = Math.round(padding + col * (baseCellWidth + gap));
      const sourceY = Math.round(padding + row * (baseCellHeight + gap));
      const width = col === cols - 1
        ? Math.max(1, options.sourceWidth - padding - sourceX)
        : Math.max(1, Math.round(baseCellWidth));
      const height = row === rows - 1
        ? Math.max(1, options.sourceHeight - padding - sourceY)
        : Math.max(1, Math.round(baseCellHeight));

      cells.push({
        row,
        col,
        width,
        height,
        sourceX,
        sourceY,
      });
    }
  }

  return cells;
}
