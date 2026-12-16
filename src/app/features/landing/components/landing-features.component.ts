import { ChangeDetectionStrategy, Component } from '@angular/core';

import { FEATURES } from '../landing.content';
import { chartGeometry, seedCandles, seededRandom, sparkline } from '../landing.logic';
import { RevealDirective } from '../reveal.directive';
import { SpotlightDirective } from '../spotlight.directive';
import { LandingIconComponent } from './landing-icon.component';

/** Two seeded equity curves in a 240 × 70 box: before costs, and the same trades after spread and commission. */
function equityPaths(): { gross: string; net: string; area: string } {
  const rnd = seededRandom(1065);
  const gross: number[] = [];
  const net: number[] = [];
  let g = 58;
  let n = 58;
  for (let i = 0; i <= 40; i++) {
    const step = (rnd() - 0.4) * 5;
    g = Math.max(6, Math.min(64, g - step));
    n = Math.max(8, Math.min(66, n - step + 0.32));
    gross.push(g);
    net.push(n);
  }
  const path = (vals: number[]) => `M${vals.map((v, i) => `${i * 6},${v.toFixed(1)}`).join(' L')}`;
  const netPath = path(net);
  return { gross: path(gross), net: netPath, area: `${netPath} L240,70 L0,70 Z` };
}

/**
 * The platform bento: ten capability tiles on a four-column grid, each with a small illustration of the console
 * screen it describes. Sample values only — no market data, no customer data.
 */
@Component({
  selector: 'lp-features',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RevealDirective, SpotlightDirective, LandingIconComponent],
  template: `
    <section class="lp-section lp-section--alt" id="product" aria-labelledby="lp-features-title">
      <div class="lp-container">
        <header class="lp-head lp-head--split" lpReveal>
          <div>
            <p class="lp-eyebrow"><b>02</b> The platform</p>
            <h2 class="lp-h2" id="lp-features-title">
              Research, analysis and execution. <span class="lp-grad-text">One console.</span>
            </h2>
          </div>
          <p class="lp-lede">
            Everything between an idea and a reconciled fill lives in one place — so your team works
            from the same numbers, the same risk limits and the same history.
          </p>
        </header>

        <div class="fx">
          @for (f of features; track f.title; let i = $index) {
            <article
              class="lp-card fx__tile"
              [class.fx__tile--wide]="f.span === 2 && !f.stack"
              [class.fx__tile--span]="f.span === 2"
              [lpReveal]="(i % 4) * 70"
              lpSpot
            >
              <div class="fx__text">
                <span class="fx__ic"><lp-icon [name]="f.icon" [size]="18" /></span>
                <h3>{{ f.title }}</h3>
                <p>{{ f.body }}</p>
              </div>

              <div class="fx__art" aria-hidden="true">
                @switch (f.art) {
                  @case ('pine') {
                    <div class="fx__pine">
                      <pre><code><i class="c">//&#64;version=6</i>
<i class="k">strategy</i>(<i class="s">"RSI(2) reversion"</i>)
r = ta.<i class="f">rsi</i>(close, <i class="n">2</i>)
<i class="k">if</i> r &lt; <i class="n">10</i> <i class="k">and</i> close &gt; ta.<i class="f">sma</i>(close, <i class="n">200</i>)
    strategy.<i class="f">entry</i>(<i class="s">"L"</i>, strategy.long)</code></pre>
                      <div class="fx__eq">
                        <svg viewBox="0 0 240 70" preserveAspectRatio="none">
                          <defs>
                            <linearGradient id="lp-fx-eq" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0" stop-color="#22c983" stop-opacity=".3" />
                              <stop offset="1" stop-color="#22c983" stop-opacity="0" />
                            </linearGradient>
                          </defs>
                          <path class="fx__eqarea" [attr.d]="equity.area" />
                          <path class="fx__eqgross" [attr.d]="equity.gross" />
                          <path class="fx__eqline" [attr.d]="equity.net" pathLength="1" />
                        </svg>
                        <span class="fx__legend"
                          ><i class="g"></i>Before costs <i class="n"></i>After spread &amp;
                          commission</span
                        >
                      </div>
                      <div class="fx__chips">
                        <em class="ok">✓ Compiled</em><em>12 versions</em
                        ><em class="warn">⚠ Repaints flagged</em>
                      </div>
                    </div>
                  }
                  @case ('ai') {
                    <div class="fx__ai">
                      <div class="fx__verdicts">
                        <span>Trade now</span><span class="is-on">Watch</span
                        ><span>Stand aside</span>
                      </div>
                      <p>
                        Trend is up on H1 and H4, but a high-impact release is due within the hour.
                        I would wait for it and re-check support before buying.
                      </p>
                      <div class="fx__airow">
                        <i class="dot"></i>Watch armed: H1 close above resistance
                      </div>
                      <div class="fx__airow fx__airow--muted">
                        <i class="x"></i>2 ideas rejected today — reasons kept
                      </div>
                    </div>
                  }
                  @case ('dryrun') {
                    <div class="fx__dry">
                      <div class="fx__kv"><span>Size</span><b>0.50 lots</b></div>
                      <div class="fx__kv"><span>Risk</span><b class="dn">0.5% of account</b></div>
                      <div class="fx__kv"><span>Reward</span><b class="up">2.0 R</b></div>
                      <ul>
                        @for (c of checks; track c) {
                          <li>{{ c }}</li>
                        }
                      </ul>
                      <span class="fx__send">Paper Buy 0.50</span>
                    </div>
                  }
                  @case ('multibook') {
                    <div class="fx__mb">
                      <div class="fx__mbbook">
                        @for (l of book; track l.px) {
                          <div class="fx__mbrow" [class.bid]="l.bid">
                            <span>{{ l.px }}</span>
                            <span class="fx__stack">
                              @for (s of l.parts; track $index) {
                                <i [style.flex-grow]="s" [class]="'s' + $index"></i>
                              }
                            </span>
                          </div>
                        }
                      </div>
                      <div class="fx__mbhealth">
                        <div class="fx__mbh fx__mbh--head">
                          <span>Source</span><span>Age</span><span>Spread</span>
                        </div>
                        @for (s of sources; track s.name; let si = $index) {
                          <div class="fx__mbh" [class.is-out]="s.out">
                            <span><i [class]="'s' + si"></i>{{ s.name }}</span
                            ><span>{{ s.age }}</span
                            ><span>{{ s.spread }}</span>
                          </div>
                        }
                      </div>
                    </div>
                  }
                  @case ('fleet') {
                    <div class="fx__list">
                      @for (t of terminals; track t.name) {
                        <div class="fx__term">
                          <span class="fx__beat" [style.animation-delay.ms]="t.delay"></span>
                          <span
                            ><b>{{ t.name }}</b
                            ><small>{{ t.broker }}</small></span
                          >
                          <em>{{ t.state }}</em>
                        </div>
                      }
                    </div>
                  }
                  @case ('replay') {
                    <div class="fx__replay">
                      <svg viewBox="0 0 220 90" preserveAspectRatio="none">
                        @for (b of replay.bodies; track $index) {
                          <rect
                            [attr.x]="b.x"
                            [attr.y]="b.y"
                            [attr.width]="b.w"
                            [attr.height]="b.h"
                            [class]="b.up ? 'up' : 'dn'"
                          />
                        }
                      </svg>
                      <span class="fx__future"><small>Future hidden</small></span>
                      <div class="fx__controls">
                        <span>⏮</span><span class="play">▶</span><span>⏭</span
                        ><em>1m steps · 4×</em>
                      </div>
                    </div>
                  }
                  @case ('alerts') {
                    <div class="fx__list">
                      @for (a of alerts; track a.via) {
                        <div class="fx__alert">
                          <span class="fx__via" [class]="'fx__via fx__via--' + a.tone">{{
                            a.via
                          }}</span>
                          <span
                            ><b>{{ a.title }}</b
                            ><small>{{ a.note }}</small></span
                          >
                        </div>
                      }
                    </div>
                  }
                  @case ('risk') {
                    <div class="fx__risk">
                      <div class="fx__switch">
                        <span><b>Kill switch</b><small>Organisation · one press</small></span>
                        <span class="fx__toggle"><i></i></span>
                      </div>
                      @for (m of meters; track m.label) {
                        <div class="fx__meter">
                          <span
                            ><b>{{ m.label }}</b
                            ><small>{{ m.value }}</small></span
                          >
                          <span class="fx__bar"
                            ><i [style.width.%]="m.pct" [class.is-warn]="m.pct > 70"></i
                          ></span>
                        </div>
                      }
                    </div>
                  }
                  @case ('team') {
                    <div class="fx__team">
                      @for (m of members; track m.initials) {
                        <div class="fx__member">
                          <span class="fx__avatar" [style.background]="m.color">{{
                            m.initials
                          }}</span>
                          <span
                            ><b>{{ m.role }}</b
                            ><small>{{ m.can }}</small></span
                          >
                        </div>
                      }
                    </div>
                  }
                  @case ('layout') {
                    <div class="fx__layout">
                      @for (p of panes; track p.sym) {
                        <div class="fx__pane">
                          <small>{{ p.sym }}</small>
                          <svg viewBox="0 0 120 34" preserveAspectRatio="none">
                            <path [attr.d]="p.spark.area" class="fx__parea" />
                            <path [attr.d]="p.spark.path" class="fx__pline" />
                          </svg>
                        </div>
                      }
                      <span class="fx__sync"><i></i>Saved to your account · any computer</span>
                    </div>
                  }
                }
              </div>
            </article>
          }
        </div>
      </div>
    </section>
  `,
  styleUrl: './landing-features.component.scss',
})
export class LandingFeaturesComponent {
  protected readonly features = FEATURES;
  /** Decoration, like every number on this page. */
  protected readonly equity = equityPaths();
  protected readonly replay = chartGeometry(seedCandles(26, 1.0842, seededRandom(808)), 220, 90, 8);
  protected readonly checks = ['Live quote', 'Stop distance', 'News blackout', 'Account risk'];
  protected readonly terminals = [
    { name: 'Desk A · EURUSD', broker: 'MT5 · broker one', state: 'Running', delay: 0 },
    { name: 'Desk A · XAUUSD', broker: 'MT5 · broker one', state: 'Running', delay: 330 },
    { name: 'Prop #14 · GBPUSD', broker: 'MT5 · broker two', state: 'Running', delay: 660 },
  ];
  protected readonly book = [
    { px: '1.08611', parts: [3, 5, 2], bid: false },
    { px: '1.08606', parts: [6, 2, 4], bid: false },
    { px: '1.08601', parts: [4, 4, 1], bid: false },
    { px: '1.08596', parts: [5, 3, 3], bid: true },
    { px: '1.08591', parts: [2, 6, 4], bid: true },
    { px: '1.08586', parts: [7, 3, 2], bid: true },
  ];
  protected readonly sources = [
    { name: 'Broker 1', age: '0.2 s', spread: '0.5', out: false },
    { name: 'Broker 2', age: '0.3 s', spread: '0.6', out: false },
    { name: 'Broker 3', age: '4.8 s', spread: '1.9', out: true },
  ];
  protected readonly alerts = [
    {
      via: 'Telegram',
      tone: 'tg',
      title: 'EURUSD crossed above 1.0860',
      note: 'Price alert · once per bar',
    },
    { via: 'E-mail', tone: 'mail', title: 'RSI(2) reversion: entry', note: 'Script alert' },
    { via: 'Webhook', tone: 'hook', title: 'Delivered · 200', note: 'Signed · v1=9f3a…c21e' },
  ];
  protected readonly meters = [
    { label: 'Daily loss', value: '38% of limit', pct: 38 },
    { label: 'Open exposure', value: '74% of limit', pct: 74 },
    { label: 'Orders this minute', value: '3 of 12', pct: 25 },
  ];
  protected readonly members = [
    {
      initials: 'OW',
      role: 'Owner',
      can: 'Everything',
      color: 'linear-gradient(135deg,#3d8bff,#7b5cff)',
    },
    {
      initials: 'TR',
      role: 'Trader',
      can: 'Trade & watch',
      color: 'linear-gradient(135deg,#13c2e8,#3d8bff)',
    },
    {
      initials: 'AN',
      role: 'Analyst',
      can: 'Research & read',
      color: 'linear-gradient(135deg,#22c983,#13c2e8)',
    },
    {
      initials: 'RM',
      role: 'RiskManager',
      can: 'Limits & kill switch',
      color: 'linear-gradient(135deg,#ff8a4d,#ff4d5e)',
    },
  ];
  protected readonly panes = [
    { sym: 'EURUSD · H1', spark: sparkline(3, 24, 120, 34) },
    { sym: 'XAUUSD · M15', spark: sparkline(21, 24, 120, 34) },
    { sym: 'GBPUSD · H4', spark: sparkline(40, 24, 120, 34) },
    { sym: 'USDJPY · D1', spark: sparkline(9, 24, 120, 34) },
  ];
}
