import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import {
  admissionAnnouncement,
  retryCountdownText,
  secondsUntilRetry,
} from '../../model/admission';
import type { RunAdmission } from '../../types/ops.types';

/**
 * The W10 retryable admission, shown as what it is — NOT a failure: the request was recorded (durable request id),
 * nothing was queued, and the SAME request (same idempotency key) may be sent again after `Retry-After`. The visible
 * countdown ticks every second; the screen-reader announcement changes only at sensible steps
 * (`admissionAnnouncement`), never every second. A `disabled` answer (an operator switched runs off) is its own notice.
 */
@Component({
  selector: 'app-rs-admission-notice',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (admission().kind) {
      @case ('deferred') {
        @if (deferred(); as d) {
          <section
            class="notice notice--deferred"
            aria-labelledby="rs-adm-title"
            data-testid="rs-admission-deferred"
          >
            <h4 id="rs-adm-title">Run request recorded — not queued yet</h4>
            <p>{{ d.message }}</p>
            <dl class="kv">
              <dt>Request id</dt>
              <dd data-testid="rs-admission-request-id">
                {{ d.requestId !== null ? '#' + d.requestId : 'not given by the engine' }}
              </dd>
              <dt>Retry after</dt>
              <dd>
                <span aria-hidden="true" data-testid="rs-admission-countdown">{{
                  countdownText()
                }}</span>
              </dd>
              <dt>Same request</dt>
              <dd>
                <code
                  title="The idempotency key: retrying with it queues this run once, never twice"
                  >{{ d.idempotencyKey }}</code
                >
              </dd>
            </dl>
            <p class="muted small">
              The engine defers a run while a platform operator has paused admissions or while the
              organisation is at its active-run limit. Retrying sends the same request, so it is
              queued at most once.
            </p>
            <p class="sr-only" role="status" aria-live="polite" data-testid="rs-admission-live">
              {{ announcement() }}
            </p>
            <div class="actions">
              <button
                type="button"
                class="btn btn-primary"
                data-testid="rs-admission-retry"
                [disabled]="busy() || !retryReady()"
                (click)="retry.emit()"
              >
                {{ busy() ? 'Retrying…' : retryReady() ? 'Retry now' : 'Retry now (wait)' }}
              </button>
            </div>
          </section>
        }
      }
      @case ('disabled') {
        <section class="notice notice--disabled" role="alert" data-testid="rs-admission-disabled">
          <h4>Runs are disabled by a platform operator</h4>
          <p>{{ admission().kind === 'disabled' ? $any(admission()).message : '' }}</p>
          <p class="muted small">Reading studies and results still works. Nothing was queued.</p>
        </section>
      }
    }
  `,
  styles: [
    `
      .notice {
        border: 1px solid var(--warning, #ff9500);
        border-radius: 8px;
        padding: 8px 12px;
        margin-top: 8px;
      }
      .notice--disabled {
        border-color: var(--loss, #d33);
      }
      h4 {
        margin: 0 0 4px;
        font-size: 0.9rem;
      }
      .kv {
        display: grid;
        grid-template-columns: max-content 1fr;
        gap: 2px 10px;
        margin: 6px 0;
      }
      dt {
        color: var(--text-secondary);
      }
      dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: 0.78rem;
      }
      .actions {
        display: flex;
        justify-content: flex-end;
      }
      .btn {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 6px 10px;
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .btn-primary {
        background: var(--accent, #0071e3);
        color: var(--accent-contrast, #fff);
        border-color: transparent;
      }
      .btn:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
    `,
  ],
})
export class AdmissionNoticeComponent {
  readonly admission = input.required<RunAdmission>();
  readonly busy = input(false);
  readonly retry = output<void>();

  private readonly now = signal(Date.now());
  private readonly clock = setInterval(() => this.now.set(Date.now()), 1000);

  readonly deferred = computed(() => {
    const a = this.admission();
    return a.kind === 'deferred' ? a : null;
  });
  readonly seconds = computed(() => secondsUntilRetry(this.admission(), this.now()));
  readonly countdownText = computed(() => retryCountdownText(this.seconds()));
  /** Retry is offered once the countdown ends (or at once when the engine gave no time). */
  readonly retryReady = computed(() => {
    const s = this.seconds();
    return s == null || s <= 0;
  });
  readonly announcement = computed(() => admissionAnnouncement(this.seconds()));

  constructor() {
    inject(DestroyRef).onDestroy(() => clearInterval(this.clock));
  }
}
