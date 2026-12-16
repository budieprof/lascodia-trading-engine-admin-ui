import { ChangeDetectionStrategy, Component } from '@angular/core';

import { LIFECYCLE } from '../landing.content';
import { sparkline } from '../landing.logic';
import { RevealDirective } from '../reveal.directive';

/**
 * "From idea to account": the strategy lifecycle as six stages on one line, a token running along it and each
 * stage carrying a small picture of the evidence it adds. Below it, the three honesty rules research runs by.
 */
@Component({
  selector: 'lp-lifecycle',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RevealDirective],
  template: `
    <section class="lp-section" id="research" aria-labelledby="lp-lc-title">
      <div class="lp-container">
        <header class="lp-head lp-head--split" lpReveal>
          <div>
            <p class="lp-eyebrow"><b>03</b> Research</p>
            <h2 class="lp-h2" id="lp-lc-title">
              From idea to account, with <span class="lp-grad-text">evidence at every step</span>.
            </h2>
          </div>
          <p class="lp-lede">
            A strategy earns its way onto a live account. Each stage adds evidence your team can
            read — and paper comes before any account sees a signal.
          </p>
        </header>

        <div class="lc" lpReveal="80">
          <span class="lc__rail" aria-hidden="true"><span class="lc__token"></span></span>
          <ol class="lc__list">
            @for (s of stages; track s.title; let i = $index) {
              <li class="lc__stage" [style.--i]="i">
                <span class="lc__node" aria-hidden="true">{{ i + 1 }}</span>
                <span class="lc__tag">{{ s.tag }}</span>
                <h3>{{ s.title }}</h3>
                <p>{{ s.body }}</p>
                <div class="lc__art" aria-hidden="true">
                  @switch (i) {
                    @case (0) {
                      <span class="lc__code">
                        <i style="width: 46%" class="k"></i><i style="width: 70%"></i>
                        <i style="width: 58%; margin-left: 12%" class="f"></i
                        ><i style="width: 38%; margin-left: 12%"></i>
                      </span>
                    }
                    @case (1) {
                      <svg viewBox="0 0 120 40" preserveAspectRatio="none" class="lc__spark">
                        <path [attr.d]="equity.area" class="a" />
                        <path [attr.d]="equity.path" class="l" />
                      </svg>
                      <small>Costs included</small>
                    }
                    @case (2) {
                      <span class="lc__wf">
                        @for (w of windows; track $index) {
                          <span [style.margin-left.%]="w * 14"
                            ><i class="is"></i><i class="oos"></i
                          ></span>
                        }
                      </span>
                      <small><b class="is"></b>Optimise <b class="oos"></b>Test</small>
                    }
                    @case (3) {
                      <span class="lc__fills">
                        <span><em>BUY</em> 0.50 <i>paper</i></span>
                        <span><em class="dn">SELL</em> 0.50 <i>paper</i></span>
                        <span><em>BUY</em> 0.30 <i>paper</i></span>
                      </span>
                    }
                    @case (4) {
                      <span class="lc__checks">
                        <span><i></i>Engine re-checks</span>
                        <span><i></i>Refusals say why</span>
                        <span class="lc__stamp">Approved</span>
                      </span>
                    }
                    @case (5) {
                      <span class="lc__accts">
                        <span class="on">Account 1</span><span class="on">Account 2</span
                        ><span>Account 3</span>
                      </span>
                      <small>Seven gates on every order</small>
                    }
                  }
                </div>
              </li>
            }
          </ol>
        </div>

        <ul class="lc__rules">
          @for (r of rules; track r.title; let i = $index) {
            <li [lpReveal]="i * 80">
              <b>{{ r.title }}</b>
              <span>{{ r.body }}</span>
            </li>
          }
        </ul>
      </div>
    </section>
  `,
  styleUrl: './landing-lifecycle.component.scss',
})
export class LandingLifecycleComponent {
  protected readonly stages = LIFECYCLE;
  protected readonly equity = sparkline(1907, 26, 120, 40);
  protected readonly windows = [0, 1, 2, 3];
  protected readonly rules = [
    {
      title: 'Costs in every backtest',
      body: 'Spread and commission are part of the result, not a footnote.',
    },
    {
      title: '“Repaints” on the chip',
      body: 'A script that changes an already-closed bar is flagged, so its history is not trusted blindly.',
    },
    {
      title: 'Replay never looks ahead',
      body: 'In bar replay, scripts run only to the last closed bar — the future is never drawn or read.',
    },
  ];
}
