import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  shortSha,
  utcStamp,
  type RkCrumb,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';

import { RiStaleComponent } from '../../components/ri-kit';
import { RiScorecardComponent } from '../../components/ri-scorecard/ri-scorecard.component';
import { INTEL, riTrail } from '../../model/ri-links';
import { pct } from '../../model/ri-method';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMethodApiService } from '../../services/ri-method-api.service';
import type { PublishedScorecard, ScorecardDocument } from '../../types/ri-method.types';

/**
 * One published daily scorecard (`GET method-learning/scorecards/{id}`, intel.read): immutable and digest-sealed. Leads
 * with the period, its decisions and coverage AS A PERCENTAGE (scored of scored + missing — release fix 2026-12-22: never
 * the raw fraction), scored / missing / pending and the window; then the document as published (forecast quality, by
 * group). An unreadable document is its own error, never an empty scorecard. Re-reads on a method-learning push.
 */
@Component({
  selector: 'app-ri-method-scorecard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiScorecardComponent,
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
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="5" label="Loading the scorecard…" />
        <rk-skeleton shape="table" [count]="4" />
      </div>
    } @else if (!state().data) {
      <rk-page-shell
        [eyebrow]="'Published scorecard #' + id()"
        [title]="'Published scorecard #' + id()"
        [trail]="trail()"
      >
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        <rk-state
          [panel]="state()"
          [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
          emptyText="The engine returned nothing for this scorecard."
          (retry)="load()"
        />
      </rk-page-shell>
    }
    @if (state().data; as s) {
      <rk-page-shell
        [eyebrow]="'Published scorecard #' + s.summary.id + ' · rule ' + s.summary.ruleVersion"
        [title]="s.summary.period"
        [trail]="trail()"
        [kpis]="kpis()"
        kpiLabel="The published period"
        [asOf]="readAt()"
        [source]="
          'computed ' +
          stamp(s.summary.computedAtUtc) +
          ' · window ' +
          stamp(s.summary.fromUtc) +
          ' → ' +
          stamp(s.summary.toUtc)
        "
        testId="ri-msc-page"
      >
        <ng-container rkStatus>
          <rk-chip
            kind="fact"
            key="digest"
            [label]="sha(s.summary.contentDigest)"
            [mono]="true"
            [hint]="s.summary.contentDigest"
          />
          <rk-chip tone="neutral" label="Published — immutable" />
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
        </ng-container>
        <p rkLede class="lede" data-testid="ri-msc-summary">
          {{ s.summary.period }} · {{ s.summary.decisions }} decisions · coverage
          {{ pct(s.summary.coverage) }} · rule {{ s.summary.ruleVersion }} · digest
          <code [attr.title]="s.summary.contentDigest">{{ sha(s.summary.contentDigest) }}</code>
        </p>
        <nav class="row" aria-label="Published scorecards" data-testid="ri-msc-nav">
          @if (s.previous; as prev) {
            <a
              class="btn btn-sm"
              [routerLink]="[intel, 'method', 'scorecards', prev.id]"
              data-testid="ri-msc-previous"
              >← {{ prev.period }}</a
            >
          } @else if (s.previous === null) {
            <span class="muted small" data-testid="ri-msc-first"
              >The first published scorecard</span
            >
          }
          @if (s.next; as nxt) {
            <a
              class="btn btn-sm"
              [routerLink]="[intel, 'method', 'scorecards', nxt.id]"
              data-testid="ri-msc-next"
              >{{ nxt.period }} →</a
            >
          } @else if (s.next === null) {
            <span class="muted small" data-testid="ri-msc-latest"
              >The latest published scorecard</span
            >
          }
        </nav>
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load(true)" />

        <rk-section
          title="Scorecard as published"
          hint="The document the worker sealed with this digest."
        >
          @if (doc(); as d) {
            <app-ri-scorecard [doc]="d" />
          } @else {
            <rk-state
              status="error"
              title="The published document could not be read"
              message="The record arrived, but its document is not a scorecard this console can show."
            />
          }
        </rk-section>
      </rk-page-shell>
    }
  `,
})
export class RiMethodScorecardPageComponent implements OnInit {
  private readonly api = inject(RiMethodApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly pct = pct;
  readonly id = signal(0);
  readonly intel = INTEL;
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly state = signal<PanelState<PublishedScorecard>>(IDLE);
  readonly doc = computed<ScorecardDocument | null>(() => {
    const d = this.state().data?.document as Partial<ScorecardDocument> | undefined;
    return d && Array.isArray(d.forecasts) && d.overall ? (d as ScorecardDocument) : null;
  });

  readonly trail = computed<RkCrumb[]>(() =>
    riTrail([{ kind: 'Method learning', label: 'Method learning', route: [INTEL, 'method'] }], {
      kind: 'scorecard',
      label: this.state().data?.summary.period ?? `#${this.id()}`,
    }),
  );

  readonly kpis = computed<RkKpi[]>(() => {
    const s = this.state().data?.summary;
    if (!s) return [];
    return [
      { label: 'Decisions', value: s.decisions, caption: 'in the period' },
      {
        label: 'Coverage',
        value: pct(s.coverage),
        caption: `${s.scored} scored of ${s.scored + s.missing} (scored + missing)`,
        tone: s.missing > 0 ? 'warn' : undefined,
      },
      { label: 'Scored', value: s.scored, caption: 'forecasts' },
      {
        label: 'Missing',
        value: s.missing,
        caption: 'never counted as 0',
        tone: s.missing > 0 ? 'warn' : undefined,
      },
      { label: 'Pending', value: s.pending, caption: 'horizon not reached' },
    ];
  });

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const t = this.activity.changes('method').subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  sha(v: string | null | undefined): string {
    return shortSha(v);
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such scorecard id.' });
      return;
    }
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.loading.set(true);
    this.api.publishedScorecard(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The scorecard could not be read.');
        if (quiet && this.state().data && s.status !== 'ready') {
          this.refreshError.set(s.message ?? 'The scorecard could not be read.');
          return;
        }
        this.refreshError.set(null);
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => {
        this.loading.set(false);
        const s = failureState<PublishedScorecard>(e, 'The scorecard could not be read.');
        if (quiet && this.state().data) {
          this.refreshError.set(s.message);
          return;
        }
        this.state.set(s);
      },
    });
  }
}
