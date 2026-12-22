import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { writeFailure } from '@features/research-studio/model/panel-state';

import {
  ANCHORS,
  FC_AREA,
  TIMING_TEXT,
  TIMING_TONE,
  declarationBody,
  declarationProblems,
  declareNotice,
  emptyDeclaration,
  lineageOfDraft,
  timingPreview,
  type DeclarationDraft,
} from '../../model/feature-logic';
import { FeatureApiService } from '../../services/feature-api.service';
import type { FeatureInput } from '../../types/feature.types';

/**
 * Declare a feature (`POST declare`, `smx.manage`; route guarded on the same key): a name, the MECHANISM that motivates it,
 * what would falsify it, its lineage (each input with its availability anchor, offset and publication delay) and — for a
 * searched formula — the trials tested over which window (FR-X13). The TIMING CLASS IS DECIDED BY CODE: the preview here
 * mirrors the engine's classifier, the engine's answer states the class it decided; a diagnostic is never a predictor.
 */
@Component({
  selector: 'app-feature-declare',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, ConfirmDialogComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Declare a feature</h2>
    </div>
    @if (!canManage) {
      <p class="notice notice--warn" role="status" data-testid="fc-dec-forbidden">
        <span>Declaring a feature needs smx.manage.</span>
      </p>
    } @else {
      <p class="small muted" role="note">
        Optional: the catalogue builds itself from Studio, symbolic and vector sources. A
        declaration records a candidate and its lineage.
      </p>
      <form
        class="panel"
        (submit)="$event.preventDefault(); review()"
        aria-labelledby="fc-dec-h"
        data-testid="fc-dec-form"
      >
        <h3 id="fc-dec-h">What it is</h3>
        <div class="row">
          <label class="col">
            Name
            <input
              class="input"
              name="name"
              maxlength="200"
              [ngModel]="d().name"
              (ngModelChange)="set({ name: $event })"
              data-testid="fc-dec-name"
            />
          </label>
          <label class="col">
            Key (optional)
            <input
              class="input"
              name="key"
              maxlength="200"
              [ngModel]="d().key"
              (ngModelChange)="set({ key: $event })"
            />
          </label>
        </div>
        <label class="col">
          Meaning — the mechanism that motivates it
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
        <label class="col">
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
        <div class="row">
          <label class="col">
            Symbol
            <input
              class="input"
              name="symbol"
              maxlength="20"
              [ngModel]="d().symbol"
              (ngModelChange)="set({ symbol: $event })"
            />
          </label>
          <label class="col">
            Timeframe
            <input
              class="input"
              name="tf"
              maxlength="10"
              [ngModel]="d().timeframe"
              (ngModelChange)="set({ timeframe: $event })"
            />
          </label>
          <label class="col">
            Counterpart feature key
            <input
              class="input"
              name="cp"
              maxlength="300"
              [ngModel]="d().counterpartFeatureKey"
              (ngModelChange)="set({ counterpartFeatureKey: $event })"
            />
          </label>
          <label class="col">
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

        <fieldset>
          <legend>Lineage inputs (1–100)</legend>
          @for (i of d().inputs; track $index; let n = $index) {
            <div class="row" [attr.data-testid]="'fc-dec-input-' + n">
              <label class="col">
                Source
                <input
                  class="input"
                  [name]="'src' + n"
                  [ngModel]="i.source"
                  (ngModelChange)="input(n, { source: $event })"
                />
              </label>
              <label class="col">
                Field
                <input
                  class="input"
                  [name]="'fld' + n"
                  [ngModel]="i.field"
                  (ngModelChange)="input(n, { field: $event })"
                />
              </label>
              <label class="col">
                Availability anchor
                <select
                  class="input"
                  [name]="'anc' + n"
                  [ngModel]="i.anchor"
                  (ngModelChange)="input(n, { anchor: $event })"
                  [attr.data-testid]="'fc-dec-anchor-' + n"
                >
                  @for (a of anchors; track a) {
                    <option [value]="a">{{ a }}</option>
                  }
                </select>
              </label>
              <label class="col">
                Offset (min)
                <input
                  class="input"
                  type="number"
                  [name]="'off' + n"
                  [ngModel]="i.offsetMinutes"
                  (ngModelChange)="input(n, { offsetMinutes: numOr0($event) })"
                />
              </label>
              <label class="col">
                Publication delay (min)
                <input
                  class="input"
                  type="number"
                  [name]="'del' + n"
                  [ngModel]="i.publicationDelayMinutes"
                  (ngModelChange)="input(n, { publicationDelayMinutes: numOrNull($event) })"
                />
              </label>
              <label class="col">
                Revision
                <select
                  class="input"
                  [name]="'rev' + n"
                  [ngModel]="i.revision ?? ''"
                  (ngModelChange)="input(n, { revision: $event || null })"
                >
                  <option value="">as recorded</option>
                  <option value="asReleased">as released (first print)</option>
                  <option value="latest">latest revision</option>
                </select>
              </label>
              <button
                type="button"
                class="btn btn-sm"
                (click)="removeInput(n)"
                [disabled]="d().inputs.length <= 1"
                [attr.aria-label]="'Remove input ' + (n + 1)"
              >
                Remove
              </button>
            </div>
          }
          <button
            type="button"
            class="btn btn-sm"
            (click)="addInput()"
            data-testid="fc-dec-add-input"
          >
            Add an input
          </button>
        </fieldset>
        <div class="row">
          <label class="col">
            Transforms (one per line)
            <textarea
              class="input"
              name="tr"
              rows="2"
              [ngModel]="d().transforms"
              (ngModelChange)="set({ transforms: $event })"
            ></textarea>
          </label>
          <label class="col">
            Caveats (one per line)
            <textarea
              class="input"
              name="cav"
              rows="2"
              [ngModel]="d().caveats"
              (ngModelChange)="set({ caveats: $event })"
            ></textarea>
          </label>
          <label class="col">
            If the source disappears
            <input
              class="input"
              name="loss"
              [ngModel]="d().sourceLoss"
              (ngModelChange)="set({ sourceLoss: $event })"
            />
          </label>
          <label class="col">
            Fitted on
            <input
              class="input"
              name="fit"
              [ngModel]="d().fittedOn"
              (ngModelChange)="set({ fittedOn: $event })"
            />
          </label>
        </div>

        <fieldset class="row">
          <legend>The search that produced it (FR-X13)</legend>
          <label class="col">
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
          <label class="col">
            From (UTC)
            <input
              class="input"
              type="datetime-local"
              name="sf"
              [ngModel]="d().searchFromUtc"
              (ngModelChange)="set({ searchFromUtc: $event })"
            />
          </label>
          <label class="col">
            To (UTC)
            <input
              class="input"
              type="datetime-local"
              name="st"
              [ngModel]="d().searchToUtc"
              (ngModelChange)="set({ searchToUtc: $event })"
            />
          </label>
          <label class="col">
            Horizon (bars)
            <input
              class="input"
              type="number"
              name="hz"
              min="1"
              [ngModel]="d().searchHorizonBars"
              (ngModelChange)="set({ searchHorizonBars: numOrNull($event) })"
            />
          </label>
        </fieldset>

        <section aria-labelledby="fc-dec-prev" data-testid="fc-dec-preview">
          <h4 id="fc-dec-prev">
            Timing preview
            <span
              class="pill"
              [class]="'pill tone-' + (timingTone[preview().timingClass] ?? 'muted')"
              >{{ preview().timingClass }}</span
            >
          </h4>
          <p class="small">
            {{ timingText[preview().timingClass] }} A preview: the engine classifies on submit and
            states the class it decided.
          </p>
          <ul class="plain">
            @for (r of preview().reasons; track $index) {
              <li class="small">{{ r }}</li>
            }
          </ul>
        </section>

        @for (p of problems(); track p) {
          <p class="small bad" role="alert">{{ p }}</p>
        }
        <div class="row">
          <button
            type="submit"
            class="btn btn-sm btn-primary"
            [disabled]="!!problems().length"
            data-testid="fc-dec-review"
          >
            Declare…
          </button>
        </div>
        @if (error()) {
          <p class="notice notice--bad" role="alert" data-testid="fc-dec-error">
            <span>{{ error() }}</span>
          </p>
        }
      </form>
    }

    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        role="status"
        data-testid="fc-dec-notice"
      >
        <span>{{ n.text }}</span>
        @if (createdId()) {
          <a [routerLink]="[area, 'entries', createdId()]">Open the entry</a>
        }
      </p>
    }

    <app-confirm-dialog
      [open]="confirming()"
      [title]="'Declare ' + d().name.trim() + '?'"
      [message]="
        'The engine records it as a candidate (expected timing: ' +
        preview().timingClass +
        '). A declaration never changes research, risk, sizing or a strategy.'
      "
      confirmLabel="Declare"
      [loading]="busy()"
      (confirm)="submit()"
      (cancelled)="confirming.set(false)"
    />
  `,
})
export class FeatureDeclarePageComponent {
  private readonly api = inject(FeatureApiService);
  private readonly auth = inject(AuthService);

  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly area = FC_AREA;
  readonly anchors = ANCHORS;
  readonly timingText = TIMING_TEXT;
  readonly timingTone = TIMING_TONE;
  readonly d = signal<DeclarationDraft>(emptyDeclaration());
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  readonly createdId = signal<number | null>(null);
  readonly problems = computed(() => declarationProblems(this.d()));
  readonly preview = computed(() => timingPreview(lineageOfDraft(this.d())));

  set(p: Partial<DeclarationDraft>): void {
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

  review(): void {
    if (this.problems().length) return;
    this.error.set(null);
    this.confirming.set(true);
  }

  submit(): void {
    this.busy.set(true);
    this.api.declare(declarationBody(this.d())).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.confirming.set(false);
        if (r?.status) {
          this.notice.set(declareNotice(r.message, r.data ?? null));
          this.createdId.set(r.data ?? null);
          this.d.set(emptyDeclaration());
        } else if (r?.responseCode === '-202-approval') {
          this.notice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
        } else this.error.set(r?.message || 'The engine refused the declaration.');
      },
      error: (e) => {
        this.busy.set(false);
        this.confirming.set(false);
        this.error.set(writeFailure(e, 'The engine refused the declaration.').message);
      },
    });
  }
}
