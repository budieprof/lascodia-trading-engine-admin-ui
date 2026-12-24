export const LABEL_CAP = 220;

/** A per-chart cache in CSS pixels. Inject the canvas measurement so tests and
 * the host use the identical ellipsis algorithm. */
export class LabelMetrics {
  private readonly widths = new Map<string, number>();
  private ratio = 1;
  private readonly clear = () => this.widths.clear();

  constructor(
    private readonly measure: (font: string, text: string) => number,
    private readonly fonts?: EventTarget,
  ) {
    fonts?.addEventListener('loadingdone', this.clear);
  }

  setPixelRatio(ratio: number): void {
    if (ratio !== this.ratio) this.clear();
    this.ratio = ratio;
  }

  destroy(): void {
    this.fonts?.removeEventListener('loadingdone', this.clear);
    this.clear();
  }

  width(font: string, text: string): number {
    const key = font + '\n' + text;
    const hit = this.widths.get(key);
    const width = hit ?? this.measure(font, text);
    if (hit !== undefined) this.widths.delete(key);
    else if (this.widths.size >= 5000) this.widths.delete(this.widths.keys().next().value!);
    this.widths.set(key, width);
    return width;
  }

  label(font: string, text: string, cap = LABEL_CAP): { text: string; width: number } {
    const width = this.width(font, text);
    if (width <= cap) return { text, width };
    if (this.width(font, '…') > cap) return { text: '', width: 0 };
    const chars = Array.from(text);
    let lo = 0,
      hi = chars.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.width(font, chars.slice(0, mid).join('') + '…') <= cap) lo = mid;
      else hi = mid;
    }
    const short = chars.slice(0, lo).join('') + '…';
    return { text: short, width: this.width(font, short) };
  }
}
