import { ChangeDetectionStrategy, Component } from '@angular/core';

import { CountUpDirective } from '../count-up.directive';
import { STATS, TICKER } from '../landing.content';
import { RevealDirective } from '../reveal.directive';
import { SpotlightDirective } from '../spotlight.directive';

/**
 * Under the hero: the capability ticker (two rows scrolling opposite ways) and the proof strip — four numbers, each
 * with a small drawing of what it measures (the gates lighting in turn, the heartbeat, the latency budget, the
 * model-checked protocols as a ring).
 */
@Component({
  selector: 'lp-proof',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CountUpDirective, RevealDirective, SpotlightDirective],
  template: `
    <!-- ── Capability ticker ── -->
    <section class="tick" aria-label="What is in the box">
      @for (row of tickerRows; track $index; let odd = $odd) {
        <div class="tick__row" [class.tick__row--rev]="odd">
          <!-- Two copies so the loop is seamless; the second is hidden from screen readers. -->
          @for (copy of [0, 1]; track copy) {
            <ul class="tick__track" [attr.aria-hidden]="copy === 1 ? 'true' : null">
              @for (t of row; track t) {
                <li>{{ t }}</li>
              }
            </ul>
          }
        </div>
      }
    </section>

    <!-- ── Proof strip ── -->
    <section class="stats" aria-label="Lascodia in numbers">
      <div class="lp-container">
        <ul class="stats__list">
          @for (s of stats; track s.label; let i = $index) {
            <li class="lp-card stats__card" lpSpot [lpReveal]="i * 80">
              <div class="stats__top">
                <b class="lp-grad-text" [lpCountUp]="s.value"></b>
                @switch (s.viz) {
                  @case ('gates') {
                    <span class="sv sv--gates" aria-hidden="true">
                      @for (g of gateDots; track g) {
                        <i [style.--i]="g"></i>
                      }
                    </span>
                  }
                  @case ('beat') {
                    <svg class="sv sv--beat" viewBox="0 0 120 36" aria-hidden="true">
                      <path
                        class="sv__base"
                        d="M0 18 H30 L35 18 L40 6 L46 30 L51 18 H70 L75 18 L80 6 L86 30 L91 18 H120"
                      />
                      <path
                        class="sv__pulse"
                        d="M0 18 H30 L35 18 L40 6 L46 30 L51 18 H70 L75 18 L80 6 L86 30 L91 18 H120"
                        pathLength="1"
                      />
                    </svg>
                  }
                  @case ('latency') {
                    <span class="sv sv--lat" aria-hidden="true">
                      <span class="sv__track"><i></i></span>
                      <span class="sv__ticks"
                        ><small>0</small><small>1</small><small>2</small><small>3 s</small></span
                      >
                    </span>
                  }
                  @case ('model') {
                    <svg class="sv sv--model" viewBox="0 0 80 64" aria-hidden="true">
                      @for (n of modelNodes; track n.i) {
                        <line
                          [attr.x1]="n.x"
                          [attr.y1]="n.y"
                          [attr.x2]="modelNodes[(n.i + 1) % 5].x"
                          [attr.y2]="modelNodes[(n.i + 1) % 5].y"
                        />
                        <line [attr.x1]="n.x" [attr.y1]="n.y" x2="40" y2="32" class="sv__spoke" />
                      }
                      <circle cx="40" cy="32" r="4" class="sv__hub" />
                      @for (n of modelNodes; track n.i) {
                        <circle [attr.cx]="n.x" [attr.cy]="n.y" r="5" [style.--i]="n.i" />
                      }
                    </svg>
                  }
                }
              </div>
              <span>{{ s.label }}</span>
            </li>
          }
        </ul>
      </div>
    </section>
  `,
  styleUrl: './landing-proof.component.scss',
})
export class LandingProofComponent {
  protected readonly stats = STATS;
  protected readonly tickerRows = TICKER;
  protected readonly gateDots = [0, 1, 2, 3, 4, 5, 6];
  /** The five model-checked protocols, as nodes on a ring. */
  protected readonly modelNodes = [0, 1, 2, 3, 4].map((i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    return { x: 40 + Math.cos(a) * 26, y: 32 + Math.sin(a) * 26, i };
  });
}
