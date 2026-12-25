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
  utcStamp,
  type RkCrumb,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiDocFactsComponent, RiRailComponent, RiStaleComponent } from '../../components/ri-kit';
import type { RiHint, RiProvenance } from '../../components/ri-kit';
import {
  blocksRecommendation,
  checkResultsOf,
  entriesOf,
  objectionsOf,
} from '../../model/ri-design';
import { INTEL, crumb, related, relatedRows, riTrail, type RiRelated } from '../../model/ri-links';
import { riState } from '../../model/ri-states';
import { checkOutcome, dispositionState, independenceWords } from '../../model/ri-view-design';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiDesignApiService } from '../../services/ri-design-api.service';
import type { ResearchCriticResolution } from '../../types/ri-design.types';

/**
 * One critique resolution (`GET critic-resolutions/{id}`, intel.read): the deterministic checks — run FIRST, before any
 * objection is weighed — then each objection's disposition, what was invalidated, the recommendation before and after,
 * and why. A Withheld, Invalidated or MissingReview disposition blocks the recommendation (`blocksRecommendation`, the
 * engine's register rule). Read only.
 */
@Component({
  selector: 'app-ri-critic-resolution',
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
    RiDocFactsComponent,
    RiRailComponent,
    RiStaleComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .sections {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .ba {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
        gap: 12px;
      }
      .ba > div {
        padding: 10px 12px;
        border-radius: 8px;
        background: var(--rk-surface-sunken);
        border: 1px solid var(--rk-hairline);
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .ba .after {
        border-left: 3px solid var(--rk-tone-info);
      }
      .ba .after.withheld {
        border-left-color: var(--rk-tone-bad);
      }
      .k {
        margin: 0 0 4px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .v {
        margin: 0;
        font-size: 13px;
      }
      .sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .chips {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      ul.inv {
        margin: 0;
        padding-left: 16px;
        font-size: 12.5px;
      }
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="4" label="Loading the critique resolution…" />
        <rk-skeleton shape="table" [count]="3" />
      </div>
    } @else if (!state().data) {
      <rk-state
        [panel]="state()"
        [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
        (retry)="load()"
        emptyText="The engine returned nothing for this resolution."
      />
      <p class="small">
        <a [routerLink]="[intel, 'design']">All design and critique records</a>
      </p>
    }
    @if (state().data; as r) {
      <rk-page-shell
        [eyebrow]="'Critique resolution #' + r.id + ' · iteration ' + r.iteration"
        [title]="
          r.finalRecommendation ||
          (r.recommendationWithheld ? 'Recommendation withheld' : 'No recommendation recorded')
        "
        [trail]="trail()"
        [kpis]="kpis()"
        kpiLabel="Resolution at a glance"
        [asOf]="readAt()"
        [source]="'recorded ' + stamp(r.recordedAtUtc) + ' by ' + r.recordedBy"
        [rail]="true"
        railLabel="Related records and what this means"
        testId="ri-cr-summary"
      >
        <ng-container rkStatus>
          <span data-testid="ri-cr-disposition"><rk-chip [state]="disposition()" /></span>
          @if (blocks()) {
            <rk-chip tone="bad" label="blocks the recommendation" />
          }
          @if (r.recommendationWithheld) {
            <rk-chip tone="bad" label="recommendation withheld" />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
        </ng-container>
        <p rkLede class="lede">
          {{ r.reason }} Deterministic checks ran first; then each objection was weighed. Read only.
        </p>
        <ng-container rkNotice>
          <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load(true)" />
        </ng-container>

        <div class="sections">
          <rk-section title="Recommendation" hint="Before the critique → after it.">
            <div class="ba">
              <div>
                <p class="k">Original</p>
                <p class="v">{{ r.originalRecommendation ?? 'none recorded' }}</p>
              </div>
              <div class="after" [class.withheld]="r.recommendationWithheld">
                <p class="k">Final</p>
                <p class="v">
                  {{
                    r.finalRecommendation ??
                      (r.recommendationWithheld
                        ? 'Withheld — no recommendation stands'
                        : 'none recorded')
                  }}
                </p>
                @if (r.narrowedClaim) {
                  <p class="sub"
                    >Narrowed to: <strong>{{ r.narrowedClaim }}</strong></p
                  >
                }
              </div>
            </div>
          </rk-section>

          <rk-section
            title="1. Deterministic checks"
            [count]="checks().length"
            countNoun="checks"
            hint="Run first, before any objection is weighed."
            [tone]="invalidating() > 0 ? 'bad' : null"
            [flush]="checks().length > 0"
          >
            @if (checks().length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Deterministic checks table"
              >
                <table class="rk-table" data-testid="ri-cr-checks">
                  <caption class="sr-only"> Deterministic checks, in the order they ran </caption>
                  <thead>
                    <tr>
                      <th scope="col">Check</th>
                      <th scope="col">Kind</th>
                      <th scope="col">Critical</th>
                      <th scope="col">Outcome</th>
                      <th scope="col">Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (c of checks(); track c.key) {
                      <tr>
                        <th scope="row"
                          ><code>{{ c.key }}</code></th
                        >
                        <td>{{ c.kind }}</td>
                        <td>
                          @if (c.critical) {
                            <rk-chip tone="warn" label="critical" size="sm" />
                          } @else {
                            <span class="sub">no</span>
                          }
                        </td>
                        <td><rk-chip [state]="outcome(c)" size="sm" /></td>
                        <td class="rk-wrap">
                          {{ c.detail || '—' }}
                          @if (c.narrowerClaim) {
                            <div class="sub">Narrower claim: {{ c.narrowerClaim }}</div>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="small muted">No deterministic check recorded.</p>
            }
          </rk-section>

          <rk-section
            title="2. Objections"
            [count]="objections().length"
            countNoun="objections"
            hint="Each objection the challenge raised, with how it was resolved."
            [tone]="r.unresolvedReversing > 0 ? 'bad' : null"
            [flush]="objections().length > 0"
          >
            @if (objections().length) {
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Objections table">
                <table class="rk-table" data-testid="ri-cr-objections">
                  <caption class="sr-only"> Objections and their disposition </caption>
                  <thead>
                    <tr>
                      <th scope="col">Kind</th>
                      <th scope="col">Objection</th>
                      <th scope="col">Status</th>
                      <th scope="col">Weight</th>
                      <th scope="col">Detail · check</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (o of objections(); track $index) {
                      <tr>
                        <th scope="row">{{ o.kind }}</th>
                        <td class="rk-wrap">
                          {{ o.objection }}
                          @if (o.disputedClaim) {
                            <div class="sub">Disputes: {{ o.disputedClaim }}</div>
                          }
                        </td>
                        <td><rk-chip [state]="objState(o.status)" size="sm" /></td>
                        <td>
                          <span class="chips">
                            @if (o.reversing) {
                              <rk-chip tone="bad" label="reversing" size="sm" />
                            } @else if (o.material) {
                              <rk-chip tone="warn" label="material" size="sm" />
                            } @else {
                              <rk-chip tone="neutral" label="minor" size="sm" />
                            }
                          </span>
                        </td>
                        <td class="rk-wrap">
                          {{ o.detail ?? '—' }}
                          @if (o.checkKey) {
                            <div class="sub"
                              ><code>{{ o.checkKey }}</code></div
                            >
                          }
                          @if (o.settlingEvidence) {
                            <div class="sub">Settled by: {{ o.settlingEvidence }}</div>
                          }
                          @if (o.cheapestCheck) {
                            <div class="sub">Cheapest check: {{ o.cheapestCheck }}</div>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="small muted">No objection recorded.</p>
            }
          </rk-section>

          <rk-section title="Invalidated" [count]="invalidated().length" countNoun="items">
            <div data-testid="ri-cr-invalidated">
              @if (invalidated().length) {
                <ul class="inv">
                  @for (i of invalidated(); track i.key) {
                    <li>{{ i.value }}</li>
                  }
                </ul>
              } @else {
                <p class="small muted">Nothing invalidated.</p>
              }
            </div>
          </rk-section>

          @if (r.independenceJson) {
            <rk-section
              title="Independence"
              [hint]="'The Critic’s independence: ' + independence(r.independence) + '.'"
            >
              <app-ri-doc-facts
                [doc]="r.independenceJson"
                [columns]="3"
                rawLabel="Independence as recorded"
              />
            </rk-section>
          }
        </div>

        <ng-container rkRail>
          <app-ri-rail
            [related]="links()"
            [hints]="hints()"
            [provenance]="provenance()"
            testIdPrefix="ri-cr"
          />
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class RiCriticResolutionPageComponent implements OnInit {
  private readonly api = inject(RiDesignApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly outcome = checkOutcome;
  readonly independence = independenceWords;
  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchCriticResolution>>(IDLE);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly checks = computed(() => {
    const r = this.state().data;
    return r ? checkResultsOf(r) : [];
  });
  readonly objections = computed(() => objectionsOf(this.state().data?.objections));
  readonly invalidated = computed(() => entriesOf(this.state().data?.invalidated));
  readonly invalidating = computed(
    () => this.checks().filter((c) => c.ran && c.invalidates).length,
  );
  readonly disposition = computed(() => dispositionState(this.state().data?.disposition ?? ''));
  readonly blocks = computed(() => blocksRecommendation(this.state().data?.disposition ?? ''));

  readonly trail = computed<RkCrumb[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    return riTrail(
      [
        crumb('investigation', r.investigationId, {
          label: `#${r.investigationId} · iteration ${r.iteration}`,
        }),
        crumb('finding', r.findingId),
      ],
      { kind: 'critic-resolution', label: `#${r.id}` },
    );
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    const c = this.checks();
    return [
      {
        label: 'Checks run',
        value: c.length ? `${c.filter((x) => x.ran).length}/${c.length}` : 0,
        caption: c.length ? 'ran / recorded' : 'none recorded',
      },
      {
        label: 'Invalidating',
        value: this.invalidating(),
        caption: `of ${c.length} checks`,
        tone: this.invalidating() > 0 ? 'bad' : undefined,
      },
      { label: 'Objections', value: this.objections().length, caption: 'weighed after the checks' },
      {
        label: 'Unresolved reversing',
        value: r.unresolvedReversing,
        unit: r.unresolvedReversing === 1 ? 'objection' : 'objections',
        caption: 'would change the action',
        tone: r.unresolvedReversing > 0 ? 'bad' : undefined,
      },
    ];
  });

  readonly links = computed<RiRelated[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    return relatedRows([
      related('critic-pass', r.blindPassId, 'blind (pass 1)'),
      related('critic-pass', r.challengePassId, 'challenge (pass 2)'),
      related('investigation', r.investigationId, `iteration ${r.iteration}`),
      related('finding', r.findingId),
      {
        kind: 'Resolutions',
        label: `for investigation #${r.investigationId}`,
        route: [INTEL, 'design'],
        query: { investigationId: r.investigationId },
      },
    ]);
  });

  readonly hints = computed<RiHint[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    const out: RiHint[] = [];
    if (this.blocks())
      out.push({
        tone: 'bad',
        text: `${this.disposition().label}: this disposition blocks the recommendation. The investigation's objection register is the authority on what holds the action.`,
      });
    else if (r.disposition === 'Narrowed')
      out.push({
        tone: 'info',
        text: `The claim was narrowed${r.narrowedClaim ? ` to “${r.narrowedClaim}”` : ''}.`,
      });
    else out.push({ tone: 'ok', text: 'The recommendation was cleared by the critique.' });
    if (this.invalidating() > 0)
      out.push({
        tone: 'bad',
        text: `${this.invalidating()} deterministic check(s) invalidate the claim.`,
      });
    if (r.unresolvedReversing > 0)
      out.push({
        tone: 'warn',
        text: `${r.unresolvedReversing} reversing objection(s) remain unresolved.`,
      });
    return out.slice(0, 3);
  });

  readonly provenance = computed<RiProvenance[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    return [
      { key: 'record', label: `#${r.id}`, mono: true },
      { key: 'by', label: r.recordedBy },
      { key: 'independence', label: independenceWords(r.independence) },
      { key: 'recorded', label: utcStamp(r.recordedAtUtc) },
    ];
  });

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const t = this.activity.changes('design').subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  objState(status: string | null): RkState {
    switch (status) {
      case 'Resolved':
      case 'Settled':
        return { tone: 'ok', label: 'Resolved' };
      case 'Unresolved':
        return { tone: 'bad', label: 'Unresolved' };
      case 'Withdrawn':
        return { tone: 'neutral', label: 'Withdrawn' };
      case null:
        return { tone: 'neutral', label: 'not recorded' };
      default:
        return riState('objection', status);
    }
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such resolution id.' });
      return;
    }
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.loading.set(true);
    this.refreshError.set(null);
    this.api.criticResolution(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The resolution could not be read.');
        if (quiet && s.status !== 'ready' && this.state().data) {
          this.refreshError.set(s.message ?? 'The resolution could not be read.');
          return;
        }
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => {
        this.loading.set(false);
        if (quiet && this.state().data) {
          this.refreshError.set(failureState(e, 'The resolution could not be read.').message);
          return;
        }
        this.state.set(failureState(e, 'The resolution could not be read.'));
      },
    });
  }
}
