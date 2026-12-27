/** The first price may open a new candle, in which case its accompanying
 * range belongs to the previous candle. Keep it apart from the high, low
 * and last subsequent prints. Older minutes come from candle history. */
export interface CandlePrint {
  at: number;
  price: number;
  range: { high: number; low: number } | null;
}

export class MinutePrints<T extends CandlePrint = CandlePrint> {
  private first?: T;
  private peak?: T;
  private trough?: T;
  private latest?: T;

  observe(print: T): void {
    const last = this.latest ?? this.first;
    if (last && print.at < last.at) return;
    if (!this.first || Math.floor(print.at / 60_000) !== Math.floor(this.first.at / 60_000)) {
      this.first = print;
      this.peak = this.trough = this.latest = undefined;
      return;
    }
    if (
      !this.peak ||
      (print.range?.high ?? print.price) > (this.peak.range?.high ?? this.peak.price)
    )
      this.peak = print;
    if (
      !this.trough ||
      (print.range?.low ?? print.price) < (this.trough.range?.low ?? this.trough.price)
    )
      this.trough = print;
    this.latest = print;
  }

  ordered(): T[] {
    const prints = [...new Set([this.first, this.peak, this.trough, this.latest])].filter(
      (p): p is T => !!p,
    );
    return prints.sort(
      (a, b) => a.at - b.at || Number(a === this.latest) - Number(b === this.latest),
    );
  }
}
