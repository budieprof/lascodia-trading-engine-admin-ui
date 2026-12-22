import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';

import { entriesOf, hiddenOf, objectionsOf, shownOf } from '../../model/ri-design';
import type { ResearchCriticPass } from '../../types/ri-design.types';

/**
 * One Critic pass, as recorded (engine RI-9). A BLIND pass (pass 1) shows what the Critic was shown and what was withheld —
 * the recommendation is always withheld — then its reconstruction: the estimand, the strongest rival, the decisive checks
 * and a provisional conclusion. A CHALLENGE pass (pass 2) shows the strongest case for the recommendation, whether the
 * Critic agrees and each objection with the evidence that would settle it. Every text is model output (untrusted): shown
 * as text, never as HTML.
 */
@Component({
  selector: 'app-ri-pass-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    @let p = pass();
    <article class="panel" [attr.aria-labelledby]="headId()" [attr.data-testid]="'ri-pass-' + p.id">
      <h4 [id]="headId()">
        @if (link()) {
          <a [routerLink]="['/research-studio/intelligence/critic-passes', p.id]"
            >{{ title() }} #{{ p.id }}</a
          >
        } @else {
          {{ title() }} #{{ p.id }}
        }
        <span
          class="pill"
          [class.tone-bad]="p.status === 'Failed'"
          [class.tone-ok]="p.status === 'Recorded'"
          >{{ p.status }}</span
        >
      </h4>
      @if (p.failedReason) {
        <p class="small bad" role="note">Failed: {{ p.failedReason }}</p>
      }
      <p class="small muted">
        Iteration {{ p.iteration }} · independence {{ p.independence
        }}{{ p.provider ? ' · ' + p.provider : '' }}{{ p.modelId ? ' / ' + p.modelId : '' }} ·
        prompt {{ p.promptVersion }} ·
        {{ p.recordedAtUtc ?? p.createdAtUtc | date: 'd MMM y, HH:mm' }}
      </p>
      @if (shown(); as s) {
        <details [attr.data-testid]="'ri-pass-shown-' + p.id">
          <summary>
            What it was shown ({{ s.shown.length }} item(s)) · digest
            <code>{{ p.shownDigest.slice(0, 12) }}</code>
          </summary>
          @if (s.shown.length) {
            <ul class="plain">
              @for (x of s.shown; track $index) {
                <li class="small">{{ x }}</li>
              }
            </ul>
          }
          @if (s.text) {
            <pre class="pre untrusted">{{ s.text }}</pre>
          }
        </details>
      }
      @if (hidden().length) {
        <p class="small" [attr.data-testid]="'ri-pass-hidden-' + p.id">
          Withheld from it: {{ hidden().join(', ') }}
        </p>
      }
      @if (p.pass === 'Blind') {
        <dl class="kv" [attr.data-testid]="'ri-pass-blind-' + p.id">
          <dt>Estimand</dt>
          <dd>{{ p.estimand ?? '—' }}</dd>
          <dt>Strongest rival</dt>
          <dd>{{ p.strongestRival ?? '—' }}</dd>
          <dt>Decisive checks</dt>
          <dd>
            @if (decisive().length) {
              <ul class="plain">
                @for (c of decisive(); track c.key) {
                  <li class="small">{{ c.value }}</li>
                }
              </ul>
            } @else {
              —
            }
          </dd>
          <dt>Provisional conclusion</dt>
          <dd>{{ p.provisionalConclusion ?? '—' }}</dd>
        </dl>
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
            class="tbl-wrap"
            tabindex="0"
            role="region"
            [attr.aria-label]="'Objections of pass ' + p.id"
          >
            <table class="tbl" [attr.data-testid]="'ri-pass-objections-' + p.id">
              <caption class="sr-only">
                Objections raised by the challenge
              </caption>
              <thead>
                <tr>
                  <th scope="col">Kind</th>
                  <th scope="col">Objection</th>
                  <th scope="col">Settled by</th>
                  <th scope="col">Cheapest check</th>
                  <th scope="col">Would change</th>
                  <th scope="col">Weight</th>
                </tr>
              </thead>
              <tbody>
                @for (o of objections(); track $index) {
                  <tr>
                    <td>{{ o.kind }}</td>
                    <td>
                      {{ o.objection
                      }}{{ o.disputedClaim ? ' (disputes: ' + o.disputedClaim + ')' : '' }}
                    </td>
                    <td class="small">{{ o.settlingEvidence ?? '—' }}</td>
                    <td class="small">
                      {{ o.cheapestCheck ?? '—' }}{{ o.checkKey ? ' [' + o.checkKey + ']' : '' }}
                    </td>
                    <td class="small">{{ o.actionThatWouldChange ?? '—' }}</td>
                    <td class="small">
                      {{ o.blocking ? 'blocking' : '' }} {{ o.reversing ? 'reversing' : '' }}
                      {{ o.severity !== null ? 'severity ' + o.severity : '' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="small muted">No objection.</p>
        }
      }
    </article>
  `,
})
export class RiPassViewComponent {
  readonly pass = input.required<ResearchCriticPass>();
  /** Show the pass number as a link to its own page. */
  readonly link = input(true);

  readonly headId = computed(() => `ri-pass-h-${this.pass().id}`);
  readonly title = computed(() =>
    this.pass().pass === 'Blind' ? 'Pass 1 — blind reconstruction' : 'Pass 2 — challenge',
  );
  readonly shown = computed(() => shownOf(this.pass()));
  readonly hidden = computed(() => hiddenOf(this.pass()));
  readonly decisive = computed(() => entriesOf(this.pass().decisiveChecks));
  readonly objections = computed(() => objectionsOf(this.pass().objections));
}
