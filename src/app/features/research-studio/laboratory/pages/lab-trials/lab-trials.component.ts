import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';

import type { PagedData } from '@core/api/api.types';
import { LOADING } from '@features/research-studio/model/panel-state';
import {
  RkChipComponent,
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
  type LabState,
} from '../../model/lab.logic';
import { LabApiService } from '../../services/lab-api.service';
import { LabActivityService } from '../../services/lab-context.service';
import { LabInvestigationContext } from '../../services/lab-investigation-context';
import type { LabTrial } from '../../types/lab.types';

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
  imports: [RkChipComponent, RkSectionComponent, RkSkeletonComponent, RkStateComponent],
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
        <rk-state status="unavailable" [message]="s.message" testId="lab-unavailable" />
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
                <th scope="col">Kind</th>
                <th scope="col">Market and window (UTC)</th>
                <th scope="col">Variant</th>
                <th scope="col">Ledger</th>
                <th scope="col">Producer key</th>
                <th scope="col">Result</th>
                <th scope="col" class="num">Compute</th>
                <th scope="col">Recorded (UTC)</th>
              </tr>
            </thead>
            <tbody>
              @for (t of rows(); track $index) {
                <tr [attr.data-testid]="'lab-trial-' + (t.trialId ?? 'row-' + $index)">
                  <th scope="row" class="wrap">
                    @if (t.trialId !== null) {
                      #{{ t.trialId }}
                    } @else {
                      <span class="muted">no trial</span>
                    }
                    @if (t.strategyTrialId !== null) {
                      <div class="cell-sub">ledger trial #{{ t.strategyTrialId }}</div>
                    }
                  </th>
                  <td class="wrap">
                    {{ kindLabel(t.kind) }}
                    @if (t.purpose) {
                      <div class="cell-sub">{{ t.purpose }}</div>
                    }
                  </td>
                  <td class="wrap">
                    {{ t.symbol ?? 'not sent' }} {{ t.timeframe ?? '' }}
                    <div class="cell-sub">{{ window(t) }}</div>
                    @if (t.familyKey) {
                      <div class="cell-sub mono">{{ t.familyKey }}</div>
                    }
                  </td>
                  <td class="wrap mono">{{ t.variant ?? 'not sent' }}</td>
                  <td class="wrap">
                    <rk-chip
                      [state]="ledger(t)"
                      size="sm"
                      [testId]="'lab-trial-ledger-' + $index"
                    />
                    @if (t.failure) {
                      <div class="cell-sub" [attr.data-testid]="'lab-trial-failure-' + $index">
                        Evaluation failed (still a trial): {{ t.failure }}
                      </div>
                    }
                  </td>
                  <td class="wrap mono">{{ t.exposureProducerKey ?? 'not sent' }}</td>
                  <td>
                    @if (t.resultDigest) {
                      <code [title]="t.resultDigest">{{ sha(t.resultDigest) }}</code>
                    } @else {
                      <span class="muted">not recorded</span>
                    }
                  </td>
                  <td class="num">{{ compute(t.computeSeconds) }}</td>
                  <td>{{ stamp(t.recordedAtUtc) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (pages() > 1) {
          <nav class="pager" aria-label="Trial pages" style="padding: 0 14px 10px">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="go(page() - 1)"
            >
              Previous
            </button>
            <span>Page {{ page() }} of {{ pages() }}</span>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages()"
              (click)="go(page() + 1)"
            >
              Next
            </button>
          </nav>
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

  readonly page = signal(1);
  readonly state = signal<LabState<PagedData<LabTrial>>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly pager = computed(() => this.state().data?.pager ?? null);
  readonly pages = computed(() => {
    const p = this.pager();
    return p && p.itemCountPerPage > 0
      ? Math.max(1, Math.ceil(p.totalItemCount / p.itemCountPerPage))
      : 1;
  });

  ngOnInit(): void {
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
    this.load();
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
