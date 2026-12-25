import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import type { ResearchStudyRun } from '../../research-studio.types';
import { fmt, pct, signed } from '../../research-studio.logic';
import { trialDeltas } from '../../model/run-watch';
import { STAGE_INFO, runStage } from '../../model/study-status';
import { StudioUtcPipe } from '../studio-pipes';

/**
 * The comparison panel (plan §1 "keeps the previous result visible while a new run is executing"): the baseline
 * run's candidates stay on screen, the executing run's candidates fill in beside them as they complete, and each
 * pair shows its difference — with a link to the paired `/compare` of the two trials.
 */
@Component({
  selector: 'app-rs-run-comparison',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe],
  template: `
    <section class="cmp" aria-labelledby="rs-runcmp-title">
      <header class="head">
        <h4 id="rs-runcmp-title">
          Baseline run #{{ baseline().id }} (rev {{ baseline().revisionNumber }}) vs run #{{
            current().id
          }}
          (rev {{ current().revisionNumber }})
        </h4>
        <span [class]="'chip chip--' + current().status"
          >{{ current().status }}
          @if (running()) {
            · {{ current().progressDone }}/{{ current().progressTotal }}
          }
        </span>
      </header>
      <p class="muted small">
        {{ stageLabel() }} · baseline completed
        {{ baseline().completedAtUtc | rsUtc: 'd MMM y, HH:mm' }}.
        @if (running()) {
          The baseline stays here while the new run executes; its candidates appear as they finish.
        }
        @if (pinned()) {
          Pinned baseline.
        }
      </p>
      <!-- Never wider than its card: the table scrolls inside its own region (it had no wrapper). -->
      <div
        class="wrap"
        tabindex="0"
        role="region"
        aria-label="Baseline and new run candidates table"
      >
        <table class="tbl">
          <caption class="sr-only"> Candidates of both runs, paired by key </caption>
          <thead>
            <tr>
              <th scope="col">Candidate</th>
              <th scope="col" class="num">Brier, 0–1 (baseline → new)</th>
              <th scope="col" class="num">Δ Brier (lower is better)</th>
              <th scope="col" class="num">Skill, % vs baseline (baseline → new)</th>
              <th scope="col" class="num">Δ skill (pp)</th>
              <th scope="col" class="num">Δ AUC</th>
              <th scope="col"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            @for (d of deltas(); track d.key) {
              <tr>
                <th scope="row">
                  {{ d.key }}
                  @if (d.reused) {
                    <span class="tag">same fit</span>
                  }
                </th>
                <td class="num">
                  {{ fmt(d.baseline?.pooledBrier ?? null, 5) }} →
                  {{
                    d.current ? fmt(d.current.pooledBrier, 5) : running() ? 'pending…' : 'not run'
                  }}
                </td>
                <td class="num" [class]="tone(d.brierDelta, true)">{{
                  signed(d.brierDelta, 5)
                }}</td>
                <td class="num">
                  {{ pct(d.baseline?.pooledBrierSkill ?? null, 2) }} →
                  {{ d.current ? pct(d.current.pooledBrierSkill, 2) : '…' }}
                </td>
                <td class="num" [class]="tone(d.skillDelta, false)">
                  {{
                    d.skillDelta === null
                      ? '—'
                      : (d.skillDelta * 100 > 0 ? '+' : '') +
                        (d.skillDelta * 100).toFixed(2) +
                        ' pp'
                  }}
                </td>
                <td class="num">{{ signed(d.aucDelta, 3) }}</td>
                <td>
                  @if (d.baseline && d.current) {
                    <button
                      type="button"
                      class="link"
                      (click)="
                        compareTrials.emit({ controlId: d.baseline.id, candidateId: d.current.id })
                      "
                    >
                      Paired compare
                    </button>
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="7" class="muted">No candidates yet.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="muted small">
        Δ = new − baseline; for Brier, negative is better. Differences across revisions may also
        reflect changed data or folds — use the paired comparison for a verdict on common rows.
      </p>
      <div class="actions">
        @if (!pinned()) {
          <button type="button" class="link" (click)="pin.emit(baseline().id)">
            Pin this baseline
          </button>
        } @else {
          <button type="button" class="link" (click)="pin.emit(null)">Unpin</button>
        }
      </div>
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .wrap {
        overflow-x: auto;
        max-width: 100%;
        contain: inline-size;
      }
      .wrap:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .cmp {
        border: 1px dashed var(--accent, #0071e3);
        border-radius: 10px;
        padding: 10px;
        margin: 8px 0;
        font-size: 0.84rem;
      }
      .head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      h4 {
        margin: 0;
        font-size: 0.9rem;
      }
      .chip {
        font-size: 0.72rem;
        padding: 1px 8px;
        border-radius: 999px;
        border: 1px solid var(--border);
      }
      .chip--Running,
      .chip--Queued {
        color: var(--accent, #0071e3);
        border-color: var(--accent, #0071e3);
      }
      .chip--Completed {
        color: var(--profit);
        border-color: var(--profit);
      }
      .chip--Failed {
        color: var(--loss);
        border-color: var(--loss);
      }
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: 0.78rem;
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.8rem;
        font-variant-numeric: tabular-nums;
      }
      .tbl th,
      .tbl td {
        text-align: left;
        padding: 3px 6px;
        border-bottom: 1px solid var(--border);
      }
      .better {
        color: var(--profit);
      }
      .worse {
        color: var(--loss);
      }
      .tag {
        font-size: 0.7rem;
        border: 1px solid var(--border);
        border-radius: 999px;
        padding: 0 5px;
        color: var(--text-tertiary);
      }
      .link {
        background: none;
        border: none;
        color: var(--accent, #0071e3);
        cursor: pointer;
        padding: 0;
        font-size: 0.8rem;
      }
      .actions {
        margin-top: 4px;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
    `,
  ],
})
export class RunComparisonComponent {
  readonly fmt = fmt;
  readonly pct = pct;
  readonly signed = signed;

  readonly baseline = input.required<ResearchStudyRun>();
  readonly current = input.required<ResearchStudyRun>();
  readonly pinned = input(false);
  readonly compareTrials = output<{ controlId: number; candidateId: number }>();
  readonly pin = output<number | null>();

  readonly running = computed(
    () => this.current().status === 'Queued' || this.current().status === 'Running',
  );
  readonly deltas = computed(() => trialDeltas(this.baseline().trials, this.current().trials));
  readonly stageLabel = computed(() => STAGE_INFO[runStage(this.current())].label);

  tone(d: number | null, lowerIsBetter: boolean): string {
    if (d == null || d === 0) return '';
    return (lowerIsBetter ? d < 0 : d > 0) ? 'better' : 'worse';
  }
}
