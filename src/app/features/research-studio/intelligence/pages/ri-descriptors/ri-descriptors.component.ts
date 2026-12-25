import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  spaced,
  utcStamp,
  verdictState,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { RiRefComponent } from '../../components/ri-kit/ri-ref.component';
import { RiStaleComponent } from '../../components/ri-kit/ri-stale.component';
import { SEALED_BADGE, visibleToViewer } from '../../model/ri-judgment';
import { INTEL } from '../../model/ri-links';
import { riOptions, riState } from '../../model/ri-states';
import { readInt, readStr, writeQuery } from '../../model/ri-url';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiJudgmentApiService } from '../../services/ri-judgment-api.service';
import {
  DESCRIPTOR_SOURCE_KINDS,
  DESCRIPTOR_STATUSES,
  type DescriptorBackfillResult,
  type ResearchDescriptorSummary,
} from '../../types/ri-judgment.types';

const PAGE = 20;
const SEARCH_DEBOUNCE_MS = 400;

/**
 * Experiment descriptors (RI-8, FR-24): one versioned record per EXECUTED experiment — a Studio run, a trial registration,
 * an imported ledger unit or a programme study — with seven dimensions whose every fact names its source or is explicitly
 * unknown. The list shows the executed implementation (never the amended-away proposal), the known / unknown counts with
 * their denominator, the Ambiguous flag (the two extractions disagreed; no extracted fact is used), the question it
 * belongs to and a shortcut to related work. Sealed descriptors are listed only for a person holding intel.admin, marked;
 * every count and total is the engine's (FR-26: nothing is derived from withheld rows). Filters and the page live in the
 * URL; selects apply at once, the search after a pause (or on Enter / Filter). The backfill (intel.admin) is optional:
 * the worker runs it on its own.
 */
@Component({
  selector: 'app-ri-descriptors',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkConfirmActionComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiRefComponent,
    RiStaleComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .tools {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 10px;
        align-items: center;
      }
      .tools label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .nowrap,
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .sub {
        display: block;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .title {
        min-width: 220px;
        overflow-wrap: anywhere;
      }
      .ref {
        max-width: 22ch;
        overflow-wrap: anywhere;
        font-family: var(--font-mono, monospace);
        font-size: 11.5px;
      }
      .linkbtn {
        background: none;
        border: 0;
        padding: 0;
        color: var(--accent);
        font: inherit;
        font-size: 11.5px;
        cursor: pointer;
        text-decoration: underline;
        text-underline-offset: 2px;
        text-align: left;
        overflow-wrap: anywhere;
      }
      .facts {
        display: grid;
        gap: 3px;
        min-width: 120px;
      }
      .bar {
        height: 5px;
        border-radius: 3px;
        background: var(--rk-surface-sunken);
        border: 1px solid var(--rk-hairline);
        overflow: hidden;
      }
      .bar > span {
        display: block;
        height: 100%;
        background: var(--rk-tone-ok);
      }
      .na {
        color: var(--text-tertiary);
      }
      .pager {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 10px;
        padding: 8px 0 0;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .pager .count {
        margin-right: auto;
        font-variant-numeric: tabular-nums;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .notice__g {
        font-size: 10px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Research Intelligence · Experiment descriptors"
      title="Experiment descriptors"
      [kpis]="kpis()"
      kpiLabel="Descriptors"
      [asOf]="readAt()"
      source="descriptors/list"
      testId="ri-descriptors-summary"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        <a class="btn btn-sm" [routerLink]="[intel, 'related']">Find related work</a>
        @if (isAdmin()) {
          <rk-confirm-action
            label="Run the backfill now…"
            title="Run the descriptor backfill"
            summary="Describes every source not described yet (or changed since). The worker would do this on its next poll anyway."
            [changes]="['New descriptor versions for sources not described yet or changed since']"
            [unchanged]="[
              'Existing versions are never edited',
              'Unchanged sources are skipped by their digest',
            ]"
            undo="Nothing to undo: it is idempotent."
            confirmLabel="Run backfill"
            [busy]="busy()"
            busyLabel="Backfilling…"
            testId="ri-descriptors-backfill"
            (confirmed)="backfill()"
          />
        }
      </ng-container>
      <p rkLede class="lede">
        One versioned record per executed experiment; every fact names its source or is explicitly
        unknown. Described automatically — nothing here waits for you.
      </p>
      <ng-container rkNotice>
        @if (notice(); as n) {
          <p
            [class]="'notice notice--' + n.tone"
            [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
            data-testid="ri-descriptors-notice"
          >
            <span class="notice__g" aria-hidden="true">{{
              n.tone === 'ok' ? '●' : n.tone === 'bad' ? '■' : '▲'
            }}</span>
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
        @if (backfilled(); as b) {
          <p class="notice notice--info" role="status" data-testid="ri-descriptors-backfilled">
            <span>
              {{ b.written }} written, {{ b.unchanged }} unchanged — Studio runs {{ b.studioRuns }},
              registrations {{ b.registrations }}, ledger units {{ b.ledgerUnits }}, programme
              studies {{ b.programmeStudies }}.
            </span>
          </p>
        }
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load()" />
      </ng-container>

      <rk-section
        title="Descriptors"
        [count]="total()"
        countNoun="descriptors"
        hint="What each executed experiment decided, on what population, with what information, against what comparator, measuring what outcome."
        [flush]="rows().length > 0"
      >
        <form
          rkToolbar
          class="tools"
          (submit)="$event.preventDefault(); apply()"
          aria-label="Filter descriptors"
        >
          <label>
            Source
            <select
              class="input"
              name="sourceKind"
              [ngModel]="sourceKind()"
              (ngModelChange)="sourceKind.set($event); page.set(1); changed()"
              data-testid="ri-descriptors-source"
            >
              <option value="">Any</option>
              @for (k of sourceKinds; track k) {
                <option [value]="k">{{ label(k) }}</option>
              }
            </select>
          </label>
          <label>
            Status
            <select
              class="input"
              name="status"
              [ngModel]="status()"
              (ngModelChange)="status.set($event); page.set(1); changed()"
              data-testid="ri-descriptors-status"
            >
              <option value="">Any</option>
              @for (o of statusOptions; track o.value) {
                <option [value]="o.value">{{ o.label }}</option>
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
              (ngModelChange)="search.set($event); typed()"
              data-testid="ri-descriptors-search"
            />
          </label>
          <label>
            <input
              type="checkbox"
              name="currentOnly"
              [ngModel]="currentOnly()"
              (ngModelChange)="currentOnly.set($event); page.set(1); changed()"
              data-testid="ri-descriptors-current"
            />
            Current versions only
          </label>
          <button type="submit" class="btn btn-sm" data-testid="ri-descriptors-apply"
            >Filter</button
          >
        </form>

        @if (state().status === 'loading') {
          <div data-testid="rs-panel-loading">
            <rk-skeleton shape="table" [count]="5" label="Loading the descriptors…" />
          </div>
        } @else {
          <rk-state
            [panel]="state()"
            [compact]="true"
            emptyText="No descriptors match. The judgment worker describes each executed experiment after it completes."
            (retry)="load()"
          />
        }
        @if (state().data; as p) {
          @if (rows().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Experiment descriptors table"
            >
              <table class="rk-table" data-testid="ri-descriptors-table">
                <caption class="sr-only"> Experiment descriptors </caption>
                <thead>
                  <tr>
                    <th scope="col">Descriptor</th>
                    <th scope="col">Title</th>
                    <th scope="col">Status</th>
                    <th scope="col">Source</th>
                    <th scope="col">Decision</th>
                    <th scope="col">Instruments</th>
                    <th scope="col">Timeframes</th>
                    <th scope="col">Executed implementation</th>
                    <th scope="col">Result</th>
                    <th scope="col">Facts known</th>
                    <th scope="col">Updated (UTC)</th>
                    <th scope="col">Question</th>
                    <th scope="col"><span class="sr-only">Shortcuts</span></th>
                  </tr>
                </thead>
                <tbody>
                  @for (d of rows(); track d.id) {
                    <tr [attr.data-testid]="'ri-descriptors-row-' + d.id">
                      <th scope="row" class="nowrap">
                        <a [routerLink]="[intel, 'descriptors', d.id]">#{{ d.id }}</a>
                        <span class="sub"
                          >v{{ d.version }}{{ d.isCurrent ? ' · current' : ' · superseded' }}</span
                        >
                        @if (d.sealedForEvaluation) {
                          <span data-testid="ri-sealed-badge"
                            ><rk-chip tone="hidden" label="Sealed" size="sm" [hint]="sealedBadge"
                          /></span>
                        }
                      </th>
                      <td class="title">
                        {{ d.title }}
                        <button
                          type="button"
                          class="linkbtn sub"
                          [attr.aria-label]="'Show every version of lineage ' + d.lineageKey"
                          (click)="byLineage(d.lineageKey)"
                        >
                          lineage {{ d.lineageKey }}
                        </button>
                      </td>
                      <td>
                        <rk-chip [state]="statusState(d.status)" size="sm" />
                        @if (d.status === 'Ambiguous') {
                          <span class="sub" data-testid="ri-descriptors-ambiguous"
                            >extractions disagreed — no extracted fact used</span
                          >
                        }
                      </td>
                      <td>
                        {{ label(d.sourceKind) }}
                        <span class="sub ref" [attr.title]="d.sourceRef">{{ d.sourceRef }}</span>
                      </td>
                      <td>{{ d.decisionKind || 'unknown' }}</td>
                      <td>{{ d.instruments || 'unknown' }}</td>
                      <td>{{ d.timeframes || 'unknown' }}</td>
                      <td>
                        @if (d.executedImplementation) {
                          {{ d.executedImplementation }}
                        } @else {
                          <span class="na">not recorded</span>
                        }
                      </td>
                      <td>
                        <rk-chip [state]="resultState(d.resultKind)" size="sm" />
                      </td>
                      <td>
                        <span class="facts">
                          <span
                            >{{ d.knownFacts }} known of {{ d.knownFacts + d.unknownFacts }} ·
                            {{ d.unknownFacts }} unknown</span
                          >
                          <span class="bar" aria-hidden="true"
                            ><span [style.width.%]="knownPct(d)"></span
                          ></span>
                        </span>
                      </td>
                      <td class="nowrap">{{ stamp(d.updatedAtUtc) }}</td>
                      <td>
                        @if (d.questionId) {
                          <app-ri-ref kind="question" [id]="d.questionId" />
                        } @else {
                          <span class="na">none</span>
                        }
                      </td>
                      <td>
                        <span class="actions">
                          <a
                            class="btn btn-sm"
                            [routerLink]="[intel, 'related']"
                            [queryParams]="{ subjectKind: 'descriptor', subjectId: d.id }"
                            [attr.aria-label]="'Related work for descriptor ' + d.id"
                            >Related work</a
                          >
                          @if (isAdmin() && !d.sealedForEvaluation) {
                            <a
                              class="btn btn-sm"
                              [routerLink]="[intel, 'sealing']"
                              [queryParams]="{ kind: 'descriptor', id: d.id }"
                              [attr.aria-label]="
                                'Seal descriptor ' + d.id + ' (opens Evaluation sealing)'
                              "
                              >Seal…</a
                            >
                          }
                        </span>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <nav class="pager" aria-label="Descriptor pages">
              <span class="count" data-testid="ri-descriptors-total"
                >Page {{ page() }} of {{ pages(p) }} ·
                {{ p.pager.totalItemCount }} descriptors</span
              >
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() <= 1"
                (click)="page.set(page() - 1); changed()"
              >
                Previous
              </button>
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() >= pages(p)"
                data-testid="ri-descriptors-next"
                (click)="page.set(page() + 1); changed()"
              >
                Next
              </button>
            </nav>
          } @else if (state().status === 'ready') {
            <p class="na" role="status">No descriptors match.</p>
          }
        }
      </rk-section>
    </rk-page-shell>
  `,
})
export class RiDescriptorsPageComponent implements OnInit {
  private readonly api = inject(RiJudgmentApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly sourceKinds = DESCRIPTOR_SOURCE_KINDS;
  readonly statusOptions = riOptions('descriptor', DESCRIPTOR_STATUSES);
  readonly sealedBadge = SEALED_BADGE;

  readonly isAdmin = computed(() => this.auth.hasPermission(Permission.IntelAdmin));
  readonly sourceKind = signal('');
  readonly status = signal('');
  readonly search = signal('');
  readonly currentOnly = signal(true);
  readonly page = signal(1);
  readonly state = signal<PanelState<PagedData<ResearchDescriptorSummary>>>(IDLE);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  /** Defence in depth (FR-26): a sealed row never renders for a viewer without intel.admin. */
  readonly rows = computed(() =>
    visibleToViewer(this.state().data?.data ?? [], this.isAdmin(), (d) => d.sealedForEvaluation),
  );
  /** The engine's own total (it removed sealed rows before paging for a non-admin) — never derived. */
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? null);

  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly busy = signal(false);
  readonly backfilled = signal<DescriptorBackfillResult | null>(null);
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  readonly kpis = computed<RkKpi[]>(() => {
    const p = this.state().data;
    return [
      {
        label: 'Descriptors',
        value: this.total(),
        caption: this.currentOnly()
          ? 'current versions, as counted by the engine'
          : 'every version, as counted by the engine',
      },
      {
        label: 'Page',
        value: p ? `${this.page()} of ${this.pages(p)}` : null,
        caption: `${PAGE} a page`,
      },
      {
        label: 'Filters',
        value: [this.sourceKind(), this.status(), this.search().trim()].filter(Boolean).length,
        caption: this.filterText(),
      },
    ];
  });

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParams;
    const status = readStr(qp, 'status');
    if (status && (DESCRIPTOR_STATUSES as readonly string[]).includes(status))
      this.status.set(status);
    const source = readStr(qp, 'sourceKind');
    if (source && (DESCRIPTOR_SOURCE_KINDS as readonly string[]).includes(source))
      this.sourceKind.set(source);
    const search = readStr(qp, 'search');
    if (search) this.search.set(search.slice(0, 200));
    if (readStr(qp, 'all') === 'true') this.currentOnly.set(false);
    this.page.set(readInt(qp, 'page', 1)!);
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('judgment').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
    this.destroyRef.onDestroy(() => this.clearTimer());
  }

  label(name: string): string {
    return spaced(name);
  }
  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  statusState(s: string): RkState {
    return riState('descriptor', s);
  }
  /** A descriptor's result kind (Supported / Rejected / …) — a verdict word. */
  resultState(r: string): RkState {
    return r ? verdictState(r) : { tone: 'neutral', label: 'not recorded' };
  }
  knownPct(d: ResearchDescriptorSummary): number {
    const n = d.knownFacts + d.unknownFacts;
    return n ? Math.round((d.knownFacts / n) * 100) : 0;
  }
  pages(p: PagedData<unknown>): number {
    return Math.max(1, Math.ceil((p.pager?.totalItemCount ?? 0) / PAGE));
  }
  filterText(): string {
    const parts = [
      this.sourceKind() ? spaced(this.sourceKind()) : '',
      this.status() ? `status ${this.status()}` : '',
      this.search().trim() ? `“${this.search().trim()}”` : '',
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : 'none';
  }

  /** A select or the page changed: read at once. */
  changed(): void {
    this.clearTimer();
    this.syncUrl();
    this.load();
  }

  /** The search text changed: read after a pause. */
  typed(): void {
    this.clearTimer();
    this.searchTimer = setTimeout(() => {
      this.searchTimer = null;
      this.page.set(1);
      this.changed();
    }, SEARCH_DEBOUNCE_MS);
  }

  /** Enter / Filter: read now. */
  apply(): void {
    this.page.set(1);
    this.changed();
  }

  byLineage(key: string): void {
    this.search.set(key.slice(0, 200));
    this.currentOnly.set(false);
    this.apply();
  }

  private clearTimer(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = null;
  }

  private syncUrl(): void {
    writeQuery(this.router, this.route, {
      sourceKind: this.sourceKind(),
      status: this.status(),
      search: this.search().trim(),
      all: this.currentOnly() ? null : 'true',
      page: this.page() > 1 ? this.page() : null,
    });
  }

  load(quiet = false): void {
    if (!quiet) this.refreshError.set(null);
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
          if (quiet && s.status !== 'ready' && s.status !== 'empty' && this.state().data) {
            this.refreshError.set(s.message ?? 'The descriptors could not be read.');
            return;
          }
          this.state.set(s);
          this.readAt.set(new Date().toISOString());
        },
        error: (e: unknown) => {
          this.loading.set(false);
          const s = failureState<PagedData<ResearchDescriptorSummary>>(
            e,
            'The descriptors could not be read.',
          );
          if (quiet && this.state().data) {
            this.refreshError.set(s.message);
            return;
          }
          this.state.set(s);
        },
      });
  }

  backfill(): void {
    this.busy.set(true);
    this.api.backfillDescriptors().subscribe({
      next: (r) => {
        this.busy.set(false);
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
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The backfill was refused.').message,
        });
      },
    });
  }
}
