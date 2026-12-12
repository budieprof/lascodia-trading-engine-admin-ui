import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';

import { DEV_POINTS } from '../landing.content';
import { RevealDirective } from '../reveal.directive';

/** One line of highlighted code: [class, text] tokens. Classes: k keyword, s string, n number, c comment, p plain. */
type Line = [string, string][];

/** From the API overview guide ("Your first call", "The response envelope"). */
const REST: Line[] = [
  [['c', '# A script, signed in with a personal access token']],
  [
    ['k', 'curl'],
    ['p', ' -s -X POST \\'],
  ],
  [
    ['p', '  '],
    ['s', '"https://<your-engine-host>/api/v1/lascodia-trading-engine/order/list"'],
    ['p', ' \\'],
  ],
  [
    ['p', '  -H '],
    ['s', '"Authorization: Bearer lsc_pat_..."'],
    ['p', ' \\'],
  ],
  [
    ['p', '  -H '],
    ['s', '"Content-Type: application/json"'],
    ['p', ' \\'],
  ],
  [
    ['p', '  -d '],
    ['s', '\'{"currentPage": 1, "itemCountPerPage": 20,'],
  ],
  [['s', '       "filter": {"status": "Filled"}}\'']],
  [],
  [['c', '# Every answer: the same envelope']],
  [
    ['p', '{ '],
    ['s', '"data"'],
    ['p', ': { … }, '],
    ['s', '"status"'],
    ['p', ': '],
    ['k', 'true'],
    ['p', ','],
  ],
  [
    ['p', '  '],
    ['s', '"message"'],
    ['p', ': '],
    ['s', '"Successful"'],
    ['p', ', '],
    ['s', '"responseCode"'],
    ['p', ': '],
    ['s', '"00"'],
    ['p', ' }'],
  ],
];

/** From the integrations guide ("Check every delivery's signature"). */
const WEBHOOK: Line[] = [
  [
    ['k', 'import'],
    ['p', ' hmac, hashlib, time'],
  ],
  [],
  [
    ['k', 'def'],
    ['f', ' verify'],
    ['p', '(secret, timestamp, signature_header, raw_body, tolerance='],
    ['n', '300'],
    ['p', '):'],
  ],
  [
    ['p', '    '],
    ['k', 'if'],
    ['k', ' not'],
    ['p', ' timestamp.isdigit() '],
    ['k', 'or'],
    ['p', ' abs(time.time() - int(timestamp)) > tolerance:'],
  ],
  [
    ['p', '        '],
    ['k', 'return'],
    ['k', ' False'],
    ['c', '   # stale or replayed'],
  ],
  [['p', '    expected = hmac.new(secret.encode(),']],
  [
    ['p', '        timestamp.encode() + '],
    ['s', 'b"."'],
    ['p', ' + raw_body, hashlib.sha256).hexdigest()'],
  ],
  [
    ['p', '    '],
    ['k', 'return'],
    ['p', ' any(hmac.compare_digest(expected, part.strip()[3:])'],
  ],
  [
    ['p', '        '],
    ['k', 'for'],
    ['p', ' part '],
    ['k', 'in'],
    ['p', ' signature_header.split('],
    ['s', '","'],
    ['p', ')'],
  ],
  [
    ['p', '        '],
    ['k', 'if'],
    ['p', ' part.strip().startswith('],
    ['s', '"v1="'],
    ['p', '))'],
  ],
];

const TABS = [
  { id: 'rest', label: 'Call the API', file: 'orders.sh', code: REST },
  { id: 'hook', label: 'Verify a webhook', file: 'receiver.py', code: WEBHOOK },
] as const;

/**
 * For developers: what a script or a webhook receiver can rely on, beside a code window with two samples taken
 * from the console's own API guides, and the real-time hubs. Nothing here calls anything.
 */
@Component({
  selector: 'lp-developers',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RevealDirective],
  template: `
    <section class="lp-section lp-section--alt" id="developers" aria-labelledby="lp-dev-title">
      <div class="lp-container dv">
        <div class="dv__copy" lpReveal>
          <p class="lp-eyebrow"><b>07</b> Developers</p>
          <h2 class="lp-h2" id="lp-dev-title">
            An API with the <span class="lp-grad-text">same guardrails</span> as the console.
          </h2>
          <p class="dv__lede">
            Scripts call the endpoints the console uses, with the same permissions and the same
            refusals. Your own systems hear about events the moment they happen.
          </p>
          <ul class="dv__points">
            @for (p of points; track p.title; let i = $index) {
              <li [lpReveal]="i * 70">
                <b>{{ p.title }}</b>
                <span>{{ p.body }}</span>
              </li>
            }
          </ul>
        </div>

        <div class="dv__side" lpReveal="120">
          <div class="dv__win">
            <div class="dv__bar">
              <span class="dv__dots" aria-hidden="true"><i></i><i></i><i></i></span>
              <div class="dv__tabs" role="tablist" aria-label="Code samples">
                @for (t of tabs; track t.id; let i = $index) {
                  <button
                    type="button"
                    role="tab"
                    [id]="'lp-dv-tab-' + t.id"
                    [attr.aria-selected]="active() === i"
                    aria-controls="lp-dv-code"
                    [attr.tabindex]="active() === i ? 0 : -1"
                    (click)="active.set(i)"
                    (keydown)="onKey($event)"
                  >
                    {{ t.label }}
                  </button>
                }
              </div>
              <span class="dv__file">{{ tab().file }}</span>
            </div>
            <div
              class="dv__code"
              id="lp-dv-code"
              role="tabpanel"
              tabindex="0"
              [attr.aria-labelledby]="'lp-dv-tab-' + tab().id"
            >
              @for (line of tab().code; track $index) {
                <div class="dv__ln">
                  <span class="dv__src">
                    @for (t of line; track $index) {
                      <span [class]="'t-' + t[0]">{{ t[1] }}</span>
                    }
                  </span>
                </div>
              }
            </div>
          </div>

          <div class="dv__hubs">
            <div class="dv__hub">
              <code>/api/hubs/trading</code>
              <span>Orders · positions · signals · alerts</span>
              <i class="dv__live" aria-hidden="true"></i>
            </div>
            <div class="dv__hub">
              <code>/api/hubs/marketdata</code>
              <span>Ticks and order books, per source</span>
              <i class="dv__live" aria-hidden="true"></i>
            </div>
            <div class="dv__hub dv__hub--codes">
              <span><code>00</code> done</span>
              <span><code>-202-approval</code> waiting for a second person</span>
              <span><code>-403-quota</code> plan limit reached</span>
              <span><code>-429</code> slow down — Retry-After</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  `,
  styleUrl: './landing-developers.component.scss',
})
export class LandingDevelopersComponent {
  protected readonly points = DEV_POINTS;
  protected readonly tabs = TABS;
  protected readonly active = signal(0);
  protected readonly tab = computed(() => this.tabs[this.active()]);

  protected onKey(e: KeyboardEvent): void {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = (this.active() + 1) % this.tabs.length;
    this.active.set(next);
    (e.currentTarget as HTMLElement).parentElement
      ?.querySelector<HTMLElement>(`#lp-dv-tab-${this.tabs[next].id}`)
      ?.focus();
  }
}
