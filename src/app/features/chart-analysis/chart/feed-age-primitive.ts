import type {
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';

/**
 * The feed-age label (chart live v2): one small label on the price scale under the last-price label (and under the
 * bar countdown when that shows) — "0.3 s ago", amber / red as the feed goes quiet, "market closed" when it is
 * ({@link feedAgeLabel}). Like {@link BarCountdownPrimitive}, an update stores the text and asks for a repaint only —
 * no re-layout, no Angular change detection — and an unchanged label asks for nothing.
 */
export class FeedAgePrimitive implements ISeriesPrimitive<Time> {
  private series: ISeriesApi<SeriesType> | null = null;
  private requestUpdate: (() => void) | null = null;
  private price: number | null = null;
  private text: string | null = null;
  private back = '#2a2e39';
  private textColor = '#b2b5be';
  private offset = 18;

  private readonly view: ISeriesPrimitiveAxisView = {
    coordinate: () => {
      if (this.price === null || !this.series) return -1;
      const y = this.series.priceToCoordinate(this.price);
      return y === null ? -1 : y + this.offset;
    },
    text: () => this.text ?? '',
    textColor: () => this.textColor,
    backColor: () => this.back,
    visible: () => this.text !== null && this.price !== null,
    tickVisible: () => false,
  };

  attached(param: SeriesAttachedParameter<Time>): void {
    this.series = param.series as ISeriesApi<SeriesType>;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.series = null;
    this.requestUpdate = null;
  }

  private readonly aligned = [this.view];

  constructor(private readonly alignLabels: () => boolean = () => false) {}

  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    return this.alignLabels() ? this.aligned : [this.view];
  }

  /** `offset`: px below the last price's coordinate (one label height, two with the countdown under it). */
  set(
    text: string | null,
    price: number | null,
    back: string,
    textColor: string,
    offset: number,
  ): void {
    if (
      text === this.text &&
      price === this.price &&
      back === this.back &&
      textColor === this.textColor &&
      offset === this.offset
    )
      return;
    this.text = text;
    this.price = price;
    this.back = back;
    this.textColor = textColor;
    this.offset = offset;
    this.requestUpdate?.();
  }
}
