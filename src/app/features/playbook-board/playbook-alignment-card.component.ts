import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { ApiService } from '@core/api/api.service';

import {
  type AlignmentTable,
  type PlaybookAlignmentReport,
  parseAlignmentTable,
  reportAgeDays,
} from './playbook-alignment.model';

interface ShownReport {
  report: PlaybookAlignmentReport;
  table: AlignmentTable | null;
  ageDays: number;
}

/**
 * The weekly alignment report under the board: how closely the LLM Playbook indicator followed the live Patient
 * Trader per symbol (engine `GET research/playbook-alignment`; computed on the production host every Monday by the
 * research harness, which also raises the PlaybookAlignmentDrift alert). Hidden while no report exists.
 */
@Component({
  selector: 'app-playbook-alignment-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  template: `
    @for (r of reports(); track r.report.symbol) {
      <section
        class="align-card"
        [class.drift]="r.report.alerts.length > 0"
        data-testid="alignment-card"
      >
        <header>
          <h3>Playbook vs the live analyst — {{ r.report.symbol }}</h3>
          <span
            class="when"
            [class.stale]="r.ageDays > 8"
            title="The report is computed every Monday at 06:17 on the production host (launchd com.lascodia.llm-align-weekly)."
          >
            weekly report · {{ r.report.reportedAtUtc | date: 'dd MMM yyyy HH:mm' : 'UTC' }} UTC
            @if (r.ageDays > 8) {
              · {{ r.ageDays }} days old: the weekly job may have stopped
            }
          </span>
        </header>
        @if (r.report.alerts.length) {
          <p class="alert" role="alert">⚠ Drift: {{ r.report.alerts.join('; ') }}</p>
        } @else {
          <p class="ok">
            ✓ Within the thresholds (fills with the analyst ≥ 80%, its side covered ≥ 85%, the
            playbook's side shared ≥ 80%, over 30 days).
          </p>
        }
        @if (r.table; as t) {
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  @for (h of t.header; track $index) {
                    <th>{{ h }}</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of t.rows; track $index) {
                  <tr>
                    @for (c of row; track $index) {
                      <td>{{ c }}</td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    }
  `,
  styles: [
    `
      .align-card {
        margin: 16px 0;
        padding: 12px 16px;
        border: 1px solid var(--border, #2a2e39);
        border-radius: 8px;
      }
      .align-card.drift {
        border-color: var(--danger, #f23645);
      }
      header {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 16px;
        align-items: baseline;
      }
      h3 {
        margin: 0;
        font-size: 15px;
      }
      .when {
        opacity: 0.7;
        font-size: 12px;
      }
      .when.stale {
        color: var(--warning, #ff9800);
        opacity: 1;
      }
      .alert {
        color: var(--danger, #f23645);
        margin: 8px 0;
      }
      .ok {
        opacity: 0.8;
        margin: 8px 0;
        font-size: 13px;
      }
      .table-wrap {
        overflow-x: auto;
      }
      table {
        border-collapse: collapse;
        font-size: 12px;
      }
      th,
      td {
        padding: 3px 10px;
        text-align: right;
        white-space: nowrap;
      }
      th:first-child,
      td:first-child {
        text-align: left;
      }
      tbody tr:nth-child(odd) {
        background: rgba(127, 127, 127, 0.06);
      }
    `,
  ],
})
export class PlaybookAlignmentCardComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly destroyRef = inject(DestroyRef);
  readonly reports = signal<ShownReport[]>([]);

  ngOnInit(): void {
    this.api
      .getEnvelope<PlaybookAlignmentReport[]>('/research/playbook-alignment', { silent: true })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list) =>
          this.reports.set(
            (Array.isArray(list) ? list : []).map((report) => ({
              report: { ...report, alerts: report.alerts ?? [] },
              table: parseAlignmentTable(report.markdown),
              ageDays: reportAgeDays(report.reportedAtUtc),
            })),
          ),
        // an engine without the endpoint, or no permission: the board stands without the card
        error: () => this.reports.set([]),
      });
  }
}
