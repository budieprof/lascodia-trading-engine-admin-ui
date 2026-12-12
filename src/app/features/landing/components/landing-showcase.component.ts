import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
} from '@angular/core';

import { LENSES } from '../landing.content';
import {
  chartGeometry,
  cvdSeries,
  footprintBars,
  heatColor,
  heatmapGrid,
  imbalance,
  scaleY,
  seedCandles,
  seededRandom,
  volumeProfile,
} from '../landing.logic';
import { RevealDirective } from '../reveal.directive';

const VW = 720;
const VH = 380;
const ROTATE_MS = 6500;

/** Heatmap cells as SVG rects, with a price line and the bigger trades drawn as bubbles on it. */
function heatScene() {
  const cols = 40;
  const rows = 22;
  const cw = VW / cols;
  const ch = VH / rows;
  const cells = heatmapGrid(4041, cols, rows).map((v, i) => ({
    x: (i % cols) * cw,
    y: Math.floor(i / cols) * ch,
    fill: heatColor(v),
  }));
  const rnd = seededRandom(77);
  let r = 11;
  const pts: { x: number; y: number }[] = [];
  for (let c = 0; c < cols; c++) {
    r = Math.max(5, Math.min(16, r + Math.round((rnd() - 0.5) * 2.2)));
    pts.push({ x: c * cw + cw / 2, y: r * ch + ch / 2 });
  }
  const bubbles = [6, 13, 19, 24, 31, 36].map((c, i) => ({
    x: pts[c].x,
    y: pts[c].y,
    r: 5 + rnd() * 9,
    buy: i % 3 !== 1,
  }));
  return {
    cells,
    cw: cw + 0.4,
    ch: ch + 0.4,
    line: `M${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L')}`,
    bubbles,
  };
}

/** Candles with a volume profile beside them, the value area shaded across the chart. */
function profileScene() {
  const candles = seedCandles(42, 1.0842, seededRandom(311));
  const plotW = VW * 0.74;
  const geo = chartGeometry(candles, plotW, VH, 22);
  const rows = 30;
  const vp = volumeProfile(907, rows);
  const bh = (VH - 44) / rows;
  const y = (i: number) => 22 + i * bh;
  return {
    geo,
    plotW,
    bars: vp.bins.map((b, i) => ({ y: y(i), w: b * (VW - plotW - 30), i })),
    bh,
    vp,
    pocY: y(vp.poc) + bh / 2,
    vaTop: y(vp.vaLo),
    vaH: (vp.vaHi - vp.vaLo + 1) * bh,
  };
}

/** Candles over a cumulative-delta pane; the delta is bent down at the end so price and delta disagree. */
function cvdScene() {
  const candles = seedCandles(44, 1.0842, seededRandom(52));
  const priceH = VH * 0.6;
  const geo = chartGeometry(candles, VW, priceH, 18);
  const raw = cvdSeries(candles);
  const span = Math.max(...raw) - Math.min(...raw) || 1;
  const cvd = raw.map((v, i) => v - Math.max(0, i - 30) * (span / 9));
  const paneTop = priceH + 26;
  const paneH = VH - paneTop - 6;
  const ys = scaleY(cvd, paneH, 10).map((v) => v + paneTop);
  const slot = VW / candles.length;
  const xs = cvd.map((_, i) => i * slot + slot / 2);
  const line = `M${xs.map((x, i) => `${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' L')}`;
  const zero = paneTop + paneH;
  // The divergence: the highest close before bar 30 and after it, on price and on delta.
  const argmax = (from: number, to: number) => {
    let best = from;
    for (let i = from; i < to; i++) if (candles[i].h > candles[best].h) best = i;
    return best;
  };
  const a = argmax(12, 30);
  const b = argmax(32, candles.length);
  const hiY = (i: number) => geo.wicks[i].y1;
  return {
    geo,
    paneTop,
    line,
    area: `${line} L${VW},${zero} L0,${zero} Z`,
    price: { x1: xs[a], y1: hiY(a) - 6, x2: xs[b], y2: hiY(b) - 6 },
    delta: { x1: xs[a], y1: ys[a] - 6, x2: xs[b], y2: ys[b] - 6 },
  };
}

/** The ladder rows around the market: asks above, bids below, your order, position and OCO pair on it. */
function ladderRows() {
  const rnd = seededRandom(616);
  const mid = 1.08596;
  const tick = 0.00005;
  return Array.from({ length: 15 }, (_, i) => {
    const off = 7 - i;
    const price = mid + off * tick;
    const ask = off > 0;
    const size = Math.round((4 + rnd() * 36) * 10) / 10;
    return {
      price: price.toFixed(5),
      bid: ask ? null : size,
      ask: ask ? size : null,
      ticks: Math.round(4 + rnd() * 60),
      best: off === 1 || off === 0,
      buy: off === -3 ? '0.50' : null,
      sell: off === 5 ? 'TP 0.50' : off === -6 ? 'SL 0.50' : null,
      pos: off === -1,
    };
  });
}

/**
 * The chart, lens by lens: one tablist down the side (arrow keys, Home / End), the illustration beside it. The
 * tabs advance on their own while the section is on screen, until the visitor picks one. Every drawing is seeded —
 * an illustration, and it says so.
 */
@Component({
  selector: 'lp-showcase',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RevealDirective],
  template: `
    <section class="sc lp-dark" id="chart" aria-labelledby="lp-sc-title">
      <div class="sc__bg" aria-hidden="true"></div>
      <div class="lp-container">
        <header class="lp-head lp-head--split" lpReveal>
          <div>
            <p class="lp-eyebrow"><b>01</b> The chart</p>
            <h2 class="lp-h2" id="lp-sc-title">
              See the orders <span class="lp-grad-text">behind the price</span>.
            </h2>
          </div>
          <p class="lp-lede">
            Live prices from your own broker with the depth behind them — five ways to read the
            book, in the same chart you trade from.
          </p>
        </header>

        <div class="sc__grid" lpReveal="100">
          <div
            class="sc__tabs"
            role="tablist"
            aria-label="Ways to read the order book"
            aria-orientation="vertical"
          >
            @for (l of lenses; track l.id; let i = $index) {
              <button
                type="button"
                role="tab"
                class="sc__tab"
                [id]="'lp-sc-tab-' + l.id"
                [attr.aria-selected]="active() === i"
                [attr.aria-controls]="'lp-sc-panel'"
                [attr.tabindex]="active() === i ? 0 : -1"
                (click)="pick(i)"
                (keydown)="onKey($event)"
              >
                <span class="sc__tabhead">
                  <span class="sc__n">{{ '0' + (i + 1) }}</span>
                  <b>{{ l.label }}</b>
                  <span class="sc__tabtitle">{{ l.title }}</span>
                </span>
                @if (active() === i) {
                  <span class="sc__tabbody">
                    {{ l.body }}
                    <span class="sc__chips">
                      @for (c of l.chips; track c) {
                        <em>{{ c }}</em>
                      }
                    </span>
                  </span>
                  @if (auto()) {
                    <span class="sc__timer" aria-hidden="true"><i></i></span>
                  }
                }
              </button>
            }
          </div>

          <p class="sc__mbody">{{ lens().body }}</p>

          <div
            class="sc__stage"
            id="lp-sc-panel"
            role="tabpanel"
            [attr.aria-labelledby]="'lp-sc-tab-' + lens().id"
          >
            <div class="sc__bar" aria-hidden="true">
              <span class="sc__sym">EURUSD <em>M5</em></span>
              <span class="sc__src"><i></i>Broker book · live</span>
              <span class="sc__lens">Order flow · {{ lens().label }}</span>
            </div>
            <div class="sc__art" role="img" [attr.aria-label]="lens().label + ' illustration'">
              @switch (lens().id) {
                @case ('heatmap') {
                  <svg [attr.viewBox]="'0 0 ' + vw + ' ' + vh" preserveAspectRatio="none">
                    @for (c of heat.cells; track $index) {
                      <rect
                        [attr.x]="c.x"
                        [attr.y]="c.y"
                        [attr.width]="heat.cw"
                        [attr.height]="heat.ch"
                        [attr.fill]="c.fill"
                      />
                    }
                    <path [attr.d]="heat.line" class="sc__hline" />
                    @for (b of heat.bubbles; track $index) {
                      <circle
                        [attr.cx]="b.x"
                        [attr.cy]="b.y"
                        [attr.r]="b.r"
                        [class]="b.buy ? 'sc__bub buy' : 'sc__bub sell'"
                      />
                    }
                  </svg>
                  <span class="sc__callout" style="left: 64%; top: 31%"
                    >Wall pulled — size left the book</span
                  >
                  <span class="sc__callout sc__callout--b" style="left: 8%; top: 76%"
                    >Bids resting for 40 minutes</span
                  >
                }
                @case ('footprint') {
                  <div class="sc__fp">
                    @for (bar of fp; track $index) {
                      <div class="sc__fpbar" [class.up]="bar.up">
                        @for (l of bar.levels; track $index; let li = $index) {
                          <span
                            class="sc__fpcell"
                            [class.poc]="li === bar.poc"
                            [class.buy]="imb(l) === 'buy'"
                            [class.sell]="imb(l) === 'sell'"
                            >{{ l.bid }}<i>×</i>{{ l.ask }}</span
                          >
                        }
                        <span class="sc__fpdelta" [class.neg]="delta(bar) < 0"
                          >Δ {{ delta(bar) > 0 ? '+' : '' }}{{ delta(bar) }}</span
                        >
                      </div>
                    }
                  </div>
                }
                @case ('profile') {
                  <svg [attr.viewBox]="'0 0 ' + vw + ' ' + vh" preserveAspectRatio="none">
                    <rect
                      x="0"
                      [attr.y]="prof.vaTop"
                      [attr.width]="vw"
                      [attr.height]="prof.vaH"
                      class="sc__va"
                    />
                    @for (k of prof.geo.wicks; track $index) {
                      <line
                        [attr.x1]="k.x"
                        [attr.x2]="k.x"
                        [attr.y1]="k.y1"
                        [attr.y2]="k.y2"
                        [class]="k.up ? 'sc__w up' : 'sc__w dn'"
                      />
                    }
                    @for (b of prof.geo.bodies; track $index) {
                      <rect
                        [attr.x]="b.x"
                        [attr.y]="b.y"
                        [attr.width]="b.w"
                        [attr.height]="b.h"
                        [class]="b.up ? 'sc__b up' : 'sc__b dn'"
                      />
                    }
                    @for (b of prof.bars; track b.i) {
                      <rect
                        [attr.x]="vw - b.w - 8"
                        [attr.y]="b.y"
                        [attr.width]="b.w"
                        [attr.height]="prof.bh - 2"
                        [class]="
                          b.i === prof.vp.poc
                            ? 'sc__pb poc'
                            : b.i >= prof.vp.vaLo && b.i <= prof.vp.vaHi
                              ? 'sc__pb va'
                              : 'sc__pb'
                        "
                      />
                    }
                    <line
                      x1="0"
                      [attr.x2]="vw"
                      [attr.y1]="prof.pocY"
                      [attr.y2]="prof.pocY"
                      class="sc__poc"
                    />
                  </svg>
                  <span class="sc__tagr sc__tagr--poc" [style.top.%]="(prof.pocY / vh) * 100"
                    >POC</span
                  >
                  <span class="sc__tagr" [style.top.%]="(prof.vaTop / vh) * 100">VAH</span>
                  <span class="sc__tagr" [style.top.%]="((prof.vaTop + prof.vaH) / vh) * 100"
                    >VAL</span
                  >
                }
                @case ('cvd') {
                  <svg [attr.viewBox]="'0 0 ' + vw + ' ' + vh" preserveAspectRatio="none">
                    <defs>
                      <linearGradient id="lp-sc-cvd" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stop-color="#13c2e8" stop-opacity=".35" />
                        <stop offset="1" stop-color="#13c2e8" stop-opacity="0" />
                      </linearGradient>
                    </defs>
                    @for (k of cvd.geo.wicks; track $index) {
                      <line
                        [attr.x1]="k.x"
                        [attr.x2]="k.x"
                        [attr.y1]="k.y1"
                        [attr.y2]="k.y2"
                        [class]="k.up ? 'sc__w up' : 'sc__w dn'"
                      />
                    }
                    @for (b of cvd.geo.bodies; track $index) {
                      <rect
                        [attr.x]="b.x"
                        [attr.y]="b.y"
                        [attr.width]="b.w"
                        [attr.height]="b.h"
                        [class]="b.up ? 'sc__b up' : 'sc__b dn'"
                      />
                    }
                    <line
                      x1="0"
                      [attr.x2]="vw"
                      [attr.y1]="cvd.paneTop - 12"
                      [attr.y2]="cvd.paneTop - 12"
                      class="sc__sep"
                    />
                    <path [attr.d]="cvd.area" fill="url(#lp-sc-cvd)" />
                    <path [attr.d]="cvd.line" class="sc__cvd" />
                    <line
                      [attr.x1]="cvd.price.x1"
                      [attr.y1]="cvd.price.y1"
                      [attr.x2]="cvd.price.x2"
                      [attr.y2]="cvd.price.y2"
                      class="sc__div"
                    />
                    <line
                      [attr.x1]="cvd.delta.x1"
                      [attr.y1]="cvd.delta.y1"
                      [attr.x2]="cvd.delta.x2"
                      [attr.y2]="cvd.delta.y2"
                      class="sc__div"
                    />
                  </svg>
                  <span class="sc__pane">CVD</span>
                  <span class="sc__callout" style="left: 52%; top: 6%"
                    >Price makes a higher high…</span
                  >
                  <span class="sc__callout sc__callout--b" style="left: 52%; top: 70%"
                    >…on weaker buying</span
                  >
                }
                @case ('ladder') {
                  <div class="sc__ladder">
                    <div class="sc__lhead">
                      <span>Buy</span><span>Bid</span><span>Price</span><span>Ask</span
                      ><span>Sell</span><span>Ticks</span>
                    </div>
                    @for (r of ladder; track r.price) {
                      <div class="sc__lrow" [class.best]="r.best" [class.pos]="r.pos">
                        <span class="sc__lbuy">
                          @if (r.buy) {
                            <em class="sc__ord">{{ r.buy }}</em>
                          }
                        </span>
                        <span class="sc__lbid">
                          @if (r.bid !== null) {
                            <i [style.width.%]="r.bid * 2.4"></i>{{ r.bid }}
                          }
                        </span>
                        <span class="sc__lpx">
                          {{ r.price }}
                          @if (r.pos) {
                            <em class="sc__postag">L 0.50</em>
                          }
                        </span>
                        <span class="sc__lask">
                          @if (r.ask !== null) {
                            <i [style.width.%]="r.ask * 2.4"></i>{{ r.ask }}
                          }
                        </span>
                        <span class="sc__lsell">
                          @if (r.sell) {
                            <em class="sc__ord sc__ord--oco">{{ r.sell }}</em>
                          }
                        </span>
                        <span class="sc__lticks">{{ r.ticks }}</span>
                      </div>
                    }
                    <div class="sc__lfoot">
                      <span><i class="oco"></i>OCO pair: the first to fill cancels the other</span>
                      <span><i class="pos"></i>Your position’s average price</span>
                    </div>
                  </div>
                }
              }
            </div>
          </div>
        </div>
        <p class="lp-note sc__note">
          On MetaTrader 5 forex feeds there is no traded volume: the chart counts ticks and says so.
          Illustration — not live market data.
        </p>
      </div>
    </section>
  `,
  styleUrl: './landing-showcase.component.scss',
})
export class LandingShowcaseComponent {
  protected readonly lenses = LENSES;
  protected readonly vw = VW;
  protected readonly vh = VH;
  protected readonly active = signal(0);
  /** True until the visitor picks a tab themselves. */
  protected readonly auto = signal(true);
  protected readonly lens = computed(() => this.lenses[this.active()]);

  protected readonly heat = heatScene();
  protected readonly fp = footprintBars(2207, 8, 13);
  protected readonly prof = profileScene();
  protected readonly cvd = cvdScene();
  protected readonly ladder = ladderRows();
  protected readonly imb = imbalance;

  constructor() {
    const host = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      this.auto.set(false);
      return;
    }
    let visible = false;
    let hovered = false;
    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((e) => (visible = e.some((x) => x.isIntersecting)), {
            threshold: 0.35,
          })
        : null;
    io?.observe(host);
    const enter = () => (hovered = true);
    const leave = () => (hovered = false);
    host.addEventListener('pointerenter', enter);
    host.addEventListener('pointerleave', leave);
    const timer = setInterval(() => {
      if (this.auto() && visible && !hovered && !document.hidden)
        this.active.set((this.active() + 1) % this.lenses.length);
    }, ROTATE_MS);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      io?.disconnect();
      host.removeEventListener('pointerenter', enter);
      host.removeEventListener('pointerleave', leave);
    });
  }

  protected delta(bar: { levels: { bid: number; ask: number }[] }): number {
    return bar.levels.reduce((s, l) => s + l.ask - l.bid, 0);
  }

  protected pick(i: number): void {
    this.auto.set(false);
    this.active.set(i);
  }

  protected onKey(e: KeyboardEvent): void {
    const n = this.lenses.length;
    const moves: Record<string, number> = {
      ArrowDown: (this.active() + 1) % n,
      ArrowUp: (this.active() - 1 + n) % n,
      ArrowRight: (this.active() + 1) % n,
      ArrowLeft: (this.active() - 1 + n) % n,
      Home: 0,
      End: n - 1,
    };
    const next = moves[e.key];
    if (next === undefined) return;
    e.preventDefault();
    this.pick(next);
    const id = `lp-sc-tab-${this.lenses[next].id}`;
    (e.currentTarget as HTMLElement).parentElement?.querySelector<HTMLElement>(`#${id}`)?.focus();
  }
}
