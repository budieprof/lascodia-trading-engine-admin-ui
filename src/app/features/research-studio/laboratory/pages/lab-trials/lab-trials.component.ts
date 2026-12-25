import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import type { PagedData } from '@core/api/api.types';
import { LOADING } from '@features/research-studio/model/panel-state';
import {
  RkChipComponent,
  RkPagerComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  shortSha,
  utcStamp,
} from '@shared/components/research-kit';

import {
  TRIAL_KIND_LABELS,
  asPanel,
  computeText,
  concerns,
  isLive,
  labEnvelope,
  labFailure,
  ledgerState,
  r3,
  spaced,
  type LabState,
} from '../../model/lab.logic';
import { LabApiService } from '../../services/lab-api.service';
import { LabActivityService } from '../../services/lab-context.service';
import { LabInvestigationContext } from '../../services/lab-investigation-context';
import type { LabCoalition, LabTrial } from '../../types/lab.types';

const PAGE_SIZE = 50;

/**
 * Investigation · Trials (plan §5.12, §5.1): every evaluation the investigation made — a failed one included (it is still a
 * trial) — with its producer key and its exposure-ledger state: captured, or awaiting backfill (recorded as a
 * `LabTrial` while exposure capture is off; the ledger rebuild adds it with the same producer key when capture turns on).
 * A REFUSED evaluation records nothing (LW-F, plan §5.1 rule 1), so it never appears here: the page says so, and a refused
 * investigation reads "refused before any trial: nothing recorded".
 */
@Component({
  selector: 'app-lab-trials',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RkChipComponent,
    RkPagerComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
  ],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../../discovery/styles/sd.scss',
    '../../styles/lab.scss',
  ],
  template: `
    @let s = state();
    <rk-section
      title="Every trial"
      [count]="pager()?.totalItemCount ?? null"
      countNoun="trials"
      hint="Each was recorded before its result returned; development history only. A refused evaluation records nothing, so it is never listed."
      [flush]="rows().length > 0"
      testId="lab-trials"
    >
      @if (c.investigation()?.status === 'Refused') {
        <p class="notice notice--info" role="status" data-testid="lab-trials-refused">
          <span
            ><strong>Refused before any trial: nothing recorded.</strong>
            {{ c.investigation()?.statusReason ?? '' }}</span
          >
        </p>
      }
      @if (s.status === 'unavailable') {
        <p class="muted small m0" data-testid="lab-unavailable">
          Shown here once the engine serves the laboratory.
        </p>
      } @else if (s.status === 'loading' && !rows().length) {
        <rk-skeleton shape="table" [count]="8" label="Loading trials…" />
      } @else if (rows().length) {
        <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Trials table">
          <table class="rk-table" data-testid="lab-trial-table">
            <caption class="sr-only">
              Trials
            </caption>
            <thead>
              <tr>
                <th scope="col">Trial</th>
                <th scope="col">Kind and variant</th>
                <th scope="col">Market and window (UTC)</th>
                <th scope="col">Outcome</th>
                <th scope="col" class="num">Value (R) · trades</th>
                <th scope="col">Ledger</th>
                <th scope="col">Recorded (UTC)</th>
              </tr>
            </thead>
            <tbody>
              @for (t of rows(); track $index) {
                <tr [attr.data-testid]="'lab-trial-' + (t.trialId ?? 'row-' + $index)">
                  <th scope="row" class="nowrap">
                    @if (t.trialId !== null) {
                      #{{ t.trialId }}
                    } @else {
                      <span class="muted">no trial</span>
                    }
                    @if (t.strategyTrialId !== null) {
                      <div class="cell-sub">ledger trial #{{ t.strategyTrialId }}</div>
                    }
                  </th>
                  <td class="wrap-s">
                    {{ kindLabel(t.kind) }}
                    @if (t.purpose) {
                      <div class="cell-sub">{{ words(t.purpose) }}</div>
                    }
                    @if (t.variant) {
                      <div class="cell-sub mono">{{ t.variant }}</div>
                    }
                  </td>
                  <td class="wrap-s">
                    {{ t.symbol ?? 'not sent' }} {{ t.timeframe ?? '' }}
                    <div class="cell-sub nowrap">{{ window(t) }}</div>
                    @if (t.familyKey) {
                      <div class="cell-sub mono">{{ t.familyKey }}</div>
                    }
                  </td>
                  <td class="wrap-s">
                    <rk-chip
                      [state]="outcomeOf(t)"
                      size="sm"
                      [testId]="'lab-trial-outcome-' + $index"
                    />
                    @if (t.failure) {
                      <div class="cell-sub" [attr.data-testid]="'lab-trial-failure-' + $index">
                        {{ t.failure }}
                      </div>
                    }
                  </td>
                  <td class="num">
                    @if (valueOf(t); as v) {
                      <span [attr.data-testid]="'lab-trial-value-' + $index">{{
                        r3(v.value)
                      }}</span>
                      <div class="cell-sub">
                        {{ v.trades === null ? 'trades not recorded' : v.trades + ' trades' }}
                      </div>
                    } @else {
                      <span class="muted" [attr.data-testid]="'lab-trial-value-' + $index"
                        >value not in this record</span
                      >
                    }
                    @if (t.resultDigest) {
                      <div class="cell-sub nowrap">
                        digest
                        <code class="mono-keep" [title]="t.resultDigest">{{
                          sha(t.resultDigest)
                        }}</code>
                      </div>
                    }
                  </td>
                  <td class="wrap-s">
                    <rk-chip
                      [state]="ledger(t)"
                      size="sm"
                      [testId]="'lab-trial-ledger-' + $index"
                    />
                    @if (t.exposureProducerKey) {
                      <div class="cell-sub mono" [title]="'Producer key ' + t.exposureProducerKey">
                        {{ t.exposureProducerKey }}
                      </div>
                    }
                  </td>
                  <td class="nowrap">
                    {{ stamp(t.recordedAtUtc) }}
                    <div class="cell-sub">compute {{ compute(t.computeSeconds) }}</div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (pager(); as pg) {
          @if (pg.totalItemCount > pg.itemCountPerPage) {
            <rk-pager
              style="padding: 0 14px"
              [page]="page()"
              [size]="pg.itemCountPerPage"
              [total]="pg.totalItemCount"
              noun="trials"
              label="Trial pages"
              testId="lab-trials-pager"
              (pageChange)="go($event)"
            />
          }
        }
      } @else {
        <rk-state
          [panel]="panel()"
          [emptyText]="
            c.investigation()?.status === 'Refused'
              ? 'No trial: the investigation was refused before any trial, and a refusal records nothing.'
              : 'No trial yet. Trials appear as the investigation evaluates; a refused evaluation records nothing.'
          "
          (retry)="load()"
        />
      }
    </rk-section>
  `,
})
export class LabTrialsTabComponent implements OnInit {
  readonly c = inject(LabInvestigationContext);
  private readonly api = inject(LabApiService);
  private readonly activity = inject(LabActivityService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  /** The page is in the URL (`?tpage=`): Back, reload and a shared link keep it. */
  readonly page = signal(1);
  /**
   * Each attribution-coalition trial's value and trades, joined client-side from the coalition records by `trialId` — the
   * trial DTO itself carries no value (engine gap). Other trials read "value not in this record".
   */
  readonly values = signal<ReadonlyMap<number, { value: number | null; trades: number | null }>>(
    new Map(),
  );
  readonly state = signal<LabState<PagedData<LabTrial>>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly pager = computed(() => this.state().data?.pager ?? null);

  ngOnInit(): void {
    const p = Number(this.route.snapshot.queryParamMap.get('tpage'));
    if (Number.isInteger(p) && p > 1) this.page.set(p);
    this.load();
    const sub = this.activity.changes('trials').subscribe((t) => {
      if (!concerns(t, 'lab-investigation', this.c.id())) return;
      if (t.cause === 'poll' && !isLive(this.c.investigation()?.status)) return;
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  go(p: number): void {
    this.page.set(p);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tpage: p > 1 ? p : null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    this.load();
  }

  constructor() {
    // The join follows the investigation's attributions (read once per distinct set of ids).
    let read = '';
    effect(() => {
      const ids = this.c.investigation()?.attributionIds ?? [];
      const key = ids.join(',');
      if (!key || key === read) return;
      read = key;
      untracked(() => this.loadValues(ids));
    });
  }

  /** The coalition records of every attribution of this investigation (a failed read only loses the join). */
  loadValues(ids: readonly number[]): void {
    if (!ids.length) return;
    forkJoin(
      ids.map((id) =>
        this.api.coalitions(id).pipe(
          map((r) => (r.status && Array.isArray(r.data) ? (r.data as LabCoalition[]) : [])),
          catchError(() => of([] as LabCoalition[])),
        ),
      ),
    ).subscribe((lists) => {
      const m = new Map<number, { value: number | null; trades: number | null }>();
      for (const c of lists.flat())
        if (c.trialId !== null) m.set(c.trialId, { value: c.value, trades: c.trades });
      this.values.set(m);
    });
  }

  valueOf(t: LabTrial): { value: number | null; trades: number | null } | null {
    if (t.failure || t.trialId === null) return null;
    return this.values().get(t.trialId) ?? null;
  }

  /** The evaluation's own outcome, apart from the ledger: a failed one is still a trial. */
  outcomeOf(t: LabTrial) {
    return t.failure
      ? { tone: 'bad' as const, label: 'Failed (still a trial)', hint: t.failure }
      : t.resultDigest
        ? { tone: 'ok' as const, label: 'Measured', hint: 'A result was recorded (digest below).' }
        : { tone: 'neutral' as const, label: 'No result recorded' };
  }
  r3(v: number | null): string {
    return r3(v);
  }
  words(x: string): string {
    return /^[A-Za-z][A-Za-z0-9]*$/.test(x) ? spaced(x) : x;
  }

  load(): void {
    const id = this.c.id();
    if (!id) return;
    this.state.update((s) => (s.data ? s : LOADING));
    this.api.trials(id, this.page(), PAGE_SIZE).subscribe({
      next: (r) =>
        this.state.set(
          labEnvelope(r, 'investigation', 'The engine refused the trials.', (d) => !d.data?.length),
        ),
      error: (e) => this.state.set(labFailure(e, 'investigation', 'The trials could not be read.')),
    });
  }

  kindLabel(k: string): string {
    return TRIAL_KIND_LABELS[k] ?? k;
  }
  ledger(t: LabTrial) {
    return ledgerState(t);
  }
  window(t: LabTrial): string {
    return t.fromUtc && t.toUtc
      ? `${utcStamp(t.fromUtc, false)} – ${utcStamp(t.toUtc, false)}`
      : 'window not sent';
  }
  sha(h: string): string {
    return shortSha(h);
  }
  compute(s: number | null): string {
    return computeText(s);
  }
  stamp(iso: string | null): string {
    return iso ? utcStamp(iso) : 'not sent';
  }
}
