import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ApiService } from '@core/api/api.service';
import type { ResponseData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';

import type { ChartSelection } from '../chart-lab.contracts';
import {
  DESIGN_RECORD_PATH,
  DESIGN_RECORD_PERMISSION,
  FEASIBILITY_KEYS,
  FEASIBILITY_LABELS,
  checkWords,
  designRequest,
  emptyDraft,
  readAnswer,
  scopeOf,
  statusWords,
  unseparatedRivals,
  utcText,
  validateDesign,
  type DesignCheckDto,
  type DesignDraft,
  type DesignRefusal,
  type FieldError,
  type RecordedDesign,
  type RecordedDesignDto,
} from './design-record.logic';

/** The recorded design as the form shows it. */
interface Recorded {
  design: RecordedDesign;
  message: string | null;
  checks: DesignCheckDto[];
}

/**
 * P2-E · "Record a design for this question": a person writes the seven answers of an RI design record (ri-design/1)
 * and the engine records, judges and sets its status in ONE call (`POST research-intelligence/designs`,
 * `intel.register`). The scope is the chart selection: development data already seen. Nothing here runs anything.
 */
@Component({
  selector: 'app-chart-lab-design-record',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ConfirmDialogComponent],
  template: `
    <section class="dr" data-testid="chart-lab-design-record">
      @if (!canRecord()) {
        <p class="dr-note" data-testid="chart-lab-design-record-needs">Needs intel.register</p>
      } @else if (!questionId()) {
        <p class="dr-note" data-testid="chart-lab-design-record-no-question">
          Record or pick a question first
        </p>
      } @else if (!open()) {
        <button
          type="button"
          class="btn btn-secondary"
          data-testid="chart-lab-design-record-open"
          (click)="open.set(true)"
        >
          Record a design for this question
        </button>
      } @else {
        <form
          class="dr-form"
          data-testid="chart-lab-design-record-form"
          (submit)="$event.preventDefault()"
        >
          <p class="dr-lead">
            Question #{{ questionId() }}. You write the hypothesis and the test; the engine judges
            the record and sets its status. This records research intent and runs nothing.
          </p>

          <fieldset>
            <legend>Scope: development data, already seen</legend>
            @if (scope(); as s) {
              <p class="dr-scope" data-testid="chart-lab-design-scope">
                {{ s.symbol }} · {{ s.timeframe }} · {{ utc(s.fromUtc) }} → {{ utc(s.toUtc) }} (data
                cutoff)
              </p>
            } @else {
              <p class="dr-err">Select a window on the chart first</p>
            }
            @for (f of errsOf('scope'); track f) {
              <p class="dr-err">{{ f }}</p>
            }
          </fieldset>

          <fieldset>
            <legend>Hypothesis</legend>
            <label
              >Title
              <input
                name="title"
                data-testid="chart-lab-design-title"
                [(ngModel)]="d.title"
                maxlength="300"
              />
            </label>
            @if (err('title'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
            <label
              >Mechanism (the hypothesis: why would the effect exist?)
              <textarea
                name="mechanism"
                data-testid="chart-lab-design-mechanism"
                rows="2"
                [(ngModel)]="d.mechanism"
                maxlength="2000"
              ></textarea>
            </label>
            @if (err('mechanism'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
          </fieldset>

          <fieldset>
            <legend>Decision</legend>
            <label
              >Action that could change
              <textarea
                name="decisionAction"
                data-testid="chart-lab-design-decision-action"
                rows="2"
                [(ngModel)]="d.decisionAction"
              ></textarea>
            </label>
            @if (err('decision.action'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
            <label
              >Current default (what happens if nothing is learned)
              <textarea
                name="currentDefault"
                data-testid="chart-lab-design-decision-default"
                rows="2"
                [(ngModel)]="d.currentDefault"
              ></textarea>
            </label>
            @if (err('decision.currentDefault'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
          </fieldset>

          <fieldset>
            <legend>Precedent</legend>
            <div class="dr-row">
              <label class="dr-inline">
                <input
                  type="radio"
                  name="precedentMode"
                  value="none"
                  data-testid="chart-lab-design-precedent-none"
                  [(ngModel)]="d.precedentMode"
                />
                No precedent applies
              </label>
              <label class="dr-inline">
                <input
                  type="radio"
                  name="precedentMode"
                  value="prior"
                  data-testid="chart-lab-design-precedent-prior"
                  [(ngModel)]="d.precedentMode"
                />
                A prior experiment
              </label>
            </div>
            @if (d.precedentMode === 'prior') {
              <div class="dr-row">
                <label
                  >Key
                  <input
                    name="precedentKey"
                    data-testid="chart-lab-design-precedent-key"
                    [(ngModel)]="d.precedentKey"
                  />
                </label>
                <label
                  >or descriptor id
                  <input
                    name="precedentDescriptorId"
                    inputmode="numeric"
                    data-testid="chart-lab-design-precedent-descriptor"
                    [(ngModel)]="d.precedentDescriptorId"
                  />
                </label>
              </div>
              @if (err('precedent.key'); as m) {
                <span class="dr-err">{{ m }}</span>
              }
              @if (err('precedent.descriptorId'); as m) {
                <span class="dr-err">{{ m }}</span>
              }
              <label
                >Smallest material difference from it
                <textarea
                  name="smd"
                  data-testid="chart-lab-design-precedent-difference"
                  rows="2"
                  [(ngModel)]="d.smallestMaterialDifference"
                ></textarea>
              </label>
              @if (err('precedent.smallestMaterialDifference'); as m) {
                <span class="dr-err">{{ m }}</span>
              }
            } @else {
              <label
                >Why no precedent applies
                <textarea
                  name="noPrecedentReason"
                  data-testid="chart-lab-design-precedent-reason"
                  rows="2"
                  [(ngModel)]="d.noPrecedentReason"
                ></textarea>
              </label>
              @if (err('precedent.noPrecedentReason'); as m) {
                <span class="dr-err">{{ m }}</span>
              }
            }
          </fieldset>

          <fieldset>
            <legend>Rivals (1–8)</legend>
            @for (r of d.rivals; track $index; let i = $index) {
              <div class="dr-item">
                <label
                  >Rival {{ i + 1 }}: explanation
                  <textarea
                    [name]="'rivalExp' + i"
                    [attr.data-testid]="'chart-lab-design-rival-' + i + '-explanation'"
                    rows="2"
                    [(ngModel)]="r.explanation"
                  ></textarea>
                </label>
                @if (err('rivals[' + i + '].explanation'); as m) {
                  <span class="dr-err">{{ m }}</span>
                }
                <label
                  >What it predicts if the mechanism is absent
                  <textarea
                    [name]="'rivalPred' + i"
                    [attr.data-testid]="'chart-lab-design-rival-' + i + '-prediction'"
                    rows="2"
                    [(ngModel)]="r.prediction"
                  ></textarea>
                </label>
                @if (err('rivals[' + i + '].predictionIfMechanismAbsent'); as m) {
                  <span class="dr-err">{{ m }}</span>
                }
                @if (unseparated().includes(i)) {
                  <span class="dr-warn"
                    >Predicts what the hypothesis predicts: the record would be Dormant.</span
                  >
                }
                @if (d.rivals.length > 1) {
                  <button
                    type="button"
                    class="btn btn-secondary dr-small"
                    (click)="d.rivals.splice(i, 1)"
                    >Remove</button
                  >
                }
              </div>
            }
            @if (d.rivals.length < 8) {
              <button
                type="button"
                class="btn btn-secondary dr-small"
                data-testid="chart-lab-design-rival-add"
                (click)="d.rivals.push({ explanation: '', prediction: '' })"
                >Add a rival</button
              >
            }
            @if (err('rivals'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
          </fieldset>

          <fieldset>
            <legend>Discriminating observation</legend>
            <label
              >Observation
              <textarea
                name="observation"
                data-testid="chart-lab-design-observation"
                rows="2"
                [(ngModel)]="d.observation"
              ></textarea>
            </label>
            @if (err('discriminating.observation'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
            <label
              >Falsifier
              <textarea
                name="falsifier"
                data-testid="chart-lab-design-falsifier"
                rows="2"
                [(ngModel)]="d.falsifier"
              ></textarea>
            </label>
            @if (err('discriminating.falsifier'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
            <label
              >What the hypothesis predicts for it
              <textarea
                name="mechanismPrediction"
                data-testid="chart-lab-design-mechanism-prediction"
                rows="2"
                [(ngModel)]="d.mechanismPrediction"
              ></textarea>
            </label>
            @if (err('discriminating.mechanismPrediction'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
            <label
              >Cheapest control that separates it from its strongest rival
              <textarea
                name="cheapestControl"
                data-testid="chart-lab-design-cheapest-control"
                rows="2"
                [(ngModel)]="d.cheapestControl"
              ></textarea>
            </label>
            @if (err('discriminating.cheapestControl'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
          </fieldset>

          <fieldset>
            <legend>Feasibility</legend>
            @for (k of feasibilityKeys; track k) {
              <div class="dr-item">
                <div class="dr-row">
                  <label
                    >{{ feasibilityLabels[k] }}
                    <select
                      [name]="'feas-' + k"
                      [attr.data-testid]="'chart-lab-design-feasibility-' + k"
                      [(ngModel)]="d.feasibility[k].available"
                    >
                      <option value="">Choose…</option>
                      <option value="yes">Available</option>
                      <option value="no">Not available</option>
                    </select>
                  </label>
                </div>
                @if (err('feasibility.' + k + '.available'); as m) {
                  <span class="dr-err">{{ m }}</span>
                }
                <label
                  >Note
                  <input
                    [name]="'feasNote-' + k"
                    [attr.data-testid]="'chart-lab-design-feasibility-' + k + '-note'"
                    [(ngModel)]="d.feasibility[k].note"
                  />
                </label>
                @if (err('feasibility.' + k + '.note'); as m) {
                  <span class="dr-err">{{ m }}</span>
                }
              </div>
            }
            <div class="dr-row">
              <label
                >Independent units (optional)
                <input
                  name="independentUnits"
                  inputmode="numeric"
                  [(ngModel)]="d.independentUnits"
                />
              </label>
              <label
                >Waits for (optional, comma separated)
                <input
                  name="requires"
                  placeholder="opportunity-stream, dataset:…"
                  [(ngModel)]="d.requires"
                />
              </label>
            </div>
            @if (err('feasibility.independentUnits'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
            @if (err('feasibility.requires'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
            <label
              >Eligible data (optional)
              <textarea name="eligibleData" rows="2" [(ngModel)]="d.eligibleData"></textarea>
            </label>
            @if (err('feasibility.eligibleData'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
          </fieldset>

          <fieldset>
            <legend>Cost of learning</legend>
            <div class="dr-row">
              <label
                >Compute seconds
                <input
                  name="computeSeconds"
                  inputmode="decimal"
                  data-testid="chart-lab-design-compute-seconds"
                  [(ngModel)]="d.computeSeconds"
                />
              </label>
              <label
                >LLM tokens
                <input
                  name="llmTokens"
                  inputmode="numeric"
                  data-testid="chart-lab-design-llm-tokens"
                  [(ngModel)]="d.llmTokens"
                />
              </label>
              <label
                >Exposure buckets
                <input
                  name="exposureBuckets"
                  inputmode="numeric"
                  data-testid="chart-lab-design-exposure-buckets"
                  [(ngModel)]="d.exposureBuckets"
                />
              </label>
            </div>
            @if (err('cost.computeSeconds'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
            @if (err('cost.llmTokens'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
            @if (err('cost.exposureBuckets'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
            <label
              >Cheaper step considered first
              <textarea
                name="cheaperFirst"
                data-testid="chart-lab-design-cheaper-first"
                rows="2"
                [(ngModel)]="d.cheaperFirst"
              ></textarea>
            </label>
            @if (err('cost.cheaperFirst'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
          </fieldset>

          <fieldset>
            <legend>Decision rule (frozen with the record)</legend>
            <label
              >Primary comparison
              <textarea
                name="primaryComparison"
                data-testid="chart-lab-design-primary-comparison"
                rows="2"
                [(ngModel)]="d.primaryComparison"
              ></textarea>
            </label>
            @if (err('rule.primaryComparison'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
            <div class="dr-row">
              <label
                >Useful effect
                <input
                  name="usefulEffect"
                  data-testid="chart-lab-design-useful-effect"
                  [(ngModel)]="d.usefulEffect"
                />
              </label>
              <label
                >Uncertainty method
                <input
                  name="uncertaintyMethod"
                  data-testid="chart-lab-design-uncertainty"
                  [(ngModel)]="d.uncertaintyMethod"
                />
              </label>
            </div>
            @if (err('rule.usefulEffect'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
            @if (err('rule.uncertaintyMethod'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
            <label
              >Search allowance (a count, e.g. "at most 100 attempts")
              <input
                name="searchAllowance"
                data-testid="chart-lab-design-search-allowance"
                [(ngModel)]="d.searchAllowance"
              />
            </label>
            @for (m of errsOf('rule.searchAllowance'); track m) {
              <span class="dr-err">{{ m }}</span>
            }
            <label
              >Stopping rule
              <input
                name="stoppingRule"
                data-testid="chart-lab-design-stopping-rule"
                [(ngModel)]="d.stoppingRule"
              />
            </label>
            @if (err('rule.stoppingRule'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
            @for (o of d.outcomes; track $index; let i = $index) {
              <div class="dr-row dr-item">
                <label
                  >If
                  <input
                    [name]="'outIf' + i"
                    [attr.data-testid]="'chart-lab-design-outcome-' + i + '-if'"
                    [(ngModel)]="o.if"
                  />
                </label>
                <label
                  >then
                  <input
                    [name]="'outAct' + i"
                    [attr.data-testid]="'chart-lab-design-outcome-' + i + '-action'"
                    [(ngModel)]="o.action"
                  />
                </label>
                @if (d.outcomes.length > 1) {
                  <button
                    type="button"
                    class="btn btn-secondary dr-small"
                    (click)="d.outcomes.splice(i, 1)"
                    >Remove</button
                  >
                }
              </div>
              @if (err('rule.outcomes[' + i + '].if'); as m) {
                <span class="dr-err">If: {{ m }}</span>
              }
              @if (err('rule.outcomes[' + i + '].action'); as m) {
                <span class="dr-err">Then: {{ m }}</span>
              }
            }
            @if (d.outcomes.length < 8) {
              <button
                type="button"
                class="btn btn-secondary dr-small"
                (click)="d.outcomes.push({ if: '', action: '' })"
                >Add an outcome</button
              >
            }
            @if (err('rule.outcomes'); as m) {
              <span class="dr-err">{{ m }}</span>
            }
          </fieldset>

          @if (shown() && errors().length > 0) {
            <p class="dr-err" data-testid="chart-lab-design-record-problems">
              {{ errors().length }} answer(s) to fix before sending.
            </p>
          }
          <div class="dr-row">
            <button
              type="button"
              class="btn btn-primary"
              data-testid="chart-lab-design-record-submit"
              [disabled]="busy()"
              (click)="review()"
            >
              {{ busy() ? 'Recording…' : 'Record this design…' }}
            </button>
            <button
              type="button"
              class="btn btn-secondary"
              [disabled]="busy()"
              (click)="open.set(false)"
              >Close</button
            >
          </div>
        </form>
      }

      @if (refusal(); as r) {
        <p
          class="dr-refusal"
          data-testid="chart-lab-design-record-refusal"
          [attr.data-kind]="r.kind"
          >{{ r.text }}</p
        >
      }

      @if (result(); as rec) {
        <div
          class="dr-result"
          data-testid="chart-lab-design-record-result"
          [attr.data-status]="rec.design.status"
        >
          <p>
            <strong>Design #{{ rec.design.id }}</strong
            >:
            <span data-testid="chart-lab-design-record-status">{{ words().headline }}</span>
          </p>
          @if (words().reason; as why) {
            <p data-testid="chart-lab-design-record-reason">{{ why }}</p>
          }
          @if (rec.message) {
            <p class="dr-note">{{ rec.message }}</p>
          }
          <p class="dr-note">Design hash {{ rec.design.designHash }}</p>
          <ul class="dr-checks" data-testid="chart-lab-design-record-checks">
            @for (c of rec.checks; track c.key) {
              <li [attr.data-key]="c.key" [class.dr-failed]="!c.passed">
                <strong>{{ c.key }}</strong>: {{ checkText(c) }}
              </li>
            }
          </ul>
        </div>
      }

      <app-confirm-dialog
        [open]="confirming()"
        title="Record this design?"
        message="A Frozen record is final: there is no edit and no delete. This records research intent and runs nothing: no trial, compute or exposure is spent."
        confirmLabel="Record the design"
        cancelLabel="Keep editing"
        confirmTestId="chart-lab-design-record-confirm"
        [loading]="busy()"
        (confirm)="send()"
        (cancelled)="confirming.set(false)"
      >
        @if (scope(); as s) {
          <p data-testid="chart-lab-design-record-confirm-scope">
            Question #{{ questionId() }} · {{ s.symbol }} {{ s.timeframe }}, {{ utc(s.fromUtc) }} →
            {{ utc(s.toUtc) }}: development data, already seen. The engine decides the status
            (Frozen, closed, waiting or dormant); only a Frozen record can open an investigation.
          </p>
        }
      </app-confirm-dialog>
    </section>
  `,
  styles: [
    `
      .dr {
        display: grid;
        gap: 8px;
        font-size: 12.5px;
      }
      .dr-form {
        display: grid;
        gap: 8px;
      }
      fieldset {
        display: grid;
        gap: 4px;
        margin: 0;
        padding: 6px 8px;
        border: 1px solid var(--border, #d1d4dc);
        border-radius: 6px;
      }
      legend {
        padding: 0 4px;
        font-weight: 600;
      }
      label {
        display: grid;
        gap: 2px;
        flex: 1 1 140px;
        color: var(--text-secondary, #787b86);
      }
      label.dr-inline {
        display: flex;
        gap: 4px;
        align-items: center;
        flex: 0 0 auto;
        color: inherit;
      }
      input,
      textarea,
      select {
        font: inherit;
        color: var(--text-primary, inherit);
        background: var(--bg-primary, transparent);
        border: 1px solid var(--border, #d1d4dc);
        border-radius: 4px;
        padding: 3px 5px;
      }
      textarea {
        resize: vertical;
      }
      .dr-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: end;
      }
      .dr-item {
        display: grid;
        gap: 4px;
        padding: 4px 0;
        border-bottom: 1px dashed var(--border, #d1d4dc);
      }
      .dr-row.dr-item {
        display: flex;
      }
      .dr-small {
        justify-self: start;
        padding: 2px 8px;
        font-size: 12px;
      }
      .dr-lead,
      .dr-scope {
        margin: 0;
        padding: 6px 8px;
        border-left: 3px solid var(--accent, #2962ff);
        background: color-mix(in srgb, var(--accent, #2962ff) 8%, transparent);
      }
      .dr-note {
        margin: 0;
        color: var(--text-secondary, #787b86);
      }
      .dr-err,
      .dr-refusal {
        margin: 0;
        color: var(--tone-red, #ef5350);
      }
      .dr-refusal {
        padding: 6px 8px;
        background: color-mix(in srgb, var(--tone-red, #ef5350) 10%, transparent);
        border-radius: 4px;
      }
      .dr-warn {
        color: var(--tone-amber, #f59f00);
      }
      .dr-result {
        display: grid;
        gap: 4px;
        padding: 6px 8px;
        border: 1px solid var(--border, #d1d4dc);
        border-radius: 6px;
      }
      .dr-result p {
        margin: 0;
      }
      .dr-checks {
        margin: 0;
        padding-left: 18px;
      }
      .dr-failed {
        color: var(--tone-amber, #f59f00);
      }
    `,
  ],
})
export class ChartLabDesignRecordComponent {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  readonly questionId = input<number | null>(null);
  readonly selection = input<ChartSelection | null>(null);
  readonly recorded = output<RecordedDesign>();

  readonly feasibilityKeys = FEASIBILITY_KEYS;
  readonly feasibilityLabels = FEASIBILITY_LABELS;

  /** The person's draft (mutated by ngModel; read on every check). */
  d: DesignDraft = emptyDraft();

  readonly open = signal(false);
  readonly shown = signal(false);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly refusal = signal<DesignRefusal | null>(null);
  readonly result = signal<Recorded | null>(null);

  readonly canRecord = computed(() => this.auth.hasPermission(DESIGN_RECORD_PERMISSION));
  readonly scope = computed(() => scopeOf(this.selection()));
  readonly words = computed(() => {
    const r = this.result();
    return r
      ? statusWords(r.design.status, r.design.statusReason)
      : { usable: false, headline: '', reason: null };
  });

  /** Current field errors (the draft is mutable, so this is re-read on each check). */
  errors(): FieldError[] {
    return validateDesign(this.questionId(), this.scope(), this.d, Date.now());
  }

  errsOf(field: string): string[] {
    if (!this.shown()) return [];
    return this.errors()
      .filter((e) => e.field === field)
      .map((e) => e.text);
  }

  err(field: string): string | null {
    return this.errsOf(field)[0] ?? null;
  }

  unseparated(): number[] {
    return unseparatedRivals(this.d);
  }

  utc(iso: string): string {
    return utcText(iso);
  }

  checkText(c: DesignCheckDto): string {
    return checkWords(c);
  }

  /** Validate, then ask for confirmation. Nothing is sent from this click. */
  review(): void {
    if (this.busy()) return;
    this.shown.set(true);
    this.refusal.set(null);
    if (this.errors().length > 0) return;
    this.confirming.set(true);
  }

  /** The one POST, after the confirmation. Never retried automatically. */
  send(): void {
    if (this.busy()) return;
    const questionId = this.questionId();
    const scope = this.scope();
    if (!questionId || !scope || this.errors().length > 0) {
      this.confirming.set(false);
      return;
    }
    const body = designRequest(questionId, scope, this.d);
    this.busy.set(true);
    this.api
      .post<ResponseData<RecordedDesignDto>>(DESIGN_RECORD_PATH, body, { silent: true })
      .subscribe({
        next: (res) => this.answer(res),
        error: (err: unknown) => this.answer(err),
      });
  }

  private answer(answer: unknown): void {
    this.busy.set(false);
    this.confirming.set(false);
    const a = readAnswer(answer);
    if (a.kind === 'recorded') {
      const s = a.design.summary;
      const design: RecordedDesign = {
        id: s.id,
        status: s.status,
        statusReason: s.statusReason ?? null,
        designHash: s.designHash,
      };
      this.refusal.set(null);
      this.result.set({
        design,
        message: a.message,
        checks: Array.isArray(a.design.checks) ? a.design.checks : [],
      });
      this.open.set(false);
      this.recorded.emit(design);
      return;
    }
    this.refusal.set(a);
  }
}
