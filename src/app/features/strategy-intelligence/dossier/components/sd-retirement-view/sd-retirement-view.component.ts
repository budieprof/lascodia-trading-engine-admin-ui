import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { utc } from '@features/portfolio-intelligence/model/pi-logic';

import {
  CLAIM_TONE,
  DOSSIER_AREA,
  EXECUTION_AREA,
  RESPONSE_TEXT,
  RI_STOP,
  SITUATION_MEANING,
  SITUATION_TONE,
  canProposeFrom,
  checksOf,
  claimsOf,
  entriesOf,
  idsOf,
  isAwaiting,
  reopenOf,
  situationText,
  stringsOf,
  words,
} from '../../model/dossier-logic';
import type { StrategyRetirement } from '../../types/dossier.types';

/**
 * One retirement review (FR-X15/X16): the trigger and the MANDATORY response (the lifecycle's own protection — it acts
 * first; until it is in effect the review is awaiting and nothing is diagnosed), then the diagnosis — one of five
 * situations or insufficient evidence — with the response the existing rules take (SX-4 never takes it), the checks in the
 * contract's order, the admission claims and what became of them, the NEGATIVE KNOWLEDGE learned, and the reopen triggers
 * (RI-10 `ri-reopen/1`, linked to the research stops behind them). SX-5's divergence and route are linked, never re-routed.
 */
@Component({
  selector: 'app-sd-retirement-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    @let r = review();
    <article
      class="panel"
      [attr.aria-labelledby]="'sd-ret-h-' + r.id"
      [attr.data-testid]="'sd-retirement-' + r.id"
    >
      <h4 [id]="'sd-ret-h-' + r.id">
        @if (link()) {
          <a [routerLink]="[area, 'retirements', r.id]">Review #{{ r.id }}</a>
        } @else {
          Review #{{ r.id }}
        }
        · {{ words(r.trigger) }}
        @if (awaiting()) {
          <span class="pill tone-warn" [attr.data-testid]="'sd-ret-awaiting-' + r.id"
            >awaiting the mandatory response</span
          >
        } @else {
          <span
            class="pill"
            [class]="'pill tone-' + (tone[r.situation ?? ''] ?? 'muted')"
            [attr.data-testid]="'sd-ret-situation-' + r.id"
            >{{ situationText(r.situation) }}</span
          >
        }
      </h4>
      <dl class="kv">
        <dt>Trigger</dt>
        <dd>
          {{ r.triggerDetail }} <span class="small muted">({{ utc(r.triggeredAtUtc) }})</span>
        </dd>
        <dt>Mandatory response</dt>
        <dd [attr.data-testid]="'sd-ret-mandatory-' + r.id">
          {{ words(r.mandatoryResponse) }} — the lifecycle's own protection acts first; SX-4 never
          pauses, resumes or retires.
        </dd>
        @if (!awaiting()) {
          <dt>Situation</dt>
          <dd>
            <strong>{{ situationText(r.situation) }}</strong>:
            {{ meaning[r.situation ?? ''] ?? '' }}
          </dd>
          <dt>Response the rules take</dt>
          <dd>
            {{ r.response ? (responseText[r.response] ?? words(r.response)) : '—' }}
            <span class="small muted">(named, never done here)</span>
          </dd>
          <dt>Summary</dt>
          <dd>{{ r.summary ?? '—' }}</dd>
          <dt>Diagnosed</dt>
          <dd>{{ r.diagnosedAtUtc ? utc(r.diagnosedAtUtc) : '—' }} · {{ r.diagnoserVersion }}</dd>
        } @else {
          <dt>Diagnosis</dt>
          <dd>
            Not yet: a review is diagnosed only once its protection is in effect (or it was not
            known at the chosen instant).
          </dd>
        }
        @if (r.admissionRecordId) {
          <dt>Admission revisited</dt>
          <dd>
            <a [routerLink]="[area, 'admissions', r.admissionRecordId]"
              >record #{{ r.admissionRecordId }} (v{{ r.admissionVersion }})</a
            >
          </dd>
        }
        @if (r.executionDivergenceId || r.executionRouteId) {
          <dt>Execution (SX-5)</dt>
          <dd class="row">
            @if (r.executionDivergenceId) {
              <a [routerLink]="[execution, 'divergences', r.executionDivergenceId]"
                >divergence #{{ r.executionDivergenceId }}</a
              >
            }
            @if (r.executionRouteId) {
              <a [routerLink]="[execution, 'routes']">route #{{ r.executionRouteId }}</a>
            }
          </dd>
        }
      </dl>

      @if (r.negativeKnowledge) {
        <p class="notice notice--info" role="note" [attr.data-testid]="'sd-ret-negative-' + r.id">
          <span><strong>Negative knowledge:</strong> {{ r.negativeKnowledge }}</span>
        </p>
      }

      @if (checks().length) {
        <div
          class="tbl-wrap"
          tabindex="0"
          role="region"
          [attr.aria-label]="'Checks of review ' + r.id"
        >
          <table class="tbl" [attr.data-testid]="'sd-ret-checks-' + r.id">
            <caption class="sr-only">
              The diagnosis checks, in the order the contract runs them
            </caption>
            <thead>
              <tr>
                <th scope="col">Check</th>
                <th scope="col">Outcome</th>
                <th scope="col">Numbers</th>
                <th scope="col">Detail</th>
              </tr>
            </thead>
            <tbody>
              @for (c of checks(); track c.id) {
                <tr>
                  <th scope="row">
                    {{ c.question }} <span class="small muted">({{ c.id }})</span>
                  </th>
                  <td>{{ c.outcome }}</td>
                  <td class="small">
                    @for (n of c.numbers; track n.key) {
                      {{ n.key }} {{ n.value }}{{ $last ? '' : ' · ' }}
                    }
                    @if (c.id === 'regime-detector') {
                      <!-- SX-2: the decline flag this check read (or none for the window). -->
                      @if (declineFlagOf(c); as flag) {
                        <a
                          [routerLink]="[market, 'declines', flag]"
                          [attr.data-testid]="'sd-ret-decline-' + flag"
                          >Decline flag #{{ flag }}</a
                        >
                      } @else if (c.outcome === 'unknown') {
                        <span data-testid="sd-ret-decline-untested"
                          >untested: no SX-2 decline flag for this window ·
                          <a [routerLink]="[market, 'declines']" [queryParams]="{ strategyId: r.strategyId }"
                            >decline flags</a
                          ></span
                        >
                      }
                    }
                  </td>
                  <td class="small">{{ c.detail || '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      @if (claims().length) {
        <h5>Admission claims</h5>
        <ul class="plain" [attr.data-testid]="'sd-ret-claims-' + r.id">
          @for (c of claims(); track $index) {
            <li>
              <span class="pill" [class]="'pill tone-' + (claimTone[c.status] ?? 'muted')">{{
                words(c.status)
              }}</span>
              {{ c.claim }} <span class="small muted">— {{ c.evidence }}</span>
            </li>
          }
        </ul>
      }

      @if (reopen().length) {
        <h5>Reopen triggers</h5>
        <ul class="plain" [attr.data-testid]="'sd-ret-reopen-' + r.id">
          @for (t of reopen(); track $index) {
            <li>
              {{ t.text }}
              @if (t.kind) {
                <span class="pill">{{ words(t.kind) }}</span>
              }
              @if (t.stopRecordId) {
                <a
                  [routerLink]="[stop, t.stopRecordId]"
                  [attr.data-testid]="'sd-ret-stop-' + t.stopRecordId"
                  >RI-10 stop #{{ t.stopRecordId }}</a
                >
              }
              <details>
                <summary class="small">Machine-readable trigger</summary>
                <dl class="kv">
                  @for (x of t.trigger; track x.key) {
                    <dt>{{ x.key }}</dt>
                    <dd>
                      <code class="clip">{{ x.value }}</code>
                    </dd>
                  }
                </dl>
              </details>
            </li>
          }
        </ul>
      }
      @if (stops().length) {
        <p class="small" [attr.data-testid]="'sd-ret-stops-' + r.id">
          Research stops behind this strategy:
          @for (s of stops(); track s) {
            <a [routerLink]="[stop, s]">#{{ s }}</a
            >{{ $last ? '' : ', ' }}
          }
        </p>
      }
      @if (limits().length || affected().length) {
        <details>
          <summary>What it affects and what the data cannot say</summary>
          <dl class="kv">
            @for (a of affected(); track a.key) {
              <dt>{{ a.key }}</dt>
              <dd>{{ a.value }}</dd>
            }
          </dl>
          <ul class="plain">
            @for (l of limits(); track $index) {
              <li class="small">{{ l }}</li>
            }
          </ul>
        </details>
      }
      <p class="small">
        <a
          [routerLink]="[area, 'rehabilitations']"
          [queryParams]="{ retirementId: r.id }"
          [attr.data-testid]="'sd-ret-rehabs-' + r.id"
          >Rehabilitations answering this review</a
        >
      </p>
      @if (proposable() && canPropose()) {
        <p>
          <a
            class="btn btn-sm"
            [routerLink]="[area, 'rehabilitations', 'propose']"
            [queryParams]="{ retirementId: r.id }"
            [attr.data-testid]="'sd-ret-propose-' + r.id"
          >
            Propose a rehabilitation (a new paused draft)…
          </a>
        </p>
      }
    </article>
  `,
})
export class SdRetirementViewComponent {
  readonly review = input.required<StrategyRetirement>();
  readonly link = input(true);
  /** smx.manage (the host decides). */
  readonly canPropose = input(false);
  readonly area = DOSSIER_AREA;
  readonly execution = EXECUTION_AREA;
  /** SX-2 market intelligence (the regime-detector check links its decline flag). */
  readonly market = '/strategy-intelligence/market';
  readonly stop = RI_STOP;
  readonly utc = utc;
  readonly words = words;
  readonly situationText = situationText;
  readonly tone = SITUATION_TONE;
  readonly meaning = SITUATION_MEANING;
  readonly responseText = RESPONSE_TEXT;
  readonly claimTone = CLAIM_TONE;
  readonly awaiting = computed(() => isAwaiting(this.review()));
  readonly proposable = computed(() => canProposeFrom(this.review()));
  readonly checks = computed(() => checksOf(this.review().checks));
  readonly claims = computed(() => claimsOf(this.review().claims));
  readonly reopen = computed(() => reopenOf(this.review().reopenConditions));
  readonly stops = computed(() => idsOf(this.review().researchStopIds));
  readonly limits = computed(() => stringsOf(this.review().dataLimits));
  readonly affected = computed(() => entriesOf(this.review().affected));
  /** `numbers.declineFlagId` of the regime-detector check, when it is a positive whole number. */
  declineFlagOf(c: { numbers: { key: string; value: string }[] }): number | null {
    const v = Number(c.numbers.find((n) => n.key === 'declineFlagId')?.value);
    return Number.isInteger(v) && v > 0 ? v : null;
  }
}
