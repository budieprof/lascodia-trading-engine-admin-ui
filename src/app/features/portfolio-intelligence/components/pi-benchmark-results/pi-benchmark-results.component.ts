import {
  ChangeDetectionStrategy,
  Component,
  OnChanges,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import type { PagedData } from '@core/api/api.types';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { utc } from '../../model/pi-logic';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import {
  BENCHMARK_VARIANTS,
  type PortfolioBenchmarkCaseResult,
} from '../../types/pi-investigate.types';

const PAGE = 50;

/**
 * Per-case results of a portfolio judgment benchmark run (`GET benchmark/runs/{id}/results`, engine 87d57c2fd): the
 * failed cases first (filter `passed=false`, the default), then any filter of passed / family / variant. Sealing as the
 * engine applies it: every viewer gets the outcome; the expectation and failure detail only reach a PERSON (absent for a
 * service viewer — shown as "not shown to this viewer", never guessed); a case's inputs and the model's reason only when
 * `inputsVisible` (a retired case read by a person) — a sealed case's inputs are never shown here.
 */
@Component({
  selector: 'app-pi-benchmark-results',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, PanelStateComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .case {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 6px 10px;
        margin: 6px 0;
        overflow-wrap: anywhere;
      }
      .inputs {
        white-space: pre-wrap;
        border: 1px dashed var(--border);
        border-radius: 6px;
        padding: 6px;
      }
    `,
  ],
  template: `
    <section class="panel" aria-labelledby="pi-bmc-h" data-testid="pi-bmc">
      <h3 id="pi-bmc-h">Cases</h3>
      <form class="filters" (ngSubmit)="apply()" aria-label="Filter cases">
        <label>
          Outcome
          <select class="input" name="passed" [(ngModel)]="passed" data-testid="pi-bmc-passed">
            <option value="false">Failed</option>
            <option value="true">Passed</option>
            <option value="">Any</option>
          </select>
        </label>
        <label>
          Family
          <input class="input" name="family" [(ngModel)]="family" data-testid="pi-bmc-family" />
        </label>
        <label>
          Variant
          <select class="input" name="variant" [(ngModel)]="variant" data-testid="pi-bmc-variant">
            <option value="">Any</option>
            @for (v of variants; track v) {
              <option [value]="v">{{ v }}</option>
            }
          </select>
        </label>
        <button type="submit" class="btn btn-sm">Apply</button>
      </form>
      <app-rs-panel-state
        [state]="state()"
        (retry)="load()"
        [emptyText]="passed === 'false' ? 'No case failed.' : 'No case matches.'"
      />
      @for (c of rows(); track c.id) {
        <article
          class="case"
          [attr.aria-label]="c.caseKey"
          [attr.data-testid]="'pi-bmc-case-' + c.caseKey"
        >
          <p>
            <span class="pill" [class]="'pill tone-' + (c.passed ? 'ok' : 'bad')">{{
              c.passed ? 'passed' : 'failed'
            }}</span>
            <strong>{{ c.caseKey }}</strong>
            <span class="small muted">
              {{ c.familyKey }} · {{ c.variant }} · {{ c.caseState }} · {{ c.tokensUsed }} token(s)
              · {{ utc(c.recordedAtUtc) }}</span
            >
          </p>
          <p class="small">
            Chosen <code>{{ c.chosenAction ?? 'no answer' }}</code>{{
              c.chosenProvisional === null
                ? ''
                : c.chosenProvisional
                  ? ' (provisional)'
                  : ' (not provisional)'
            }}
            · expected
            @if (c.expectedAction !== null) {
              <code [attr.data-testid]="'pi-bmc-expected-' + c.caseKey">{{
                c.expectedAction
              }}</code>{{
                c.expectedProvisional === null
                  ? ''
                  : c.expectedProvisional
                    ? ' (provisional)'
                    : ' (not provisional)'
              }}
            } @else {
              <span class="muted" [attr.data-testid]="'pi-bmc-expected-' + c.caseKey"
                >not shown to this viewer</span
              >
            }
          </p>
          <p class="small">
            answered {{ yes(c.checks.answered) }} · action correct
            {{ yes(c.checks.actionCorrect) }} · provisional correct
            {{
              c.checks.provisionalCorrect === null ? 'not shown' : yes(c.checks.provisionalCorrect)
            }}
            · out of vocabulary
            {{ yes(c.checks.outOfVocabulary) }}
          </p>
          @if (c.failures; as f) {
            @if (f.length) {
              <ul class="small" [attr.data-testid]="'pi-bmc-failures-' + c.caseKey">
                @for (x of f; track $index) {
                  <li>{{ x }}</li>
                }
              </ul>
            }
          } @else if (!c.passed) {
            <p class="small muted">Failure detail is not shown to this viewer.</p>
          }
          @if (c.inputsVisible && c.inputs) {
            <details class="small" [attr.data-testid]="'pi-bmc-inputs-' + c.caseKey">
              <summary>Inputs the model was shown (retired case)</summary>
              <p><strong>Question</strong></p>
              <p class="inputs">{{ c.inputs.question }}</p>
              <p><strong>Facts</strong></p>
              <p class="inputs">{{ c.inputs.facts }}</p>
              @if (c.reason) {
                <p><strong>The model's reason (its own words)</strong></p>
                <p class="inputs">{{ c.reason }}</p>
              }
            </details>
          } @else {
            <p class="small muted" [attr.data-testid]="'pi-bmc-sealed-' + c.caseKey">
              {{
                c.caseState === 'sealed'
                  ? 'A live sealed case: its inputs are never shown here.'
                  : 'Inputs are shown only to a person.'
              }}
            </p>
          }
        </article>
      }
      @if (total() > size) {
        <div class="pager">
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="page() <= 1"
            (click)="go(page() - 1)"
          >
            Previous
          </button>
          <span class="small">Page {{ page() }} · {{ total() }} case(s)</span>
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="page() * size >= total()"
            (click)="go(page() + 1)"
          >
            Next
          </button>
        </div>
      }
    </section>
  `,
})
export class PiBenchmarkResultsComponent implements OnChanges {
  private readonly api = inject(PiInvestigateApiService);
  readonly runId = input.required<number>();
  readonly variants = BENCHMARK_VARIANTS;
  readonly utc = utc;
  readonly size = PAGE;
  passed: '' | 'true' | 'false' = 'false';
  family = '';
  variant = '';
  readonly page = signal(1);
  readonly state = signal<PanelState<PagedData<PortfolioBenchmarkCaseResult>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);

  ngOnChanges(): void {
    this.page.set(1);
    this.load();
  }

  yes(b: boolean): string {
    return b ? 'yes' : 'no';
  }

  apply(): void {
    this.page.set(1);
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  load(): void {
    this.state.set(LOADING);
    this.api
      .results(this.runId(), {
        passed: this.passed === '' ? null : this.passed === 'true',
        family: this.family.trim() || null,
        variant: this.variant || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) =>
          this.state.set(
            envelopeState(r, 'The engine refused the case results.', (d) => !d?.data?.length),
          ),
        error: (e) => this.state.set(failureState(e, 'Could not load the case results.')),
      });
  }
}
