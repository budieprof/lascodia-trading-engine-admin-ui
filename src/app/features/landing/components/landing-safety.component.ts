import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';

import { FAULTS, GATES, SAFEGUARDS, type Fault } from '../landing.content';
import { evaluateGates } from '../landing.logic';
import { RevealDirective } from '../reveal.directive';

/**
 * The safety story, on a dark band in both themes: the seven gates the terminal checks (they tick in order when
 * the panel scrolls into view) beside the safeguards that work when something goes wrong. The visitor can switch
 * faults on — the engine going quiet, a kill switch, a spread spike, a news release — and see which gate refuses
 * the order and what it says. A simulation in the browser: nothing is sent anywhere.
 */
@Component({
  selector: 'lp-safety',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RevealDirective],
  template: `
    <section class="sf" id="safety" aria-labelledby="lp-safety-title">
      <div class="sf__glow" aria-hidden="true"></div>
      <div class="lp-container sf__grid">
        <div class="sf__copy" lpReveal>
          <p class="lp-eyebrow"><b>05</b> Safety first</p>
          <h2 class="lp-h2" id="lp-safety-title">
            Built to say <span class="sf__no">no</span> before it says yes.
          </h2>
          <p class="sf__lede">
            Before any order leaves your terminal it passes seven independent checks, in a fixed
            order. A refusal is never silent: it names the gate that stopped it, so you know whether
            to wait or to act.
          </p>

          <div class="sf__try">
            <p id="lp-sf-try"><b>Try it.</b> Break something and watch the order check:</p>
            <div class="sf__faults" role="group" aria-labelledby="lp-sf-try">
              @for (f of faults; track f.id) {
                <button
                  type="button"
                  class="sf__fault"
                  [attr.aria-pressed]="isOn(f)"
                  (click)="toggle(f)"
                >
                  <span class="sf__sw" aria-hidden="true"><i></i></span>
                  {{ f.label }}
                </button>
              }
            </div>
          </div>

          <div class="sf__guards">
            @for (g of safeguards; track g.title; let i = $index) {
              <div class="sf__guard" [lpReveal]="120 + i * 80">
                <h3>{{ g.title }}</h3>
                <p>{{ g.body }}</p>
              </div>
            }
          </div>
        </div>

        <div
          class="sf__panel"
          [class.is-live]="touched()"
          [class.is-refused]="refused() !== null"
          lpReveal="150"
        >
          <div class="sf__panelhead">
            <span>Order check <em>EURUSD · BUY 0.50</em></span>
            @if (refused() === null) {
              <span class="sf__ok">Passed · 7 of 7</span>
            } @else {
              <span class="sf__bad">Refused at gate {{ refused()! + 1 }}</span>
            }
          </div>
          <ol class="sf__gates">
            @for (g of gates; track g.name; let i = $index) {
              <li [style.--i]="i" [class]="'is-' + states()[i]">
                <span class="sf__num">{{ i + 1 }}</span>
                <span class="sf__gate">
                  <b>{{ g.name }}</b>
                  <small>{{ states()[i] === 'skip' ? 'Not reached' : g.detail }}</small>
                </span>
                <span class="sf__tick" aria-hidden="true">
                  @if (states()[i] === 'fail') {
                    <svg
                      viewBox="0 0 24 24"
                      width="13"
                      height="13"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="3.2"
                      stroke-linecap="round"
                    >
                      <path d="M7 7l10 10M17 7 7 17" />
                    </svg>
                  } @else if (states()[i] === 'pass') {
                    <svg
                      viewBox="0 0 24 24"
                      width="14"
                      height="14"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="3"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <path d="m6 12.5 4 4 8-9" />
                    </svg>
                  } @else {
                    <svg
                      viewBox="0 0 24 24"
                      width="14"
                      height="14"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="3"
                      stroke-linecap="round"
                    >
                      <path d="M7 12h10" />
                    </svg>
                  }
                </span>
                <span class="sf__sr">{{ stateWord(states()[i]) }}</span>
              </li>
            }
          </ol>
          <p class="sf__verdict" aria-live="polite">
            @if (refusal(); as r) {
              <span class="sf__vic sf__vic--bad" aria-hidden="true">!</span>
              <span><b>The terminal says:</b> {{ r }}</span>
            } @else {
              <span class="sf__vic" aria-hidden="true">✓</span>
              <span
                ><b>Sent to your broker.</b> Limits are enforced by the terminal itself — not only
                by the server that sent the signal.</span
              >
            }
          </p>
        </div>
      </div>
    </section>
  `,
  styleUrl: './landing-safety.component.scss',
})
export class LandingSafetyComponent {
  protected readonly gates = GATES;
  protected readonly faults = FAULTS;
  protected readonly safeguards = SAFEGUARDS;

  private readonly on = signal<ReadonlySet<Fault['id']>>(new Set());
  /** After the first toggle the gates re-check quickly instead of in the slow entrance sequence. */
  protected readonly touched = signal(false);
  private readonly result = computed(() =>
    evaluateGates(
      GATES.length,
      FAULTS.filter((f) => this.on().has(f.id)).map((f) => f.gate),
    ),
  );
  protected readonly states = computed(() => this.result().states);
  protected readonly refused = computed(() => this.result().refusedAt);
  /** The refusal of the first gate that stops the order. */
  protected readonly refusal = computed(() => {
    const at = this.refused();
    return at === null
      ? null
      : (FAULTS.find((f) => f.gate === at && this.on().has(f.id))?.refusal ?? null);
  });

  protected isOn(f: Fault): boolean {
    return this.on().has(f.id);
  }

  protected toggle(f: Fault): void {
    this.touched.set(true);
    const next = new Set(this.on());
    if (next.has(f.id)) next.delete(f.id);
    else next.add(f.id);
    this.on.set(next);
  }

  protected stateWord(s: string): string {
    return s === 'pass' ? 'passed' : s === 'fail' ? 'refused' : 'not reached';
  }
}
