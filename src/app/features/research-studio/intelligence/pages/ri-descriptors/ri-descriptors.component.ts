import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { SEALED_BADGE, descriptorStatusTone, visibleToViewer } from '../../model/ri-judgment';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiJudgmentApiService } from '../../services/ri-judgment-api.service';
import {
  DESCRIPTOR_SOURCE_KINDS,
  DESCRIPTOR_STATUSES,
  type DescriptorBackfillResult,
  type ResearchDescriptorSummary,
} from '../../types/ri-judgment.types';

const PAGE = 20;

/**
 * Experiment descriptors (RI-8, FR-24): one versioned record per EXECUTED experiment — a Studio run, a trial registration,
 * an imported ledger unit or a programme study — with seven dimensions whose every fact names its source or is explicitly
 * unknown. The list shows the executed implementation (never the amended-away proposal), the known / unknown counts and
 * the Ambiguous flag (the two extractions disagreed; no extracted fact is used). Sealed descriptors are listed only for a
 * person holding intel.admin, marked. The backfill (intel.admin) is optional: the worker runs it on its own.
 */
@Component({
  selector: 'app-ri-descriptors',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    ConfirmDialogComponent,
    RefreshButtonComponent,
    PanelStateComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="ri-descriptors-notice"
      >
        <span>{{ n.text }}</span>
        <button
          type="button"
          class="btn btn-sm"
          (click)="notice.set(null)"
          aria-label="Dismiss message"
        >
          ×
        </button>
      </p>
    }

    <section class="panel" aria-labelledby="ri-descriptors-h">
      <div class="panel__head">
        <h2 id="ri-descriptors-h">Experiment descriptors</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <p class="muted small">
        What each executed experiment decided, on what population, with what information, against
        what comparator, measuring what outcome — every fact with its source (deterministic,
        derived, extracted) or explicitly unknown. Nothing is guessed; versions are never edited.
        <a routerLink="/research-studio/intelligence/related">Find related work →</a>
      </p>
      <form class="filters" (submit)="$event.preventDefault(); page.set(1); load()">
        <label>
          Source
          <select
            name="sourceKind"
            [ngModel]="sourceKind()"
            (ngModelChange)="sourceKind.set($event); page.set(1); load()"
            data-testid="ri-descriptors-source"
          >
            <option value="">Any</option>
            @for (k of sourceKinds; track k) {
              <option [value]="k">{{ k }}</option>
            }
          </select>
        </label>
        <label>
          Status
          <select
            name="status"
            [ngModel]="status()"
            (ngModelChange)="status.set($event); page.set(1); load()"
            data-testid="ri-descriptors-status"
          >
            <option value="">Any</option>
            @for (s of statuses; track s) {
              <option [value]="s">{{ s }}</option>
            }
          </select>
        </label>
        <label>
          Title or lineage contains
          <input
            class="input"
            type="search"
            name="search"
            maxlength="200"
            [ngModel]="search()"
            (ngModelChange)="search.set($event)"
            data-testid="ri-descriptors-search"
          />
        </label>
        <label class="row small">
          <input
            type="checkbox"
            name="currentOnly"
            [ngModel]="currentOnly()"
            (ngModelChange)="currentOnly.set($event); page.set(1); load()"
            data-testid="ri-descriptors-current"
          />
          Current versions only
        </label>
        <button type="submit" class="btn btn-sm" data-testid="ri-descriptors-apply">Filter</button>
      </form>

      <app-rs-panel-state [state]="state()" emptyText="No descriptors match." (retry)="load()" />
      @if (state().data; as p) {
        @if (rows().length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-descriptors-table">
              <caption class="sr-only">
                Experiment descriptors
              </caption>
              <thead>
                <tr>
                  <th scope="col">Descriptor</th>
                  <th scope="col">Source</th>
                  <th scope="col">Status</th>
                  <th scope="col">Decision · population</th>
                  <th scope="col">Executed</th>
                  <th scope="col">Facts</th>
                </tr>
              </thead>
              <tbody>
                @for (d of rows(); track d.id) {
                  <tr [attr.data-testid]="'ri-descriptors-row-' + d.id">
                    <th scope="row" class="clip">
                      <a [routerLink]="['/research-studio/intelligence/descriptors', d.id]"
                        >#{{ d.id }}</a
                      >
                      <span class="muted small"
                        >v{{ d.version }}{{ d.isCurrent ? '' : ' (superseded)' }}</span
                      >
                      @if (d.sealedForEvaluation) {
                        <span
                          class="pill tone-warn"
                          [attr.title]="sealedBadge"
                          data-testid="ri-sealed-badge"
                          >Sealed</span
                        >
                      }
                      <div>{{ d.title }}</div>
                      <div class="muted small">
                        <code>{{ d.lineageKey }}</code>
                      </div>
                    </th>
                    <td class="small">
                      {{ d.sourceKind }}
                      <div class="muted clip">{{ d.sourceRef }}</div>
                    </td>
                    <td [class]="'tone-' + statusTone(d.status)">
                      {{ d.status }}
                      @if (d.status === 'Ambiguous') {
                        <div class="small" data-testid="ri-descriptors-ambiguous">
                          extractions disagreed — no extracted fact used
                        </div>
                      }
                    </td>
                    <td class="small">
                      {{ d.decisionKind || 'decision unknown' }}
                      <div class="muted">
                        {{ d.instruments || 'instruments unknown' }} ·
                        {{ d.timeframes || 'timeframe unknown' }}
                      </div>
                    </td>
                    <td class="small">
                      {{ d.executedImplementation ?? '—' }}
                      <div class="muted">result: {{ d.resultKind }}</div>
                    </td>
                    <td class="small">
                      <span class="tone-ok">{{ d.knownFacts }} known</span> ·
                      <span [class]="d.unknownFacts ? 'tone-warn' : 'tone-ok'"
                        >{{ d.unknownFacts }} unknown</span
                      >
                      <div class="muted">{{ d.updatedAtUtc | date: 'd MMM y' }}</div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="pager">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="page.set(page() - 1); load()"
            >
              Previous
            </button>
            <span class="small" data-testid="ri-descriptors-total"
              >Page {{ page() }} of {{ pages(p) }} · {{ p.pager.totalItemCount }} descriptors</span
            >
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages(p)"
              data-testid="ri-descriptors-next"
              (click)="page.set(page() + 1); load()"
            >
              Next
            </button>
          </div>
        } @else {
          <p class="muted" role="status">No descriptors match.</p>
        }
      }
    </section>

    @if (isAdmin()) {
      <section class="panel" aria-labelledby="ri-descriptors-bf-h">
        <h2 id="ri-descriptors-bf-h">Backfill (optional)</h2>
        <p class="muted small">
          The judgment worker describes completed Studio runs, registrations, imported ledger units
          and (House only) programme studies on its own. Running it now is idempotent — unchanged
          sources are skipped by their digest.
        </p>
        <button
          type="button"
          class="btn"
          data-testid="ri-descriptors-backfill"
          (click)="backfillOpen.set(true)"
        >
          Run the backfill now…
        </button>
        @if (backfilled(); as b) {
          <p class="small" role="status" data-testid="ri-descriptors-backfilled">
            {{ b.written }} written, {{ b.unchanged }} unchanged — Studio runs {{ b.studioRuns }},
            registrations {{ b.registrations }}, ledger units {{ b.ledgerUnits }}, programme studies
            {{ b.programmeStudies }}.
          </p>
        }
      </section>
    }

    <app-confirm-dialog
      [open]="backfillOpen()"
      title="Run the descriptor backfill"
      message="Describes every source not described yet (or changed since). Idempotent; the worker would do this on its next poll anyway."
      confirmLabel="Run backfill"
      [loading]="busy()"
      (confirm)="backfill()"
      (cancelled)="backfillOpen.set(false)"
    />
  `,
})
export class RiDescriptorsPageComponent implements OnInit {
  private readonly api = inject(RiJudgmentApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly sourceKinds = DESCRIPTOR_SOURCE_KINDS;
  readonly statuses = DESCRIPTOR_STATUSES;
  readonly sealedBadge = SEALED_BADGE;
  readonly statusTone = descriptorStatusTone;

  readonly isAdmin = computed(() => this.auth.hasPermission(Permission.IntelAdmin));
  readonly sourceKind = signal('');
  readonly status = signal('');
  readonly search = signal('');
  readonly currentOnly = signal(true);
  readonly page = signal(1);
  readonly state = signal<PanelState<PagedData<ResearchDescriptorSummary>>>(IDLE);
  readonly loading = signal(false);
  /** Defence in depth (FR-26): a sealed row never renders for a viewer without intel.admin. */
  readonly rows = computed(() =>
    visibleToViewer(this.state().data?.data ?? [], this.isAdmin(), (d) => d.sealedForEvaluation),
  );

  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly backfillOpen = signal(false);
  readonly busy = signal(false);
  readonly backfilled = signal<DescriptorBackfillResult | null>(null);

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    const status = qp.get('status');
    if (status && (DESCRIPTOR_STATUSES as readonly string[]).includes(status))
      this.status.set(status);
    const search = qp.get('search');
    if (search) this.search.set(search.slice(0, 200));
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('judgment').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  pages(p: PagedData<unknown>): number {
    return Math.max(1, Math.ceil((p.pager?.totalItemCount ?? 0) / PAGE));
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.api
      .descriptors({
        sourceKind: this.sourceKind() || null,
        status: this.status() || null,
        search: this.search().trim() || null,
        currentOnly: this.currentOnly(),
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          const s = envelopeState(r, 'The descriptors could not be read.', (d) => !d.data?.length);
          if (quiet && s.status !== 'ready' && this.state().data) return;
          this.state.set(s);
        },
        error: (e: unknown) => {
          this.loading.set(false);
          if (quiet && this.state().data) return;
          this.state.set(failureState(e, 'The descriptors could not be read.'));
        },
      });
  }

  backfill(): void {
    this.busy.set(true);
    this.api.backfillDescriptors().subscribe({
      next: (r) => {
        this.busy.set(false);
        this.backfillOpen.set(false);
        if (r.responseCode === AuthResponseCode.ApprovalPending) {
          this.notice.set({ tone: 'warn', text: r.message ?? 'Sent for a second approver.' });
          return;
        }
        if (!r.status) {
          this.notice.set({ tone: 'bad', text: r.message ?? 'The backfill was refused.' });
          return;
        }
        this.backfilled.set(r.data);
        this.notice.set({ tone: 'ok', text: r.message ?? 'Descriptors backfilled.' });
        this.load(true);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.backfillOpen.set(false);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The backfill was refused.').message,
        });
      },
    });
  }
}
