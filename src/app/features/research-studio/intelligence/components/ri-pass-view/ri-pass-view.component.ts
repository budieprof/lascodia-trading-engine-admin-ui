import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import {
  RkChipComponent,
  RkFactGridComponent,
  shortSha,
  utcStamp,
  type RkFact,
} from '@shared/components/research-kit';

import { RiDocFactsComponent } from '../ri-kit';
import { RiTranscriptComponent } from '../ri-transcript/ri-transcript.component';
import { entriesOf, hiddenOf, objectionsOf, severityWords, shownOf } from '../../model/ri-design';
import { riState } from '../../model/ri-states';
import { agreementState, independenceWords, passTitle } from '../../model/ri-view-design';
import type { ResearchCriticPass } from '../../types/ri-design.types';

/**
 * One Critic pass, as recorded (engine RI-9). A BLIND pass (pass 1) shows what the Critic was shown and what was withheld —
 * the recommendation is always withheld — then its reconstruction: the estimand, the strongest rival, the decisive checks
 * and a provisional conclusion. A CHALLENGE pass (pass 2) shows the strongest case for the recommendation, whether the
 * Critic agrees and each objection with the evidence that would settle it. Every text is model output (untrusted): shown
 * as text, never as HTML; the shown material's free text is boxed by `app-ri-transcript`. Times are UTC.
 */
@Component({
  selector: 'app-ri-pass-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RkChipComponent,
    RkFactGridComponent,
    RiDocFactsComponent,
    RiTranscriptComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .pv {
        border: 1px solid var(--rk-hairline);
        border-radius: 10px;
        background: var(--rk-surface);
        overflow: hidden;
      }
      .pv__head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 8px;
        padding: 10px 14px;
        border-bottom: 1px solid var(--rk-hairline);
      }
      .pv__head h3 {
        margin: 0;
        font-size: 13.5px;
        font-weight: 650;
      }
      .pv__head a {
        color: var(--accent);
        text-decoration: none;
      }
      .pv__body {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px 14px;
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
        gap: 12px;
      }
      .k {
        margin: 0 0 4px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      ul.items {
        margin: 0;
        padding-left: 16px;
        font-size: 12.5px;
      }
      .fail {
        margin: 0;
        color: var(--rk-tone-bad);
        font-size: 12.5px;
      }
      .chips {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      details > summary {
        cursor: pointer;
        color: var(--accent);
        font-size: 12.5px;
      }
    `,
  ],
  template: `
    @let p = pass();
    <article class="pv" [attr.aria-labelledby]="headId()" [attr.data-testid]="'ri-pass-' + p.id">
      <div class="pv__head">
        <h3 [id]="headId()">
          @if (link()) {
            <a [routerLink]="['/research-studio/intelligence/critic-passes', p.id]"
              >{{ title() }} #{{ p.id }}</a
            >
          } @else {
            {{ title() }} #{{ p.id }}
          }
        </h3>
        <rk-chip [state]="status()" size="sm" />
        @if (p.pass !== 'Blind') {
          <rk-chip [state]="agreement()" size="sm" />
        }
      </div>
      <div class="pv__body">
        @if (p.failedReason) {
          <p class="fail" role="note">Failed: {{ p.failedReason }}</p>
        }
        <rk-fact-grid [facts]="meta()" [columns]="4" />

        <div class="pair">
          @if (shown(); as s) {
            <div>
              <p class="k">What it was shown</p>
              <details [attr.data-testid]="'ri-pass-shown-' + p.id">
                <summary>
                  {{ s.shown.length }} item(s) · digest
                  <code [attr.title]="p.shownDigest">{{ sha(p.shownDigest) }}</code>
                </summary>
                @if (s.shown.length) {
                  <ul class="items">
                    @for (x of s.shown; track $index) {
                      <li>{{ x }}</li>
                    }
                  </ul>
                }
                @if (s.text) {
                  <app-ri-transcript
                    [text]="s.text"
                    [allUntrusted]="true"
                    untrustedLabel="What the Critic was shown — untrusted"
                  />
                }
              </details>
            </div>
          }
          <div>
            <p class="k">Withheld from it</p>
            @if (hidden().length) {
              <ul class="items" [attr.data-testid]="'ri-pass-hidden-' + p.id">
                @for (h of hidden(); track $index) {
                  <li>{{ h }}</li>
                }
              </ul>
            } @else {
              <p class="sub">Nothing withheld.</p>
            }
          </div>
        </div>

        @if (p.pass === 'Blind') {
          <div [attr.data-testid]="'ri-pass-blind-' + p.id">
            <rk-fact-grid [facts]="blindFacts()" [columns]="2" />
            <p class="k" style="margin-top: 8px">Decisive checks</p>
            @if (decisive().length) {
              <ul class="items">
                @for (c of decisive(); track c.key) {
                  <li>{{ c.value }}</li>
                }
              </ul>
            } @else {
              <p class="sub">none recorded</p>
            }
          </div>
        } @else {
          <dl class="kv" [attr.data-testid]="'ri-pass-challenge-' + p.id">
            <dt>Strongest case for</dt>
            <dd>{{ p.strongestCaseFor ?? '—' }}</dd>
            <dt>Agrees with the recommendation</dt>
            <dd>
              {{
                p.agreesWithRecommendation === null
                  ? 'not stated'
                  : p.agreesWithRecommendation
                    ? 'yes'
                    : 'no'
              }}
            </dd>
          </dl>
          @if (objections().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              [attr.aria-label]="'Objections of pass ' + p.id"
            >
              <table class="rk-table" [attr.data-testid]="'ri-pass-objections-' + p.id">
                <caption class="sr-only"> Objections raised by the challenge </caption>
                <thead>
                  <tr>
                    <th scope="col">Kind</th>
                    <th scope="col">Objection</th>
                    <th scope="col">Weight</th>
                    <th scope="col">Cheapest check</th>
                    <th scope="col">Settled by</th>
                    <th scope="col">Would change</th>
                  </tr>
                </thead>
                <tbody>
                  @for (o of objections(); track $index) {
                    <tr>
                      <th scope="row">{{ o.kind }}</th>
                      <td class="rk-wrap">
                        {{ o.objection }}
                        @if (o.disputedClaim) {
                          <div class="sub">Disputes: {{ o.disputedClaim }}</div>
                        }
                      </td>
                      <td>
                        <span class="chips">
                          @if (o.blocking) {
                            <rk-chip tone="bad" label="blocking" size="sm" />
                          }
                          @if (o.reversing) {
                            <rk-chip tone="warn" label="reversing" size="sm" />
                          }
                          @if (o.severity !== null) {
                            <rk-chip
                              kind="fact"
                              key="severity"
                              [label]="o.severity + ' · ' + severityWords(o.severity)"
                              size="sm"
                            />
                          }
                          @if (!o.blocking && !o.reversing && o.severity === null) {
                            <span class="sub">minor</span>
                          }
                        </span>
                      </td>
                      <td class="rk-wrap">
                        {{ o.cheapestCheck ?? '—' }}
                        @if (o.checkKey) {
                          <div class="sub"
                            ><code>{{ o.checkKey }}</code></div
                          >
                        }
                      </td>
                      <td class="rk-wrap">{{ o.settlingEvidence ?? '—' }}</td>
                      <td class="rk-wrap">{{ o.actionThatWouldChange ?? '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="sub">No objection.</p>
          }
        }
        @if (p.independenceJson) {
          <app-ri-doc-facts
            [doc]="p.independenceJson"
            [columns]="3"
            rawLabel="Independence as recorded"
          />
        }
      </div>
    </article>
  `,
})
export class RiPassViewComponent {
  readonly severityWords = severityWords;
  readonly pass = input.required<ResearchCriticPass>();
  /** Show the pass number as a link to its own page. */
  readonly link = input(true);

  readonly headId = computed(() => `ri-pass-h-${this.pass().id}`);
  readonly title = computed(() => passTitle(this.pass().pass));
  readonly status = computed(() => riState('criticPass', this.pass().status));
  readonly agreement = computed(() => agreementState(this.pass().agreesWithRecommendation));
  readonly shown = computed(() => shownOf(this.pass()));
  readonly hidden = computed(() => hiddenOf(this.pass()));
  readonly decisive = computed(() => entriesOf(this.pass().decisiveChecks));
  readonly objections = computed(() => objectionsOf(this.pass().objections));

  readonly meta = computed<RkFact[]>(() => {
    const p = this.pass();
    return [
      { label: 'Iteration', value: p.iteration },
      { label: 'Independence', value: independenceWords(p.independence), hint: p.independence },
      {
        label: 'Model',
        value: p.provider || p.modelId ? `${p.provider ?? ''} ${p.modelId ?? ''}`.trim() : null,
        empty: 'not recorded',
      },
      { label: 'Prompt', value: p.promptVersion, mono: true },
      { label: 'Created', value: utcStamp(p.createdAtUtc) },
      {
        label: 'Recorded',
        value: p.recordedAtUtc ? utcStamp(p.recordedAtUtc) : null,
        empty: 'not yet',
      },
    ];
  });

  readonly blindFacts = computed<RkFact[]>(() => {
    const p = this.pass();
    return [
      { label: 'Estimand', value: p.estimand, empty: '—' },
      { label: 'Strongest rival', value: p.strongestRival, empty: '—' },
      { label: 'Provisional conclusion', value: p.provisionalConclusion, empty: '—', wide: true },
    ];
  });

  sha(v: string): string {
    return shortSha(v);
  }
}
