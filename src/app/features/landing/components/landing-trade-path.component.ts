import { ChangeDetectionStrategy, Component } from '@angular/core';

import { TRACE } from '../landing.content';
import { RevealDirective } from '../reveal.directive';

/** The trace's time axis: 0 to the 3 s target. */
const AXIS_MS = 3000;

/**
 * "How a trade travels", drawn the way the engine can show it: one correlation id, its spans on a time axis from
 * signal to reconciled fill, coloured by where each runs. The bars grow in order when the trace scrolls into view.
 * Timings are illustrative; the 3 s line is the stated target, not a measurement.
 */
@Component({
  selector: 'lp-trade-path',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RevealDirective],
  template: `
    <section class="lp-section lp-section--alt" id="how-it-works" aria-labelledby="lp-path-title">
      <div class="lp-container">
        <header class="lp-head lp-head--split" lpReveal>
          <div>
            <p class="lp-eyebrow"><b>04</b> How it works</p>
            <h2 class="lp-h2" id="lp-path-title">
              Every trade travels the same <span class="lp-grad-text">careful path</span>.
            </h2>
          </div>
          <p class="lp-lede">
            The engine decides; your own terminal executes. Risk is checked twice — once centrally
            and once at the terminal — so no single failure can push an order through.
          </p>
        </header>

        <figure class="tr" lpReveal="100">
          <div class="tr__head">
            <span class="tr__title">Trace</span>
            <code>cid 7829a1</code>
            <span class="tr__meta">EURUSD · BUY 0.50 · live order</span>
            <span class="tr__legend">
              <span><i class="e"></i>Engine</span>
              <span><i class="m"></i>Your MT5</span>
              <span><i class="b"></i>Your broker</span>
            </span>
          </div>

          <div class="tr__axis" aria-hidden="true">
            <span class="tr__axislabel"></span>
            <span class="tr__ticks">
              @for (t of ticks; track t) {
                <i [style.left.%]="(t / axis) * 100">{{ t / 1000 }} s</i>
              }
            </span>
          </div>

          <ol class="tr__rows">
            @for (s of spans; track s.name; let i = $index) {
              <li class="tr__row" [class.tr__row--child]="s.child">
                <span class="tr__label">
                  <b>{{ s.name }}</b>
                  <small>{{ s.detail }}</small>
                </span>
                <span class="tr__lane" aria-hidden="true">
                  <span
                    class="tr__bar"
                    [class]="'tr__bar tr__bar--' + whereKey(s.where)"
                    [style.left.%]="(s.start / axis) * 100"
                    [style.width.%]="(s.dur / axis) * 100"
                    [style.--d]="i * 140 + 'ms'"
                  >
                    <em>{{ s.dur }} ms</em>
                  </span>
                </span>
              </li>
            }
          </ol>

          <div class="tr__target" aria-hidden="true">
            <span class="tr__axislabel"></span>
            <span class="tr__targetlane">
              <i class="tr__mark" [style.left.%]="(orderAt / axis) * 100"
                ><b>Order at broker · {{ orderAt / 1000 }} s</b></i
              >
              <i class="tr__mark tr__mark--goal" style="left: 100%"><b>Target 3 s</b></i>
            </span>
          </div>
          <figcaption class="lp-note">
            Illustrative timings for one order. The target is under 3 s from signal to order at the
            broker.
          </figcaption>
        </figure>

        <ul class="tr__facts">
          @for (f of facts; track f.title; let i = $index) {
            <li [lpReveal]="i * 80">
              <span class="tr__factn">{{ f.n }}</span>
              <span
                ><b>{{ f.title }}</b
                >{{ f.body }}</span
              >
            </li>
          }
        </ul>
      </div>
    </section>
  `,
  styleUrl: './landing-trade-path.component.scss',
})
export class LandingTradePathComponent {
  protected readonly spans = TRACE;
  protected readonly axis = AXIS_MS;
  protected readonly ticks = [0, 500, 1000, 1500, 2000, 2500, 3000];
  /** When the order reaches the broker: the end of the broker span. */
  protected readonly orderAt = (() => {
    const s = TRACE.find((x) => x.where === 'Your broker');
    return s ? s.start + s.dur : 0;
  })();
  protected readonly facts = [
    {
      n: '2×',
      title: 'Checked twice. ',
      body: 'Centrally by the engine, then again by your terminal before it acts.',
    },
    {
      n: '1×',
      title: 'Exactly once. ',
      body: 'Every signal is de-duplicated so that a retry never doubles a position.',
    },
    {
      n: 'id',
      title: 'Traced end to end. ',
      body: 'One correlation id from signal to broker deal to report.',
    },
  ];

  protected whereKey(w: string): string {
    return w === 'Engine' ? 'e' : w === 'Your MT5' ? 'm' : 'b';
  }
}
