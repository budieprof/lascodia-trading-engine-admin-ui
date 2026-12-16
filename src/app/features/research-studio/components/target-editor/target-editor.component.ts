import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { DatePipe, KeyValuePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';

import type { VisualEdit } from '../visual-editor/visual-editor.component';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  failureStatus,
  writeFailure,
  type PanelState,
} from '../../model/panel-state';
import { docParses, docValue, parseOptionalNumber } from '../../model/data-edits';
import {
  classMapProblems,
  effectiveTask,
  familyOf,
  lintExpression,
  paramApplies,
  readTarget,
  readValueThreshold,
  sameTarget,
  setValueThreshold,
  targetForSave,
  valueThresholdProblems,
  withFamily,
  withTask,
  writeTarget,
} from '../../model/target-edits';
import { setJsonValue } from '../../model/json-source';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import { fmt, pct, signed } from '../../research-studio.logic';
import type {
  StudyTargetDoc,
  TargetCatalog,
  TargetPreview,
  TargetTrace,
  TaskType,
} from '../../types/data.types';

/**
 * W4 target editor (`GET target-catalog`, `POST studies/{id}/target-preview`, `PUT studies/{id}/draft/target`): the
 * target family and task type (binary / regression / ranking), its parameters, a bounded custom expression with the
 * catalogue's vocabulary, a binary class map (class 1 = the declared event) and the value threshold of value tasks.
 * The form stages a target; "Apply to the draft" writes it into the study text (one undo history), "Save target only"
 * saves it alone on the server with the draft's edit token (only with nothing else unsaved). The preview traces each
 * decision exactly as the engine labels it.
 */
@Component({
  selector: 'app-rs-target-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, KeyValuePipe, FormsModule, PanelStateComponent],
  template: `
    <section class="panel" aria-labelledby="rs-te-title" data-testid="rs-target-editor">
      <header class="panel__head">
        <h3 id="rs-te-title">Target</h3>
        <span class="small muted"
          >{{ staged().type }} · {{ task() }}{{ changed() ? ' · staged (not applied)' : '' }}</span
        >
      </header>
      <app-rs-panel-state
        [state]="catalogState()"
        emptyText="The engine sent an empty target catalogue."
        (retry)="loadCatalog()"
      />
      @if (!parses()) {
        <p class="banner banner--error" role="alert">
          The study document has a syntax error: fix it in the Study tab first.
        </p>
      }
      @if (message(); as m) {
        <p
          class="banner"
          [class.banner--error]="m.error"
          [class.banner--ok]="!m.error"
          [attr.role]="m.error ? 'alert' : 'status'"
          data-testid="rs-te-message"
        >
          {{ m.text }}
        </p>
      }

      <div class="row">
        <label class="field"
          ><span>Task</span>
          <select
            class="input"
            [value]="staged().taskType ?? ''"
            [disabled]="locked()"
            (change)="setTask($any($event.target).value)"
            data-testid="rs-te-task"
          >
            <option value="">family default ({{ family()?.taskTypes?.[0] ?? 'binary' }})</option>
            @for (t of taskTypes(); track t) {
              <option
                [value]="t"
                [disabled]="family() !== null && !family()!.taskTypes.includes(t)"
              >
                {{ t }}
              </option>
            }
          </select>
        </label>
        <label class="field field--wide"
          ><span>Target</span>
          <select
            class="input"
            [value]="staged().type"
            [disabled]="locked()"
            (change)="setFamily($any($event.target).value)"
            data-testid="rs-te-type"
          >
            @for (f of catalog()?.families ?? []; track f.type) {
              <option [value]="f.type">
                {{ f.type }} — {{ f.family }} ({{ f.taskTypes.join(', ') }})
              </option>
            } @empty {
              <option [value]="staged().type">{{ staged().type }}</option>
            }
          </select>
        </label>
      </div>
      @if (family(); as f) {
        <p class="note">{{ f.description }}</p>
      }
      <div class="row">
        <label class="field"
          ><span>ATR period</span>
          <input
            class="input num"
            type="number"
            min="2"
            max="500"
            [value]="staged().atrPeriod ?? ''"
            placeholder="14"
            [readOnly]="locked()"
            (change)="set('atrPeriod', num($any($event.target).value))"
          />
        </label>
        <label class="field"
          ><span>Horizon (bars)</span>
          <input
            class="input num"
            type="number"
            min="1"
            max="2000"
            [value]="staged().horizonBars ?? ''"
            placeholder="24"
            [readOnly]="locked()"
            (change)="set('horizonBars', num($any($event.target).value))"
            data-testid="rs-te-horizon"
          />
        </label>
        @if (applies('profitAtr')) {
          <label class="field"
            ><span>Profit (ATR)</span>
            <input
              class="input num"
              type="number"
              min="0"
              step="0.1"
              [value]="staged().profitAtr ?? ''"
              placeholder="2"
              [readOnly]="locked()"
              (change)="set('profitAtr', num($any($event.target).value))"
            />
          </label>
        }
        @if (applies('stopAtr')) {
          <label class="field"
            ><span>Stop (ATR)</span>
            <input
              class="input num"
              type="number"
              min="0"
              step="0.1"
              [value]="staged().stopAtr ?? ''"
              placeholder="1"
              [readOnly]="locked()"
              (change)="set('stopAtr', num($any($event.target).value))"
            />
          </label>
        }
        @if (applies('returnAtr')) {
          <label class="field"
            ><span>Return threshold (ATR)</span>
            <input
              class="input num"
              type="number"
              min="0"
              step="0.1"
              [value]="staged().returnAtr ?? ''"
              [readOnly]="locked()"
              (change)="set('returnAtr', num($any($event.target).value))"
            />
          </label>
        }
        @if (applies('side')) {
          <label class="field"
            ><span>Side</span>
            <select
              class="input"
              [value]="staged().side ?? ''"
              [disabled]="locked()"
              (change)="set('side', $any($event.target).value || null)"
            >
              <option value="">default</option>
              <option value="long">long</option>
              <option value="short">short</option>
            </select>
          </label>
        }
        @if (task() !== 'binary') {
          <label class="field"
            ><span>Value threshold</span>
            <input
              class="input num"
              type="number"
              step="0.01"
              [value]="valueThreshold() ?? ''"
              [readOnly]="locked()"
              (change)="valueThreshold.set(num($any($event.target).value))"
              data-testid="rs-te-value-threshold"
            />
          </label>
        }
      </div>
      @if (applies('expression')) {
        <label class="field"
          ><span>Expression (target language: built-ins and fwd_* only — never a feature)</span>
          <textarea
            class="input"
            rows="3"
            spellcheck="false"
            [value]="staged().expression ?? ''"
            [readOnly]="locked()"
            (change)="set('expression', $any($event.target).value)"
            data-testid="rs-te-expression"
          ></textarea>
        </label>
        @if (lint().length) {
          <ul class="problems">
            @for (h of lint(); track h.message) {
              <li>{{ h.message }}</li>
            }
          </ul>
        }
        @if (catalog(); as c) {
          <details>
            <summary>Expression vocabulary (from the engine's catalogue)</summary>
            <div class="grid2">
              <table class="tbl">
                <caption>
                  Identifiers
                </caption>
                <tbody>
                  @for (x of c.expressionIdentifiers | keyvalue; track x.key) {
                    <tr>
                      <th scope="row">
                        <code>{{ x.key }}</code>
                      </th>
                      <td>{{ x.value }}</td>
                    </tr>
                  }
                </tbody>
              </table>
              <table class="tbl">
                <caption>
                  Future operators
                </caption>
                <tbody>
                  @for (x of c.expressionFutureOperators | keyvalue; track x.key) {
                    <tr>
                      <th scope="row">
                        <code>{{ x.key }}</code>
                      </th>
                      <td>{{ x.value }}</td>
                    </tr>
                  }
                </tbody>
              </table>
              <table class="tbl">
                <caption>
                  Functions (arity)
                </caption>
                <tbody>
                  @for (x of c.expressionFunctions | keyvalue; track x.key) {
                    <tr>
                      <th scope="row">
                        <code>{{ x.key }}</code>
                      </th>
                      <td>{{ x.value }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </details>
        }
      }
      @if (task() === 'binary') {
        <fieldset class="item">
          <legend class="small">
            Class names (class 1 = the declared event; the failure of a long event is its own class,
            never a short signal)
          </legend>
          <label class="field"
            ><span
              ><input
                type="checkbox"
                [checked]="!!staged().classMap"
                [disabled]="locked()"
                (change)="toggleClassMap($any($event.target).checked)"
              />
              Name the classes</span
            ></label
          >
          @if (staged().classMap; as cm) {
            <div class="row">
              <label class="field"
                ><span>0</span
                ><input
                  class="input"
                  maxlength="40"
                  [value]="cm['0'] ?? ''"
                  [readOnly]="locked()"
                  (change)="setClass('0', $any($event.target).value)"
              /></label>
              <label class="field"
                ><span>1 (event)</span
                ><input
                  class="input"
                  maxlength="40"
                  [value]="cm['1'] ?? ''"
                  [readOnly]="locked()"
                  (change)="setClass('1', $any($event.target).value)"
              /></label>
            </div>
          } @else if (family()?.defaultClassMap; as d) {
            <p class="small muted">Engine default: 0 = {{ d['0'] }}, 1 = {{ d['1'] }}</p>
          }
        </fieldset>
      }
      @if (problems().length) {
        <ul class="problems">
          @for (p of problems(); track p) {
            <li>{{ p }}</li>
          }
        </ul>
      }
      @if (!locked()) {
        <div class="row">
          <button
            type="button"
            class="btn btn-primary btn-sm"
            [disabled]="!changed() || problems().length > 0"
            (click)="apply()"
            data-testid="rs-te-apply"
          >
            Apply to the draft
          </button>
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="!changed() || problems().length > 0 || saveBlocked() !== null || saving()"
            (click)="saveOnly()"
            [title]="saveBlocked() ?? 'Save the target alone on the server (target.edited)'"
            data-testid="rs-te-save-only"
          >
            {{ saving() ? 'Saving…' : 'Save target only' }}
          </button>
          <button type="button" class="btn btn-sm" [disabled]="!changed()" (click)="revert()">
            Revert
          </button>
        </div>
        @if (changed() && saveBlocked(); as why) {
          <p class="small muted">Save target only: {{ why }}</p>
        }
      }
      @if (catalog()?.notes?.length) {
        <ul class="note">
          @for (n of catalog()!.notes; track n) {
            <li>{{ n }}</li>
          }
        </ul>
      }

      <h4>Preview the target</h4>
      <div class="row">
        <label class="field"
          ><span>From (UTC, optional)</span
          ><input class="input" type="datetime-local" [(ngModel)]="fromLocal"
        /></label>
        <label class="field"
          ><span>Decisions</span
          ><input class="input num" type="number" min="1" max="500" [(ngModel)]="take"
        /></label>
        @if (pooled().length > 1) {
          <label class="field"
            ><span>Symbol</span>
            <select class="input" [(ngModel)]="symbol">
              @for (s of pooled(); track s) {
                <option [value]="s">{{ s }}</option>
              }
            </select>
          </label>
        }
        @if (canPreview()) {
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="preview().status === 'loading'"
            (click)="runPreview()"
            data-testid="rs-te-preview"
          >
            {{ preview().status === 'loading' ? 'Tracing…' : 'Preview the staged target' }}
          </button>
        } @else {
          <span class="small muted"
            >Target previews are audited commands: they need studio.edit.</span
          >
        }
      </div>
      <app-rs-panel-state
        [state]="preview()"
        loadingText="Tracing decisions on development data…"
        emptyText="No decision in this window."
        (retry)="runPreview()"
      />
      @if (preview().data; as p) {
        @if (p.diagnostics.length) {
          <ul class="small" [class.problems]="!p.valid">
            @for (d of p.diagnostics; track $index) {
              <li>{{ d.severity }} · {{ d.path }} — {{ d.message }}</li>
            }
          </ul>
        }
        <p class="small">
          {{ p.symbol ?? '' }} · task {{ p.taskType }}
          @if (p.classMap) {
            · classes 0 = {{ p.classMap['0'] }}, 1 = {{ p.classMap['1'] }}
          }
          @if (p.labels; as l) {
            · {{ l.labelled }} labelled · event rate {{ pct(l.eventRate) }} · mean net
            {{ signed(l.meanNetR, 3) }}R
          }
          @if (p.truncated) {
            · window capped
          }
        </p>
        <p class="note">{{ p.note }}</p>
        @if (p.rows.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="rs-te-rows">
              <caption>
                {{
                  p.rows.length
                }}
                decision(s) as the engine labels them (select one for its path)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Decision (UTC)</th>
                  <th scope="col">Entry</th>
                  <th scope="col">Profit</th>
                  <th scope="col">Stop</th>
                  <th scope="col">Expiry</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Label / class</th>
                  <th scope="col">Value</th>
                  <th scope="col">Net R</th>
                  <th scope="col">Final observation</th>
                </tr>
              </thead>
              <tbody>
                @for (r of p.rows; track r.decisionIndex) {
                  <tr [class.sel]="selectedRow()?.decisionIndex === r.decisionIndex">
                    <th scope="row">
                      <button
                        type="button"
                        class="link"
                        (click)="selectRow(r)"
                        [attr.aria-pressed]="selectedRow()?.decisionIndex === r.decisionIndex"
                      >
                        {{ r.anchorUtc | date: 'd MMM y HH:mm' : 'UTC' }}
                      </button>
                    </th>
                    <td>{{ fmt(r.entryPrice, 5) }}</td>
                    <td>{{ fmt(r.profitBarrier, 5) }}</td>
                    <td>{{ fmt(r.stopBarrier, 5) }}</td>
                    <td>{{ r.expiryUtc | date: 'd MMM HH:mm' : 'UTC' }}</td>
                    <td>{{ r.outcome }}</td>
                    <td>
                      {{ r.label ?? '—' }}
                      @if (r.className) {
                        ({{ r.className }})
                      }
                    </td>
                    <td>{{ fmt(r.value, 4) }}</td>
                    <td>{{ signed(r.netR, 3) }}</td>
                    <td>{{ r.finalObservationUtc | date: 'd MMM HH:mm' : 'UTC' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        @if (selectedRow(); as r) {
          <article class="item" aria-label="Selected decision" data-testid="rs-te-row-detail">
            <h5>{{ r.anchorUtc | date: 'd MMM y HH:mm' : 'UTC' }} — {{ r.outcome }}</h5>
            <p class="small">{{ r.reason }}</p>
            <p class="small">
              Earliest entry {{ r.earliestEntryUtc | date: 'd MMM HH:mm' : 'UTC' }} at
              {{ fmt(r.entryPrice, 5) }}
              @if (r.eventLevel !== null) {
                · event level {{ fmt(r.eventLevel, 5) }}
              }
              @if (r.costs; as c) {
                · costs (R): spread {{ fmt(c.entrySpread, 4) }}, slippage {{ fmt(c.slippage, 4) }},
                commission {{ fmt(c.commission, 4) }}, financing {{ fmt(c.financing, 4) }}
              }
            </p>
            @if (r.path.length) {
              <table class="tbl">
                <caption>
                  Price path ({{
                    r.path.length
                  }}
                  bar(s))
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Bar (UTC)</th>
                    <th scope="col">Open</th>
                    <th scope="col">High</th>
                    <th scope="col">Low</th>
                    <th scope="col">Close</th>
                    <th scope="col">Exit high</th>
                    <th scope="col">Exit low</th>
                  </tr>
                </thead>
                <tbody>
                  @for (b of r.path; track b.openTimeUtc) {
                    <tr>
                      <th scope="row">{{ b.openTimeUtc | date: 'd MMM HH:mm' : 'UTC' }}</th>
                      <td>{{ fmt(b.open, 5) }}</td>
                      <td>{{ fmt(b.high, 5) }}</td>
                      <td>{{ fmt(b.low, 5) }}</td>
                      <td>{{ fmt(b.close, 5) }}</td>
                      <td>{{ fmt(b.exitHigh, 5) }}</td>
                      <td>{{ fmt(b.exitLow, 5) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </article>
        }
        @if (p.separation; as s) {
          <details class="item">
            <summary>
              Separation proof: the target reads {{ s.targetReads.join(', ') }}; feature inputs it
              reads: {{ s.intersection.length ? s.intersection.join(', ') : 'none' }}
            </summary>
            <p class="small">
              Future operators {{ s.futureOperators.join(', ') || '—' }} · max future offset
              {{ s.maxFutureOffset }} · feature outputs {{ s.featureInputs.join(', ') || '—' }}
            </p>
            <p class="note">{{ s.enforcement }}</p>
          </details>
        }
        @if (p.costs; as c) {
          <p class="small">
            Costs: spread {{ c.spreadPips }} pips ({{ c.spreadSource }}) · slippage
            {{ c.slippagePips }} pips · commission {{ c.commissionPips }} pips · financing
            {{ c.financing }}
          </p>
        }
      }
    </section>
  `,
  styleUrl: '../data-tab/w34-panel.scss',
})
export class TargetEditorComponent {
  private readonly api = inject(StudioDataApiService);
  private readonly auth = inject(AuthService);
  readonly studyId = input(0);
  readonly studyJson = input('');
  readonly featureSource = input('');
  readonly draftVersion = input(0);
  readonly dirty = input(false);
  readonly readOnly = input(true);
  readonly featureOutputs = input<readonly string[]>([]);
  readonly edit = output<VisualEdit>();
  readonly draftReplaced = output<string>();

  readonly fmt = fmt;
  readonly pct = pct;
  readonly signed = signed;
  readonly num = parseOptionalNumber;
  readonly catalogState = signal<PanelState<TargetCatalog>>(LOADING);
  readonly catalog = computed(() => this.catalogState().data);
  /** Equal when the target did not change, so edits elsewhere in the document never reset the staged target. */
  readonly docTarget = computed(() => readTarget(this.studyJson()), { equal: sameTarget });
  readonly docValueThreshold = computed(() => readValueThreshold(this.studyJson()));
  readonly staged = signal<StudyTargetDoc>({ type: 'longBarrierFirst' });
  readonly valueThreshold = signal<number | null>(null);
  readonly preview = signal<PanelState<TargetPreview>>(IDLE);
  readonly selectedRow = signal<TargetTrace | null>(null);
  readonly saving = signal(false);
  readonly message = signal<{ text: string; error: boolean } | null>(null);
  fromLocal = '';
  take = 20;
  symbol = '';
  private previewSub: Subscription | null = null;

  readonly parses = computed(() => docParses(this.studyJson()));
  readonly locked = computed(
    () => this.readOnly() || !this.parses() || !this.auth.hasPermission('studio.edit'),
  );
  readonly canPreview = computed(
    () => this.auth.hasPermission('studio.edit') && this.studyId() > 0 && this.parses(),
  );
  readonly family = computed(() => familyOf(this.catalog(), this.staged().type));
  readonly task = computed<TaskType>(() => effectiveTask(this.staged(), this.family()));
  readonly taskTypes = computed(
    () => this.catalog()?.taskTypes ?? ['binary', 'regression', 'ranking'],
  );
  readonly pooled = computed(() => {
    const p = docValue(this.studyJson(), ['dataset', 'pooledSymbols']);
    const primary = String(docValue(this.studyJson(), ['dataset', 'symbol']) ?? '');
    return [
      primary,
      ...(Array.isArray(p) ? p.filter((x): x is string => typeof x === 'string') : []),
    ].filter(Boolean);
  });
  readonly lint = computed(() =>
    paramApplies(this.family(), 'expression')
      ? lintExpression(
          this.staged().expression ?? '',
          this.catalog(),
          this.staged().horizonBars ?? 24,
          this.featureOutputs(),
        )
      : [],
  );
  readonly problems = computed(() => [
    ...this.lint()
      .filter((h) => h.severity === 'error')
      .map((h) => h.message),
    ...classMapProblems(this.staged().classMap ?? null, this.task()),
    ...valueThresholdProblems(this.valueThreshold(), this.task()),
  ]);
  readonly changed = computed(
    () =>
      !sameTarget(this.staged(), this.docTarget()) ||
      this.valueThreshold() !== this.docValueThreshold(),
  );
  /** Why the target cannot be saved on its own now (null = it can). */
  readonly saveBlocked = computed(() => {
    if (this.dirty())
      return 'the draft has other unsaved edits — apply the target to the draft and save it instead.';
    if (this.valueThreshold() !== this.docValueThreshold())
      return 'the value threshold is part of the evaluation, not the target — apply it to the draft.';
    if (this.studyId() <= 0) return 'no study.';
    return null;
  });

  constructor() {
    this.loadCatalog();
    // The staged target follows the document until the person changes it.
    effect(() => {
      const t = this.docTarget();
      const v = this.docValueThreshold();
      untracked(() => {
        this.staged.set(t);
        this.valueThreshold.set(v);
      });
    });
  }

  loadCatalog(): void {
    this.catalogState.set(LOADING);
    this.api.targetCatalog().subscribe({
      next: (r) =>
        this.catalogState.set(
          envelopeState(r, 'The target catalogue could not be read.', (d) => !d.families.length),
        ),
      error: (e: unknown) =>
        this.catalogState.set(failureState(e, 'The target catalogue could not be read.')),
    });
  }

  applies(key: string): boolean {
    return paramApplies(this.family(), key);
  }

  setFamily(type: string): void {
    const f = familyOf(this.catalog(), type);
    this.staged.update((t) => (f ? withFamily(t, f) : { ...t, type }));
    if (effectiveTask(this.staged(), this.family()) === 'binary') this.valueThreshold.set(null);
  }

  setTask(v: string): void {
    const task = v === 'binary' || v === 'regression' || v === 'ranking' ? v : null;
    this.staged.update((t) => withTask(t, task, this.family()));
    if (this.task() === 'binary') this.valueThreshold.set(null);
  }

  set(key: keyof StudyTargetDoc, value: unknown): void {
    this.staged.update((t) => ({ ...t, [key]: value === '' ? null : value }));
  }

  toggleClassMap(on: boolean): void {
    const d = this.family()?.defaultClassMap ?? { '0': 'noEvent', '1': 'event' };
    this.set('classMap', on ? { '0': d['0'] ?? '', '1': d['1'] ?? '' } : null);
  }

  setClass(key: '0' | '1', name: string): void {
    this.staged.update((t) => ({ ...t, classMap: { ...(t.classMap ?? {}), [key]: name.trim() } }));
  }

  revert(): void {
    this.staged.set(this.docTarget());
    this.valueThreshold.set(this.docValueThreshold());
    this.message.set(null);
  }

  /** Writes the staged target (and value threshold) into the draft text: one undoable edit. */
  apply(): void {
    if (this.locked() || this.problems().length) return;
    try {
      let next = writeTarget(this.studyJson(), this.staged());
      next = setValueThreshold(next, this.task() === 'binary' ? null : this.valueThreshold());
      if (next !== this.studyJson())
        this.edit.emit({ text: next, label: `Change the target (${this.staged().type})` });
      this.message.set({
        text: 'Applied to the draft (save it to keep it). Revalidation shows what the change invalidates.',
        error: false,
      });
    } catch (e) {
      this.message.set({
        text: e instanceof Error ? e.message : 'The target could not be applied.',
        error: true,
      });
    }
  }

  /** `PUT draft/target`: the staged target alone, with the draft's edit token; a stale token is refused (-11). */
  saveOnly(): void {
    if (this.locked() || this.saveBlocked() || this.problems().length || this.saving()) return;
    this.saving.set(true);
    this.message.set(null);
    this.api
      .saveTarget(this.studyId(), this.draftVersion(), targetForSave(this.staged()))
      .subscribe({
        next: (r) => {
          this.saving.set(false);
          if (!r.status) {
            this.message.set({ text: r.message ?? 'The target was not saved.', error: true });
            return;
          }
          const text = `Target saved on its own (draft v${r.data ?? '?'}); the draft is reloaded.`;
          this.message.set({ text, error: false });
          this.draftReplaced.emit(text);
        },
        error: (e: unknown) => {
          this.saving.set(false);
          this.message.set({
            text: writeFailure(e, 'The target was not saved.').message,
            error: true,
          });
        },
      });
  }

  runPreview(): void {
    if (!this.canPreview()) return;
    this.previewSub?.unsubscribe();
    this.preview.set(LOADING);
    this.selectedRow.set(null);
    let json = writeTarget(this.studyJson(), this.staged());
    if (this.task() !== 'binary' && this.valueThreshold() !== null)
      json = setJsonValue(json, ['evaluation', 'valueThreshold'], this.valueThreshold());
    const from = this.fromLocal ? new Date(`${this.fromLocal}:00Z`).toISOString() : null;
    this.previewSub = this.api
      .targetPreview(this.studyId(), {
        studyJson: json,
        featureSource: this.featureSource(),
        fromUtc: from,
        take: Math.max(1, Math.min(500, Number(this.take) || 20)),
        symbol: this.symbol || null,
      })
      .subscribe({
        next: (r) => {
          if (!r.status) {
            this.preview.set({
              status: failureStatus(r.responseCode),
              data: null,
              message: r.message ?? 'The preview was refused.',
            });
            return;
          }
          const d = r.data;
          if (!d) {
            this.preview.set({ status: 'empty', data: null, message: null });
            return;
          }
          // An invalid target comes back with its diagnostics and no rows: shown (ready), never as "empty".
          this.preview.set({
            status: !d.rows.length && d.valid ? 'empty' : 'ready',
            data: d,
            message: null,
          });
        },
        error: (e: unknown) => this.preview.set(failureState(e, 'The preview failed.')),
      });
  }

  selectRow(r: TargetTrace): void {
    this.selectedRow.set(this.selectedRow()?.decisionIndex === r.decisionIndex ? null : r);
  }
}
