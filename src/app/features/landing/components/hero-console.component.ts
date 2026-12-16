import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
} from '@angular/core';

import {
  ORDER_STAGES,
  chartGeometry,
  formatPrice,
  illustrationCid,
  ladder,
  nextCandle,
  nextStage,
  seedCandles,
  seededRandom,
  sparkline,
  tickCandle,
  volumeProfile,
  type Candle,
} from '../landing.logic';

const W = 640;
/** Candles take the top PLOT_H; tick volume the strip below it. */
const PLOT_H = 270;
const VOL_H = 44;
const H = PLOT_H + VOL_H;
const PAD = 18;
const BARS = 52;
const TICK_MS = 420;
const TICKS_PER_BAR = 7;
const STAGE_MS = 1150;
const ANCHOR = 1.0842;
/** Stop and target of the illustrated buy, in price units from its entry. */
const SL = 0.0012;
const TP = 0.0024;

/** The watchlist beside the chart: fixed illustrative quotes, each with its own seeded sparkline. */
const WATCH = [
  { sym: 'GBPUSD', px: '1.26842', chg: '0.08', seed: 11 },
  { sym: 'USDJPY', px: '151.436', chg: '0.12', seed: 4 },
  { sym: 'XAUUSD', px: '2,384.15', chg: '0.42', seed: 29 },
  { sym: 'AUDUSD', px: '0.65718', chg: '0.05', seed: 8 },
  { sym: 'USDCHF', px: '0.88412', chg: '0.03', seed: 52 },
  { sym: 'USDCAD', px: '1.36190', chg: '0.07', seed: 17 },
].map((w) => ({ ...w, spark: sparkline(w.seed, 22, 56, 18) }));

/**
 * The hero's illustrated console: a watchlist, a candle chart with tick volume and a volume profile, the order
 * book with a dry-run ticket, and one order walking through the pipeline. Fed by a seeded random walk — it is
 * decoration, says so beneath the frame, and never touches the engine. Animation stops while the frame is off
 * screen, while the tab is hidden, and entirely under `prefers-reduced-motion`.
 */
@Component({
  selector: 'lp-hero-console',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="hc-frame">
      <div class="hc-halo" aria-hidden="true"></div>
      <div class="hc-glow" aria-hidden="true"></div>
      <div
        class="hc"
        role="img"
        aria-label="Illustration of the Lascodia console: a watchlist, a live chart with volume, the order book and an order passing the risk gates"
      >
        <div class="hc__bar" aria-hidden="true">
          <span class="hc__dots"><i></i><i></i><i></i></span>
          <span class="hc__tabs">
            <b class="is-on">Chart</b><b>Positions</b><b>Signals</b><b class="hc__opt">Risk</b
            ><b class="hc__opt">Research</b>
          </span>
          <span class="hc__acct"><i></i>Demo · Account 1</span>
          <span class="hc__live"><i></i> Live</span>
        </div>

        <div class="hc__body" aria-hidden="true">
          <div class="hc__watch">
            <div class="hc__colhead"><span>Watchlist</span><span>Chg</span></div>
            <div class="hc__wrow is-on">
              <span class="hc__wsym"
                ><b>EURUSD</b><small>{{ price() }}</small></span
              >
              <svg viewBox="0 0 56 18" class="hc__spark" [class.is-down]="!up()">
                <path [attr.d]="liveSpark().path" />
              </svg>
              <em [class.is-down]="!up()">{{ change() }}</em>
            </div>
            @for (w of watch; track w.sym) {
              <div class="hc__wrow">
                <span class="hc__wsym"
                  ><b>{{ w.sym }}</b
                  ><small>{{ w.px }}</small></span
                >
                <svg viewBox="0 0 56 18" class="hc__spark" [class.is-down]="!w.spark.up">
                  <path [attr.d]="w.spark.path" />
                </svg>
                <em [class.is-down]="!w.spark.up">{{ w.spark.up ? '+' : '−' }}{{ w.chg }}%</em>
              </div>
            }
            <div class="hc__session">
              <span>London</span><i style="width: 72%"></i> <span>New York</span
              ><i style="width: 18%"></i>
            </div>
          </div>

          <div class="hc__chart">
            <div class="hc__quote">
              <span class="hc__sym">EURUSD <em>H1</em></span>
              <span class="hc__px" [class.is-down]="!up()">{{ price() }}</span>
              <span class="hc__chg" [class.is-down]="!up()">{{ change() }}</span>
              <span class="hc__studies"
                ><i class="e"></i>EMA 9 <i class="v"></i>Volume profile</span
              >
            </div>
            <div class="hc__plot">
              <svg [attr.viewBox]="'0 0 ' + w + ' ' + h" preserveAspectRatio="none" class="hc__svg">
                <defs>
                  <linearGradient id="lp-hc-area" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stop-color="#3d8bff" stop-opacity=".28" />
                    <stop offset="1" stop-color="#3d8bff" stop-opacity="0" />
                  </linearGradient>
                </defs>
                @for (g of gridY; track g) {
                  <line x1="0" [attr.x2]="w" [attr.y1]="g" [attr.y2]="g" class="hc__grid" />
                }
                <!-- Volume profile, pinned to the right edge of the plot. -->
                @for (b of profile.bins; track $index) {
                  <rect
                    [attr.x]="w - b * 92"
                    [attr.y]="pad + $index * binH"
                    [attr.width]="b * 92"
                    [attr.height]="binH - 1.5"
                    [class]="
                      $index === profile.poc
                        ? 'hc__vp poc'
                        : $index >= profile.vaLo && $index <= profile.vaHi
                          ? 'hc__vp va'
                          : 'hc__vp'
                    "
                  />
                }
                <path [attr.d]="geo().areaPath" fill="url(#lp-hc-area)" />
                @for (k of geo().wicks; track $index) {
                  <line
                    [attr.x1]="k.x"
                    [attr.x2]="k.x"
                    [attr.y1]="k.y1"
                    [attr.y2]="k.y2"
                    [class]="k.up ? 'hc__w up' : 'hc__w dn'"
                  />
                }
                @for (b of geo().bodies; track $index) {
                  <rect
                    [attr.x]="b.x"
                    [attr.y]="b.y"
                    [attr.width]="b.w"
                    [attr.height]="b.h"
                    rx="1"
                    [class]="b.up ? 'hc__b up' : 'hc__b dn'"
                  />
                }
                <path [attr.d]="geo().emaPath" class="hc__ema" />
                <!-- Tick volume: MT5 forex feeds count ticks, not money traded. -->
                <line x1="0" [attr.x2]="w" [attr.y1]="plotH" [attr.y2]="plotH" class="hc__grid" />
                @for (v of vols(); track $index) {
                  <rect
                    [attr.x]="v.x"
                    [attr.y]="h - v.h"
                    [attr.width]="v.w"
                    [attr.height]="v.h"
                    [class]="v.up ? 'hc__v up' : 'hc__v dn'"
                  />
                }
                <line
                  x1="0"
                  [attr.x2]="w"
                  [attr.y1]="geo().lastY * plotH"
                  [attr.y2]="geo().lastY * plotH"
                  class="hc__last"
                />
              </svg>
              <span class="hc__tag" [class.is-down]="!up()" [style.top.%]="tagTop()">{{
                price()
              }}</span>
              <div class="hc__entry" [class.is-on]="stage() >= 3" [style.top.%]="levelTop(entry())">
                <span>BUY 0.50 · filled</span>
              </div>
              <div
                class="hc__lvl hc__lvl--tp"
                [class.is-on]="stage() >= 3"
                [style.top.%]="levelTop(entry() + tp)"
              >
                <span>TP {{ fmt(entry() + tp) }}</span>
              </div>
              <div
                class="hc__lvl hc__lvl--sl"
                [class.is-on]="stage() >= 3"
                [style.top.%]="levelTop(entry() - sl)"
              >
                <span>SL {{ fmt(entry() - sl) }}</span>
              </div>
            </div>
          </div>

          <div class="hc__book">
            <div class="hc__colhead"><span>Price</span><span>Size</span></div>
            @for (r of book(); track $index) {
              @if ($index === 5) {
                <div class="hc__spread">Spread 0.5</div>
              }
              <div class="hc__row" [class.ask]="r.side === 'ask'" [class.bid]="r.side === 'bid'">
                <i [style.width.%]="(r.size / 20) * 100"></i>
                <span>{{ fmt(r.price) }}</span
                ><span>{{ r.size.toFixed(1) }}</span>
              </div>
            }
            <div class="hc__ticket">
              <div class="hc__tickhead"><b>Buy 0.50</b><small>dry run</small></div>
              <ul>
                <li><i></i>Risk 0.5%</li>
                <li><i></i>Reward 2.0 R</li>
                <li><i></i>No news due</li>
              </ul>
            </div>
          </div>
        </div>

        <div class="hc__pipe" aria-hidden="true">
          <span class="hc__cid">cid {{ cid() }}</span>
          <ol>
            @for (s of stages; track s; let i = $index) {
              <li [class.is-done]="stage() > i" [class.is-now]="stage() === i + 1">
                <i></i><span>{{ s }}</span>
              </li>
            }
          </ol>
        </div>
      </div>
    </div>

    <div class="hc-float hc-float--gates" aria-hidden="true">
      <span class="hc-float__ic">
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z" />
          <path d="m8.5 12 2.5 2.5 4.5-5" />
        </svg>
      </span>
      <span><b>7 of 7 gates passed</b><small>checked at the terminal</small></span>
    </div>
    <div class="hc-float hc-float--beat" aria-hidden="true">
      <span class="hc-float__pulse"></span>
      <span><b>Heartbeat</b><small>every second · 4 terminals</small></span>
    </div>
    <div class="hc-float hc-float--ai" aria-hidden="true">
      <span class="hc-ai__head"
        ><span class="hc-ai__badge">Watch</span><small>Analyst · EURUSD H1</small></span
      >
      <span class="hc-ai__text"
        >Trend is up, but a high-impact release is due. Wait for it, then re-check support.</span
      >
      <span class="hc-ai__arm"><i></i>Watch armed: H1 close above resistance</span>
    </div>
    <p class="hc-note">Illustration — not live market data.</p>
  `,
  styleUrl: './hero-console.component.scss',
})
export class HeroConsoleComponent {
  protected readonly w = W;
  protected readonly h = H;
  protected readonly plotH = PLOT_H;
  protected readonly pad = PAD;
  protected readonly gridY = [70, 135, 200];
  protected readonly stages = ORDER_STAGES;
  protected readonly watch = WATCH;
  protected readonly sl = SL;
  protected readonly tp = TP;
  protected readonly profile = volumeProfile(77, 26);
  protected readonly binH = (PLOT_H - PAD * 2) / 26;

  private readonly rnd = seededRandom(20261028);
  private readonly candles = signal<Candle[]>(seedCandles(BARS, ANCHOR, this.rnd));
  private ticks = 0;
  private readonly entryPrice = signal<number | null>(null);

  protected readonly stage = signal(0);
  protected readonly cid = signal(illustrationCid(this.rnd));
  protected readonly geo = computed(() => chartGeometry(this.candles(), W, PLOT_H, PAD));
  protected readonly last = computed(() => this.candles()[this.candles().length - 1].c);
  /** Change across the visible window — a fixed reference would drift further from the chart the longer it runs. */
  private readonly ref = computed(() => this.candles()[0].o);
  protected readonly up = computed(() => this.last() >= this.ref());
  protected readonly price = computed(() => formatPrice(this.last()));
  protected readonly change = computed(() => {
    const pct = ((this.last() - this.ref()) / this.ref()) * 100;
    return `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
  });
  protected readonly book = signal(ladder(this.last(), this.rnd));
  protected readonly entry = computed(() => this.entryPrice() ?? this.last());
  /** The EURUSD row's sparkline: the closes of the last bars on the chart. */
  protected readonly liveSpark = computed(() => {
    const closes = this.candles()
      .slice(-22)
      .map((c) => c.c);
    const lo = Math.min(...closes);
    const span = Math.max(...closes) - lo || 1;
    const pts = closes.map(
      (c, i) => `${((i * 56) / 21).toFixed(1)},${(17 - ((c - lo) / span) * 16).toFixed(1)}`,
    );
    return { path: `M${pts.join(' L')}` };
  });
  /** Tick volume bars under the candles, sized by each bar's range. */
  protected readonly vols = computed(() => {
    const bars = this.candles();
    const ranges = bars.map((c) => c.h - c.l);
    const max = Math.max(...ranges) || 1;
    const slot = W / bars.length;
    return bars.map((c, i) => ({
      x: i * slot + slot * 0.19,
      w: slot * 0.62,
      h: Math.max(2, (ranges[i] / max) * (VOL_H - 8)),
      up: c.c >= c.o,
    }));
  });
  private readonly range = computed(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of this.candles()) {
      lo = Math.min(lo, c.l);
      hi = Math.max(hi, c.h);
    }
    return { lo, span: hi - lo || 1 };
  });
  /** The last-price tag, in % of the whole plot (candles + volume). */
  protected readonly tagTop = computed(() => ((this.geo().lastY * PLOT_H) / H) * 100);

  protected fmt = formatPrice;

  constructor() {
    const host = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      this.stage.set(ORDER_STAGES.length);
      return;
    }

    let visible = true;
    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((e) => (visible = e.some((x) => x.isIntersecting)))
        : null;
    io?.observe(host);
    const running = () => visible && !document.hidden;

    const tick = setInterval(() => running() && this.tick(), TICK_MS);
    const stage = setInterval(() => running() && this.advanceStage(), STAGE_MS);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(tick);
      clearInterval(stage);
      io?.disconnect();
    });
  }

  /** A price as a % from the top of the whole plot, kept inside the candle area. */
  protected levelTop(price: number): number {
    const { lo, span } = this.range();
    const y = PAD + (1 - (price - lo) / span) * (PLOT_H - PAD * 2);
    return (Math.max(8, Math.min(PLOT_H - 8, y)) / H) * 100;
  }

  private tick(): void {
    this.ticks++;
    this.candles.update((bars) => {
      const next = bars.slice();
      if (this.ticks % TICKS_PER_BAR === 0) {
        next.push(nextCandle(next[next.length - 1].c, this.rnd, undefined, ANCHOR));
        next.shift();
      } else {
        next[next.length - 1] = tickCandle(next[next.length - 1], this.rnd);
      }
      return next;
    });
    this.book.set(ladder(this.last(), this.rnd));
  }

  private advanceStage(): void {
    const s = nextStage(this.stage());
    if (s === 0) {
      this.cid.set(illustrationCid(this.rnd));
      this.entryPrice.set(null);
    }
    if (s === 3) this.entryPrice.set(this.last());
    this.stage.set(s);
  }
}
