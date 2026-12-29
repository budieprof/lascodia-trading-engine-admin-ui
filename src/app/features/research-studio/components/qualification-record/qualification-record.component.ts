import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { RkChipComponent, type RkState } from '@shared/components/research-kit';

import {
  evidenceProblemText,
  numText,
  pctText,
  qualificationGates,
  recordKind,
  shortHash,
} from '../../model/binding-logic';
import type { QualificationRecord } from '../../types/deploy.types';
import { StudioUtcPipe } from '../studio-pipes';

/**
 * One qualification record as the engine wrote it (`binding.staged` / `qualificationRefused` / `held`): every gate
 * with its verdict, the shadow evidence (decisions, coverage, timeouts, inference latency, PSI, calibration drift,
 * Brier, the matched comparison with the binding's current revision, platform agreement as information), the paper
 * evidence for Live, the platform lifecycle decision, the strategies the switch affects and the refusals verbatim.
 */
@Component({
  selector: 'app-rs-qualification-record',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, RouterLink, RkChipComponent],
  styleUrl: '../deploy-shared/deploy.styles.scss',
  template: `
    @if (record(); as rec) {
      <div class="qrec" data-testid="rs-qualification-record">
        <p class="muted small">
          {{ rec.phase }} · release #{{ rec.releaseId }} ·
          <span data-testid="rs-qrec-trial">{{
            rec.trialId
              ? 'trial #' + rec.trialId + (rec.trialKey ? ' (' + rec.trialKey + ')' : '')
              : 'trial not reported'
          }}</span>
          ·
          <span data-testid="rs-qrec-bundle"
            >bundle
            @if (rec.bundleHash) {
              <code [title]="rec.bundleHash">{{ shortHash(rec.bundleHash) }}</code>
            } @else {
              not reported
            }
          </span>
          @if (rec.runtimeContract) {
            · runtime {{ rec.runtimeContract }}
          }
          @if (rec.actor) {
            · by {{ rec.actor }}
          }
          @if (rec.atUtc) {
            · {{ rec.atUtc | rsUtc: 'd MMM y, HH:mm' }}
          }
          @if (rec.reason) {
            — “{{ rec.reason }}”
          }
        </p>
        @if (rec.digests; as dg) {
          <p class="muted small mono" data-testid="rs-qrec-digests">
            digests · features
            <span [title]="dg.featureManifest">{{ shortHash(dg.featureManifest) }}</span> · model
            <span [title]="dg.model">{{ shortHash(dg.model) }}</span> · calibrator
            <span [title]="dg.calibrator">{{ shortHash(dg.calibrator) }}</span>
          </p>
        }
        @if (isRollback(rec)) {
          <div class="banner banner--warn" role="note" data-testid="rs-rollback-record">
            <strong>Rollback</strong> — revision #{{ rec.rolledBackRevisionId ?? '?' }} was rolled
            back
            @if (rec.restoresRevisionId) {
              ; this revision restores revision #{{ rec.restoresRevisionId }} (release #{{
                rec.releaseId
              }})
            } @else {
              ; nothing was restorable, so nothing is effective on {{ rec.phase }} (required aliases
              abstain)
            }
            .
          </div>
          @if (rec.restoredQualification; as rq) {
            <details>
              <summary>Qualification of the restored revision</summary>
              <app-rs-qualification-record [record]="rq" />
            </details>
          }
        } @else {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Qualification gates">
            <table class="tbl" data-testid="rs-qualification-gates">
              <caption> Gates </caption>
              <thead>
                <tr>
                  <th scope="col">Gate</th>
                  <th scope="col">Verdict</th>
                  <th scope="col">Detail</th>
                </tr>
              </thead>
              <tbody>
                @for (g of gates(); track g.gate) {
                  <tr>
                    <th scope="row">{{ g.gate }}</th>
                    <td>
                      <rk-chip size="sm" [state]="gateState(g.verdict)" />
                    </td>
                    <td>{{ g.detail }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          @if (rec.shadow; as sh) {
            <h4>Shadow evidence</h4>
            <dl class="kv">
              <dt>Window</dt>
              <dd>
                {{ sh.fromUtc ? (sh.fromUtc | rsUtc: 'd MMM y HH:mm') : '—' }} →
                {{ sh.toUtc | rsUtc: 'd MMM y HH:mm' }}
              </dd>
              <dt>Decisions</dt>
              <dd>
                {{
                  sh.decisions === 0
                    ? 'no decisions yet (coverage not measurable)'
                    : sh.decisions +
                      ' (' +
                      sh.scored +
                      ' scored, coverage ' +
                      pct(sh.coverage) +
                      ')'
                }}
              </dd>
              <dt>Late (timeouts)</dt>
              <dd>{{ sh.late }} ({{ pct(sh.lateFraction) }})</dd>
              <dt>Inference</dt>
              <dd>
                p50 {{ num(sh.inferenceP50Ms, 1) }} ms · p95 {{ num(sh.inferenceP95Ms, 1) }} ms
              </dd>
              <dt>Drift (PSI)</dt>
              <dd>{{ num(sh.psi, 3) }} vs {{ sh.psiReference }}</dd>
              <dt>Calibration</dt>
              <dd>
                {{ sh.resolved }} resolved · mean predicted {{ num(sh.meanPredicted, 3) }} ·
                observed {{ num(sh.observedRate, 3) }} · drift {{ num(sh.calibrationDrift, 3) }} ·
                Brier
                {{ num(sh.brier, 4) }}
              </dd>
              <dt>Verdict</dt>
              <dd>
                <span [class]="'badge badge--' + (sh.verdict === 'Pass' ? 'pass' : 'fail')">{{
                  sh.verdict
                }}</span>
              </dd>
            </dl>
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Comparison with the current revision"
            >
              <table
                class="tbl mt"
                aria-label="Matched decisions against the binding's current revision"
              >
                <caption>
                  Against the current revision ({{
                    sh.champion.kind === 'none'
                      ? 'nothing effective yet'
                      : 'revision #' +
                        sh.champion.revisionId +
                        ', release #' +
                        sh.champion.releaseId
                  }})
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Matched</th>
                    <th scope="col">Candidate only</th>
                    <th scope="col">Current only</th>
                    <th scope="col">Disagreement</th>
                    <th scope="col">Mean |Δp|</th>
                    <th scope="col">Matched resolved</th>
                    <th scope="col">Brier candidate / current</th>
                    <th scope="col">Beats current</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{{ sh.champion.matched }}</td>
                    <td>{{ sh.champion.candidateOnly }}</td>
                    <td>{{ sh.champion.championOnly }}</td>
                    <td>{{ pct(sh.champion.disagreement) }}</td>
                    <td>{{ num(sh.champion.meanAbsoluteDelta, 4) }}</td>
                    <td>{{ sh.champion.matchedResolved }}</td>
                    <td>
                      {{ num(sh.champion.candidateBrier, 4) }} /
                      {{ num(sh.champion.championBrier, 4) }}
                    </td>
                    <td>
                      {{
                        sh.champion.beatsChampion === null
                          ? 'not shown yet'
                          : sh.champion.beatsChampion
                            ? 'yes'
                            : 'no'
                      }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            @if (sh.platform; as pl) {
              <p class="muted small">
                Platform model #{{ pl.modelId }} (information only, a different target):
                {{ pl.matched }} matched of {{ pl.predictions }}, agreement {{ pct(pl.agreement) }}.
                {{ pl.note }}
              </p>
            }
            @if (sh.problems.length) {
              <ul class="list">
                @for (p of sh.problems; track $index) {
                  <li>{{ problemText(p, sh.decisions) }}</li>
                }
              </ul>
            }
          }

          @if (rec.paper; as pa) {
            <h4>Paper evidence</h4>
            <dl class="kv">
              <dt>On paper</dt>
              <dd>
                {{ pa.days.toFixed(1) }} days from
                {{ pa.fromUtc ? (pa.fromUtc | rsUtc: 'd MMM y') : '—' }} · revisions
                {{ pa.revisionIds.join(', ') || '—' }}
              </dd>
              <dt>Decisions</dt>
              <dd>
                {{
                  pa.decisions === 0
                    ? 'no decisions yet (coverage not measurable)'
                    : pa.decisions +
                      ' (' +
                      pa.scored +
                      ' scored, coverage ' +
                      pct(pa.coverage) +
                      ')'
                }}
              </dd>
              <dt>Entries</dt>
              <dd>
                {{ pa.entriesAttempted }} attempted · {{ pa.entriesRefused }} refused ·
                {{ pa.modelAbstentions }} model abstentions
              </dd>
              <dt>Paper fills</dt>
              <dd>
                {{ pa.fills }} fills · {{ pa.protectedFills }} protected ·
                {{ pa.closedTrades }} closed trades · net {{ pa.netPnL ?? '—' }}
              </dd>
              <dt>Strategies</dt>
              <dd>{{ pa.strategies.join(', ') || 'none' }}</dd>
              <dt>Assumptions</dt>
              <dd>{{ pa.executionAssumptions }}</dd>
              <dt>Verdict</dt>
              <dd>
                <span [class]="'badge badge--' + (pa.verdict === 'Pass' ? 'pass' : 'fail')">{{
                  pa.verdict
                }}</span>
              </dd>
            </dl>
            @if (pa.problems.length) {
              <ul class="list">
                @for (p of pa.problems; track $index) {
                  <li>{{ problemText(p, pa.decisions) }}</li>
                }
              </ul>
            }
          }

          @if (rec.platformLifecycle; as lc) {
            <p class="small mt">
              Platform lifecycle: <strong>{{ lc.action }}</strong>
              @if (rec.policy) {
                (policy {{ rec.policy }})
              }
              @if (lc.championRevisionId) {
                — against revision #{{ lc.championRevisionId }}
              }
              .
            </p>
          }

          @if (rec.strategies?.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Strategies affected by the switch"
            >
              <table class="tbl mt">
                <caption>
                  Strategies the switch affects (their own lifecycle is unchanged)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Strategy</th>
                    <th scope="col">Stage / status</th>
                    <th scope="col">Latest gate evaluation</th>
                    <th scope="col">Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  @for (s of rec.strategies; track s.strategyId) {
                    <tr>
                      <td>
                        <a [routerLink]="['/strategies', s.strategyId]">#{{ s.strategyId }}</a>
                        {{ s.name }}
                      </td>
                      <td>{{ s.stage }} / {{ s.status }}</td>
                      <td>
                        @if (s.latestGateEvaluation; as g) {
                          #{{ g.id }} {{ g.passed ? 'passed' : 'failed' }}
                          @if (g.backtestRunId) {
                            (backtest #{{ g.backtestRunId }})
                          }
                        } @else {
                          none
                        }
                      </td>
                      <td class="small">{{ s.evidence }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }

          @if (rec.refusals?.length) {
            <div class="banner banner--error mt" role="note">
              <strong>Refusals</strong>
              <ul class="list">
                @for (r of rec.refusals; track $index) {
                  <li>{{ r }}</li>
                }
              </ul>
            </div>
          }
        }
      </div>
    } @else {
      <p class="muted small">No qualification record.</p>
    }
  `,
})
export class QualificationRecordComponent {
  readonly record = input<QualificationRecord | null>(null);
  readonly gates = computed(() => qualificationGates(this.record()));
  readonly verdictWord: Record<string, string> = {
    pass: 'Passed',
    fail: 'Failed',
    info: 'Info',
    absent: 'Missing',
  };
  readonly pct = (v: number | null | undefined) => pctText(v);
  gateState(v: string): RkState {
    const tone = v === 'pass' ? 'ok' : v === 'fail' ? 'bad' : v === 'info' ? 'info' : 'neutral';
    return { tone, label: this.verdictWord[v] ?? v };
  }
  readonly num = (v: number | null | undefined, d = 4) => numText(v, d);
  readonly shortHash = shortHash;
  readonly problemText = evidenceProblemText;
  readonly isRollback = (rec: QualificationRecord) => recordKind(rec) === 'rollback';
}
