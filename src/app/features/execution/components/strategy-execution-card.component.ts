import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { LscCanDirective } from '@core/auth/can.directive';
import { errorText } from '@features/iam/iam.logic';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';

import { ExecutionApiService } from '../execution-api.service';
import { ALGORITHMS, ALGORITHM_HELP } from '../execution.logic';
import type { ExecutionAlgorithm } from '../execution.types';

/**
 * A strategy's execution algorithm (gaps program, execution): Direct (one order per signal and account, as always) or
 * TWAP / VWAP / Iceberg / Adaptive with its window, slices or display size. Saved through
 * `PUT execution/strategies/{id}/algorithm` (`strategies.edit`, audited). Script strategies stay Direct.
 */
@Component({
  selector: 'app-strategy-execution-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, LscCanDirective, ConfirmDialogComponent],
  styles: [
    `
      :host {
        display: block;
        margin: 12px 0;
      }
      .row {
        display: flex;
        gap: 12px;
        align-items: flex-end;
        flex-wrap: wrap;
        padding: 8px 16px;
      }
      label {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 0.8rem;
      }
      .help {
        font-size: 0.8rem;
        color: var(--text-muted, #666);
        padding: 0 16px 8px;
      }
      .ok {
        color: #14532d;
        padding: 0 16px;
      }
      .bad {
        color: #8a1c14;
        padding: 0 16px;
      }
    `,
  ],
  template: `
    <section class="card">
      <div class="card-head"><h3>Execution algorithm</h3></div>
      <p class="help">{{ targetLabel() }}</p>
      <div class="row">
        <label
          >Algorithm
          <select
            class="input"
            [ngModel]="algorithm()"
            (ngModelChange)="algorithm.set($event)"
            [disabled]="isScript()"
          >
            @for (a of algorithms; track a) {
              <option [value]="a">{{ a }}</option>
            }
          </select>
        </label>
        @if (algorithm() !== 'Direct') {
          <label
            >Window (min)<input
              class="input"
              type="number"
              min="1"
              [ngModel]="minutes()"
              (ngModelChange)="minutes.set($event === '' ? null : +$event)"
          /></label>
          @if (algorithm() === 'TWAP' || algorithm() === 'VWAP') {
            <label
              >Slices<input
                class="input"
                type="number"
                min="2"
                max="50"
                [ngModel]="slices()"
                (ngModelChange)="slices.set($event === '' ? null : +$event)"
            /></label>
          }
          @if (algorithm() === 'Iceberg') {
            <label
              >Show (lots)<input
                class="input"
                type="number"
                step="0.01"
                min="0.01"
                [ngModel]="display()"
                (ngModelChange)="display.set($event === '' ? null : +$event)"
            /></label>
          }
        }
        <button
          type="button"
          class="btn btn-sm btn-primary"
          *lscCan="'strategies.edit'"
          [disabled]="busy() || !editable()"
          (click)="review()"
        >
          Save
        </button>
      </div>
      <p class="help">
        {{ help() }}
        @if (isScript()) {
          A script strategy's entries are its emulator's fills, so it always executes Direct.
        }
        Needs <code>Execution:Algo:Enabled</code>; while it is off the strategy executes Direct.
      </p>
      @if (message()) {
        <p class="ok" role="status">{{ message() }}</p>
      }
      @if (error()) {
        <p class="bad" role="alert">{{ error() }}</p>
      }
    </section>
    <app-confirm-dialog
      [open]="confirm()"
      title="Change how this strategy executes?"
      [message]="targetLabel() + '. From the next signal, use ' + policyLabel() + '.'"
      confirmLabel="Save"
      [loading]="busy()"
      (confirm)="save()"
      (cancelled)="cancelReview()"
    />
  `,
})
export class StrategyExecutionCardComponent {
  private readonly api = inject(ExecutionApiService);
  private readonly auth = inject(AuthService);
  private readonly reviewed = signal<string | null>(null);
  private sequence = 0;

  readonly strategyId = input.required<number>();
  readonly current = input<string | null | undefined>('Direct');
  readonly currentParamsJson = input<string | null | undefined>(null);
  readonly isScript = input(false);

  protected readonly algorithms = ALGORITHMS;
  readonly algorithm = signal<ExecutionAlgorithm>('Direct');
  readonly minutes = signal<number | null>(null);
  readonly slices = signal<number | null>(null);
  readonly display = signal<number | null>(null);
  readonly busy = signal(false);
  readonly targetLabel = computed(
    () =>
      (this.auth.activeTenant()?.name ??
        (this.auth.mode === 'legacy' ? 'House' : 'Unknown organisation')) +
      ' · Strategy #' +
      this.strategyId() +
      ' · all bound accounts',
  );
  readonly editable = computed(
    () =>
      this.strategyId() > 0 &&
      !this.isScript() &&
      !!this.auth.user() &&
      (!!this.auth.activeTenant() || this.auth.mode === 'legacy') &&
      this.auth.hasPermission(Permission.StrategiesEdit),
  );
  private readonly target = computed(() =>
    JSON.stringify([
      this.auth.activeTenant()?.id,
      this.auth.user()?.passportId,
      this.auth.impersonation(),
      this.strategyId(),
      this.current(),
      this.currentParamsJson(),
      this.editable(),
    ]),
  );
  private readonly policy = computed(() => {
    const algorithm = this.algorithm();
    return {
      algorithm,
      durationSeconds:
        algorithm !== 'Direct' && this.minutes() ? Math.round(this.minutes()! * 60) : null,
      slices: algorithm === 'TWAP' || algorithm === 'VWAP' ? this.slices() : null,
      displayQuantity: algorithm === 'Iceberg' ? this.display() : null,
    };
  });
  readonly policyLabel = computed(() => {
    const p = this.policy();
    return [
      p.algorithm,
      p.durationSeconds == null ? null : p.durationSeconds + ' seconds',
      p.slices == null ? null : p.slices + ' slices',
      p.displayQuantity == null ? null : p.displayQuantity + ' lots on display',
    ]
      .filter(Boolean)
      .join(' · ');
  });
  private readonly reviewKey = computed(() => JSON.stringify([this.target(), this.policy()]));
  readonly confirm = computed(() => this.editable() && this.reviewed() === this.reviewKey());
  readonly message = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly help = computed(() => ALGORITHM_HELP[this.algorithm()]);

  constructor() {
    effect(() => {
      // A reused card may receive the same settings from a different strategy.
      this.target();
      this.sequence++;
      this.cancelReview();
      this.busy.set(false);
      this.error.set(null);
      this.message.set(null);
      this.minutes.set(null);
      this.slices.set(null);
      this.display.set(null);
      const cur = (this.current() ?? 'Direct') as ExecutionAlgorithm;
      this.algorithm.set(ALGORITHMS.includes(cur) ? cur : 'Direct');
      const raw = this.currentParamsJson();
      if (!raw) return;
      try {
        const p = JSON.parse(raw) as {
          durationSeconds?: number;
          slices?: number;
          displayQuantity?: number;
        };
        this.minutes.set(p.durationSeconds ? Math.round(p.durationSeconds / 60) : null);
        this.slices.set(p.slices ?? null);
        this.display.set(p.displayQuantity ?? null);
      } catch {
        // Unreadable stored parameters: the form starts from the defaults.
      }
    });
  }

  review(): void {
    if (this.editable() && !this.busy()) this.reviewed.set(this.reviewKey());
  }

  cancelReview(): void {
    this.reviewed.set(null);
  }

  save(): void {
    // Recheck synchronously. The confirmation can fire before the next render.
    if (this.busy()) return;
    if (!this.confirm()) {
      this.cancelReview();
      return;
    }
    const target = this.target();
    const sequence = ++this.sequence;
    const stillCurrent = () => sequence === this.sequence && target === this.target();
    this.busy.set(true);
    this.error.set(null);
    this.message.set(null);
    this.api.setStrategyAlgorithm(this.strategyId(), this.policy()).subscribe({
      next: (res) => {
        if (!stillCurrent()) return;
        this.busy.set(false);
        this.cancelReview();
        if (res?.status) this.message.set(res.message || 'Saved.');
        else if (res?.responseCode === '-202-approval') this.message.set('Sent for approval.');
        else this.error.set(res?.message || 'The change was refused.');
      },
      error: (e) => {
        if (!stillCurrent()) return;
        this.busy.set(false);
        this.cancelReview();
        this.error.set(errorText(e, 'The change was not saved.'));
      },
    });
  }
}
