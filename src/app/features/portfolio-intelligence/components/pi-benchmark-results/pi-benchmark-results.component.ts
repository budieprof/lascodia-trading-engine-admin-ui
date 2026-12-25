import {
  ChangeDetectionStrategy,
  Component,
  OnChanges,
  SimpleChanges,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import type { PagedData } from '@core/api/api.types';
import {
  RkChipComponent,
  RkSectionComponent,
  RkSplitViewComponent,
  num,
  utcStamp,
  type RkState,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { PiStateComponent } from '../pi-state/pi-state.component';
import { familyLabel } from '../../model/pi-investigate';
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
 *
 * Research kit v2: a dense table (outcome, case, family, variant, state, chosen vs expected, the four checks as glyph
 * chips) and the case's failures, inputs and the model's reason in a side panel / drawer. The family filter picks from
 * the families the run scored (`families`), a free box only when none were sent.
 */
@Component({
  selector: 'app-pi-benchmark-results',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RkChipComponent,
    RkSectionComponent,
    RkSplitViewComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .inputs {
        margin: 0 0 8px;
        white-space: pre-wrap;
        border: 1px dashed var(--rk-hairline-strong, var(--border));
        border-radius: 6px;
        padding: 6px 8px;
        overflow-wrap: anywhere;
        font-size: 12.5px;
      }
      .k {
        margin: 12px 0 4px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .checks {
        display: flex;
        flex-wrap: wrap;
        gap: 3px;
      }
      .key {
        font-family: var(--font-mono);
        font-size: 11.5px;
        overflow-wrap: anywhere;
      }
      .list {
        margin: 0;
        padding-left: 1.1rem;
        font-size: 12.5px;
      }
    `,
  ],
  template: `
    <rk-section
      title="Cases"
      [count]="total()"
      countNoun="cases"
      hint="Failed cases first. Select a case for its failures and — for a retired case read by a person — the inputs the model saw."
      [flush]="rows().length > 0"
      testId="pi-bmc"
    >
      <form rkToolbar class="pi-toolbar" (ngSubmit)="apply()" aria-label="Filter cases">
        <label>
          Outcome
          <select class="input" name="passed" [(ngModel)]="passed" data-testid="pi-bmc-passed">
            <option value="false">Failed</option>
            <option value="true">Passed</option>
            <option value="">Any outcome</option>
          </select>
        </label>
        <label>
          Family
          @if (families().length) {
            <select class="input" name="family" [(ngModel)]="family" data-testid="pi-bmc-family">
              <option value="">Any family</option>
              @for (f of families(); track f) {
                <option [value]="f">{{ familyLabel(f) }}</option>
              }
            </select>
          } @else {
            <input class="input" name="family" [(ngModel)]="family" data-testid="pi-bmc-family" />
          }
        </label>
        <label>
          Variant
          <select class="input" name="variant" [(ngModel)]="variant" data-testid="pi-bmc-variant">
            <option value="">Any variant</option>
            @for (v of variants; track v) {
              <option [value]="v">{{ v }}</option>
            }
          </select>
        </label>
        <button type="submit" class="btn btn-sm" data-testid="pi-bmc-filter">Filter</button>
      </form>

      <app-pi-state
        [state]="state()"
        shape="table"
        [emptyText]="
          passed === 'false' ? 'No case failed in this run.' : 'No case matches these filters.'
        "
        (retry)="load()"
      />

      @if (rows().length) {
        <rk-split-view
          [open]="selected() !== null"
          [title]="selected()?.caseKey ?? 'Case'"
          eyebrow="Benchmark case"
          testId="pi-bmc-detail"
          (closed)="selected.set(null)"
        >
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Benchmark cases table">
            <table class="rk-table" data-testid="pi-bmc-table">
              <caption class="sr-only"> Case results · times in UTC </caption>
              <thead>
                <tr>
                  <th scope="col">Outcome</th>
                  <th scope="col">Case</th>
                  <th scope="col">Family · variant</th>
                  <th scope="col">State</th>
                  <th scope="col">Chosen</th>
                  <th scope="col">Expected</th>
                  <th scope="col">Checks</th>
                  <th scope="col" class="num">Tokens</th>
                  <th scope="col">Recorded (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (c of rows(); track c.id) {
                  <tr
                    class="rk-row-link"
                    tabindex="0"
                    [class.rk-row-active]="selected()?.id === c.id"
                    [attr.aria-selected]="selected()?.id === c.id"
                    [attr.aria-label]="c.caseKey"
                    [attr.data-testid]="'pi-bmc-case-' + c.caseKey"
                    (click)="selected.set(c)"
                    (keydown.enter)="selected.set(c)"
                  >
                    <td>
                      <rk-chip
                        [tone]="c.passed ? 'ok' : 'bad'"
                        size="sm"
                        [label]="c.passed ? 'passed' : 'failed'"
                      />
                    </td>
                    <td class="key">{{ c.caseKey }}</td>
                    <td class="small">
                      {{ familyLabel(c.familyKey) }}
                      <div class="muted">{{ c.variant }}</div>
                    </td>
                    <td><rk-chip tone="neutral" size="sm" [label]="c.caseState" /></td>
                    <td class="small">
                      <code>{{ c.chosenAction ?? 'no answer' }}</code>{{
                        prov(c.chosenProvisional)
                      }}
                    </td>
                    <td class="small">
                      @if (c.expectedAction !== null) {
                        <code [attr.data-testid]="'pi-bmc-expected-' + c.caseKey">{{
                          c.expectedAction
                        }}</code>{{ prov(c.expectedProvisional) }}
                      } @else {
                        <span class="muted" [attr.data-testid]="'pi-bmc-expected-' + c.caseKey"
                          >not shown to this viewer</span
                        >
                      }
                    </td>
                    <td>
                      <span class="checks">
                        <rk-chip [state]="check('Answered', c.checks.answered)" size="sm" />
                        <rk-chip [state]="check('Action', c.checks.actionCorrect)" size="sm" />
                        <rk-chip
                          [state]="check('Provisional', c.checks.provisionalCorrect)"
                          size="sm"
                        />
                        <rk-chip
                          [state]="check('In vocabulary', !c.checks.outOfVocabulary)"
                          size="sm"
                        />
                      </span>
                    </td>
                    <td class="num">{{ num(c.tokensUsed) }}</td>
                    <td class="small">{{ stamp(c.recordedAtUtc) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <div rkDetail>
            @if (selected(); as c) {
              <p class="small">
                <rk-chip
                  [tone]="c.passed ? 'ok' : 'bad'"
                  size="sm"
                  [label]="c.passed ? 'passed' : 'failed'"
                />
                {{ familyLabel(c.familyKey) }} · {{ c.variant }} · {{ c.caseState }}
              </p>
              <p class="k">Failures</p>
              @if (c.failures; as f) {
                @if (f.length) {
                  <ul class="list" [attr.data-testid]="'pi-bmc-failures-' + c.caseKey">
                    @for (x of f; track $index) {
                      <li>{{ x }}</li>
                    }
                  </ul>
                } @else {
                  <p class="small muted">None.</p>
                }
              } @else if (!c.passed) {
                <p class="small muted">Failure detail is not shown to this viewer.</p>
              } @else {
                <p class="small muted">None.</p>
              }
              <p class="k">Inputs</p>
              @if (c.inputsVisible && c.inputs) {
                <div [attr.data-testid]="'pi-bmc-inputs-' + c.caseKey">
                  <p class="small muted"
                    >Inputs the model was shown (retired case) — shown as stored.</p
                  >
                  <p class="small"><strong>Question</strong></p>
                  <p class="inputs">{{ c.inputs.question }}</p>
                  <p class="small"><strong>Facts</strong></p>
                  <p class="inputs">{{ c.inputs.facts }}</p>
                  @if (c.reason) {
                    <p class="small"><strong>The model's reason (its own words)</strong></p>
                    <p class="inputs">{{ c.reason }}</p>
                  }
                </div>
              } @else {
                <p class="small muted" [attr.data-testid]="'pi-bmc-sealed-' + c.caseKey">
                  {{
                    c.caseState === 'sealed'
                      ? 'A live sealed case: its inputs are never shown here.'
                      : 'Inputs are shown only to a person.'
                  }}
                </p>
              }
            }
          </div>
        </rk-split-view>
      }
      <div rkFooter class="pager" data-testid="pi-bmc-pager">
        @if (total() > 0) {
          @if (total() > size) {
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="go(page() - 1)"
            >
              Previous
            </button>
          }
          <span class="small">Showing {{ from() }}–{{ to() }} of {{ num(total()) }} cases</span>
          @if (total() > size) {
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() * size >= total()"
              (click)="go(page() + 1)"
            >
              Next
            </button>
          }
        }
      </div>
    </rk-section>
  `,
})
export class PiBenchmarkResultsComponent implements OnChanges {
  private readonly api = inject(PiInvestigateApiService);
  readonly runId = input.required<number>();
  /** The families the run scored (its `byFamily` keys): the family filter picks from them. */
  readonly families = input<readonly string[]>([]);
  readonly variants = BENCHMARK_VARIANTS;
  readonly familyLabel = familyLabel;
  readonly num = num;
  readonly size = PAGE;
  passed: '' | 'true' | 'false' = 'false';
  family = '';
  variant = '';
  readonly page = signal(1);
  readonly selected = signal<PortfolioBenchmarkCaseResult | null>(null);
  readonly state = signal<PanelState<PagedData<PortfolioBenchmarkCaseResult>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);
  readonly from = computed(() => (this.total() ? (this.page() - 1) * PAGE + 1 : 0));
  readonly to = computed(() => (this.page() - 1) * PAGE + this.rows().length);

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['runId']) return;
    this.page.set(1);
    this.load();
  }

  yes(b: boolean): string {
    return b ? 'yes' : 'no';
  }

  prov(p: boolean | null): string {
    return p === null ? '' : p ? ' (provisional)' : ' (not provisional)';
  }

  /** A check as a glyph chip: met / not met / not shown (a null check is withheld from this viewer). */
  check(label: string, v: boolean | null): RkState {
    if (v === null) return { tone: 'hidden', label: `${label}: not shown` };
    return v ? { tone: 'ok', label } : { tone: 'bad', label: `${label}: no` };
  }

  stamp(iso: string | null): string {
    return utcStamp(iso);
  }

  /** Filter the cases to one family (the run page's per-family bars are these filters); any outcome. */
  showFamily(family: string): void {
    this.family = family;
    this.passed = '';
    this.apply();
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
    this.selected.set(null);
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
