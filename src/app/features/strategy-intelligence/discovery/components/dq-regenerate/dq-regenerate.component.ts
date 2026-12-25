import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';

import {
  finishedMonths,
  generateAnswer,
  generateFailure,
  monthName,
  type GenerateOutcome,
} from '../../model/discovery-view';
import { DiscoveryApiService } from '../../services/discovery-api.service';

export interface DqNotice {
  readonly tone: 'ok' | 'warn' | 'bad' | 'info';
  readonly text: string;
  /** The version just written, to open it. */
  readonly id?: number;
}

/**
 * Regenerate a finished month's report (`POST reports/generate {month}`, `smx.admin`) — the area's only write. A header
 * action with its OWN month (finished months only; it never shares a list filter), confirmed in a dialog that says what
 * changes, what does not and that it cannot be undone (the research kit's `rk-confirm-action` anatomy on the same
 * `app-confirm-dialog`; focus starts on Cancel). Without `smx.admin` the button is shown disabled with the reason.
 * Answers are told apart: done (notice + "Open version"), `-202-approval` (sent for approval — not a failure), `-409`
 * (another regeneration ran: the list is read again, the dialog stays open), step-up (a fresh sign-in; the console takes
 * the person there) and a refusal in the engine's words — the dialog STAYS OPEN on every failure.
 */
@Component({
  selector: 'dq-regenerate',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ConfirmDialogComponent],
  template: `
    <span class="wrap">
      <button
        type="button"
        class="btn btn-sm"
        [disabled]="!canAdmin || busy()"
        [attr.aria-describedby]="canAdmin ? null : reasonId"
        (click)="openDialog()"
        data-testid="dq-rep-generate"
      >
        {{ busy() ? 'Regenerating…' : label() }}
      </button>
      @if (!canAdmin) {
        <span class="reason" [id]="reasonId" data-testid="dq-rep-generate-reason"
          >Needs <code>smx.admin</code></span
        >
      }
    </span>
    <app-confirm-dialog
      [open]="open()"
      [title]="'Regenerate the report for ' + monthName(month()) + ' (' + month() + ')?'"
      message="Rebuilds a finished month's report from the stored ledgers and writes a new version only when the content changed."
      confirmLabel="Regenerate"
      [confirmDisabled]="!month()"
      [loading]="busy()"
      (confirm)="generate()"
      (cancelled)="close()"
    >
      <label class="field">
        <span>Month (finished months only, UTC)</span>
        <select
          class="input"
          name="genMonth"
          [ngModel]="month()"
          (ngModelChange)="month.set($event); answer.set(null)"
          data-testid="dq-rep-gen-month"
        >
          @for (m of months; track m) {
            <option [value]="m">{{ m }} — {{ monthName(m) }}</option>
          }
        </select>
      </label>
      <dl class="cons">
        <dt>What changes</dt>
        <dd
          >A new version of {{ month() }} is written — only if the rebuilt content differs from the
          newest one.</dd
        >
        <dt>What does not change</dt>
        <dd>Every earlier version is kept and stays readable as of its time.</dd>
        <dd>Nothing is charged to a queue; no question, admission or investigation is touched.</dd>
        <dt>Undo</dt>
        <dd>Cannot be undone: versions are append-only. An identical rebuild writes nothing.</dd>
      </dl>
      @if (answer(); as a) {
        <p
          class="notice"
          [class.notice--warn]="a.kind === 'conflict' || a.kind === 'stepUp'"
          [class.notice--bad]="a.kind === 'refused'"
          role="alert"
          data-testid="dq-rep-gen-error"
        >
          {{ a.text }}
        </p>
      }
    </app-confirm-dialog>
  `,
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss'],
  styles: [
    `
      .wrap {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }
      .reason {
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin: 8px 0;
        font-size: 12.5px;
      }
      .cons {
        margin: 8px 0 0;
        font-size: 12.5px;
      }
      .cons dt {
        margin-top: 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .cons dd {
        margin: 2px 0 0;
      }
    `,
  ],
})
export class DqRegenerateComponent {
  private readonly api = inject(DiscoveryApiService);
  private readonly auth = inject(AuthService);
  readonly canAdmin = this.auth.hasPermission(Permission.SmxAdmin);
  readonly label = input('Regenerate a month…');
  /** Preselected month (e.g. the report on screen); falls back to the newest finished month. */
  readonly defaultMonth = input<string | null>(null);
  readonly done = output<DqNotice>();
  /** Read the list / report again (after a write or a `-409`). */
  readonly reread = output<void>();

  readonly months = finishedMonths();
  readonly monthName = monthName;
  readonly reasonId = `dq-gen-reason-${Math.random().toString(36).slice(2, 8)}`;
  readonly open = signal(false);
  readonly busy = signal(false);
  readonly month = signal('');
  readonly answer = signal<GenerateOutcome | null>(null);

  openDialog(): void {
    if (!this.canAdmin) return;
    const d = this.defaultMonth();
    this.month.set(d && this.months.includes(d) ? d : (this.months[0] ?? ''));
    this.answer.set(null);
    this.open.set(true);
  }

  close(): void {
    if (this.busy()) return;
    this.open.set(false);
    this.answer.set(null);
  }

  generate(): void {
    const m = this.month();
    if (!m || !this.months.includes(m) || this.busy()) return;
    this.busy.set(true);
    this.answer.set(null);
    this.api.generate(m).subscribe({
      next: (r) => this.settle(generateAnswer(r, m)),
      error: (e) => this.settle(generateFailure(e)),
    });
  }

  private settle(a: GenerateOutcome): void {
    this.busy.set(false);
    switch (a.kind) {
      case 'done':
        this.open.set(false);
        this.done.emit({ tone: 'ok', text: a.text, id: a.summary.id });
        this.reread.emit();
        return;
      case 'pending':
        this.open.set(false);
        this.done.emit({ tone: 'info', text: a.text });
        return;
      case 'conflict':
        // Someone regenerated at the same moment: read the versions again, keep the dialog to decide again.
        this.answer.set(a);
        this.reread.emit();
        return;
      default:
        // Refused or a step-up: the dialog stays open with the engine's words.
        this.answer.set(a);
    }
  }
}
