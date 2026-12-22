import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { typedMatches } from '@shared/components/typed-confirm/typed-matches';

import { writeFailure } from '../../../model/panel-state';
import {
  LEDGER_TIMEFRAMES,
  LINKED_RUN_KINDS,
  exposureProblems,
  parseDesign,
  registrationProblems,
  utcOf,
} from '../../model/ri-forms';
import { RiExposureApiService } from '../../services/ri-api.service';
import {
  EXPOSURE_PURPOSES,
  OUTCOME_FAMILIES_V1,
  type CreateRegistrationRequest,
  type DeclareExposureRequest,
  type ExposurePurpose,
} from '../../types/ri.types';

type Which = 'registration' | 'exposure';

/**
 * The exposure ledger's two producer writes for a person (`intel.register`; engine wave A1): pre-register a trial plan
 * (`POST registrations`) and declare looks an external tool took at a window (`POST exposure`). Importers and pipelines
 * call the same routes; nothing in the research flow waits for either. Both are idempotent by key; the engine's message
 * says whether a declaration counted as registered or UNREGISTERED (and why) — shown verbatim. Confirmation on a Spent
 * window is refused while freshness is enforced (`-11`, in place). Inline styles (used inside the Freshness page).
 */
@Component({
  selector: 'app-ri-ledger-writes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ConfirmDialogComponent, TypedConfirmComponent],
  styles: [
    `
      .consequence {
        margin: 8px 0;
        font-size: 13px;
      }
      :host {
        display: block;
      }
      .grid {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: flex-end;
      }
      label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 0.78rem;
        min-width: 0;
      }
      .wide {
        flex: 1 1 18rem;
      }
      input,
      select,
      textarea {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 4px 6px;
        background: transparent;
        color: inherit;
        font: inherit;
        max-width: 100%;
      }
      input:focus-visible,
      select:focus-visible,
      textarea:focus-visible,
      button:focus-visible {
        outline: 2px solid var(--accent, #2563eb);
        outline-offset: 2px;
      }
      .problem {
        color: var(--warning, #9a5b00);
        font-size: 0.78rem;
        margin: 2px 0;
      }
      .ok {
        color: var(--profit, #1a7f37);
      }
      .bad {
        color: var(--loss, #c62828);
      }
      .muted {
        color: var(--text-secondary);
        font-size: 0.78rem;
      }
      fieldset {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 8px;
        margin: 8px 0;
        min-width: 0;
      }
    `,
  ],
  template: `
    @if (canRegister()) {
      <fieldset data-testid="ri-ledger-register">
        <legend>Pre-register a trial plan (optional)</legend>
        <p class="muted">
          A registration lets later declarations count as registered: hypothesis, family, window,
          planned trials. Idempotent by key.
        </p>
        <div class="grid">
          <label class="wide">
            Hypothesis
            <textarea
              rows="2"
              maxlength="2000"
              [ngModel]="hypothesis()"
              (ngModelChange)="hypothesis.set($event)"
              data-testid="ri-ledger-hypothesis"
            ></textarea>
          </label>
          <label>
            Family
            <select
              [ngModel]="regFamily()"
              (ngModelChange)="regFamily.set($event)"
              data-testid="ri-ledger-family"
            >
              @for (f of families; track f) {
                <option [value]="f">{{ f }}</option>
              }
            </select>
          </label>
          <label>
            Symbol
            <input
              maxlength="20"
              [ngModel]="regSymbol()"
              (ngModelChange)="regSymbol.set($event)"
              data-testid="ri-ledger-symbol"
            />
          </label>
          <label>
            Timeframe
            <select
              [ngModel]="regTf()"
              (ngModelChange)="regTf.set($event)"
              data-testid="ri-ledger-tf"
            >
              @for (t of timeframes; track t) {
                <option [value]="t">{{ t }}</option>
              }
            </select>
          </label>
          <label>
            From (UTC)
            <input
              type="date"
              [ngModel]="regFrom()"
              (ngModelChange)="regFrom.set($event)"
              data-testid="ri-ledger-from"
            />
          </label>
          <label>
            To (UTC)
            <input
              type="date"
              [ngModel]="regTo()"
              (ngModelChange)="regTo.set($event)"
              data-testid="ri-ledger-to"
            />
          </label>
          <label>
            Purpose
            <select
              [ngModel]="regPurpose()"
              (ngModelChange)="regPurpose.set($event)"
              data-testid="ri-ledger-purpose"
            >
              <option value="Development">Development</option>
              <option value="Confirmation">Confirmation</option>
            </select>
          </label>
          <label>
            Planned trials
            <input
              type="number"
              min="1"
              step="1"
              [ngModel]="planned()"
              (ngModelChange)="planned.set($event)"
              data-testid="ri-ledger-planned"
            />
          </label>
          <label class="wide">
            Design (JSON object, optional)
            <textarea
              rows="2"
              [ngModel]="design()"
              (ngModelChange)="design.set($event)"
              data-testid="ri-ledger-design"
            ></textarea>
          </label>
          <label>
            Idempotency key (optional)
            <input
              maxlength="100"
              [ngModel]="regKey()"
              (ngModelChange)="regKey.set($event)"
              data-testid="ri-ledger-reg-key"
            />
          </label>
          <button
            type="button"
            class="btn"
            [disabled]="regProblems().length > 0"
            data-testid="ri-ledger-register-open"
            (click)="openDialog('registration')"
          >
            Register…
          </button>
        </div>
        @if (touchedReg()) {
          @for (p of regProblems(); track p) {
            <p class="problem">{{ p }}</p>
          }
        }
      </fieldset>

      <fieldset data-testid="ri-ledger-exposure">
        <legend>Declare external exposure (optional)</legend>
        <p class="muted">
          Looks at a window taken outside the engine (a notebook, a spreadsheet, another tool). They
          spend freshness; without a matching registration they count as unregistered.
        </p>
        <div class="grid">
          <label>
            Producer key
            <input
              maxlength="150"
              [ngModel]="producerKey()"
              (ngModelChange)="producerKey.set($event)"
              data-testid="ri-ledger-producer"
            />
          </label>
          <label>
            Family
            <select
              [ngModel]="expFamily()"
              (ngModelChange)="expFamily.set($event)"
              data-testid="ri-ledger-exp-family"
            >
              @for (f of families; track f) {
                <option [value]="f">{{ f }}</option>
              }
            </select>
          </label>
          <label>
            Symbol
            <input
              maxlength="20"
              [ngModel]="expSymbol()"
              (ngModelChange)="expSymbol.set($event)"
              data-testid="ri-ledger-exp-symbol"
            />
          </label>
          <label>
            Timeframe
            <select
              [ngModel]="expTf()"
              (ngModelChange)="expTf.set($event)"
              data-testid="ri-ledger-exp-tf"
            >
              @for (t of timeframes; track t) {
                <option [value]="t">{{ t }}</option>
              }
            </select>
          </label>
          <label>
            From (UTC)
            <input
              type="date"
              [ngModel]="expFrom()"
              (ngModelChange)="expFrom.set($event)"
              data-testid="ri-ledger-exp-from"
            />
          </label>
          <label>
            To (UTC)
            <input
              type="date"
              [ngModel]="expTo()"
              (ngModelChange)="expTo.set($event)"
              data-testid="ri-ledger-exp-to"
            />
          </label>
          <label>
            Trials
            <input
              type="number"
              min="0"
              step="1"
              [ngModel]="trials()"
              (ngModelChange)="trials.set($event)"
              data-testid="ri-ledger-trials"
            />
          </label>
          <label>
            Purpose
            <select
              [ngModel]="expPurpose()"
              (ngModelChange)="expPurpose.set($event)"
              data-testid="ri-ledger-exp-purpose"
            >
              @for (p of purposes; track p) {
                <option [value]="p">{{ p }}</option>
              }
            </select>
          </label>
          <label>
            <span
              ><input
                type="checkbox"
                [ngModel]="outcomesVisible()"
                (ngModelChange)="outcomesVisible.set($event)"
                data-testid="ri-ledger-visible"
              />
              Outcomes were visible</span
            >
          </label>
          <label>
            Registration id (optional)
            <input
              type="number"
              min="1"
              step="1"
              [ngModel]="expReg()"
              (ngModelChange)="expReg.set($event)"
              data-testid="ri-ledger-exp-reg"
            />
          </label>
          <label>
            Linked run (optional)
            <select
              [ngModel]="linkedKind()"
              (ngModelChange)="linkedKind.set($event)"
              data-testid="ri-ledger-link-kind"
            >
              <option value="">—</option>
              @for (k of linkKinds; track k) {
                <option [value]="k">{{ k }}</option>
              }
            </select>
          </label>
          @if (linkedKind()) {
            <label>
              Run id
              <input
                type="number"
                min="1"
                step="1"
                [ngModel]="linkedId()"
                (ngModelChange)="linkedId.set($event)"
                data-testid="ri-ledger-link-id"
              />
            </label>
          }
          <label class="wide">
            Notes (optional)
            <input
              maxlength="2000"
              [ngModel]="notes()"
              (ngModelChange)="notes.set($event)"
              data-testid="ri-ledger-notes"
            />
          </label>
          <button
            type="button"
            class="btn"
            [disabled]="expProblems().length > 0"
            data-testid="ri-ledger-exposure-open"
            (click)="openDialog('exposure')"
          >
            Declare…
          </button>
        </div>
        @if (touchedExp()) {
          @for (p of expProblems(); track p) {
            <p class="problem">{{ p }}</p>
          }
        }
      </fieldset>

      @if (result(); as r) {
        <p
          [class]="r.ok ? 'ok' : 'bad'"
          [attr.role]="r.ok ? 'status' : 'alert'"
          data-testid="ri-ledger-result"
        >
          {{ r.text }}
        </p>
      }
    } @else {
      <p class="muted">
        Registering a trial plan or declaring external exposure needs <code>intel.register</code>.
      </p>
    }

    <app-confirm-dialog
      [open]="!!dialog()"
      [title]="dialog() === 'registration' ? 'Register this trial plan' : 'Declare this exposure'"
      [message]="dialogMessage()"
      [confirmLabel]="dialog() === 'registration' ? 'Register' : 'Declare'"
      [confirmVariant]="dialog() === 'exposure' ? 'destructive' : 'primary'"
      [confirmDisabled]="declareBlocked()"
      [loading]="busy()"
      (confirm)="send()"
      (cancelled)="closeDialog()"
    >
      @if (dialog() === 'exposure') {
        <p class="consequence" data-testid="ri-ledger-declare-consequence">
          Declaring charges these looks to the ledger for good: the months it touches lose
          freshness and can never be used to confirm again. It cannot be undone.
        </p>
        <app-typed-confirm [word]="declareWord" [(typed)]="declareTyped" />
      }
    </app-confirm-dialog>
  `,
})
export class RiLedgerWritesComponent {
  private readonly api = inject(RiExposureApiService);
  private readonly auth = inject(AuthService);

  /** A registration was written (the page may look it up). */
  readonly registered = output<number>();
  /** A declaration was written (the page re-reads freshness). */
  readonly declared = output<number>();

  readonly families = OUTCOME_FAMILIES_V1;
  readonly timeframes = LEDGER_TIMEFRAMES;
  readonly purposes = EXPOSURE_PURPOSES;
  readonly linkKinds = LINKED_RUN_KINDS;

  readonly canRegister = computed(() => this.auth.hasPermission(Permission.IntelRegister));

  readonly hypothesis = signal('');
  readonly regFamily = signal<string>('direction:intraday');
  readonly regSymbol = signal('EURUSD');
  readonly regTf = signal<string>('H1');
  readonly regFrom = signal('');
  readonly regTo = signal('');
  readonly regPurpose = signal<'Development' | 'Confirmation'>('Development');
  readonly planned = signal<number | null>(20);
  readonly design = signal('');
  readonly regKey = signal('');

  readonly producerKey = signal('');
  readonly expFamily = signal<string>('direction:intraday');
  readonly expSymbol = signal('EURUSD');
  readonly expTf = signal<string>('H1');
  readonly expFrom = signal('');
  readonly expTo = signal('');
  readonly trials = signal<number | null>(1);
  readonly expPurpose = signal<ExposurePurpose>('Development');
  readonly outcomesVisible = signal(true);
  readonly expReg = signal<number | null>(null);
  readonly linkedKind = signal<string>('');
  readonly linkedId = signal<number | null>(null);
  readonly notes = signal('');

  readonly dialog = signal<Which | null>(null);
  /** Declaring exposure spends freshness irreversibly: it is confirmed with a typed word (redesign 2026-12-22). */
  readonly declareWord = 'DECLARE';
  readonly declareTyped = signal('');
  readonly declareBlocked = computed(
    () => this.dialog() === 'exposure' && !typedMatches(this.declareTyped(), this.declareWord),
  );
  readonly busy = signal(false);
  readonly result = signal<{ ok: boolean; text: string } | null>(null);

  readonly regRequest = computed<CreateRegistrationRequest>(() => ({
    hypothesis: this.hypothesis().trim(),
    family: this.regFamily(),
    symbol: this.regSymbol().trim().toUpperCase(),
    timeframe: this.regTf(),
    fromUtc: utcOf(this.regFrom()) ?? '',
    toUtc: utcOf(this.regTo()) ?? '',
    purpose: this.regPurpose(),
    design: parseDesign(this.design()).value,
    plannedTrials: Number(this.planned()),
    idempotencyKey: this.regKey().trim() || null,
  }));
  readonly regProblems = computed(() => {
    const d = parseDesign(this.design()).error;
    return [...registrationProblems(this.regRequest()), ...(d ? [d] : [])];
  });
  readonly touchedReg = computed(() => !!this.hypothesis() || !!this.regFrom() || !!this.regTo());

  readonly expRequest = computed<DeclareExposureRequest>(() => {
    const reg = Number(this.expReg());
    const lid = Number(this.linkedId());
    const kind = (this.linkedKind() || null) as DeclareExposureRequest['linkedRunKind'];
    return {
      producerKey: this.producerKey().trim(),
      symbol: this.expSymbol().trim().toUpperCase(),
      timeframe: this.expTf(),
      fromUtc: utcOf(this.expFrom()) ?? '',
      toUtc: utcOf(this.expTo()) ?? '',
      family: this.expFamily(),
      trialCount: Number(this.trials()),
      outcomesVisible: this.outcomesVisible(),
      purpose: this.expPurpose(),
      registrationId: Number.isInteger(reg) && reg > 0 ? reg : null,
      linkedRunKind: kind,
      linkedRunId: kind && Number.isInteger(lid) && lid > 0 ? lid : null,
      notes: this.notes().trim() || null,
    };
  });
  readonly expProblems = computed(() => exposureProblems(this.expRequest()));
  readonly touchedExp = computed(() => !!this.producerKey() || !!this.expFrom() || !!this.expTo());

  readonly dialogMessage = computed(() => {
    if (this.dialog() === 'registration') {
      const r = this.regRequest();
      return `${r.purpose} registration: ${r.plannedTrials} planned trial(s) of ${r.family} on ${r.symbol} ${r.timeframe}, ${r.fromUtc.slice(0, 10)} – ${r.toUtc.slice(0, 10)}.`;
    }
    const e = this.expRequest();
    return `${e.trialCount} trial(s) by ${e.producerKey} on ${e.symbol} ${e.timeframe}, ${e.fromUtc.slice(0, 10)} – ${e.toUtc.slice(0, 10)} (${e.family}, ${e.purpose}${e.outcomesVisible ? ', outcomes visible' : ''}). This spends freshness.`;
  });

  openDialog(which: Which): void {
    if ((which === 'registration' ? this.regProblems() : this.expProblems()).length) return;
    this.result.set(null);
    this.declareTyped.set('');
    this.dialog.set(which);
  }

  closeDialog(): void {
    if (this.busy()) return;
    this.dialog.set(null);
    this.declareTyped.set('');
  }

  send(): void {
    const which = this.dialog();
    if (!which || this.declareBlocked()) return;
    this.busy.set(true);
    const call =
      which === 'registration'
        ? this.api.register(this.regRequest())
        : this.api.declareExposure(this.expRequest());
    call.subscribe({
      next: (r) => {
        this.busy.set(false);
        this.dialog.set(null);
        this.declareTyped.set('');
        if (r.responseCode === AuthResponseCode.ApprovalPending) {
          this.result.set({
            ok: true,
            text: r.message ?? 'Sent for a second approver; nothing recorded yet.',
          });
          return;
        }
        if (!r.status) {
          this.result.set({ ok: false, text: r.message ?? 'The engine refused it.' });
          return;
        }
        const label = which === 'registration' ? `Registration #${r.data}` : `Exposure #${r.data}`;
        this.result.set({ ok: true, text: `${label}: ${r.message ?? 'recorded.'}` });
        if (r.data == null) return;
        if (which === 'registration') this.registered.emit(r.data);
        else this.declared.emit(r.data);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.dialog.set(null);
        this.result.set({ ok: false, text: writeFailure(e, 'The engine refused it.').message });
      },
    });
  }
}
