import { JsonPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { numText, shortHash } from '../../model/binding-logic';
import type { ResearchCandidate } from '../../types/deploy.types';
import { StudioUtcPipe } from '../studio-pipes';

/**
 * A promotion candidate's record (`POST candidates` / `GET candidates/{id}`): what the frozen release is, what it was
 * evaluated on, and — prominently — the requirements it does NOT meet yet. Nothing here is promoted: qualification
 * into a binding is a separate, gated step.
 */
@Component({
  selector: 'app-rs-candidate-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, JsonPipe],
  styleUrl: '../deploy-shared/deploy.styles.scss',
  styles: [
    `
      .digest {
        word-break: break-all;
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
    `,
  ],
  template: `
    @let c = candidate();
    <article
      class="panel"
      [attr.aria-label]="'Promotion candidate: release ' + c.releaseId"
      data-testid="rs-candidate"
    >
      <div class="panel__head">
        <h3>Candidate release #{{ c.releaseId }} — {{ c.candidateKey }}</h3>
        <span class="badge">{{ c.status }}</span>
      </div>
      <p class="muted small">
        Study #{{ c.studyId }} revision {{ c.revisionNumber }} · trial #{{ c.trialId }} ·
        {{ c.symbol }} {{ c.timeframe }}
      </p>

      @if (c.unmetRequirements.length) {
        <div class="unmet" role="note" data-testid="rs-candidate-unmet">
          <strong>Unmet requirements ({{ c.unmetRequirements.length }})</strong> — it cannot qualify
          until these hold:
          <ul class="list">
            @for (u of c.unmetRequirements; track $index) {
              <li>{{ u }}</li>
            }
          </ul>
        </div>
      } @else {
        <p class="banner banner--ok" role="status" data-testid="rs-candidate-met">
          No unmet requirement recorded: it may be qualified into a binding (the gates still
          decide).
        </p>
      }

      <dl class="kv mt">
        <dt>Bundle</dt>
        <dd class="mono">{{ c.bundleHash ?? 'not built yet' }}</dd>
        <!-- Follow-up (2026-12-23): each digest in full (they identify what a live score must match), not one shortened line. -->
        @if (c.digests; as d) {
          <dt>Feature manifest digest</dt>
          <dd class="mono digest" data-testid="rs-candidate-digest-features">
            {{ d.featureManifest || 'not sent' }}
          </dd>
          <dt>Model digest</dt>
          <dd class="mono digest" data-testid="rs-candidate-digest-model">
            {{ d.model || 'not sent' }}
          </dd>
          <dt>Calibrator digest</dt>
          <dd class="mono digest" data-testid="rs-candidate-digest-calibrator">
            {{ d.calibrator || 'not sent' }}
          </dd>
        } @else {
          <dt>Digests</dt>
          <dd data-testid="rs-candidate-digests-none">not sent (the bundle is not built yet)</dd>
        }
        <dt>Runtime contract</dt>
        <dd class="mono">{{ c.runtimeContract ?? '—' }}</dd>
        <dt>Account assumptions</dt>
        <dd>{{ c.accountAssumptions || '—' }}</dd>
        @if (c.protocol; as p) {
          <dt>Protocol</dt>
          <dd>
            fit from {{ p.fitStartUtc | rsUtc: 'd MMM y' }}, calibration from
            {{ p.calibrationStartUtc | rsUtc: 'd MMM y' }}, trained through
            {{ p.trainingCutoffUtc | rsUtc: 'd MMM y' }} ({{ p.fitRows }} fit /
            {{ p.calibrationRows }} calibration rows, seed {{ p.seed }}); {{ p.cutoffRule }}
          </dd>
        }
        @if (c.parity; as par) {
          <dt>Parity</dt>
          <dd>
            {{ par.passed ? 'passed' : 'FAILED' }} — {{ par.reloadVectors }} reload vectors (max |Δ|
            {{ num(par.reloadMaxAbsDiff, 9) }}), {{ par.windowChecks }} window checks,
            {{ par.windowMismatches }} mismatches (max |Δ| {{ num(par.windowMaxAbsDiff, 6) }}) on
            {{ par.liveWindowBars }} live-window bars
            @if (par.problems.length) {
              — {{ par.problems.join(' ') }}
            }
          </dd>
        }
      </dl>

      @if (bounds().length) {
        <div
          class="scroll mt"
          tabindex="0"
          role="region"
          aria-label="Observed feature bounds table"
        >
          <table class="tbl" data-testid="rs-candidate-bounds">
            <caption>
              Observed feature bounds,
              {{
                bounds().length
              }}
              feature(s) (calibration window; live inputs outside them are flagged). Each unit is
              the one the engine records: the study definition's, else the feature catalogue's;
              “unknown” where neither states one.
            </caption>
            <thead>
              <tr>
                <th scope="col">Feature</th>
                <th scope="col">Unit</th>
                <th scope="col" class="num">Min</th>
                <th scope="col" class="num">Mean</th>
                <th scope="col" class="num">Max</th>
              </tr>
            </thead>
            <tbody>
              @for (b of bounds(); track b.name) {
                <tr>
                  <th scope="row">
                    <code>{{ b.name }}</code>
                  </th>
                  @if (b.unit === 'unknown') {
                    <td
                      class="muted"
                      data-testid="rs-candidate-bound-unit"
                      title="Neither the study definition nor the feature catalogue states this feature's unit."
                    >
                      unknown
                    </td>
                  } @else {
                    <td data-testid="rs-candidate-bound-unit">{{ b.unit }}</td>
                  }
                  <td class="num">{{ num(b.min, 6) }}</td>
                  <td class="num">{{ num(b.mean, 6) }}</td>
                  <td class="num">{{ num(b.max, 6) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="muted small mt" data-testid="rs-candidate-bounds-none">
          No observed feature bounds in this record.
        </p>
      }

      @if (c.knownLimitations.length) {
        <h4>Known limitations</h4>
        <ul class="list">
          @for (k of c.knownLimitations; track $index) {
            <li>{{ k }}</li>
          }
        </ul>
      }

      <details class="mt">
        <summary>Feature contract, model, evaluation scope, costs and strategy sources</summary>
        <h4>Feature contract</h4>
        <pre class="usage">{{ c.featureContract | json }}</pre>
        <h4>Model</h4>
        <pre class="usage">{{ c.model | json }}</pre>
        <h4>Evaluation scope</h4>
        <pre class="usage">{{ c.evaluationScope | json }}</pre>
        <h4>Costs</h4>
        <pre class="usage">{{ c.costs | json }}</pre>
        <h4>Strategy sources ({{ c.strategySources.length }})</h4>
        @if (c.strategySources.length) {
          <pre class="usage">{{ c.strategySources | json }}</pre>
        } @else {
          <p class="muted small">No strategy reads this model yet.</p>
        }
      </details>
    </article>
  `,
})
export class CandidateCardComponent {
  readonly candidate = input.required<ResearchCandidate>();
  readonly short = (h: string | null | undefined) => shortHash(h);
  readonly num = numText;
  /**
   * Each bound with the unit the engine observed (`observedBoundUnits`, gaps round 2). A unit the engine does not state
   * — `unknown`, or no entry (an older engine) — reads “unknown”; the console never derives or guesses one.
   */
  readonly bounds = computed(() => {
    const units = this.candidate().observedBoundUnits ?? {};
    return Object.entries(this.candidate().observedBounds ?? {})
      .map(([name, b]) => ({ name, ...b, unit: boundUnit(units[name]) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
}

/** The engine's unit of a bound; anything empty or missing is `unknown` (said, never invented). */
export function boundUnit(u: string | null | undefined): string {
  const t = (u ?? '').trim();
  return t && t.toLowerCase() !== 'unspecified' ? t : 'unknown';
}
