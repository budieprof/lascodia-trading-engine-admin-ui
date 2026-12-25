import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkStateComponent,
  num,
  type RkFact,
} from '@shared/components/research-kit';
import { writeFailure } from '@features/research-studio/model/panel-state';

import {
  FC_AREA,
  POST_DECISION_ANCHORS,
  PRE_DECISION_ANCHORS,
  TIMING_TEXT,
  declarationBody,
  declarationProblems,
  declareNotice,
  emptyDeclaration,
  lineageOfDraft,
  timingPreview,
  timingState,
  type DeclarationDraft,
} from '../../model/feature-logic';
import { FeatureApiService } from '../../services/feature-api.service';
import type { FeatureInput } from '../../types/feature.types';

/**
 * Declare a feature (`POST declare`, `smx.manage`; route guarded on the same key): what will the engine record, and will
 * the code classify it as a predictor or a diagnostic? A name, the MECHANISM that motivates it, what would falsify it,
 * its lineage (each input with its availability anchor — grouped before / after the decision —, offset, publication
 * delay and lookback) and, for a searched formula, the trials tested over which window (FR-X13). The TIMING PREVIEW sits
 * beside the form and mirrors the engine's classifier; the engine's answer states the class it decided. Problems show
 * once a field is touched. A declaration is additive and versioned (plain confirm, no typed word).
 */
@Component({
  selector: 'app-feature-declare',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RkPageShellComponent,
    RkSectionComponent,
    RkFactGridComponent,
    RkChipComponent,
    RkStateComponent,
    RkConfirmActionComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss'],
  styles: [
    `
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
        gap: 8px 12px;
      }
      label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11.5px;
        color: var(--text-secondary);
        min-width: 0;
      }
      label.wide {
        grid-column: 1 / -1;
      }
      textarea.input {
        min-height: 56px;
      }
      .rk-table-wrap {
        overflow: auto;
      }
      .rk-table-wrap:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: -2px;
      }
      .rk-table td {
        height: var(--rk-row-h-comfy, 36px);
        vertical-align: middle;
      }
      .rk-table .input {
        width: 100%;
        min-width: 80px;
      }
      .rk-table .narrow {
        min-width: 70px;
        max-width: 90px;
      }
      .add {
        margin-top: 8px;
      }
      .muted {
        color: var(--text-secondary);
        font-size: 12px;
      }
      .reasons {
        margin: 6px 0 0;
        padding: 0;
        list-style: none;
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 12.5px;
      }
      .problems {
        margin: 8px 0 0;
        padding: 0;
        list-style: none;
        font-size: 12px;
        color: var(--rk-tone-bad);
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .rail-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin-top: 10px;
      }
      .sticky {
        position: sticky;
        top: 12px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .note {
        margin: 0;
        padding: 8px 12px;
        font-size: 12.5px;
        border: 1px solid var(--rk-hairline, var(--border));
        border-left: 3px solid var(--rk-tone-bad);
        border-radius: 8px;
      }
      .success {
        padding: 12px 14px;
        border: 1px solid color-mix(in srgb, var(--rk-tone-ok) 45%, transparent);
        border-left: 3px solid var(--rk-tone-ok);
        border-radius: 10px;
        background: var(--rk-surface, var(--bg-primary));
      }
      .success.warn {
        border-color: color-mix(in srgb, var(--rk-tone-warn) 45%, transparent);
        border-left-color: var(--rk-tone-warn);
      }
      .success p {
        margin: 0 0 8px;
        font-size: 13px;
      }
      .success .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        align-items: center;
      }
      a {
        color: var(--accent);
      }
      a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
        border-radius: 3px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="SMX · Feature catalogue · declare"
      title="Declare a feature"
      lede="Optional: the catalogue builds itself from Studio, symbolic and vector sources. A declaration records a candidate and its lineage; the code decides whether it is a predictor."
      [rail]="canManage && !notice()"
      railLabel="Timing preview and what gets recorded"
    >
      @if (!canManage) {
        <rk-state
          status="noPermission"
          permission="smx.manage"
          why="declaring writes a catalogue entry"
        />
        <p class="muted" data-testid="fc-dec-forbidden">Declaring a feature needs smx.manage.</p>
      } @else if (notice(); as n) {
        <div
          class="success"
          [class.warn]="n.tone === 'warn'"
          role="status"
          data-testid="fc-dec-notice"
        >
          <p><strong>Declared.</strong> {{ n.text }}</p>
          <p class="muted"
            >A new catalogue entry, versioned; nothing in research, risk, sizing or a strategy
            changed.</p
          >
          <div class="actions">
            @if (createdId()) {
              <a [routerLink]="[area, 'entries', createdId()]" data-testid="fc-dec-open"
                >Open the entry</a
              >
            }
            <button
              type="button"
              class="btn btn-sm"
              (click)="another()"
              data-testid="fc-dec-another"
            >
              Declare another
            </button>
          </div>
        </div>
      } @else {
        <form
          (submit)="$event.preventDefault()"
          aria-label="Declare a feature"
          data-testid="fc-dec-form"
        >
          <div class="sticky-body" style="display: flex; flex-direction: column; gap: 12px">
            <rk-section title="What it is">
              <div class="grid">
                <label>
                  Name (required)
                  <input
                    class="input"
                    name="name"
                    maxlength="200"
                    [ngModel]="d().name"
                    (ngModelChange)="set({ name: $event })"
                    data-testid="fc-dec-name"
                  />
                </label>
                <label>
                  Key (optional — the engine derives one)
                  <input
                    class="input"
                    name="key"
                    maxlength="200"
                    [ngModel]="d().key"
                    (ngModelChange)="set({ key: $event })"
                  />
                </label>
                <label class="wide">
                  Meaning — the mechanism that motivates it (required)
                  <textarea
                    class="input"
                    name="meaning"
                    rows="3"
                    maxlength="4000"
                    [ngModel]="d().meaning"
                    (ngModelChange)="set({ meaning: $event })"
                    data-testid="fc-dec-meaning"
                  ></textarea>
                </label>
                <label class="wide">
                  Falsified by (optional)
                  <textarea
                    class="input"
                    name="falsified"
                    rows="2"
                    maxlength="2000"
                    [ngModel]="d().falsifiedBy"
                    (ngModelChange)="set({ falsifiedBy: $event })"
                  ></textarea>
                </label>
              </div>
            </rk-section>

            <rk-section
              title="Scope"
              hint="Empty symbol and timeframe = any market. Keys are catalogue feature keys (see the catalogue)."
            >
              <div class="grid">
                <label>
                  Symbol
                  <input
                    class="input"
                    name="symbol"
                    maxlength="20"
                    [ngModel]="d().symbol"
                    (ngModelChange)="set({ symbol: $event })"
                  />
                </label>
                <label>
                  Timeframe
                  <input
                    class="input"
                    name="tf"
                    maxlength="10"
                    [ngModel]="d().timeframe"
                    (ngModelChange)="set({ timeframe: $event })"
                  />
                </label>
                <label>
                  Counterpart feature key
                  <input
                    class="input"
                    name="cp"
                    maxlength="300"
                    [ngModel]="d().counterpartFeatureKey"
                    (ngModelChange)="set({ counterpartFeatureKey: $event })"
                  />
                </label>
                <label>
                  Implemented by (feature key)
                  <input
                    class="input"
                    name="impl"
                    maxlength="300"
                    [ngModel]="d().implementationFeatureKey"
                    (ngModelChange)="set({ implementationFeatureKey: $event })"
                  />
                </label>
              </div>
              <p class="muted" style="margin: 6px 0 0">
                <a [routerLink]="[area, 'entries']">Look a key up in the catalogue</a>
              </p>
            </rk-section>

            <rk-section
              title="Lineage inputs"
              [count]="d().inputs.length"
              countNoun="inputs"
              hint="1–100 inputs. The anchor decides the timing: anything observed after the decision makes a diagnostic."
              [flush]="true"
            >
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Lineage inputs editor table"
              >
                <table class="rk-table">
                  <caption class="sr-only">Each input with its availability</caption>
                  <thead>
                    <tr>
                      <th scope="col">Source</th>
                      <th scope="col">Field</th>
                      <th scope="col">Symbol</th>
                      <th scope="col">Anchor</th>
                      <th scope="col" class="num">Offset (min)</th>
                      <th scope="col" class="num">Pub. delay (min)</th>
                      <th scope="col" class="num">Lookback (bars)</th>
                      <th scope="col">Revision</th>
                      <th scope="col"><span class="sr-only">Remove</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (i of d().inputs; track $index; let n = $index) {
                      <tr [attr.data-testid]="'fc-dec-input-' + n">
                        <td>
                          <input
                            class="input"
                            [name]="'src' + n"
                            [attr.aria-label]="'Input ' + (n + 1) + ' source'"
                            [ngModel]="i.source"
                            (ngModelChange)="input(n, { source: $event })"
                          />
                        </td>
                        <td>
                          <input
                            class="input"
                            [name]="'fld' + n"
                            [attr.aria-label]="'Input ' + (n + 1) + ' field'"
                            [ngModel]="i.field"
                            (ngModelChange)="input(n, { field: $event })"
                          />
                        </td>
                        <td>
                          <input
                            class="input narrow"
                            [name]="'sym' + n"
                            maxlength="20"
                            placeholder="feature's"
                            [attr.aria-label]="'Input ' + (n + 1) + ' symbol'"
                            [ngModel]="i.symbol ?? ''"
                            (ngModelChange)="input(n, { symbol: $event || null })"
                          />
                        </td>
                        <td>
                          <select
                            class="input"
                            [name]="'anc' + n"
                            [attr.aria-label]="'Input ' + (n + 1) + ' availability anchor'"
                            [ngModel]="i.anchor"
                            (ngModelChange)="input(n, { anchor: $event })"
                            [attr.data-testid]="'fc-dec-anchor-' + n"
                          >
                            <optgroup label="Before the decision">
                              @for (a of pre; track a) {
                                <option [value]="a">{{ a }}</option>
                              }
                            </optgroup>
                            <optgroup label="After the decision (diagnostic)">
                              @for (a of post; track a) {
                                <option [value]="a">{{ a }}</option>
                              }
                            </optgroup>
                          </select>
                        </td>
                        <td class="num">
                          <input
                            class="input narrow"
                            type="number"
                            [name]="'off' + n"
                            [attr.aria-label]="'Input ' + (n + 1) + ' offset in minutes'"
                            [ngModel]="i.offsetMinutes"
                            (ngModelChange)="input(n, { offsetMinutes: numOr0($event) })"
                          />
                        </td>
                        <td class="num">
                          <input
                            class="input narrow"
                            type="number"
                            [name]="'del' + n"
                            placeholder="none"
                            [attr.aria-label]="'Input ' + (n + 1) + ' publication delay in minutes'"
                            [ngModel]="i.publicationDelayMinutes"
                            (ngModelChange)="
                              input(n, { publicationDelayMinutes: numOrNull($event) })
                            "
                          />
                        </td>
                        <td class="num">
                          <input
                            class="input narrow"
                            type="number"
                            min="0"
                            [name]="'lb' + n"
                            placeholder="—"
                            [attr.aria-label]="'Input ' + (n + 1) + ' lookback in bars'"
                            [ngModel]="i.lookbackBars"
                            (ngModelChange)="input(n, { lookbackBars: numOrNull($event) })"
                          />
                        </td>
                        <td>
                          <select
                            class="input"
                            [name]="'rev' + n"
                            [attr.aria-label]="'Input ' + (n + 1) + ' revision'"
                            [ngModel]="i.revision ?? ''"
                            (ngModelChange)="input(n, { revision: $event || null })"
                          >
                            <option value="">as recorded</option>
                            <option value="asReleased">as released (first print)</option>
                            <option value="latest">latest revision</option>
                          </select>
                        </td>
                        <td>
                          <button
                            type="button"
                            class="btn btn-sm"
                            (click)="removeInput(n)"
                            [disabled]="d().inputs.length <= 1"
                            [attr.aria-label]="'Remove input ' + (n + 1)"
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <div style="padding: 8px 14px">
                <button
                  type="button"
                  class="btn btn-sm add"
                  (click)="addInput()"
                  data-testid="fc-dec-add-input"
                >
                  Add an input
                </button>
              </div>
            </rk-section>

            <rk-section title="Lineage details">
              <div class="grid">
                <label>
                  Transforms (one per line)
                  <textarea
                    class="input"
                    name="tr"
                    rows="2"
                    [ngModel]="d().transforms"
                    (ngModelChange)="set({ transforms: $event })"
                  ></textarea>
                </label>
                <label>
                  Caveats (one per line)
                  <textarea
                    class="input"
                    name="cav"
                    rows="2"
                    [ngModel]="d().caveats"
                    (ngModelChange)="set({ caveats: $event })"
                  ></textarea>
                </label>
                <label>
                  Calendars (one per line)
                  <textarea
                    class="input"
                    name="cal"
                    rows="2"
                    [ngModel]="d().calendars"
                    (ngModelChange)="set({ calendars: $event })"
                  ></textarea>
                </label>
                <label>
                  If the source disappears
                  <input
                    class="input"
                    name="loss"
                    placeholder="unknown"
                    [ngModel]="d().sourceLoss"
                    (ngModelChange)="set({ sourceLoss: $event })"
                  />
                </label>
                <label>
                  Fitted on
                  <input
                    class="input"
                    name="fit"
                    placeholder="nothing fitted"
                    [ngModel]="d().fittedOn"
                    (ngModelChange)="set({ fittedOn: $event })"
                  />
                </label>
              </div>
            </rk-section>

            <rk-section
              title="The search that produced it"
              hint="FR-X13: a searched formula states how many trials it was chosen from, over which window."
            >
              <div class="grid">
                <label>
                  Trials tested (0 = no search)
                  <input
                    class="input"
                    type="number"
                    name="trials"
                    min="0"
                    [ngModel]="d().searchTrials"
                    (ngModelChange)="set({ searchTrials: numOrNull($event) })"
                    data-testid="fc-dec-trials"
                  />
                </label>
                <label>
                  Search from (UTC)
                  <input
                    class="input"
                    type="datetime-local"
                    name="sf"
                    [ngModel]="d().searchFromUtc"
                    (ngModelChange)="set({ searchFromUtc: $event })"
                  />
                </label>
                <label>
                  Search to (UTC)
                  <input
                    class="input"
                    type="datetime-local"
                    name="st"
                    [ngModel]="d().searchToUtc"
                    (ngModelChange)="set({ searchToUtc: $event })"
                  />
                </label>
                <label>
                  Horizon (bars)
                  <input
                    class="input"
                    type="number"
                    name="hz"
                    min="1"
                    placeholder="default 20 bars"
                    [ngModel]="d().searchHorizonBars"
                    (ngModelChange)="set({ searchHorizonBars: numOrNull($event) })"
                  />
                </label>
                <label>
                  RI registration id (optional)
                  <input
                    class="input"
                    type="number"
                    name="reg"
                    min="1"
                    [ngModel]="d().registrationId"
                    (ngModelChange)="set({ registrationId: numOrNull($event) })"
                  />
                </label>
              </div>
            </rk-section>

            @if (error()) {
              <p class="note" role="alert" data-testid="fc-dec-error">{{ error() }}</p>
            }
          </div>
        </form>
      }

      <ng-container rkRail>
        @if (canManage && !notice()) {
          <div class="sticky">
            <rk-section title="Timing preview" testId="fc-dec-preview">
              <span rkTitleAfter><rk-chip [state]="previewState()" size="sm" /></span>
              <p class="muted" style="margin: 0">
                {{ timingText[preview().timingClass] }} A preview (timing-v1): the engine classifies
                on submit and states the class it decided.
              </p>
              <ul class="reasons">
                @for (r of preview().reasons; track $index) {
                  <li>{{ r }}</li>
                }
              </ul>
            </rk-section>
            <rk-section title="What gets recorded">
              <rk-fact-grid [facts]="summaryFacts()" [columns]="1" />
              @if (touched() && problems().length) {
                <ul class="problems">
                  @for (p of problems(); track p) {
                    <li role="alert">{{ p }}</li>
                  }
                </ul>
              } @else if (problems().length) {
                <p class="muted" style="margin: 8px 0 0">
                  {{ problems().length === 1 ? '1 thing' : problems().length + ' things' }} to
                  complete before declaring.
                </p>
              }
              <div class="rail-actions">
                <rk-confirm-action
                  label="Declare…"
                  [title]="'Declare ' + (d().name.trim() || 'this feature') + '?'"
                  [summary]="confirmSummary()"
                  [changes]="confirmChanges"
                  [unchanged]="confirmUnchanged"
                  undo="A declaration is never deleted; a change writes version n + 1."
                  confirmLabel="Declare"
                  variant="primary"
                  [busy]="busy()"
                  busyLabel="Declaring…"
                  [disabled]="!!problems().length"
                  testId="fc-dec-review"
                  (confirmed)="submit()"
                />
              </div>
            </rk-section>
          </div>
        }
      </ng-container>
    </rk-page-shell>
  `,
})
export class FeatureDeclarePageComponent {
  private readonly api = inject(FeatureApiService);
  private readonly auth = inject(AuthService);

  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly area = FC_AREA;
  readonly pre = PRE_DECISION_ANCHORS;
  readonly post = POST_DECISION_ANCHORS;
  readonly timingText = TIMING_TEXT;
  readonly confirmChanges = ['A new catalogue entry is recorded as a candidate, versioned.'];
  readonly confirmUnchanged = ['No research, risk, sizing or strategy changes.'];
  readonly d = signal<DeclarationDraft>(emptyDeclaration());
  /** Problems show once a field was touched (never on first paint). */
  readonly touched = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  readonly createdId = signal<number | null>(null);
  readonly problems = computed(() => declarationProblems(this.d()));
  readonly preview = computed(() => timingPreview(lineageOfDraft(this.d())));
  readonly previewState = computed(() => timingState(this.preview().timingClass));
  readonly summaryFacts = computed<RkFact[]>(() => {
    const d = this.d();
    return [
      { label: 'Name', value: d.name.trim(), empty: 'not given yet' },
      { label: 'Key', value: d.key.trim(), empty: 'derived by the engine', mono: true },
      {
        label: 'Inputs',
        value: num(d.inputs.length),
        unit: d.inputs.length === 1 ? 'input' : 'inputs',
      },
      {
        label: 'Search trials',
        value: d.searchTrials === null ? null : num(d.searchTrials),
        unit: 'trials',
        empty: '0 (no search)',
      },
      { label: 'Expected timing', value: this.preview().timingClass, aside: 'preview' },
    ];
  });

  confirmSummary(): string {
    return `The engine records it as a candidate (expected timing: ${this.preview().timingClass}) and states the class it decided.`;
  }

  set(p: Partial<DeclarationDraft>): void {
    this.touched.set(true);
    this.d.set({ ...this.d(), ...p });
  }

  input(n: number, p: Partial<FeatureInput>): void {
    this.set({ inputs: this.d().inputs.map((x, i) => (i === n ? { ...x, ...p } : x)) });
  }

  addInput(): void {
    if (this.d().inputs.length >= 100) return;
    this.set({
      inputs: [...this.d().inputs, { source: '', field: '', anchor: 'barClose', offsetMinutes: 0 }],
    });
  }

  removeInput(n: number): void {
    if (this.d().inputs.length <= 1) return;
    this.set({ inputs: this.d().inputs.filter((_, i) => i !== n) });
  }

  numOr0(v: unknown): number {
    const n = typeof v === 'number' ? v : Number(v);
    return v === '' || v === null || v === undefined ? 0 : n;
  }

  numOrNull(v: unknown): number | null {
    if (v === '' || v === null || v === undefined) return null;
    return typeof v === 'number' ? v : Number(v);
  }

  another(): void {
    this.notice.set(null);
    this.createdId.set(null);
    this.error.set(null);
    this.touched.set(false);
    this.d.set(emptyDeclaration());
  }

  submit(): void {
    if (this.problems().length) return;
    this.error.set(null);
    this.busy.set(true);
    this.api.declare(declarationBody(this.d())).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r?.status) {
          this.notice.set(declareNotice(r.message, r.data ?? null));
          this.createdId.set(r.data ?? null);
          this.d.set(emptyDeclaration());
          this.touched.set(false);
        } else if (r?.responseCode === '-202-approval') {
          this.notice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
        } else this.error.set(r?.message || 'The engine refused the declaration.');
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(writeFailure(e, 'The engine refused the declaration.').message);
      },
    });
  }
}
