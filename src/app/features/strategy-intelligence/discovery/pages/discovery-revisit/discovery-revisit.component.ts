import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import {
  RkChipComponent,
  RkFactGridComponent,
  RkSectionComponent,
  type RkFact,
  type RkState,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { DqStateComponent } from '../../components/dq-state/dq-state.component';
import { BASIS_LABEL } from '../../model/discovery-logic';
import { BASIS_SHORT, basisState, cleanQuery } from '../../model/discovery-view';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type { DiscoveryRevisitCheck } from '../../types/discovery.types';

const RI = '/research-studio/intelligence';

/**
 * The Revisit admission rule as a dry run (`GET revisits/check`, writes nothing): would a question re-asking ENDED
 * investigation N be admitted now, with an optional control and corrected assumption? Each basis (new data, corrected
 * assumption, materially different control) is shown verified or failed with the engine's evidence, and the result
 * echoes what it was checked with. `?prior=&control=&corrected=` pre-fills the form and runs the check when `prior` is
 * present (Outcomes, Admission and Reopens link here); Check writes them back to the URL.
 */
@Component({
  selector: 'app-discovery-revisit',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RkChipComponent,
    RkFactGridComponent,
    RkSectionComponent,
    DqStateComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../discovery-lists.scss'],
  template: `
    <div class="stack">
      <rk-section
        title="Dry run of the Revisit rule"
        hint="Would re-asking an ended investigation be admitted now? Nothing is created, admitted or charged."
        testId="dq-rv"
      >
        <form class="form" (ngSubmit)="check()" aria-label="Check a revisit">
          <label class="field">
            <span>Prior investigation id (ended)</span>
            <input
              class="input"
              name="prior"
              inputmode="numeric"
              [(ngModel)]="prior"
              data-testid="dq-rv-prior"
              aria-describedby="dq-rv-problem"
            />
          </label>
          <label class="field wide">
            <span>Control (optional) — what the new attempt does differently</span>
            <textarea
              class="input"
              name="control"
              rows="3"
              maxlength="1000"
              [(ngModel)]="control"
              data-testid="dq-rv-control"
            ></textarea>
          </label>
          <label class="field">
            <span>Corrected assumption (optional, e.g. finding:12)</span>
            <input
              class="input"
              name="corr"
              maxlength="200"
              [(ngModel)]="corrected"
              data-testid="dq-rv-corrected"
            />
            @if (correctedFinding(); as f) {
              <a class="small" [routerLink]="[ri + '/findings', f]">finding #{{ f }}</a>
            }
          </label>
          <div class="actions">
            <button type="submit" class="btn btn-sm btn-primary" data-testid="dq-rv-check"
              >Check</button
            >
            <span id="dq-rv-problem" class="problem" role="alert">{{ problem() ?? '' }}</span>
          </div>
        </form>
      </rk-section>

      <dq-state [state]="state()" skeleton="facts" [count]="4" what="the check" (retry)="check()" />
      @if (result(); as r) {
        <rk-section
          title="Result"
          [hint]="'Checked ' + stampSent() + ' — the rule as it stands now.'"
          [tone]="r.wouldAdmit ? 'ok' : 'info'"
          testId="dq-rv-result"
        >
          <ng-container rkTitleAfter>
            <span data-testid="dq-rv-verdict"><rk-chip [state]="verdict(r)" /></span>
          </ng-container>
          <div class="detail">
            <rk-fact-grid [facts]="facts(r)" [columns]="2" />
            @if (!r.priorEnded) {
              <p class="notice notice--warn" role="note">
                The prior investigation has not ended: re-asking it is not a Revisit yet.
              </p>
            }
            @if (r.refusalReason) {
              <p class="notice notice--info" role="note" data-testid="dq-rv-refusal">
                <strong>Would be refused:</strong> {{ r.refusalReason }}
              </p>
            }
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Bases checked table">
              <table class="rk-table">
                <caption class="sr-only">
                  Each basis verified or failed with the engine's evidence
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Basis</th>
                    <th scope="col">State</th>
                    <th scope="col">Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  @for (b of r.bases; track b.basis) {
                    <tr [attr.data-testid]="'dq-rv-basis-' + b.basis">
                      <th scope="row" [attr.title]="rule(b.basis)">{{ short(b.basis) }}</th>
                      <td><rk-chip [state]="basis(b.verified)" size="sm" /></td>
                      <td class="wrap-cell">{{ b.evidence }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="3" class="muted">No basis evaluated.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
        </rk-section>
      }
    </div>
  `,
  styles: [
    `
      .form {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
        gap: 10px 12px;
        align-items: end;
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 11.5px;
        color: var(--text-secondary);
        min-width: 0;
      }
      .field.wide {
        grid-column: 1 / -1;
      }
      .field textarea {
        font-family: inherit;
        font-size: 13px;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
    `,
  ],
})
export class DiscoveryRevisitPageComponent implements OnInit {
  private readonly api = inject(DiscoveryApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly ri = RI;
  readonly basis = basisState;
  prior = '';
  control = '';
  corrected = '';
  /** What the shown result was checked with (echoed, client-side). */
  private readonly sent = signal<{
    prior: number;
    control: string | null;
    corrected: string | null;
    at: string;
  } | null>(null);
  readonly problem = signal<string | null>(null);
  readonly state = signal<PanelState<DiscoveryRevisitCheck>>(IDLE);
  readonly result = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly stampSent = computed(() => {
    const s = this.sent();
    return s ? new Date(s.at).toISOString().slice(11, 16) + ' UTC' : '';
  });

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    this.prior = q.get('prior') ?? '';
    this.control = q.get('control') ?? '';
    this.corrected = q.get('corrected') ?? '';
    if (this.prior) this.check(false);
  }

  correctedFinding(): number | null {
    const m = /^finding:(\d+)$/.exec(this.corrected.trim());
    return m ? positiveId(m[1]) : null;
  }

  verdict(r: DiscoveryRevisitCheck): RkState {
    return r.wouldAdmit
      ? { tone: 'ok', label: 'Would be admitted' }
      : { tone: 'info', label: 'Would be refused', hint: 'A result: no basis is verified.' };
  }

  facts(r: DiscoveryRevisitCheck): RkFact[] {
    const s = this.sent();
    return [
      {
        label: 'Prior investigation',
        value: `investigation #${r.priorInvestigationId}`,
        route: [RI + '/investigations', r.priorInvestigationId],
      },
      { label: 'Prior ended', value: r.priorEnded ? 'yes' : 'no' },
      {
        label: 'Checked control',
        value: s?.control ?? null,
        empty: 'none given',
        testId: 'dq-rv-sent-control',
      },
      {
        label: 'Checked assumption',
        value: s?.corrected ?? null,
        empty: 'none given',
        mono: true,
        testId: 'dq-rv-sent-corrected',
      },
    ];
  }

  short(b: string): string {
    return BASIS_SHORT[b] ?? b;
  }

  rule(b: string): string {
    return BASIS_LABEL[b] ?? b;
  }

  check(writeUrl = true): void {
    const id = positiveId(this.prior.trim());
    if (id === null) {
      this.problem.set('Name the ended investigation (a positive whole number).');
      return;
    }
    this.problem.set(null);
    const control = this.control.trim() || null;
    const corrected = this.corrected.trim() || null;
    if (writeUrl)
      void this.router.navigate([], {
        queryParams: cleanQuery({ prior: id, control, corrected }),
        replaceUrl: true,
      });
    this.state.set(LOADING);
    this.api
      .revisitCheck({ priorInvestigationId: id, control, correctedAssumption: corrected })
      .subscribe({
        next: (r) => {
          this.sent.set({ prior: id, control, corrected, at: new Date().toISOString() });
          this.state.set(envelopeState(r, 'The engine refused the check.'));
        },
        error: (e) => this.state.set(failureState(e, 'Could not run the check.')),
      });
  }
}
