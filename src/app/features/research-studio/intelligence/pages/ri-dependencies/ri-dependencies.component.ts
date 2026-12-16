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
import { RouterLink } from '@angular/router';
import { forkJoin, map, of, catchError, type Subscription } from 'rxjs';

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiPendingComponent } from '../../components/ri-pending/ri-pending.component';
import {
  evidenceLabel,
  evidenceTone,
  groupBySource,
  isRouteMissing,
  linkTarget,
} from '../../model/ri-logic';
import { orderHits, relationGroups } from '../../model/ri-memory';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMemoryApiService } from '../../services/ri-api.service';
import {
  LINK_KINDS,
  type ResearchFinding,
  type ResearchFindingSummary,
  type ResearchLink,
  type ResearchSearchResult,
} from '../../types/ri.types';

const PAGE = 20;

const SOURCE_TEXT: Record<string, string> = {
  DataCorrection: 'Data correction',
  Quarantine: 'Quarantine',
  FindingInvalidated: 'Invalidated finding',
  FindingSuperseded: 'Superseded finding',
  Transitive: 'Through another finding',
};

/** A flagged finding read in full, or the reason it could not be. */
interface DetailRead {
  id: number;
  finding: ResearchFinding | null;
  error: string | null;
}

/**
 * Dependencies (FR-18): what a corrected feed, a quarantined dataset, an invalidated or superseded finding affects.
 * Built from what the engine publishes: the flagged findings (`findings/list?flagged=true`, each read in full for its
 * flags — one page at a time), grouped by the source that raised the flag; and "check a source", which asks the memory
 * search for the identity key (`dataset:eurusd/h1`, `study:7`, `backtest:123`) and the links of one record. The engine
 * has no dedicated dependents route; this view says so.
 */
@Component({
  selector: 'app-ri-dependencies',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    RiPendingComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <p class="muted small" data-testid="ri-deps-note">
      The engine has no dedicated "dependents" route: this view is built from the flags on findings,
      their links and the identity search. A flag is raised automatically when a data correction, a
      quarantine or an invalidated finding reaches a finding that depends on it; dependents stay
      readable and are excluded from recommendations until re-tested.
    </p>

    <section class="panel" aria-labelledby="ri-deps-flagged-h">
      <div class="panel__head">
        <h2 id="ri-deps-flagged-h">Flagged findings, by what raised the flag</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      @if (pending()) {
        <app-ri-pending detail="findings are not published yet." waitsOn="feat/ri-a2" />
      } @else {
        <app-rs-panel-state
          [state]="list()"
          emptyText="No finding is flagged: nothing depends on a corrected source."
          (retry)="load()"
        />
      }
      @if (failedReads().length) {
        <p class="notice notice--warn" role="status" data-testid="ri-deps-failed">
          <span>
            {{ failedReads().length }} finding(s) could not be read:
            @for (f of failedReads(); track f.id) {
              <a [routerLink]="['/research-studio/intelligence/findings', f.id]">#{{ f.id }}</a> ({{
                f.error
              }})
              {{ ' ' }}
            }
          </span>
        </p>
      }
      @for (g of groups(); track g.key) {
        <div class="panel" [attr.data-testid]="'ri-deps-group-' + g.sourceKind">
          <h3>
            {{ sourceText(g.sourceKind) }} <code>{{ g.sourceKey }}</code>
            <span class="muted small">— {{ g.findings.length }} finding(s) affected</span>
          </h3>
          <div class="tbl-wrap">
            <table class="tbl">
              <caption class="sr-only">
                Findings affected by
                {{
                  sourceText(g.sourceKind)
                }}
                {{
                  g.sourceKey
                }}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Finding</th>
                  <th scope="col">Evidence</th>
                  <th scope="col">Path</th>
                  <th scope="col">Reason</th>
                </tr>
              </thead>
              <tbody>
                @for (f of g.findings; track f.id) {
                  <tr>
                    <th scope="row" class="clip">
                      <a [routerLink]="['/research-studio/intelligence/findings', f.id]"
                        >#{{ f.id }}</a
                      >
                      {{ f.statement }}
                    </th>
                    <td [class]="'tone-' + evidenceTone(f.evidenceState)">
                      {{ evidenceLabel(f.evidenceState) }}
                    </td>
                    <td class="small">
                      <code>{{ f.path }}</code>
                    </td>
                    <td class="small">
                      {{ f.reason }}
                      <span class="muted">({{ f.raisedAtUtc | date: 'd MMM y' }})</span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      }
      @if (list().data; as p) {
        @if (p.pager.totalItemCount > PAGE) {
          <div class="pager">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="page.set(page() - 1); load()"
            >
              Previous
            </button>
            <span class="small"
              >Page {{ page() }} of {{ pages(p) }} · {{ p.pager.totalItemCount }} flagged
              findings</span
            >
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages(p)"
              data-testid="ri-deps-next"
              (click)="page.set(page() + 1); load()"
            >
              Next
            </button>
          </div>
        }
      }
    </section>

    <section class="panel" aria-labelledby="ri-deps-check-h">
      <h2 id="ri-deps-check-h">Check a source</h2>
      <p class="muted small">
        What depends on a feed, dataset, study, run or backtest: give its identity key (e.g.
        <code>dataset:eurusd/h1</code>, <code>study:7</code>, <code>backtest:123</code>), or a
        record kind and id to read its links.
      </p>
      <form class="filters" (submit)="$event.preventDefault(); check()">
        <label>
          Identity key
          <input
            class="input"
            [ngModel]="key()"
            (ngModelChange)="key.set($event)"
            name="key"
            data-testid="ri-deps-key"
          />
        </label>
        <label>
          Record kind
          <select
            [ngModel]="kind()"
            (ngModelChange)="kind.set($event)"
            name="kind"
            data-testid="ri-deps-kind"
          >
            <option value="">—</option>
            @for (k of linkKinds; track k) {
              <option [value]="k">{{ k }}</option>
            }
          </select>
        </label>
        <label>
          Record id
          <input
            class="input"
            type="number"
            min="1"
            step="1"
            [ngModel]="recordId()"
            (ngModelChange)="recordId.set($event)"
            name="rid"
            data-testid="ri-deps-id"
          />
        </label>
        <button type="submit" class="btn" [disabled]="!canCheck()" data-testid="ri-deps-check">
          Check
        </button>
      </form>

      @if (key().trim() && searched()) {
        <h3>
          Records naming <code>{{ searched() }}</code>
        </h3>
        @if (searchPending()) {
          <app-ri-pending detail="the memory search is not published yet." waitsOn="feat/ri-a2" />
        } @else {
          <app-rs-panel-state
            [state]="search()"
            emptyText="Nothing in memory names this source."
            (retry)="check()"
          />
        }
        @if (search().data; as r) {
          <ul class="plain" data-testid="ri-deps-search">
            @for (h of hits(); track h.kind + h.id) {
              <li [class.untrusted]="h.match === 'contradicts'">
                @if (target(h.kind, h.id).route; as route) {
                  <a [routerLink]="route">{{ h.kind }} #{{ h.id }}</a>
                } @else {
                  {{ h.kind }} #{{ h.id }}
                }
                — {{ h.title }}
                @if (h.evidenceState) {
                  <span [class]="'tone-' + evidenceTone(h.evidenceState)"
                    >({{ evidenceLabel(h.evidenceState) }})</span
                  >
                }
                <span class="muted small">{{ h.match }}</span>
              </li>
            } @empty {
              <li class="muted">Nothing in memory names this source.</li>
            }
          </ul>
        }
      }

      @if (linkedFor(); as lf) {
        <h3>Links of {{ lf.kind }} #{{ lf.id }}</h3>
        @if (linksPending()) {
          <app-ri-pending detail="links are not published yet." waitsOn="feat/ri-a2" />
        } @else {
          <app-rs-panel-state
            [state]="links()"
            emptyText="No links touch this record."
            (retry)="check()"
          />
        }
        @for (g of linkGroups(); track g.relation) {
          <h4 [class.tone-bad]="g.contradicts">
            {{ g.relation }}{{ dependent(g.relation) ? ' — depends on this' : '' }} ({{
              g.items.length
            }})
          </h4>
          <ul class="plain" [attr.data-testid]="'ri-deps-rel-' + g.relation">
            @for (r of g.items; track r.linkId) {
              <li>
                {{ r.direction === 'in' ? '←' : '→' }}
                @if (r.target.route; as route) {
                  <a [routerLink]="route">{{ r.target.text }}</a>
                } @else {
                  {{ r.target.text }}
                }
                @if (r.note) {
                  <span class="muted small">— {{ r.note }}</span>
                }
              </li>
            }
          </ul>
        }
      }
    </section>
  `,
})
export class RiDependenciesPageComponent implements OnInit {
  private readonly api = inject(RiMemoryApiService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly PAGE = PAGE;
  readonly linkKinds = LINK_KINDS;
  readonly evidenceTone = evidenceTone;
  readonly evidenceLabel = evidenceLabel;

  readonly page = signal(1);
  readonly list = signal<PanelState<PagedData<ResearchFindingSummary>>>(IDLE);
  readonly loading = signal(false);
  readonly pending = signal(false);
  readonly details = signal<DetailRead[]>([]);
  readonly groups = computed(() =>
    groupBySource(this.details().flatMap((d) => (d.finding ? [d.finding] : []))),
  );
  readonly failedReads = computed(() => this.details().filter((d) => d.error));

  readonly key = signal('');
  readonly kind = signal('');
  readonly recordId = signal<number | null>(null);
  readonly searched = signal('');
  readonly search = signal<PanelState<ResearchSearchResult>>(IDLE);
  readonly searchPending = signal(false);
  readonly hits = computed(() => orderHits(this.search().data?.hits ?? []));
  readonly linkedFor = signal<{ kind: string; id: number } | null>(null);
  readonly links = signal<PanelState<ResearchLink[]>>(IDLE);
  readonly linksPending = signal(false);
  readonly linkGroups = computed(() => {
    const lf = this.linkedFor();
    return lf ? relationGroups(this.links().data ?? [], lf.kind, lf.id) : [];
  });
  readonly canCheck = computed(() => !!this.key().trim() || this.validRecord() !== null);

  private detailSub: Subscription | null = null;

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('findings').subscribe(() => {
        if (!this.loading()) this.load();
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
    this.destroyRef.onDestroy(() => this.detailSub?.unsubscribe());
  }

  sourceText(kind: string): string {
    return SOURCE_TEXT[kind] ?? kind;
  }

  target(kind: string, id: number) {
    return linkTarget(kind, id);
  }

  dependent(relation: string): boolean {
    return relation === 'DependsOn' || relation === 'DerivedFrom';
  }

  pages(p: PagedData<unknown>): number {
    return Math.max(1, Math.ceil((p.pager?.totalItemCount ?? 0) / PAGE));
  }

  load(): void {
    this.loading.set(true);
    this.list.set(LOADING);
    this.details.set([]);
    this.detailSub?.unsubscribe();
    this.api
      .findings({
        flagged: true,
        currentOnly: true,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          const s = envelopeState(
            r,
            'The flagged findings could not be read.',
            (d) => !d.data?.length,
          );
          if (s.status !== 'ready') {
            this.loading.set(false);
            this.list.set(s);
            return;
          }
          this.list.set(s);
          this.readDetails(s.data!.data);
        },
        error: (e: unknown) => {
          this.loading.set(false);
          if (isRouteMissing(e)) {
            this.pending.set(true);
            this.list.set(IDLE);
            return;
          }
          this.list.set(failureState(e, 'The flagged findings could not be read.'));
        },
      });
  }

  /** Each row of THIS page read in full, concurrently; one failure never hides the others. */
  private readDetails(rows: readonly ResearchFindingSummary[]): void {
    this.detailSub = forkJoin(
      rows.map((row) =>
        this.api.finding(row.id).pipe(
          map((r): DetailRead =>
            r.status && r.data
              ? { id: row.id, finding: r.data, error: null }
              : { id: row.id, finding: null, error: r.message ?? 'refused' },
          ),
          catchError((e: unknown) =>
            of<DetailRead>({
              id: row.id,
              finding: null,
              error: failureState(e, 'could not be read').message ?? 'failed',
            }),
          ),
        ),
      ),
    ).subscribe((reads) => {
      this.loading.set(false);
      this.details.set(reads);
    });
  }

  private validRecord(): { kind: string; id: number } | null {
    const id = Number(this.recordId());
    return this.kind() && Number.isInteger(id) && id > 0 ? { kind: this.kind(), id } : null;
  }

  check(): void {
    const k = this.key().trim();
    this.searched.set(k);
    if (k) {
      this.search.set(LOADING);
      this.searchPending.set(false);
      this.api.search(k, 100).subscribe({
        next: (r) => this.search.set(envelopeState(r, 'The search was refused.', () => false)),
        error: (e: unknown) => {
          if (isRouteMissing(e)) {
            this.searchPending.set(true);
            this.search.set(IDLE);
            return;
          }
          this.search.set(failureState(e, 'The search failed.'));
        },
      });
    }
    const rec = this.validRecord();
    this.linkedFor.set(rec);
    if (rec) {
      this.links.set(LOADING);
      this.linksPending.set(false);
      this.api.links(rec.kind, rec.id).subscribe({
        next: (r) => this.links.set(envelopeState(r, 'The links could not be read.')),
        error: (e: unknown) => {
          if (isRouteMissing(e)) {
            this.linksPending.set(true);
            this.links.set(IDLE);
            return;
          }
          this.links.set(failureState(e, 'The links could not be read.'));
        },
      });
    }
  }
}
