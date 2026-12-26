import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

import { SelectValueDirective } from '@shared/directives/select-value.directive';
import type { VisualEdit } from '../visual-editor/visual-editor.component';
import {
  ASSET_CLASSES,
  AVAILABILITY_RULES,
  CONTEXT_PATH,
  ECONOMIC_VALUES,
  MAX_CONTEXT_SERIES,
  MAX_SIDE_INPUTS,
  PRICE_BASES,
  REVISION_REFUSAL,
  SIDE_INPUTS_PATH,
  SIDE_INPUT_KINDS,
  addContextSeries,
  addSideInput,
  changeSideInputKind,
  contextSecurityCall,
  contextSeriesProblems,
  docParses,
  docValue,
  parseOptionalNumber,
  readContextSeries,
  readSideInputs,
  readSource,
  removeItem,
  setContextFallback,
  setItemField,
  setSourceField,
  sideInputProblems,
  sourceProblems,
  type SourceAssertion,
} from '../../model/data-edits';
import { TIMEFRAMES } from '../../model/study-schema';

/**
 * W3 inputs of the study document, edited over the ONE study text (byte-preserving span edits, one undo history):
 * the asserted source identity (`dataset.source`), declared context series (`dataset.contextSeries` — the only
 * series `request.security` may read, literal symbol + timeframe, never below the study's timeframe) and point-in-time
 * side inputs (`dataset.sideInputs`: economic first prints, order-book / tick-flow / crypto-derivative minute facts,
 * each with an age cap — older facts read na, never filled forward).
 */
@Component({
  selector: 'app-rs-inputs-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SelectValueDirective],
  template: `
    <section class="panel" aria-labelledby="rs-in-title" data-testid="rs-inputs-editor">
      <h3 id="rs-in-title">Inputs: source, context series, side inputs</h3>
      @if (!parses()) {
        <p class="banner banner--error" role="alert">
          The study document has a syntax error: fix it in the Study tab (Source) first.
        </p>
      }
      @if (error()) {
        <p class="banner banner--error" role="alert">{{ error() }}</p>
      }

      <h4>Asserted source</h4>
      <p class="hint">
        Optional: the run refuses to start (<code>dataset.identityMismatch</code>) if the loaded
        data is not what you assert here.
      </p>
      <div class="row">
        <label class="field">
          <span>Feed</span>
          <select
            class="input"
            [value]="src().feed ?? ''"
            [disabled]="locked()"
            (change)="setSource('feed', $any($event.target).value)"
          >
            <option value="">not asserted</option>
            <option value="engine.candle">engine.candle (confirmed candles)</option>
          </select>
        </label>
        <label class="field">
          <span>Price basis</span>
          <select
            class="input"
            [value]="src().priceBasis ?? ''"
            [disabled]="locked()"
            (change)="setSource('priceBasis', $any($event.target).value)"
          >
            <option value="">not asserted</option>
            @for (b of priceBases; track b) {
              <option [selected]="(src().priceBasis ?? '') === b" [value]="b">{{ b }}</option>
            }
          </select>
        </label>
        <label class="field">
          <span>Asset class</span>
          <select
            class="input"
            [value]="src().assetClass ?? ''"
            [disabled]="locked()"
            (change)="setSource('assetClass', $any($event.target).value)"
          >
            <option value="">not asserted</option>
            @for (a of assetClasses; track a) {
              <option [selected]="(src().assetClass ?? '') === a" [value]="a">{{ a }}</option>
            }
          </select>
        </label>
        <label class="field">
          <span>Settlement currency (ISO code)</span>
          <input
            class="input num"
            maxlength="3"
            placeholder="not asserted (e.g. USD)"
            [value]="src().settlementCurrency ?? ''"
            [readOnly]="locked()"
            (change)="
              setSource('settlementCurrency', $any($event.target).value.trim().toUpperCase())
            "
          />
        </label>
        <label class="field">
          <span>Calendar (trading-session calendar)</span>
          <input
            class="input"
            maxlength="40"
            placeholder="not asserted"
            [value]="src().calendar ?? ''"
            [readOnly]="locked()"
            (change)="setSource('calendar', $any($event.target).value.trim())"
          />
        </label>
      </div>
      @if (srcProblems().length) {
        <ul class="problems">
          @for (p of srcProblems(); track p) {
            <li>{{ p }}</li>
          }
        </ul>
      }

      <h4>
        Context series <span class="muted small">({{ ctx().length }}/{{ maxContext }})</span>
      </h4>
      <p class="hint">
        A feature program may call <code>request.security</code> only on a series declared here
        (literal symbol and timeframe, lookahead off, never below the study's
        {{ studyTimeframe() }}). A decision whose context is older than its age cap is excluded
        unless a fallback with a reason is declared.
      </p>
      @for (c of ctx(); track $index; let i = $index) {
        <fieldset class="item" [attr.aria-label]="'Context series ' + (c.id || i + 1)">
          <div class="row">
            <label class="field"
              ><span>Id</span>
              <input
                class="input"
                [value]="c.id"
                [readOnly]="locked()"
                (change)="
                  setItem(
                    ctxPath,
                    i,
                    'id',
                    $any($event.target).value.trim(),
                    'Rename a context series'
                  )
                "
              />
            </label>
            <label class="field"
              ><span>Symbol</span>
              <input
                class="input"
                [value]="c.symbol"
                list="rs-in-symbols"
                autocomplete="off"
                aria-describedby="rs-in-symbols-status"
                [readOnly]="locked()"
                (input)="symbolQuery.emit($any($event.target).value)"
                (change)="
                  setItem(
                    ctxPath,
                    i,
                    'symbol',
                    $any($event.target).value.trim().toUpperCase(),
                    'Set a context series symbol'
                  )
                "
              />
            </label>
            <label class="field"
              ><span>Timeframe</span>
              <select
                class="input"
                [value]="c.timeframe"
                [disabled]="locked()"
                (change)="
                  setItem(
                    ctxPath,
                    i,
                    'timeframe',
                    $any($event.target).value,
                    'Set a context series timeframe'
                  )
                "
              >
                @for (t of timeframes; track t) {
                  <option [selected]="c.timeframe === t" [value]="t">{{ t }}</option>
                }
              </select>
            </label>
            <label class="field"
              ><span>Max age (open-market minutes)</span>
              <input
                class="input num"
                type="number"
                min="1"
                max="43200"
                [value]="c.maxAgeMinutes ?? ''"
                [readOnly]="locked()"
                (change)="
                  setItem(
                    ctxPath,
                    i,
                    'maxAgeMinutes',
                    num($any($event.target).value),
                    'Set a context age cap'
                  )
                "
              />
            </label>
            @if (!locked()) {
              <button
                type="button"
                class="btn btn-sm"
                (click)="remove(ctxPath, i, 'Remove a context series')"
                [attr.aria-label]="'Remove context series ' + c.id"
              >
                Remove
              </button>
            }
          </div>
          <label class="field">
            <span
              ><input
                type="checkbox"
                [checked]="!!c.fallback"
                [disabled]="locked()"
                (change)="toggleFallback(i, $any($event.target).checked)"
              />
              Declare a fallback (a stale context is read instead of excluding the decision)</span
            >
          </label>
          @if (c.fallback; as fb) {
            <div class="row">
              <label class="field field--wide"
                ><span>Reason (10–300 characters, recorded with the data)</span>
                <input
                  class="input"
                  maxlength="300"
                  [value]="fb.reason"
                  [readOnly]="locked()"
                  (change)="
                    setFallback(i, {
                      reason: $any($event.target).value,
                      maxAgeMinutes: fb.maxAgeMinutes,
                    })
                  "
                />
              </label>
              <label class="field"
                ><span>Fallback age cap (1–10080 min)</span>
                <input
                  class="input num"
                  type="number"
                  min="1"
                  max="10080"
                  [value]="fb.maxAgeMinutes ?? ''"
                  [readOnly]="locked()"
                  (change)="
                    setFallback(i, {
                      reason: fb.reason,
                      maxAgeMinutes: num($any($event.target).value),
                    })
                  "
                />
              </label>
            </div>
          }
          <p class="small muted">
            Read it as <code>{{ securityCall(c) }}</code>
          </p>
          @if (ctxProblems()[i]?.length) {
            <ul class="problems">
              @for (p of ctxProblems()[i]; track p) {
                <li>{{ p }}</li>
              }
            </ul>
          }
        </fieldset>
      }
      @if (!locked()) {
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="ctx().length >= maxContext"
          (click)="addCtx()"
          data-testid="rs-in-add-context"
        >
          Add a context series
        </button>
      }

      <h4>
        Side inputs <span class="muted small">({{ side().length }}/{{ maxSide }})</span>
      </h4>
      <p class="hint">
        Each side input becomes a feature column named by its id, joined point in time: the last
        fact available at or before the decision, older than its age cap → na (never filled
        forward). Economic inputs read the FIRST print.
      </p>
      @for (s of side(); track $index; let i = $index) {
        <fieldset class="item" [attr.aria-label]="'Side input ' + (s.id || i + 1)">
          <div class="row">
            <label class="field"
              ><span>Id (feature column)</span>
              <input
                class="input"
                [value]="s.id"
                [readOnly]="locked()"
                (change)="
                  setItem(
                    sidePath,
                    i,
                    'id',
                    $any($event.target).value.trim(),
                    'Rename a side input'
                  )
                "
              />
            </label>
            <label class="field"
              ><span>Kind</span>
              <select
                class="input"
                [value]="s.kind"
                [disabled]="locked()"
                (change)="setKind(i, $any($event.target).value)"
              >
                @for (k of kinds(); track k) {
                  <option [selected]="s.kind === k" [value]="k">{{ k }}</option>
                }
              </select>
            </label>
            <label class="field"
              ><span>Field</span>
              <select
                class="input"
                [appSelectValue]="s.field ?? ''"
                [disabled]="locked()"
                [attr.aria-describedby]="s.field ? 'rs-in-field-desc-' + i : null"
                [attr.data-testid]="'rs-in-field-' + i"
                (change)="
                  setItem(sidePath, i, 'field', $any($event.target).value, 'Set a side input field')
                "
              >
                <option value="">— choose —</option>
                @for (f of fieldsFor(s.kind); track f) {
                  <option [value]="f">
                    {{ fieldLabel(s.kind, f) }}
                  </option>
                }
                @if (s.field && !fieldsFor(s.kind).includes(s.field)) {
                  <option [value]="s.field">{{ s.field }} (not in the catalogue)</option>
                }
              </select>
            </label>
            @if (s.kind === 'economic') {
              <label class="field"
                ><span>Country</span>
                <select
                  class="input"
                  [appSelectValue]="s.country ?? ''"
                  [disabled]="locked()"
                  (change)="
                    setItem(
                      sidePath,
                      i,
                      'country',
                      $any($event.target).value,
                      'Set a side input country'
                    )
                  "
                >
                  <option value="">any</option>
                  @for (c of countries(); track c) {
                    <option [value]="c">
                      {{ countryLabel(c) }}
                    </option>
                  }
                  @if (s.country && !countries().includes(s.country)) {
                    <option [value]="s.country">{{ s.country }} (not in the catalogue)</option>
                  }
                </select>
              </label>
              <label class="field"
                ><span>Value</span>
                <select
                  class="input"
                  [value]="s.value ?? 'actual'"
                  [disabled]="locked()"
                  (change)="
                    setItem(
                      sidePath,
                      i,
                      'value',
                      $any($event.target).value,
                      'Set a side input value'
                    )
                  "
                >
                  @for (v of economicValues; track v) {
                    <option [selected]="(s.value ?? 'actual') === v" [value]="v">{{ v }}</option>
                  }
                </select>
              </label>
              <label class="field"
                ><span>Revision</span>
                <select
                  class="input"
                  [value]="s.revision ?? ''"
                  [disabled]="locked()"
                  (change)="setRevision(i, $any($event.target))"
                >
                  <option value="">first print (default)</option>
                  <option value="asReleased">asReleased</option>
                  <option value="latest">latest (refused)</option>
                </select>
              </label>
            } @else {
              <label class="field"
                ><span>Symbol</span>
                <input
                  class="input"
                  [value]="s.symbol ?? ''"
                  list="rs-in-symbols"
                  autocomplete="off"
                  aria-describedby="rs-in-symbols-status"
                  [readOnly]="locked()"
                  (input)="symbolQuery.emit($any($event.target).value)"
                  (change)="
                    setItem(
                      sidePath,
                      i,
                      'symbol',
                      $any($event.target).value.trim().toUpperCase(),
                      'Set a side input symbol'
                    )
                  "
                />
              </label>
              <label class="field"
                ><span>Availability</span>
                <select
                  class="input"
                  [value]="s.availability ?? ''"
                  [disabled]="locked()"
                  (change)="
                    setItem(
                      sidePath,
                      i,
                      'availability',
                      $any($event.target).value,
                      'Set a side input availability rule'
                    )
                  "
                >
                  <option value="">engine default</option>
                  @for (a of availabilityRules; track a) {
                    <option [selected]="(s.availability ?? '') === a" [value]="a">{{ a }}</option>
                  }
                </select>
              </label>
            }
            <label class="field"
              ><span>Max age (min, required)</span>
              <input
                class="input num"
                type="number"
                min="1"
                max="576000"
                [value]="s.maxAgeMinutes ?? ''"
                [readOnly]="locked()"
                (change)="
                  setItem(
                    sidePath,
                    i,
                    'maxAgeMinutes',
                    num($any($event.target).value),
                    'Set a side input age cap'
                  )
                "
              />
            </label>
            <label class="field"
              ><span>Publication delay (min)</span>
              <input
                class="input num"
                type="number"
                min="0"
                max="1440"
                [value]="s.delayMinutes ?? ''"
                [readOnly]="locked()"
                (change)="
                  setItem(
                    sidePath,
                    i,
                    'delayMinutes',
                    num($any($event.target).value),
                    'Set a side input delay'
                  )
                "
              />
            </label>
            @if (!locked()) {
              <button
                type="button"
                class="btn btn-sm"
                (click)="remove(sidePath, i, 'Remove a side input')"
                [attr.aria-label]="'Remove side input ' + s.id"
              >
                Remove
              </button>
            }
          </div>
          @if (s.field) {
            <p
              class="note small"
              [id]="'rs-in-field-desc-' + i"
              [attr.data-testid]="'rs-in-field-desc-' + i"
            >
              <strong>{{ s.field }}</strong> —
              {{
                fieldDescription(s.kind, s.field) ?? 'the engine has no description of this field.'
              }}
            </p>
          }
          @if (revisionRefusal() === i) {
            <p class="problems" role="alert">{{ revisionText }}</p>
          }
          @if (sideProblems()[i]?.length) {
            <ul class="problems">
              @for (p of sideProblems()[i]; track p) {
                <li>{{ p }}</li>
              }
            </ul>
          }
        </fieldset>
      }
      @if (!locked()) {
        <div class="row">
          <label class="field"
            ><span>New side input of kind</span>
            <select class="input" #newKind>
              @for (k of kinds(); track k) {
                <option [value]="k">{{ k }}</option>
              }
            </select>
          </label>
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="side().length >= maxSide"
            (click)="addSide(newKind.value)"
            data-testid="rs-in-add-side"
          >
            Add a side input
          </button>
        </div>
      }
      <datalist id="rs-in-symbols" data-testid="rs-in-symbols">
        @for (s of symbols(); track s) {
          <option [value]="s"></option>
        }
      </datalist>
      <p
        id="rs-in-symbols-status"
        class="sr-only"
        role="status"
        aria-live="polite"
        data-testid="rs-in-symbols-status"
      >
        {{ symbolSearchStatus() }}
      </p>
    </section>
  `,
  styleUrl: '../data-tab/w34-panel.scss',
})
export class InputsEditorComponent {
  readonly studyJson = input('');
  readonly readOnly = input(true);
  /** `target-catalog` → `sideInputFields` (kind → fields); null while it loads. */
  readonly sideInputFields = input<Readonly<Record<string, readonly string[]>> | null>(null);
  readonly sideInputKinds = input<readonly string[] | null>(null);
  /** `target-catalog` → `sideInputFieldDescriptions` (kind → field → words); null on older engines. */
  readonly sideInputFieldDescriptions = input<Readonly<
    Record<string, Readonly<Record<string, string>>>
  > | null>(null);
  readonly countries = input<readonly string[]>([]);
  /** `target-catalog` → `economicCountryNames` (code → "United States (USD)"); null on older engines. */
  readonly countryNames = input<Readonly<Record<string, string>> | null>(null);
  /** Symbol suggestions, searched by the engine (the Data tab answers `symbolQuery`). */
  readonly symbols = input<readonly string[]>([]);
  /** One sentence about the latest symbol search, announced to assistive technology. */
  readonly symbolSearchStatus = input('');
  /** What the person types into a symbol field (the Data tab searches the engine, debounced). */
  readonly symbolQuery = output<string>();
  readonly edit = output<VisualEdit>();

  readonly maxContext = MAX_CONTEXT_SERIES;
  readonly maxSide = MAX_SIDE_INPUTS;
  readonly timeframes = TIMEFRAMES;
  readonly priceBases = PRICE_BASES;
  readonly assetClasses = ASSET_CLASSES;
  readonly economicValues = ECONOMIC_VALUES;
  readonly availabilityRules = AVAILABILITY_RULES;
  readonly ctxPath = CONTEXT_PATH;
  readonly sidePath = SIDE_INPUTS_PATH;
  readonly revisionText = REVISION_REFUSAL;
  readonly securityCall = contextSecurityCall;
  readonly num = parseOptionalNumber;

  readonly error = signal<string | null>(null);
  readonly revisionRefusal = signal<number | null>(null);
  readonly parses = computed(() => docParses(this.studyJson()));
  readonly locked = computed(() => this.readOnly() || !this.parses());
  readonly src = computed(() => readSource(this.studyJson()));
  readonly srcProblems = computed(() => sourceProblems(this.src()));
  readonly ctx = computed(() => readContextSeries(this.studyJson()));
  readonly side = computed(() => readSideInputs(this.studyJson()));
  readonly kinds = computed(() =>
    this.sideInputKinds()?.length ? this.sideInputKinds()! : SIDE_INPUT_KINDS,
  );
  private readonly study = computed(() => ({
    symbol: String(docValue(this.studyJson(), ['dataset', 'symbol']) ?? ''),
    timeframe: String(docValue(this.studyJson(), ['dataset', 'timeframe']) ?? 'H1'),
  }));
  readonly studyTimeframe = computed(() => this.study().timeframe);
  readonly ctxProblems = computed(() => contextSeriesProblems(this.ctx(), this.study()));
  readonly sideProblems = computed(() =>
    sideInputProblems(
      this.side(),
      this.sideInputFields(),
      this.ctx().map((c) => c.id),
    ),
  );

  fieldsFor(kind: string): readonly string[] {
    return this.sideInputFields()?.[kind] ?? [];
  }

  fieldDescription(kind: string, field: string): string | null {
    return this.sideInputFieldDescriptions()?.[kind]?.[field] ?? null;
  }

  /** "NFP — Non Farm Payrolls (monthly change, thousands)"; the bare code when the engine sent no description. */
  fieldLabel(kind: string, field: string): string {
    const d = this.fieldDescription(kind, field);
    return d ? `${field} — ${d}` : field;
  }

  /** "US — United States (USD)"; the bare code when the engine sent no name. */
  countryLabel(code: string): string {
    const n = this.countryNames()?.[code];
    return n ? `${code} — ${n}` : code;
  }

  private apply(fn: (text: string) => string, label: string): void {
    if (this.locked()) return;
    try {
      const next = fn(this.studyJson());
      this.error.set(null);
      if (next !== this.studyJson()) this.edit.emit({ text: next, label });
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'The edit could not be applied.');
    }
  }

  setSource(key: keyof SourceAssertion, value: string): void {
    this.apply((t) => setSourceField(t, key, value || null), 'Assert the dataset source');
  }

  setItem(
    path: readonly (string | number)[],
    index: number,
    key: string,
    value: unknown,
    label: string,
  ): void {
    this.apply((t) => setItemField(t, path, index, key, value), label);
  }

  remove(path: readonly (string | number)[], index: number, label: string): void {
    this.apply((t) => removeItem(t, path, index), label);
  }

  addCtx(): void {
    this.apply((t) => addContextSeries(t, this.study().timeframe), 'Add a context series');
  }

  toggleFallback(i: number, on: boolean): void {
    this.apply(
      (t) => setContextFallback(t, i, on ? { reason: '', maxAgeMinutes: 1440 } : null),
      on ? 'Declare a context fallback' : 'Remove a context fallback',
    );
  }

  setFallback(i: number, fb: { reason: string; maxAgeMinutes: number | null }): void {
    this.apply((t) => setContextFallback(t, i, fb), 'Edit a context fallback');
  }

  addSide(kind: string): void {
    this.apply((t) => addSideInput(t, kind), 'Add a side input');
  }

  setKind(i: number, kind: string): void {
    this.apply((t) => changeSideInputKind(t, i, kind), 'Change a side input kind');
  }

  /** `latest` is refused with the engine's own reason (and never written). */
  setRevision(i: number, el: HTMLSelectElement): void {
    const value = el.value;
    if (value === 'latest') {
      this.revisionRefusal.set(i);
      el.value = this.side()[i]?.revision ?? '';
      return;
    }
    this.revisionRefusal.set(null);
    this.setItem(SIDE_INPUTS_PATH, i, 'revision', value || null, 'Set a side input revision');
  }
}
