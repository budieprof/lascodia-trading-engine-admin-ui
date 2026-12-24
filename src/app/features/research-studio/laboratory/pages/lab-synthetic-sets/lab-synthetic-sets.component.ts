import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { LOADING } from '@features/research-studio/model/panel-state';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkSplitViewComponent,
  RkStateComponent,
  shortSha,
  utcStamp,
  type RkFact,
} from '@shared/components/research-kit';

import { asPanel, labEnvelope, labFailure, type LabState } from '../../model/lab.logic';
import { LabApiService } from '../../services/lab-api.service';
import type { LabSyntheticSet } from '../../types/lab.types';

/** The engine's page size for synthetic sets. */
const PAGE_SIZE = 20;

/**
 * Synthetic calibration sets (plan §5.12, §5.5): each set's public part — the specs without their mechanism, the
 * generator version and the digests. The answers are sealed: only the engine's calibration scorer reads them; no API,
 * tool or console code can (FR-AL11), and this page drops any answer-like field even if one were sent. A row opens the
 * set beside the list (`?set=` keeps it).
 */
@Component({
  selector: 'app-lab-synthetic-sets',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkSplitViewComponent,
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
    <rk-page-shell
      eyebrow="Alpha Research Laboratory · synthetic calibration sets"
      title="Synthetic sets"
      [asOf]="readAt()"
      source="alpha-lab/synthetic-sets"
      testId="lab-sets"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="s.status === 'loading'" (refresh)="load()" />
      </ng-container>
      <p rkLede class="lede">
        Markets with known effects planted in them, used to measure whether the evaluator can find
        what is there and refuse what is not. Only the public part is shown:
        <strong>the answers are sealed — no page, tool or search can read them.</strong>
      </p>
      <rk-split-view
        [open]="!!selectedId()"
        [title]="detailTitle()"
        eyebrow="Synthetic set"
        width="wide"
        testId="lab-set-detail"
        (closed)="select(null)"
      >
        <rk-section
          title="Every set"
          [count]="pager()?.totalItemCount ?? null"
          countNoun="sets"
          [flush]="rows().length > 0"
        >
          @if (s.status === 'unavailable') {
            <rk-state status="unavailable" [message]="s.message" testId="lab-unavailable" />
          } @else if (s.status === 'loading' && !rows().length) {
            <rk-skeleton shape="table" [count]="4" label="Loading synthetic sets…" />
          } @else if (rows().length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Synthetic sets table">
              <table class="rk-table" data-testid="lab-set-table">
                <caption class="sr-only">
                  Synthetic sets
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Set</th>
                    <th scope="col">Generator</th>
                    <th scope="col">Owner</th>
                    <th scope="col" class="num">Markets</th>
                    <th scope="col">Answer key</th>
                    <th scope="col">Frozen (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of rows(); track r.syntheticSetId) {
                    <tr
                      tabindex="0"
                      class="clickable"
                      [class.rk-row-active]="selectedId() === r.syntheticSetId"
                      [attr.data-testid]="'lab-set-row-' + r.syntheticSetId"
                      (click)="select(r.syntheticSetId)"
                      (keydown.enter)="select(r.syntheticSetId)"
                    >
                      <th scope="row" class="wrap">
                        {{ r.name }}
                        <div class="cell-sub">
                          #{{ r.syntheticSetId }} · {{ r.purpose ?? 'purpose not sent' }}
                        </div>
                      </th>
                      <td>
                        <code>{{ r.generatorVersion ?? 'not sent' }}</code>
                      </td>
                      <td>{{ r.platform ? 'Platform (House)' : 'This organisation' }}</td>
                      <td class="num">{{ r.caseCount ?? 'not sent' }}</td>
                      <td>
                        @if (r.answerKeyDigest) {
                          <rk-chip
                            kind="fact"
                            [label]="'sealed · ' + sha(r.answerKeyDigest)"
                            [mono]="true"
                            size="sm"
                          />
                        } @else {
                          <span class="muted">not sent</span>
                        }
                      </td>
                      <td>{{ stamp(r.frozenAtUtc) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (pages() > 1) {
              <nav
                class="pager"
                aria-label="Synthetic set pages"
                style="padding: 0 14px 10px"
                data-testid="lab-set-pager"
              >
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
                  data-testid="lab-set-next"
                >
                  Next
                </button>
              </nav>
            }
          } @else {
            <rk-state
              [panel]="panel()"
              emptyText="No synthetic set yet. A calibration investigation generates one inside its mandate."
              (retry)="load()"
            />
          }
        </rk-section>

        <div rkDetail>
          @let d = detail();
          @if (d.data; as set) {
            <rk-fact-grid [facts]="detailFacts()" [columns]="2" />
            <p class="side" data-testid="lab-set-sealed">
              The answer key is stored only as its SHA-256 digest here; its contents are read by the
              calibration scorer alone. Seeds come from a namespace disjoint from every sealed
              benchmark.
            </p>
            <h4 class="small">Markets ({{ set.specs.length }})</h4>
            @for (sp of set.specs; track sp.index) {
              <details [attr.data-testid]="'lab-set-spec-' + sp.index">
                <summary>
                  {{ sp.caseId ?? 'Market ' + (sp.index + 1) }}
                  @if (sp.digest; as dg) {
                    · series <code [title]="dg">{{ sha(dg) }}</code>
                  }
                </summary>
                <dl class="mono">
                  @for (f of sp.fields; track f[0]) {
                    <div>
                      <dt style="display: inline">{{ f[0] }}</dt>
                      :
                      <dd style="display: inline; margin: 0">{{ f[1] }}</dd>
                    </div>
                  }
                </dl>
              </details>
            } @empty {
              <p class="muted">No spec was sent.</p>
            }
          } @else if (d.status === 'unavailable') {
            <rk-state status="unavailable" [message]="d.message" [compact]="true" />
          } @else if (d.status === 'loading') {
            <rk-skeleton shape="facts" [count]="4" />
          } @else {
            <rk-state [panel]="detailPanel()" (retry)="loadDetail()" />
          }
        </div>
      </rk-split-view>
    </rk-page-shell>
  `,
})
export class LabSyntheticSetsPageComponent implements OnInit {
  private readonly api = inject(LabApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly page = signal(1);
  readonly state = signal<LabState<PagedData<LabSyntheticSet>>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly pager = computed(() => this.state().data?.pager ?? null);
  readonly pages = computed(() => {
    const p = this.pager();
    return p && p.itemCountPerPage > 0
      ? Math.max(1, Math.ceil(p.totalItemCount / p.itemCountPerPage))
      : 1;
  });
  readonly readAt = signal<string | null>(null);
  readonly selectedId = signal<number | null>(null);
  readonly detail = signal<LabState<LabSyntheticSet>>(LOADING);
  readonly detailPanel = computed(() => asPanel(this.detail()));
  readonly detailTitle = computed(
    () => this.detail().data?.name ?? `Set #${this.selectedId() ?? ''}`,
  );

  readonly detailFacts = computed<RkFact[]>(() => {
    const d = this.detail().data;
    if (!d) return [];
    return [
      { label: 'Generator', value: d.generatorVersion, mono: true, empty: 'not sent' },
      { label: 'Purpose', value: d.purpose, empty: 'not sent' },
      { label: 'Owner', value: d.platform ? 'Platform (House)' : 'This organisation' },
      { label: 'Seed namespace', value: d.seedNamespace, mono: true, empty: 'not sent' },
      {
        label: 'Answer-key digest',
        value: d.answerKeyDigest,
        mono: true,
        empty: 'not sent',
        wide: true,
        testId: 'lab-set-answer-digest',
      },
      {
        label: 'Frozen (UTC)',
        value: d.frozenAtUtc ? utcStamp(d.frozenAtUtc) : null,
        empty: 'not frozen',
      },
    ];
  });

  ngOnInit(): void {
    this.load();
    const want = Number(this.route.snapshot.queryParamMap.get('set'));
    if (Number.isSafeInteger(want) && want > 0) {
      this.selectedId.set(want);
      this.loadDetail();
    }
  }

  load(): void {
    this.state.update((s) => (s.data ? s : LOADING));
    this.api.syntheticSets(this.page(), PAGE_SIZE).subscribe({
      next: (r) => {
        this.state.set(
          labEnvelope(
            r,
            'synthetic set list',
            'The engine refused the list.',
            (d) => !d.data?.length,
          ),
        );
        this.readAt.set(new Date().toISOString());
      },
      error: (e) =>
        this.state.set(
          labFailure(e, 'synthetic set list', 'The synthetic sets could not be read.'),
        ),
    });
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  select(id: number | null): void {
    this.selectedId.set(id);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { set: id },
      replaceUrl: true,
    });
    if (id) this.loadDetail();
  }

  loadDetail(): void {
    const id = this.selectedId();
    if (!id) return;
    this.detail.set(LOADING);
    this.api.syntheticSet(id).subscribe({
      next: (r) =>
        this.detail.set(labEnvelope(r, 'synthetic set', 'The engine refused to read the set.')),
      error: (e) => this.detail.set(labFailure(e, 'synthetic set', 'The set could not be read.')),
    });
  }

  sha(h: string): string {
    return shortSha(h);
  }
  stamp(iso: string | null): string {
    return iso ? utcStamp(iso) : 'not sent';
  }
}
