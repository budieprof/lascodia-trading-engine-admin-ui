import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import type { Subscription } from 'rxjs';

import {
  formatBytes,
  nextSessionFreeUtc,
  quotaGate,
  quotaSessionLines,
  sessionsInUseText,
  type QuotaGate,
} from '../../model/notebook-logic';
import { failureState } from '../../model/panel-state';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import type { NotebookQuota } from '../../types/governance.types';
import { StudioUtcPipe } from '../studio-pipes';

/**
 * Re-review B3 (2026-12-16): the organisation's notebook quota, read BEFORE a "Start a notebook session" confirmation
 * may be confirmed (`GET notebooks/quota`). Shows the sessions in use and whose (yours / by a name / by another member
 * when the name is not visible), when one frees up (its expiry, UTC), CPU-minutes and storage. Emits the gate on every
 * change: the parent disables its confirm unless `canConfirm` — while loading, when full, and when the quota could not
 * be read (never confirm blind). Created only while the dialog is open (each opening reads the quota afresh).
 */
@Component({
  selector: 'app-rs-notebook-quota-gate',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe],
  template: `
    <div class="gate" data-testid="rs-nb-quota-gate" aria-live="polite">
      @switch (gate().kind) {
        @case ('loading') {
          <p class="muted" role="status" data-testid="rs-nb-quota-loading">
            Reading the organisation’s notebook quota…
          </p>
        }
        @case ('error') {
          <p class="bad" role="alert" data-testid="rs-nb-quota-error">
            The quota could not be read; retry. Starting is disabled until it is known whether a
            session is free.
            @if (error(); as e) {
              <span class="muted">({{ e }})</span>
            }
            <button type="button" class="btn btn-sm" (click)="load()">Retry</button>
          </p>
        }
        @default {
          @if (quota(); as q) {
            <p
              [class.bad]="q.full"
              data-testid="rs-nb-quota-sessions"
              [attr.role]="q.full ? 'alert' : null"
            >
              <strong>{{ inUse() }}</strong>
            </p>
            @if (lines().length) {
              <ul class="lines" data-testid="rs-nb-quota-session-list">
                @for (l of lines(); track l.id) {
                  <li>
                    Session #{{ l.id }} ({{ l.status }}) {{ l.holder
                    }}{{ l.studyId ? ' · study #' + l.studyId : '' }} · expires {{ l.expires }}
                  </li>
                }
              </ul>
            }
            @if (q.full) {
              @if (freeAt(); as f) {
                <p data-testid="rs-nb-quota-frees">
                  A session frees up at the latest when one expires:
                  {{ f | rsUtc: 'd MMM y, HH:mm' }} (or sooner, when it is stopped).
                </p>
              }
            }
            <p class="muted" data-testid="rs-nb-quota-usage">
              Kernel CPU-minutes this month: {{ cpu() }} · storage: {{ bytes(q.storageBytes) }} of
              {{ bytes(q.storageLimitBytes) }}
            </p>
            @if (gate().reason; as r) {
              <p class="bad" data-testid="rs-nb-quota-blocked">Cannot start now: {{ r }}</p>
            }
          }
        }
      }
    </div>
  `,
  styles: [
    `
      .gate {
        margin-top: 8px;
        padding: 6px 10px;
        border-left: 3px solid var(--border);
        font-size: 0.85rem;
        overflow-wrap: anywhere;
      }
      .gate p {
        margin: 2px 0;
      }
      .lines {
        margin: 2px 0;
        padding-left: 18px;
      }
      .muted {
        color: var(--text-tertiary);
      }
      .bad {
        color: var(--loss, #d33);
      }
    `,
  ],
})
export class NotebookQuotaGateComponent implements OnInit {
  private readonly gov = inject(StudioGovernanceApiService);
  private readonly destroyRef = inject(DestroyRef);

  /** The gate after every read: the parent enables its confirm only when `canConfirm`. */
  readonly changed = output<QuotaGate>();

  readonly quota = signal<NotebookQuota | null>(null);
  readonly error = signal<string | null>(null);
  readonly loading = signal(true);
  readonly gate = computed<QuotaGate>(() => {
    if (this.loading()) return quotaGate({ loading: true });
    const q = this.quota();
    if (!q) return quotaGate({ error: this.error() ?? '' });
    return quotaGate({ quota: q });
  });
  readonly inUse = computed(() => (this.quota() ? sessionsInUseText(this.quota()!) : ''));
  readonly lines = computed(() => (this.quota() ? quotaSessionLines(this.quota()!) : []));
  readonly freeAt = computed(() => (this.quota() ? nextSessionFreeUtc(this.quota()!) : null));
  readonly cpu = computed(() => {
    const q = this.quota();
    return q ? `${Math.round(q.cpuMinutesThisMonth)} of ${q.cpuMinutesPerMonth}` : '';
  });
  readonly bytes = formatBytes;
  private sub: Subscription | null = null;

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => this.sub?.unsubscribe());
    this.load();
  }

  load(): void {
    this.sub?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.emit();
    this.sub = this.gov.notebookQuota().subscribe({
      next: (r) => {
        this.loading.set(false);
        if (r.status && r.data) this.quota.set(r.data);
        else {
          this.quota.set(null);
          this.error.set(r.message || 'The engine refused the request.');
        }
        this.emit();
      },
      error: (e: unknown) => {
        this.loading.set(false);
        this.quota.set(null);
        this.error.set(failureState(e, 'The request failed.').message);
        this.emit();
      },
    });
  }

  private emit(): void {
    this.changed.emit(this.gate());
  }
}
