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
import { KeyValuePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { RkConfirmActionComponent } from '@shared/components/research-kit';

import { SelectValueDirective } from '@shared/directives/select-value.directive';
import type { VisualEdit } from '../visual-editor/visual-editor.component';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import { TargetPreviewViewComponent } from '../target-preview-view/target-preview-view.component';
import { isLateAnswer } from '../../model/target-trace';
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
import type { StudyModel } from '../../model/study-model';
import {
  LOCKED_TARGET_KEYS,
  RANGED_TARGET_KEYS,
  canReset,
  diagnosticsOf,
  inheritedText,
  isExplicit,
  isSourceOnly,
  lockedValue,
  otherTargetDiagnostics,
  rangeProblem,
  rangeProblems,
  sourceLineOf,
  sourceOnlyKeys,
  targetSpec,
} from '../../model/target-fields';
import type { StudyDiagnostic } from '../../research-studio.types';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import { fmt, pct, signed } from '../../research-studio.logic';
import type {
  StudyTargetDoc,
  TargetCatalog,
  TargetPreview,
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
  imports: [
    SelectValueDirective,
    KeyValuePipe,
    NgTemplateOutlet,
    FormsModule,
    PanelStateComponent,
    TargetPreviewViewComponent,
    RkConfirmActionComponent,
  ],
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
            [appSelectValue]="staged().taskType ?? ''"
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
            [appSelectValue]="staged().type"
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
      <ng-container *ngTemplateOutlet="meta; context: { $implicit: 'type' }" />
      @if (family(); as f) {
        <p class="note">{{ f.description }}</p>
      }
      <div class="row">
        <div class="fcell">
          <label class="field"
            ><span>ATR period</span>
            <input
              class="input num"
              type="number"
              min="2"
              max="500"
              [value]="staged().atrPeriod ?? ''"
              placeholder="14"
              [readOnly]="locked() || sourceOnly('atrPeriod')"
              [attr.aria-invalid]="!!rangeOf('atrPeriod') || diagsOf('atrPeriod').length > 0"
              [attr.aria-describedby]="'rs-te-m-atrPeriod'"
              (input)="setNum('atrPeriod', $event)"
            />
          </label>
          <ng-container *ngTemplateOutlet="meta; context: { $implicit: 'atrPeriod' }" />
        </div>
        <div class="fcell">
          <label class="field"
            ><span>Horizon (bars)</span>
            <input
              class="input num"
              type="number"
              min="1"
              max="2000"
              [value]="staged().horizonBars ?? ''"
              placeholder="24"
              [readOnly]="locked() || sourceOnly('horizonBars')"
              [attr.aria-invalid]="!!rangeOf('horizonBars') || diagsOf('horizonBars').length > 0"
              [attr.aria-describedby]="'rs-te-m-horizonBars'"
              (input)="setNum('horizonBars', $event)"
              data-testid="rs-te-horizon"
            />
          </label>
          <ng-container *ngTemplateOutlet="meta; context: { $implicit: 'horizonBars' }" />
        </div>
        @if (applies('profitAtr')) {
          <div class="fcell">
            <label class="field"
              ><span>Profit (ATR)</span>
              <input
                class="input num"
                type="number"
                min="0"
                step="0.1"
                [value]="staged().profitAtr ?? ''"
                placeholder="2"
                [readOnly]="locked() || sourceOnly('profitAtr')"
                [attr.aria-invalid]="!!rangeOf('profitAtr') || diagsOf('profitAtr').length > 0"
                [attr.aria-describedby]="'rs-te-m-profitAtr'"
                (input)="setNum('profitAtr', $event)"
              />
            </label>
            <ng-container *ngTemplateOutlet="meta; context: { $implicit: 'profitAtr' }" />
          </div>
        }
        @if (applies('stopAtr')) {
          <div class="fcell">
            <label class="field"
              ><span>Stop (ATR)</span>
              <input
                class="input num"
                type="number"
                min="0"
                step="0.1"
                [value]="staged().stopAtr ?? ''"
                placeholder="1"
                [readOnly]="locked() || sourceOnly('stopAtr')"
                [attr.aria-invalid]="!!rangeOf('stopAtr') || diagsOf('stopAtr').length > 0"
                [attr.aria-describedby]="'rs-te-m-stopAtr'"
                (input)="setNum('stopAtr', $event)"
              />
            </label>
            <ng-container *ngTemplateOutlet="meta; context: { $implicit: 'stopAtr' }" />
          </div>
        }
        @if (applies('returnAtr')) {
          <div class="fcell">
            <label class="field"
              ><span>Return threshold (ATR)</span>
              <input
                class="input num"
                type="number"
                min="0"
                step="0.1"
                [value]="staged().returnAtr ?? ''"
                [readOnly]="locked() || sourceOnly('returnAtr')"
                [attr.aria-invalid]="!!rangeOf('returnAtr') || diagsOf('returnAtr').length > 0"
                [attr.aria-describedby]="'rs-te-m-returnAtr'"
                (input)="setNum('returnAtr', $event)"
              />
            </label>
            <ng-container *ngTemplateOutlet="meta; context: { $implicit: 'returnAtr' }" />
          </div>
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
              (input)="setValueThreshold($event)"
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
            (input)="set('expression', $any($event.target).value)"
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
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Expression identifiers"
              >
                <table class="tbl">
                  <caption> Identifiers </caption>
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
              </div>
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Future operators">
                <table class="tbl">
                  <caption> Future operators </caption>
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
              </div>
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Function arity">
                <table class="tbl">
                  <caption> Functions (arity) </caption>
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
                  (input)="setClass('0', $any($event.target).value)"
              /></label>
              <label class="field"
                ><span>1 (event)</span
                ><input
                  class="input"
                  maxlength="40"
                  [value]="cm['1'] ?? ''"
                  [readOnly]="locked()"
                  (input)="setClass('1', $any($event.target).value)"
              /></label>
            </div>
          } @else if (family()?.defaultClassMap; as d) {
            <p class="small muted">Engine default: 0 = {{ d['0'] }}, 1 = {{ d['1'] }}</p>
          }
        </fieldset>
      }
      <!-- Ported from the Study tab's form (owner decision 2026-12-23): schema v1 fixes these; shown, never edited. -->
      <fieldset class="item" data-testid="rs-te-locked">
        <legend class="small">Fixed by schema v1 (not editable)</legend>
        <div class="row">
          @for (k of lockedKeys; track k) {
            <label class="field"
              ><span>{{ labelOf(k) }}</span>
              <input
                class="input"
                [value]="lockedValue(k)"
                readonly
                [attr.aria-describedby]="'rs-te-m-' + k"
                [attr.data-testid]="'rs-te-locked-' + k"
              />
            </label>
            <span class="small muted" [id]="'rs-te-m-' + k">{{ helpOf(k) }}</span>
          }
        </div>
      </fieldset>
      @if (otherDiags().length) {
        <ul class="problems" data-testid="rs-te-diags">
          @for (d of otherDiags(); track $index) {
            <li [class]="'diag diag--' + d.severity">
              <code>{{ d.path }}</code> {{ d.message }}
            </li>
          }
        </ul>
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
          <!-- Kit §10: this saves the SERVER draft at once (target.edited) — confirmed first; rs-te-save-only opens it. -->
          <rk-confirm-action
            label="Save target only…"
            title="Save the target only"
            summary="Save the staged target to the study's saved draft on the server, without the rest of the editor's content."
            [changes]="[
              'The saved draft gets the new target and a new draft version (recorded as target.edited).',
              'Fits that read the labels are recomputed on the next run.',
            ]"
            [unchanged]="[
              'Frozen revisions, runs and their results are not changed.',
              'Nothing else in the document is sent.',
            ]"
            undo="Undo by saving the previous target again; earlier revisions keep their target."
            confirmLabel="Save the target"
            variant="secondary"
            [busy]="saving()"
            busyLabel="Saving…"
            [disabled]="!changed() || problems().length > 0 || saveBlocked() !== null"
            testId="rs-te-save-only"
            (confirmed)="saveOnly()"
          />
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
          <span class="small muted" data-testid="rs-te-preview-refusal">{{
            readOnly()
              ? 'This study is read-only here: target previews are audited commands and are not offered.'
              : 'Target previews are audited commands: they need studio.edit.'
          }}</span>
        }
      </div>
      <app-rs-panel-state
        [state]="preview()"
        loadingText="Tracing decisions on development data…"
        emptyText="No decision in this window."
        (retry)="runPreview()"
      />
      @if (preview().data; as p) {
        <app-rs-target-preview-view [preview]="p" (openInspection)="openInspection.emit($event)" />
      }
    </section>

    <!-- One member's state: explicit / inherited (+ reset to default), the schema's range check, the engine's own
         diagnostics, and a source-only value's way to the source (the form never overwrites it). -->
    <ng-template #meta let-k>
      <div class="meta small" [id]="'rs-te-m-' + k" [attr.data-testid]="'rs-te-meta-' + k">
        @if (sourceOnly(k)) {
          <span class="so"
            >Written in a form this editor cannot show —
            <button
              type="button"
              class="link"
              (click)="revealSource.emit(sourceLine(k))"
              [attr.data-testid]="'rs-te-source-' + k"
            >
              edit it in the source</button
            >; this form leaves it as written.</span
          >
        } @else if (explicit(k)) {
          <span class="badge badge--explicit">explicit</span>
          @if (!locked() && resettable(k)) {
            <button
              type="button"
              class="link"
              (click)="resetKey(k)"
              [attr.aria-label]="'Reset to default: ' + labelOf(k)"
              [attr.data-testid]="'rs-te-reset-' + k"
            >
              reset to default
            </button>
          }
        } @else if (inherited(k); as i) {
          <span class="badge">inherited: {{ i }}</span>
        }
        @if (rangeOf(k); as r) {
          <span class="err" role="alert" [attr.data-testid]="'rs-te-range-' + k">{{ r }}</span>
        }
        @for (d of diagsOf(k); track $index) {
          <span [class]="'diag diag--' + d.severity" [attr.data-testid]="'rs-te-diag-' + k">{{
            d.message
          }}</span>
        }
      </div>
    </ng-template>
  `,
  styleUrl: '../data-tab/w34-panel.scss',
  styles: [
    `
      .fcell {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .meta {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 8px;
        align-items: baseline;
        max-width: 280px;
        color: var(--text-secondary);
      }
      .badge {
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 999px;
        padding: 0 6px;
        font-size: 11px;
      }
      .badge--explicit {
        border-color: var(--accent);
        color: var(--text-primary);
      }
      .err,
      .diag--Error {
        color: var(--rk-tone-bad, var(--loss));
      }
      .diag--Warning {
        color: var(--rk-tone-warn, var(--warning, #b26a00));
      }
      .so {
        color: var(--text-secondary);
      }
      .link {
        background: none;
        border: 0;
        padding: 0;
        color: var(--accent);
        cursor: pointer;
        font: inherit;
        text-decoration: underline;
      }
      .link:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
    `,
  ],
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
  /** "stored as inspection #N" on the preview opens it under Past inspections. */
  readonly openInspection = output<number>();
  /** Build › Target (2026-12-23): the one typed model of the draft (explicit / inherited / source-only members). */
  readonly model = input<StudyModel | null>(null);
  /** The engine's validation diagnostics of the draft (`$.target.*` are shown at their member). */
  readonly diagnostics = input<readonly StudyDiagnostic[]>([]);
  /** "edit it in the source": the 1-based line of a source-only member. */
  readonly revealSource = output<number>();

  readonly lockedKeys = LOCKED_TARGET_KEYS;
  /** Members the form must leave as written (source-only). */
  readonly keep = computed(() => sourceOnlyKeys(this.model()));
  readonly otherDiags = computed(() =>
    otherTargetDiagnostics(this.diagnostics(), ['type', ...RANGED_TARGET_KEYS]),
  );
  sourceOnly(k: string): boolean {
    return isSourceOnly(this.model(), k);
  }
  sourceLine(k: string): number {
    return sourceLineOf(this.model(), k);
  }
  explicit(k: string): boolean {
    return isExplicit(this.staged(), k);
  }
  inherited(k: string): string | null {
    return inheritedText(k);
  }
  resettable(k: string): boolean {
    return k !== 'type' && canReset(k) && !this.sourceOnly(k);
  }
  rangeOf(k: string): string | null {
    return rangeProblem(this.staged(), k);
  }
  diagsOf(k: string): StudyDiagnostic[] {
    return diagnosticsOf(this.diagnostics(), k);
  }
  labelOf(k: string): string {
    return targetSpec(k)?.label ?? k;
  }
  helpOf(k: string): string {
    return targetSpec(k)?.help ?? '';
  }
  lockedValue(k: string): string {
    return lockedValue(this.model(), k);
  }
  /** Reset to default: the member is dropped from the staged target (the engine default applies once applied). */
  resetKey(k: string): void {
    if (this.locked() || !this.resettable(k)) return;
    this.set(k as keyof StudyTargetDoc, null);
  }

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
    () =>
      !this.readOnly() &&
      this.auth.hasPermission('studio.edit') &&
      this.studyId() > 0 &&
      this.parses(),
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
    ...rangeProblems(this.staged()),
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
    if (this.keep().size)
      return 'a target value is written in a form this editor cannot show — apply to the draft (it is kept as written) and save the draft.';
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

  /**
   * Number fields update the staged target on EVERY keystroke (review 2026-12-16: on `change` the model only moved on
   * blur, so the first click on "Save target only" landed while it was still disabled and was lost). While the typed
   * text is not a number yet (`badInput`, e.g. "1e"), the last good value stays — a half-typed entry never clears
   * the field.
   */
  setNum(key: keyof StudyTargetDoc, e: Event): void {
    const v = typedNumber(e, this.num);
    if (v !== undefined) this.set(key, v);
  }

  setValueThreshold(e: Event): void {
    const v = typedNumber(e, this.num);
    if (v !== undefined) this.valueThreshold.set(v);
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
      let next = writeTarget(this.studyJson(), this.staged(), this.keep());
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
    let json = writeTarget(this.studyJson(), this.staged(), this.keep());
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
        draftVersion: this.draftVersion(),
      })
      .subscribe({
        next: (r) => {
          // A late answer for an older draft (the engine echoes `draftVersion`) never replaces a newer one.
          if (r.status && isLateAnswer(r.data?.draftVersion, this.draftVersion())) return;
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
}

/** A number input's value as typed: `undefined` while the browser holds text that is not a number yet. */
export function typedNumber(
  e: Event,
  parse: (raw: string) => number | null,
): number | null | undefined {
  const el = e.target as HTMLInputElement | null;
  if (!el || el.validity?.badInput) return undefined;
  return parse(el.value);
}
