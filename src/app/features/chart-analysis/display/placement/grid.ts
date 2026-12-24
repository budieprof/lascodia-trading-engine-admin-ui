import type { Rect } from '../mark-model';

const CELL = 32;
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The pane bounds also bound the index. A Pine box spanning years of off-screen
 * history can touch at most the pane's cells. Edges may touch without overlapping. */
export class OccupancyGrid {
  private readonly columns: number;
  private readonly rows: number;
  private readonly cells: (Rect[] | undefined)[];

  constructor(width: number, height: number) {
    this.columns = Math.ceil(width / CELL);
    this.rows = Math.ceil(height / CELL);
    this.cells = new Array(this.columns * this.rows);
  }

  add(box: Rect): void {
    const endX = Math.min(this.columns, Math.ceil((box.x + box.width) / CELL));
    const endY = Math.min(this.rows, Math.ceil((box.y + box.height) / CELL));
    const startX = Math.max(0, Math.floor(box.x / CELL));
    for (let y = Math.max(0, Math.floor(box.y / CELL)); y < endY; y++) {
      const offset = y * this.columns;
      for (let x = startX; x < endX; x++) (this.cells[offset + x] ??= []).push(box);
    }
  }

  occupied(box: Rect): boolean {
    const endX = Math.min(this.columns, Math.ceil((box.x + box.width) / CELL));
    const endY = Math.min(this.rows, Math.ceil((box.y + box.height) / CELL));
    const startX = Math.max(0, Math.floor(box.x / CELL));
    for (let y = Math.max(0, Math.floor(box.y / CELL)); y < endY; y++) {
      const offset = y * this.columns;
      for (let x = startX; x < endX; x++) {
        const cell = this.cells[offset + x];
        if (cell) for (const other of cell) if (overlaps(box, other)) return true;
      }
    }
    return false;
  }
}
