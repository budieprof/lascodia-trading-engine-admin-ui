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
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { evidenceLabel, evidenceTone, linkTarget } from '../../model/ri-logic';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMemoryApiService } from '../../services/ri-api.service';
import {
  LINK_KINDS,
  type ResearchDependent,
  type ResearchDependents,
  type ResearchFindingSummary,
} from '../../types/ri.types';

const PAGE = 50;
const FLAGGED = 20;

/** The engine also accepts these aliases for a kind (`ResearchMemoryDependents.TryKind`). */
const KIND_ALIASES = ['run'] as const;

/**
 * Dependencies (plan §10, FR-18): what depends on a feed, dataset, indicator, model, Studio run, study, backtest,
 * strategy, finding or any other linked record — `GET dependents?kind&id&maxDepth`, followed TRANSITIVELY by the engine
 * through DependsOn / DerivedFrom links (a finding's question is reported at the finding's depth), access-filtered and
 * paged. The flagged findings list is a starting point: "What depends on this" runs the same read for one finding.
 * Deep links: `?kind=Feed&id=3`.
 */
@Component({
  selector: 'app-ri-dependencies',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, RefreshButtonComponent, PanelStateComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Dependencies</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="refresh()" />
    </div>
    <p class="muted small">
      What a corrected feed, indicator, model, dataset, run or invalidated finding affects: every
      finding, question and study that depends on it, transitively. A data correction, quarantine or
      invalidated finding flags its dependents automatically — nothing waits for this view.
    </p>

    <section class="panel" aria-labelledby="ri-deps-form-h">
      <h3 id="ri-deps-form-h">What depends on a record</h3>
      <form class="filters" (submit)="$event.preventDefault(); run(1)">
        <label>
          Kind
          <select
            [ngModel]="kind()"
            (ngModelChange)="kind.set($event)"
            name="kind"
            data-testid="ri-deps-kind"
          >
            @for (k of kinds; track k) {
              <option [value]="k">{{ k }}</option>
            }
          </select>
        </label>
        <label>
          Id
          <input
            class="input"
            type="number"
            min="1"
            step="1"
            name="id"
            [ngModel]="id()"
            (ngModelChange)="id.set($event)"
            data-testid="ri-deps-id"
          />
        </label>
        <label>
          Max depth (1–25)
          <input
            class="input"
            type="number"
            min="1"
            max="25"
            step="1"
            name="depth"
            [ngModel]="depth()"
            (ngModelChange)="depth.set($event)"
            data-testid="ri-deps-depth"
          />
        </label>
        <button type="submit" class="btn" [disabled]="!!problem()" data-testid="ri-deps-check">
          Show dependents
        </button>
      </form>
      @if (problem(); as pr) {
        <p class="small tone-warn" role="status" data-testid="ri-deps-problem">{{ pr }}</p>
      }

      <app-rs-panel-state
        [state]="result()"
        emptyText="Nothing recorded depends on this record."
        (retry)="run(page())"
      />
      @if (result().data; as r) {
        <p class="small" data-testid="ri-deps-subject">
          {{ r.dependents.pager.totalItemCount }} dependent record(s) of {{ r.kind }} #{{
            r.id
          }}
          within {{ r.maxDepth }} hop(s).
        </p>
        @if (r.truncated) {
          <p class="notice notice--warn" role="status" data-testid="ri-deps-truncated">
            <span
              >The engine stopped following links at its node limit: more records may depend on this
              one.</span
            >
          </p>
        }
        @if (r.dependents.data.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-deps-table">
              <caption class="sr-only">
                Records that depend on
                {{
                  r.kind
                }}
                {{
                  r.id
                }}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Record</th>
                  <th scope="col">Depth</th>
                  <th scope="col">Via</th>
                  <th scope="col">Path</th>
                  <th scope="col">Evidence</th>
                  <th scope="col">Dependency</th>
                </tr>
              </thead>
              <tbody>
                @for (d of r.dependents.data; track d.kind + d.id) {
                  @let t = target(d);
                  <tr [attr.data-testid]="'ri-deps-row-' + d.kind + '-' + d.id">
                    <th scope="row">
                      @if (t.route) {
                        <a [routerLink]="t.route">{{ t.text }}</a>
                      } @else {
                        {{ t.text }}
                      }
                      <div class="small clip">{{ d.title }}</div>
                    </th>
                    <td>{{ d.depth }}</td>
                    <td class="small">{{ d.via }}</td>
                    <td>
                      <code>{{ d.path }}</code>
                    </td>
                    <td [class]="'tone-' + tone(d.evidenceState)">
                      {{ d.evidenceState ? label(d.evidenceState) : '—' }}
                    </td>
                    <td [class.tone-bad]="d.dependencyStatus === 'Flagged'">
                      {{ d.dependencyStatus ?? '—' }}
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
              (click)="run(page() - 1)"
            >
              Previous
            </button>
            <span class="small">Page {{ page() }} of {{ pages() }}</span>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages()"
              (click)="run(page() + 1)"
              data-testid="ri-deps-next"
            >
              Next
            </button>
          </div>
        }
      }
    </section>

    <section class="panel" aria-labelledby="ri-deps-flagged-h">
      <h3 id="ri-deps-flagged-h">Flagged findings</h3>
      <p class="muted small">
        Findings a data correction, quarantine or upstream invalidation has flagged (the newest
        {{ flaggedSize }}).
      </p>
      <app-rs-panel-state
        [state]="flagged()"
        emptyText="No finding is flagged."
        (retry)="loadFlagged()"
      />
      @if (flagged().data?.data; as rows) {
        @if (rows.length) {
          <ul class="plain" data-testid="ri-deps-flagged">
            @for (f of rows; track f.id) {
              <li [attr.data-testid]="'ri-deps-flagged-' + f.id">
                <a [routerLink]="['..', 'findings', f.id]">Finding #{{ f.id }}</a>
                <span [class]="'tone-' + tone(f.evidenceState)">
                  · {{ label(f.evidenceState) }}</span
                >
                <div class="small clip">{{ f.statement }}</div>
                <button
                  type="button"
                  class="btn btn-sm"
                  [attr.data-testid]="'ri-deps-of-' + f.id"
                  (click)="dependentsOf('Finding', f.id)"
                >
                  What depends on this
                </button>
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
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly kinds: readonly string[] = [...LINK_KINDS, ...KIND_ALIASES];
  readonly flaggedSize = FLAGGED;
  readonly kind = signal<string>('Feed');
  readonly id = signal<number | null>(null);
  readonly depth = signal<number>(10);
  readonly page = signal(1);
  readonly result = signal<PanelState<ResearchDependents>>(IDLE);
  readonly flagged = signal<PanelState<PagedData<ResearchFindingSummary>>>(IDLE);
  readonly loading = computed(
    () => this.result().status === 'loading' || this.flagged().status === 'loading',
  );
  readonly pages = computed(() => {
    const total = this.result().data?.dependents.pager.totalItemCount ?? 0;
    return Math.max(1, Math.ceil(total / PAGE));
  });
  readonly problem = computed(() => {
    const id = Number(this.id());
    if (!Number.isInteger(id) || id <= 0) return 'Give the record id (a whole number).';
    const d = Number(this.depth());
    if (!Number.isInteger(d) || d < 1 || d > 25) return 'Max depth must be 1–25.';
    return null;
  });

  readonly tone = evidenceTone;
  readonly label = evidenceLabel;

  target(d: ResearchDependent) {
    return linkTarget(d.kind, d.id);
  }

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    const k = q.get('kind');
    const id = Number(q.get('id'));
    if (k) this.kind.set(k);
    if (Number.isInteger(id) && id > 0) this.id.set(id);
    this.loadFlagged();
    if (!this.problem() && k) this.run(1, false);
    if (this.activity) {
      const sub = this.activity.changes('findings').subscribe(() => this.refresh(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  refresh(quiet = false): void {
    this.loadFlagged(quiet);
    if (this.result().data) this.run(this.page(), false, quiet);
  }

  dependentsOf(kind: string, id: number): void {
    this.kind.set(kind);
    this.id.set(id);
    this.run(1);
  }

  run(page: number, navigate = true, quiet = false): void {
    if (this.problem()) return;
    this.page.set(page);
    const kind = this.kind();
    const id = Number(this.id());
    if (navigate)
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { kind, id },
        replaceUrl: true,
      });
    if (!quiet || !this.result().data) this.result.set(LOADING);
    this.api
      .dependents({
        kind,
        id,
        maxDepth: Number(this.depth()),
        currentPage: page,
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          const s = envelopeState(
            r,
            'The dependents could not be read.',
            (d) => !d.dependents?.data?.length,
          );
          // An empty answer still carries the subject: keep it so the page says what was asked.
          if (quiet && s.status !== 'ready' && s.status !== 'empty' && this.result().data) return;
          this.result.set(s);
        },
        error: (e: unknown) => {
          if (quiet && this.result().data) return;
          this.result.set(failureState(e, 'The dependents could not be read.'));
        },
      });
  }

  loadFlagged(quiet = false): void {
    if (!quiet || !this.flagged().data) this.flagged.set(LOADING);
    this.api.findings({ flagged: true, currentPage: 1, itemCountPerPage: FLAGGED }).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'Flagged findings could not be read.', (d) => !d.data?.length);
        if (quiet && s.status !== 'ready' && this.flagged().data) return;
        this.flagged.set(s);
      },
      error: (e: unknown) => {
        if (quiet && this.flagged().data) return;
        this.flagged.set(failureState(e, 'Flagged findings could not be read.'));
      },
    });
  }
}
