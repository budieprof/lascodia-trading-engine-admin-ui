import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  OnInit,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HubConnectionState } from '@microsoft/signalr';
import { Observable, map, pairwise, startWith, tap } from 'rxjs';
import { RealtimeService } from '@core/realtime/realtime.service';
import type { ColDef } from 'ag-grid-community';
import {
  StatusPillCellComponent,
  type StatusPillRendererParams,
} from '@shared/components/data-table/cell-renderers/status-pill-cell.component';

import type { PagedData, PagerRequest } from '@core/api/api.types';
import { pagedOrThrow } from '@core/api/load-error';
import { AuthService } from '@core/auth/auth.service';
import { LscCanDirective } from '@core/auth/can.directive';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
  rkDateCol,
  rkNumberCol,
  type RkKpi,
} from '@shared/components/research-kit';
import { DataTableComponent } from '@shared/components/data-table/data-table.component';

import { NotebooksCardComponent } from '../../components/notebooks-card/notebooks-card.component';
import { PanelStateComponent } from '../../components/panel-state/panel-state.component';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import { LOADING, envelopeState, failureState, type PanelState } from '../../model/panel-state';
import type { SharedWithMe } from '../../types/governance.types';

import { ResearchStudioApiService } from '../../research-studio-api.service';
import { MAX_LEDGER_BYTES, fmt } from '../../research-studio.logic';
import { quarantineBadge } from '../../model/governance';
import { personText } from '../../model/studio-format';
import { setJsonValue } from '../../model/json-source';
import type { ResearchStudySummary, ResearchTrialCensus } from '../../research-studio.types';
import {
  type EntryDraft,
  type StudioEntry,
  entryDraft,
  parseEntry,
  copyRefusedNote,
  entryCreatePlan,
} from '../../research-studio.entry';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import { StudioUtcPipe } from '../../components/studio-pipes';
import { RunCountCellComponent } from '../../components/run-count-cell/run-count-cell.component';
import {
  activityChangesStudiesList,
  runCountsText,
  studyHasActiveRuns,
} from '../../model/study-list';
import { isActivityPayload, pollIntervalMs } from '../../model/activity';

/**
 * Research Studio — the organisation's private studies. A study turns Pine indicator outputs into
 * features, builds a barrier target, plans chronological folds and compares candidate models on
 * identical rows. Nothing here changes a platform model, live score, setting or order.
 */
@Component({
  selector: 'app-research-studies-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    StudioUtcPipe,
    DataTableComponent,
    RefreshButtonComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    LscCanDirective,
    NotebooksCardComponent,
    RouterLink,
    PanelStateComponent,
  ],
  template: `
    <rk-page-shell
      [level]="1"
      eyebrow="Research"
      title="Research Studio"
      lede="Private studies: Pine features, barrier targets, chronological folds and model comparisons on development data. Research only — nothing here changes a platform model, live score, setting or order."
      [kpis]="kpis()"
      kpiLabel="Studio at a glance"
      [asOf]="readAt()"
      source="read from the studies list and the trial census"
      testId="rs-studies-shell"
    >
      <ng-container rkActions>
        <label class="switch">
          <input
            type="checkbox"
            [ngModel]="includeArchived()"
            (ngModelChange)="toggleArchived($event)"
          />
          Show archived
        </label>
        <button
          *lscCan="'studio.edit'"
          type="button"
          class="btn btn-sm"
          [attr.aria-expanded]="importing()"
          (click)="importing.set(!importing())"
        >
          Import ledger
        </button>
        <button
          *lscCan="'studio.edit'"
          type="button"
          class="btn btn-sm btn-primary"
          [attr.aria-expanded]="creating()"
          (click)="creating.set(!creating())"
        >
          New study
        </button>
      </ng-container>

      <nav
        rkNotice
        class="related"
        aria-label="Research Studio pages"
        data-testid="rs-studio-links"
      >
        <span class="related__label">Related</span>
        @if (canSee('/research-studio/bindings')) {
          <a
            class="related__link"
            routerLink="/research-studio/bindings"
            data-testid="rs-link-bindings"
            >Model bindings</a
          >
        }
        @if (canSee('/research-studio/governance')) {
          <a
            class="related__link"
            routerLink="/research-studio/governance"
            data-testid="rs-link-governance"
            >Research governance</a
          >
        }
        @if (canSee('/research-studio/ops') && auth.hasPermission('platform.research.manage')) {
          <a class="related__link" routerLink="/research-studio/ops" data-testid="rs-link-ops"
            >Studio operations</a
          >
        }
        @if (canSee('/research-studio/usability')) {
          <a
            class="related__link"
            routerLink="/research-studio/usability"
            data-testid="rs-link-usability"
            >Usability sessions</a
          >
        }
        @if (canSee('/research-studio/intelligence')) {
          <a
            class="related__link"
            routerLink="/research-studio/intelligence"
            data-testid="rs-link-intelligence"
            >Research Intelligence</a
          >
        }
      </nav>

      @if (creating()) {
        <rk-section title="New study" class="create" testId="rs-new-study">
          @if (entry(); as e) {
            <p class="note" role="status">
              Prefilled from {{ entrySourceLabel(e) }}
              @if (e.symbol || e.timeframe) {
                for {{ e.symbol }} {{ e.timeframe }}
              }
              : the worked example with this market written in. Nothing is created until you press
              Create.
            </p>
          }
          <p class="note muted">
            A new study starts from the worked example — EURUSD H1, momentum vs momentum +
            volatility compression, a 2-ATR / 1-ATR long barrier over 24 bars, eight rolling folds
            and 2024 reserved. Change anything in the editor.
          </p>
          <div class="form-row">
            <label class="field">
              <span>Name</span>
              <input
                class="input"
                [(ngModel)]="name"
                maxlength="200"
                placeholder="Compression beyond momentum"
              />
            </label>
            <label class="field grow">
              <span>Question (optional)</span>
              <input
                class="input"
                [(ngModel)]="description"
                maxlength="4000"
                placeholder="Does volatility compression add information beyond momentum?"
              />
            </label>
            <div class="form-actions">
              <button type="button" class="btn btn-sm" (click)="creating.set(false)">Cancel</button>
              <button
                type="button"
                class="btn btn-sm btn-primary"
                [disabled]="!name.trim() || busy()"
                (click)="create()"
              >
                Create
              </button>
            </div>
          </div>
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
        </rk-section>
      }

      @if (importing()) {
        <rk-section
          title="Import a trial ledger"
          hint="Imported trials are exploratory and count toward the census N. The same file twice is refused."
          testId="rs-import-ledger"
        >
          <div class="import" aria-label="Import ledger">
            <p class="note muted">
              A TRIALS.csv-style ledger (columns <code>trial_id</code> and
              <code>family</code> required; RFC 4180 quoting), at most 8 MB.
            </p>
            <div class="form-row">
              <label class="field">
                <span>Name</span>
                <input
                  class="input"
                  [(ngModel)]="ledgerName"
                  maxlength="200"
                  placeholder="EURUSD H1 sweep 2026-12"
                />
              </label>
              <label class="field grow">
                <span>Description (optional)</span>
                <input class="input" [(ngModel)]="ledgerDescription" maxlength="2000" />
              </label>
              <label class="field">
                <span>CSV file</span>
                <input type="file" accept=".csv,text/csv" (change)="onLedgerFile($event)" />
              </label>
              <div class="form-actions">
                <button type="button" class="btn btn-sm" (click)="importing.set(false)">
                  Cancel
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  [disabled]="!ledgerName.trim() || !ledgerFile() || importBusy()"
                  (click)="importLedger()"
                >
                  {{ importBusy() ? 'Importing…' : 'Import' }}
                </button>
              </div>
            </div>
            @if (importMessage(); as m) {
              <p class="note" [class.error]="m.kind === 'error'" role="status">
                {{ m.text }}
              </p>
            }
          </div>
        </rk-section>
      }

      <rk-section
        title="Studies"
        [count]="listTotal()"
        countNoun="studies"
        [hint]="
          includeArchived()
            ? 'Every study you can see, archived ones included. Open a row for its editor, runs and history.'
            : 'Every study you can see, newest change first. Open a row for its editor, runs and history.'
        "
        [flush]="true"
        testId="rs-studies"
      >
        <app-data-table
          [columnDefs]="columnDefs"
          [fetchData]="fetch"
          [searchable]="true"
          density="compact"
          [columnChooser]="true"
          gridLabel="Studies"
          emptyTitle="No studies yet"
          emptyDescription="Create a study to test whether a feature adds predictive information."
          (rowClick)="open($event)"
        />
      </rk-section>

      <div class="below">
        <rk-section title="Trial census" class="census" testId="rs-census">
          @if (census(); as c) {
            <p class="note muted">{{ c.note }}</p>
            <h4 class="sub">Imported ledgers</h4>
            @for (l of c.ledgers; track l.id) {
              <article class="ledger">
                <div class="ledger__head">
                  <strong>{{ l.name }}</strong>
                  <span class="num">{{ fmtCount(l.rowCount) }} rows</span>
                </div>
                @if (l.description) {
                  <p class="muted ledger__desc">{{ l.description }}</p>
                }
                <p class="muted ledger__meta">
                  {{ l.importedBy }} · {{ l.importedAtUtc | rsUtc: 'd MMM y, HH:mm' }}
                </p>
                <ul class="fams">
                  @for (f of l.families.slice(0, 3); track f.family) {
                    <li class="fam">
                      {{ f.family }} <span class="num">{{ fmtCount(f.trials) }}</span>
                      @if (f.bestTStat !== null) {
                        <span class="muted">best t {{ fmt(f.bestTStat, 2) }}</span>
                      }
                    </li>
                  }
                  @if (l.families.length > 3) {
                    <li class="muted">+{{ l.families.length - 3 }} more</li>
                  }
                </ul>
              </article>
            } @empty {
              <p class="note muted">No ledger imported: N counts Studio trials only.</p>
            }
          } @else if (censusError()) {
            <rk-state
              status="error"
              [message]="censusError()"
              [compact]="true"
              (retry)="loadCensus()"
            />
          } @else {
            <rk-skeleton shape="facts" [count]="4" label="Loading the trial census…" />
          }
        </rk-section>

        <rk-section
          title="Shared with me"
          [count]="shared().data?.length ?? null"
          countNoun="shares"
          hint="Read-only: you cannot edit, run, fork, release or share these on, and you read only what each share's rights allow."
          testId="rs-shared-with-me"
        >
          <app-refresh-button
            rkToolbar
            [refreshing]="shared().status === 'loading'"
            (refresh)="loadShared()"
          />
          <app-rs-panel-state
            [state]="shared()"
            emptyText="Nothing is shared with you."
            (retry)="loadShared()"
          />
          @if (shared().data?.length) {
            <ul class="shares">
              @for (
                x of shared().data!;
                track x.studyId + ':' + x.scope + ':' + (x.subjectId ?? 0)
              ) {
                <li class="share" [attr.data-testid]="'rs-shared-' + x.studyId">
                  <a [routerLink]="['/research-studio', x.studyId]">{{ x.studyName }}</a>
                  <span class="muted share__meta">
                    {{ x.scope }}{{ x.subjectId ? ' #' + x.subjectId : '' }} ·
                    {{ x.rights.length ? x.rights.join(', ') : 'summary only' }}
                  </span>
                  <span class="muted share__meta">
                    {{ x.grantedBy }} · {{ x.grantedAtUtc | rsUtc: 'd MMM y' }} · expires
                    {{ x.expiresAtUtc ? (x.expiresAtUtc | rsUtc: 'd MMM y') : 'never' }}
                  </span>
                </li>
              }
            </ul>
          }
        </rk-section>
      </div>

      <app-notebooks-card *lscCan="'studio.notebook'" />
    </rk-page-shell>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      /* Phase 1 bridge: the notebooks card keeps its markup and takes the kit's card on this page only. */
      :host ::ng-deep app-notebooks-card .nb {
        margin: 0;
        padding: 10px 14px 12px;
        background: var(--rk-surface);
        border: 1px solid var(--rk-hairline);
        border-radius: var(--rk-radius);
        box-shadow: var(--rk-shadow);
        font-size: 13px;
      }
      :host ::ng-deep app-notebooks-card .nb h3 {
        font-size: 13.5px;
        font-weight: 650;
        margin: 0;
      }
      .muted {
        color: var(--text-secondary);
      }
      .below {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 440px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .error {
        color: var(--loss);
        font-size: 13px;
        margin: 8px 0 0;
      }
      .note {
        margin: 0 0 8px;
        font-size: 12.5px;
        line-height: 1.5;
      }
      code {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
      }
      .switch {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
        color: var(--text-secondary);
        margin-right: 4px;
      }
      .related {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
      }
      .related__label {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
        margin-right: 2px;
      }
      .related__link {
        padding: 2px 10px;
        border-radius: 999px;
        border: 1px solid var(--rk-hairline, var(--border));
        background: var(--rk-surface, transparent);
        color: var(--text-primary);
        text-decoration: none;
      }
      .related__link:hover {
        border-color: var(--accent);
        color: var(--accent);
      }
      .related__link:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }
      .form-row {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        align-items: flex-end;
      }
      .form-row > * {
        min-width: 0;
        max-width: 100%;
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .grow {
        flex: 1 1 260px;
      }
      .form-actions {
        display: flex;
        gap: 6px;
        margin-left: auto;
      }
      .input {
        height: 30px;
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: 6px;
        padding: 0 8px;
        background: var(--bg-primary);
        color: var(--text-primary);
        font: inherit;
        font-size: 13px;
        max-width: 100%;
      }
      .input:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 1px;
      }
      .sub {
        margin: 10px 0 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .ledger {
        padding: 8px 0;
        border-top: 1px solid var(--rk-hairline, var(--border));
      }
      .ledger__head {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        font-size: 13px;
      }
      .ledger__desc,
      .ledger__meta {
        margin: 2px 0 0;
        font-size: 12px;
      }
      .num {
        font-variant-numeric: tabular-nums;
        color: var(--text-secondary);
        font-size: 12px;
        white-space: nowrap;
      }
      .fams {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        list-style: none;
        margin: 6px 0 0;
        padding: 0;
      }
      .fam {
        display: inline-flex;
        gap: 4px;
        align-items: baseline;
        padding: 1px 8px;
        border-radius: 999px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        border: 1px solid var(--rk-hairline, var(--border));
        font-size: 11.5px;
      }
      .shares {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .share {
        display: flex;
        flex-direction: column;
        gap: 1px;
        padding: 7px 0;
        border-top: 1px solid var(--rk-hairline, var(--border));
        font-size: 13px;
      }
      .share:first-child {
        border-top: 0;
      }
      .share a {
        color: var(--accent);
        text-decoration: none;
        font-weight: 600;
      }
      .share a:hover {
        text-decoration: underline;
      }
      .share__meta {
        font-size: 12px;
      }
    `,
  ],
})
export class StudiesPageComponent implements OnInit {
  private readonly api = inject(ResearchStudioApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly table = viewChild(DataTableComponent);
  private readonly gov = inject(StudioGovernanceApiService);
  readonly auth = inject(AuthService);

  /** W8: what is shared with the signed-in person (read-only recipients). */
  readonly shared = signal<PanelState<SharedWithMe[]>>(LOADING);

  readonly creating = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly includeArchived = signal(false);
  name = '';
  description = '';

  readonly fmt = fmt;
  readonly fmtCount = (n: number) => num(n);

  // ── The KPI strip: every figure from the census answer or from the list page as returned ─────────────────────────
  /** When the list was last read (the browser's clock at the answer; the engine sends no timestamp). */
  readonly readAt = signal<string | null | undefined>(undefined);
  /** `pager.totalItemCount` of the last list answer. */
  readonly listTotal = signal<number | null>(null);
  /** Queued + running runs over the studies on the shown page (`runCounts`, else `lastRunStatus`). */
  readonly listedInFlight = signal<number | null>(null);
  /** Listed studies whose last run failed. */
  readonly listedFailed = signal<number | null>(null);
  readonly listedShown = signal(0);

  readonly kpis = computed<RkKpi[]>(() => {
    const c = this.census();
    const shown = this.listedShown();
    const pageNote = shown ? `over the ${shown} shown` : 'over the studies shown';
    const failed = this.listedFailed();
    return [
      {
        label: 'Studies',
        value: this.listTotal() === null ? null : num(this.listTotal()),
        caption: this.includeArchived() ? 'archived included' : 'active · archived hidden',
        testId: 'rs-kpi-studies',
      },
      {
        label: 'Runs in flight',
        value: this.listedInFlight() === null ? null : num(this.listedInFlight()),
        unit: 'runs',
        caption: `queued + running, ${pageNote}`,
        tone: (this.listedInFlight() ?? 0) > 0 ? 'info' : undefined,
        testId: 'rs-kpi-in-flight',
      },
      {
        label: 'Last run failed',
        value: failed === null ? null : num(failed),
        unit: failed === 1 ? 'study' : 'studies',
        caption: pageNote,
        tone: (failed ?? 0) > 0 ? 'warn' : undefined,
        testId: 'rs-kpi-failed',
      },
      {
        label: 'Studio trials',
        value: c ? num(c.studioTrials) : null,
        unit: 'trials',
        caption: c ? `${num(c.studioSearchVariants)} search variants` : 'census not read',
      },
      {
        label: 'Imported trials',
        value: c ? num(c.importedTrials) : null,
        unit: 'trials',
        caption: c
          ? `${num(c.ledgers.length)} ledger${c.ledgers.length === 1 ? '' : 's'}`
          : 'census not read',
      },
      {
        label: 'Families',
        value: c ? num(c.families) : null,
        caption: 'hypothesis families in the census',
      },
      {
        label: 'Combined N',
        value: c ? num(c.studioTrials + c.importedTrials) : null,
        unit: 'trials',
        caption: 'studio + imported: the N behind any claim',
        tone: 'accent',
        testId: 'rs-kpi-combined',
      },
    ];
  });
  readonly census = signal<ResearchTrialCensus | null>(null);
  readonly censusError = signal<string | null>(null);
  readonly importing = signal(false);
  readonly importBusy = signal(false);
  readonly ledgerFile = signal<File | null>(null);
  readonly importMessage = signal<{ kind: 'error' | 'info'; text: string } | null>(null);
  ledgerName = '';
  ledgerDescription = '';

  /** A prefilled "New study" from another ML page (query parameters; see `research-studio.entry.ts`). */
  readonly entry = signal<StudioEntry | null>(null);
  private draft: EntryDraft | null = null;

  ngOnInit(): void {
    this.loadCensus();
    this.loadShared();
    if (typeof document !== 'undefined') this.watchRuns();
    const q = this.route.snapshot.queryParamMap;
    const entry = parseEntry((k) => q.get(k));
    if (entry) {
      this.entry.set(entry);
      this.creating.set(true);
      this.api.capabilities().subscribe((r) => {
        this.draft = entryDraft(
          entry,
          r.data?.templateStudyJson ?? null,
          r.data?.templateFeatureSource ?? null,
        );
        if (!this.name) this.name = this.draft.name;
        if (!this.description) this.description = this.draft.description;
        this.cdr.markForCheck();
      });
    }
  }

  entrySourceLabel(e: StudioEntry): string {
    return e.source === 'symbolic-features'
      ? `Symbolic Features${e.featureId ? ` (feature #${e.featureId})` : ''}`
      : e.source === 'training-queue'
        ? `the Training Queue${e.trainingRunId ? ` (run #${e.trainingRunId})` : ''}`
        : e.source === 'pine-strategy'
          ? `Pine strategy${e.strategyId ? ` #${e.strategyId}` : ''}`
          : e.source === 'trial-report'
            ? `backtest report${e.backtestId ? ` #${e.backtestId}` : ''}`
            : 'ML Models';
  }

  canSee(path: string): boolean {
    return this.auth.canSeePath(path);
  }

  loadShared(): void {
    this.shared.set(LOADING);
    this.gov.sharedWithMe().subscribe({
      next: (r) =>
        this.shared.set(envelopeState(r, 'What is shared with you could not be loaded.')),
      error: (e: unknown) =>
        this.shared.set(failureState(e, 'What is shared with you could not be loaded.')),
    });
  }

  loadCensus(): void {
    this.api.census().subscribe({
      next: (r) => {
        if (r.status && r.data) {
          this.census.set(r.data);
          this.censusError.set(null);
        } else this.censusError.set(r.message ?? 'The trial census could not be loaded.');
      },
      error: (e: unknown) =>
        this.censusError.set(
          e instanceof Error ? e.message : 'The trial census could not be loaded.',
        ),
    });
  }

  onLedgerFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.importMessage.set(null);
    if (file && file.size > MAX_LEDGER_BYTES) {
      this.ledgerFile.set(null);
      input.value = '';
      this.importMessage.set({
        kind: 'error',
        text: `The ledger must be at most ${MAX_LEDGER_BYTES / (1024 * 1024)} MB.`,
      });
      return;
    }
    this.ledgerFile.set(file);
    if (file && !this.ledgerName.trim()) this.ledgerName = file.name.replace(/\.csv$/i, '');
  }

  /** Reads the chosen CSV as text in the browser and imports it into the organisation's trial census. */
  async importLedger(): Promise<void> {
    const file = this.ledgerFile();
    const name = this.ledgerName.trim();
    if (!file || !name || this.importBusy()) return;
    this.importBusy.set(true);
    this.importMessage.set(null);
    let csv: string;
    try {
      csv = await file.text();
    } catch {
      this.importBusy.set(false);
      this.importMessage.set({ kind: 'error', text: 'The file could not be read.' });
      return;
    }
    this.api
      .importLedger({ name, description: this.ledgerDescription.trim() || null, csv })
      .subscribe({
        next: (r) => {
          this.importBusy.set(false);
          this.importMessage.set({
            kind: r.status ? 'info' : 'error',
            text: r.message ?? (r.status ? 'Ledger imported.' : 'The ledger was not imported.'),
          });
          if (r.status) {
            this.ledgerName = '';
            this.ledgerDescription = '';
            this.ledgerFile.set(null);
            this.loadCensus();
          }
        },
        error: (e: unknown) => {
          this.importBusy.set(false);
          this.importMessage.set({
            kind: 'error',
            text: e instanceof Error ? e.message : 'The ledger was not imported.',
          });
        },
      });
  }

  readonly columnDefs: ColDef<ResearchStudySummary>[] = [
    {
      field: 'name',
      headerName: 'Study',
      flex: 2,
      minWidth: 200,
      maxWidth: 220,
      sortable: true,
      tooltipField: 'name',
      // Kit v2 "no clipped data": a long name wraps onto a second line rather than being cut.
      wrapText: true,
      autoHeight: true,
      cellClass: 'rk-wrap',
    },
    {
      // Review 2026-12-16: archived studies were marked only by an unlabeled checkbox in the last column (ag-grid's
      // boolean renderer), cut off on most screens. A named, sortable status column next to the name instead;
      // sorting is the engine's (`sortBy=isArchived`), the "Show archived" switch is the filter.
      colId: 'isArchived',
      field: 'isArchived',
      headerName: 'Status',
      width: 96,
      maxWidth: 100,
      sortable: true,
      cellDataType: false,
      headerTooltip:
        'Archived studies are read-only and hidden unless "Show archived" is on. Restore one from its History tab.',
      valueGetter: (p) => studyStatusText(p.data),
      cellRenderer: StatusPillCellComponent,
      cellRendererParams: {
        label: 'Study status',
        palette: { Active: 'success', Archived: 'neutral' },
      } satisfies StatusPillRendererParams,
    },
    {
      headerName: 'Market',
      valueGetter: (p) => (p.data?.symbol ? `${p.data.symbol} ${p.data.timeframe ?? ''}` : '—'),
      width: 112,
      maxWidth: 112,
    },
    {
      field: 'visibility',
      headerName: 'Visibility',
      width: 112,
      headerTooltip:
        'Private: its owner, the people it is shared with and research managers. Organisation: every studio.read holder.',
      valueFormatter: (p) => (p.value === 'Private' ? 'Private' : 'Organisation'),
    },
    {
      colId: 'owner',
      headerName: 'Owner',
      width: 130,
      // Review fix: the owner's name (engine `ownerDisplayName`); "user #id" only for an old answer without one.
      valueGetter: (p) =>
        p.data ? personText(p.data.ownerDisplayName, p.data.ownerAdminUserId) : '',
    },
    {
      headerName: 'Quarantine',
      width: 140,
      maxWidth: 150,
      wrapText: true,
      autoHeight: true,
      cellClass: 'rk-wrap',
      headerTooltip:
        'Quarantined: the study is held for a research manager’s review. Partly: only some runs or releases are.',
      valueGetter: (p) => (p.data ? (quarantineBadge(p.data)?.text ?? '—') : ''),
      tooltipValueGetter: (p) =>
        p.data ? (quarantineBadge(p.data)?.title ?? 'No open quarantine.') : '',
    },
    rkNumberCol<ResearchStudySummary>({
      field: 'latestRevisionNumber',
      header: 'Revisions',
      width: 96,
      // Hidden by default so the landing table fits a 1440px window without sideways scroll (kit v2); the column
      // chooser shows it, and the study's own History tab lists every revision.
      hide: true,
      tooltip: 'Frozen revisions of the study document; runs are made from a revision.',
    }),
    {
      // Review fix (2026-12-16): every run the caller can see, every kind and status; the breakdown is the tooltip and
      // the cell's accessible name. The list re-reads on run activity (see `watchRuns`), so it no longer goes stale.
      field: 'runCount',
      headerName: 'Runs',
      width: 72,
      maxWidth: 72,
      type: 'rightAligned',
      headerTooltip:
        'Every run you can see: development, final evaluation and reproduction, any status.',
      cellRenderer: RunCountCellComponent,
      tooltipValueGetter: (p) => (p.data ? runCountsText(p.data) : ''),
    },
    rkNumberCol<ResearchStudySummary>({
      field: 'trialCount',
      header: 'Trials',
      width: 76,
      maxWidth: 80,
      // Hidden by default with Revisions so the table fits 1440px (kit v2); the chooser and the census carry it.
      hide: true,
      tooltip: 'Every candidate ever run counts toward the trial history.',
    }),
    {
      colId: 'lastRunStatus',
      field: 'lastRunStatus',
      headerName: 'Last run',
      width: 124,
      headerTooltip: 'The status of the newest run you can see.',
      valueGetter: (p) => p.data?.lastRunStatus ?? 'No runs',
      cellRenderer: StatusPillCellComponent,
      cellRendererParams: {
        label: 'Last run',
        palette: { 'No runs': 'neutral' },
      } satisfies StatusPillRendererParams,
    },
    {
      ...rkDateCol<ResearchStudySummary>({ field: 'updatedAtUtc', header: 'Updated', width: 150 }),
      sortable: true,
    },
    rkDateCol<ResearchStudySummary>({
      field: 'createdAtUtc',
      header: 'Created',
      width: 150,
      hide: true,
    }),
    {
      colId: 'description',
      field: 'description',
      headerName: 'Question',
      flex: 2,
      minWidth: 200,
      hide: true,
      valueFormatter: (p) => p.value ?? '—',
    },
  ];

  readonly fetch = (params: PagerRequest): Observable<PagedData<ResearchStudySummary>> =>
    this.api
      .list({
        ...params,
        filter: {
          search: (params.filter as { search?: string } | null)?.search,
          includeArchived: this.includeArchived(),
        },
        sortBy: params.sortBy ?? 'UpdatedAtUtc',
        sortDirection: params.sortDirection ?? 'desc',
      })
      // A refused list is an error state, never "No studies yet" (failure ≠ empty).
      .pipe(
        map((res) => pagedOrThrow(res, 'The studies could not be listed.')),
        tap((page) => {
          this.listTotal.set(page.pager?.totalItemCount ?? page.data.length);
          this.listedShown.set(page.data.length);
          this.listedInFlight.set(
            page.data.reduce(
              (n, s) =>
                n +
                (s.runCounts
                  ? s.runCounts.queued + s.runCounts.running
                  : s.lastRunStatus === 'Queued' || s.lastRunStatus === 'Running'
                    ? 1
                    : 0),
              0,
            ),
          );
          this.listedFailed.set(page.data.filter((s) => s.lastRunStatus === 'Failed').length);
          this.readAt.set(new Date().toISOString());
          this.listedActive = page.data.some(studyHasActiveRuns);
          this.scheduleListRefresh();
        }),
      );

  // ── Keeping the list current (review fix 2026-12-16: the Runs column read 6 while the study had 8) ──────────────
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  /** Created in a field initializer: toObservable needs an injection context (ngOnInit is not one). */
  private readonly hubState$ = toObservable(this.realtime.state);
  private listedActive = false;
  private listTimer: ReturnType<typeof setTimeout> | null = null;
  private pushTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * A `researchStudioActivity` push about runs / studies re-reads the list (debounced: a run's burst of events is one
   * read); so does the tab becoming visible again and the hub reconnecting. While a listed study has a queued or running
   * run a safety read runs on W7's cadence (`pollIntervalMs`: 60 s live, 10 s without the hub). Reads refresh in place.
   */
  private watchRuns(): void {
    void this.realtime.connect().catch(() => undefined);
    const sub = this.realtime.on<unknown>('researchStudioActivity').subscribe((p) => {
      if (!isActivityPayload(p) || !activityChangesStudiesList(p.kind)) return;
      if (this.pushTimer) clearTimeout(this.pushTimer);
      this.pushTimer = setTimeout(() => {
        this.pushTimer = null;
        this.table()?.loadData();
      }, 750);
    });
    const stateSub = this.hubState$
      .pipe(startWith(this.realtime.state()), pairwise())
      .subscribe(([prev, cur]) => {
        if (cur === HubConnectionState.Connected && prev !== HubConnectionState.Connected)
          this.table()?.loadData();
        else this.scheduleListRefresh();
      });
    const onVisible = () => {
      if (document.visibilityState === 'visible') this.table()?.loadData();
      else this.scheduleListRefresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    this.destroyRef.onDestroy(() => {
      sub.unsubscribe();
      stateSub.unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
      if (this.listTimer) clearTimeout(this.listTimer);
      if (this.pushTimer) clearTimeout(this.pushTimer);
    });
  }

  private scheduleListRefresh(): void {
    if (this.listTimer) clearTimeout(this.listTimer);
    this.listTimer = null;
    if (!this.listedActive) return;
    const live = this.realtime.state() === HubConnectionState.Connected;
    const ms = pollIntervalMs(live ? 'live' : 'polling', document.visibilityState === 'hidden');
    if (ms == null) return;
    this.listTimer = setTimeout(() => {
      this.listTimer = null;
      this.table()?.loadData();
    }, ms);
  }

  toggleArchived(v: boolean): void {
    this.includeArchived.set(v);
    this.table()?.loadData();
  }

  open(row: ResearchStudySummary): void {
    void this.router.navigate(['/research-studio', row.id]);
  }

  /** W4: a Symbolic-Features entry with a feature id is copied by the engine (verified Pine or frozen native). */
  private readonly dataApi = inject(StudioDataApiService);
  private mineCopyRefused = false;

  create(): void {
    this.busy.set(true);
    this.error.set(null);
    const plan = entryCreatePlan(this.entry(), this.mineCopyRefused);
    if (plan.kind === 'copyMinedFeature') {
      this.dataApi.copyMinedFeature(plan.featureId, { name: this.name.trim() || null }).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.status && res.data)
            void this.router.navigate(['/research-studio', res.data.studyId], {
              // The new study's copied feature is checked first (Target is no longer Feature studio's default).
              queryParams: { tab: 'featureStudio', section: 'diagnostics' },
            });
          else {
            this.mineCopyRefused = true;
            this.error.set(copyRefusedNote(plan.featureId, res.message));
          }
        },
        error: (e: unknown) => {
          this.busy.set(false);
          this.mineCopyRefused = true;
          this.error.set(copyRefusedNote(plan.featureId, e instanceof Error ? e.message : null));
        },
      });
      return;
    }
    const d = this.entry() ? this.draft : null;
    this.api
      .create({
        name: this.name.trim(),
        description: this.description.trim() || null,
        studyJson: d?.studyJson ? this.withName(d.studyJson) : null,
        featureSource: d?.featureSource ?? null,
      })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.status && res.data) void this.router.navigate(['/research-studio', res.data]);
          else this.error.set(res.message ?? 'The study could not be created.');
        },
        error: (e: unknown) => {
          this.busy.set(false);
          this.error.set(e instanceof Error ? e.message : 'The study could not be created.');
        },
      });
  }

  /** The prefilled document carries the chosen study name too (the document's `name` is required). */
  private withName(studyJson: string): string {
    try {
      return setJsonValue(studyJson, ['name'], this.name.trim());
    } catch {
      return studyJson;
    }
  }
}

/** The studies list's status column: "Archived" (read-only, hidden unless shown) or "Active". */
export function studyStatusText(s: Pick<ResearchStudySummary, 'isArchived'> | undefined): string {
  if (!s) return '';
  return s.isArchived ? 'Archived' : 'Active';
}
