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

import { RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkKpiStripComponent,
  RkSectionComponent,
  money as rkMoney,
  num,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  GROUP_KIND_HELP,
  GROUP_KIND_LABEL,
  SUFFICIENT_EPISODES,
  exposureText,
  groupViews,
  thresholdText,
  type GroupView,
} from '../../model/pi-author';
import { dateInputToIso, money, utc, utcDate } from '../../model/pi-logic';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { strategyIdOfKey, tradingRoute } from '../../model/pi-routes';
import { PiAccountContext } from '../../services/pi-account-context';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiAuthorApiService } from '../../services/pi-author-api.service';
import type { AccountGroupsDto, StrategyGroupKind } from '../../types/pi-author.types';
import { GROUP_KINDS } from '../../types/pi-author.types';

/**
 * Evidence-based strategy groups of one account (FR-P12): renamed duplicates, shared lineage, shared economic risk (with
 * the common currency exposure before each joint loss) and shared operational dependencies — kept apart, never merged
 * across kinds. Each group states the condition that would split it again and its thresholds; fewer than 20 episodes /
 * matched decisions is PROVISIONAL with the sample size shown. Stored groups come from the dependency worker; "Discover
 * now" runs a fresh read-only discovery with every pair and episode (nothing stored).
 */
@Component({
  selector: 'app-pi-dependencies',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkKpiStripComponent,
    RkSectionComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .group {
        border-top: 1px solid var(--rk-hairline);
        padding: 8px 0;
      }
      .group:first-of-type {
        border-top: 0;
        padding-top: 0;
      }
      .group__head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
        margin: 0 0 4px;
      }
      .members {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        align-items: center;
        margin: 0 0 4px;
        font-size: 12.5px;
      }
      .split {
        border-left: 3px solid var(--accent, #2563eb);
        padding: 4px 8px;
        margin: 4px 0;
      }
      .empty-kind {
        margin: 0;
        padding: 6px 12px;
        font-size: 12.5px;
        color: var(--text-secondary);
        border: 1px dashed var(--rk-hairline-strong, var(--border));
        border-radius: var(--rk-radius, 10px);
      }
      .ev summary {
        cursor: pointer;
        font-size: 12.5px;
      }
      .origin {
        margin: 0;
        font-size: 12.5px;
      }
    `,
  ],
  template: `
    <rk-section
      title="Dependencies"
      [level]="3"
      hint="Strategies that lose together, and why — from evidence with denominators. Feed outages and execution delays are never called economic risk; unknown lineage never counts as different. Built by the dependency worker; nothing here waits for you."
      testId="pi-dependencies"
    >
      <form
        rkToolbar
        class="pi-toolbar"
        (ngSubmit)="discover()"
        aria-label="Discover dependencies now"
      >
        <label>
          From (UTC date)
          <input
            class="input"
            type="date"
            name="from"
            [(ngModel)]="from"
            data-testid="pi-dep-from"
          />
        </label>
        <label>
          To (UTC date)
          <input class="input" type="date" name="to" [(ngModel)]="to" data-testid="pi-dep-to" />
        </label>
        <button type="submit" class="btn btn-sm" data-testid="pi-dep-discover"
          >Discover now (read-only)</button
        >
        @if (fresh()) {
          <button
            type="button"
            class="btn btn-sm"
            (click)="load(false)"
            data-testid="pi-dep-stored"
          >
            Show stored groups
          </button>
        }
        <app-refresh-button [refreshing]="loading()" (refresh)="load(fresh())" />
      </form>

      <app-pi-state [state]="panel()" shape="kpis" [count]="6" (retry)="load(fresh())" />

      @if (data(); as d) {
        <div class="pi-stack">
          <rk-kpi-strip
            [kpis]="kpis()"
            label="Groups"
            [asOf]="d.report ? readAt() : (d.computedAtUtc ?? readAt())"
            [source]="
              d.report
                ? 'computed now, not stored'
                : d.stored
                  ? 'stored by the dependency worker'
                  : 'nothing stored yet'
            "
          />
          <p class="origin" data-testid="pi-dep-origin">
            @if (d.report) {
              Computed now, not stored ({{ d.report.engineVersion }}) —
              {{ utc(d.report.windowFromUtc) }} → {{ utc(d.report.windowToUtc) }}.
              @if (d.report.averageCorrelation !== null) {
                Average pairwise daily correlation {{ d.report.averageCorrelation.toFixed(2) }}.
              }
            } @else if (d.stored) {
              Stored by the dependency worker, computed {{ utc(d.computedAtUtc)
              }}{{ storedWindow() }}.
            } @else {
              No groups are stored for this account yet — the dependency worker computes them on its
              own; “Discover now” shows a read-only result.
            }
          </p>
          @if (d.report?.notes?.length) {
            <ul class="small" data-testid="pi-dep-notes">
              @for (n of d.report!.notes; track $index) {
                <li>{{ n }}</li>
              }
            </ul>
          }

          @for (kind of kinds; track kind) {
            @let list = byKind()[kind];
            @if (!list.length) {
              <p class="empty-kind" [attr.data-testid]="'pi-dep-kind-' + kind">
                <strong>{{ label(kind) }}</strong> — none{{ d.report ? ' in this window' : '' }}.
                <span class="muted">{{ help(kind) }}</span>
              </p>
            } @else {
              <rk-section
                [title]="label(kind)"
                [count]="list.length"
                countNoun="groups"
                [hint]="help(kind)"
                [level]="4"
                [testId]="'pi-dep-kind-' + kind"
              >
                @for (g of list; track g.key) {
                  <article
                    class="group"
                    [attr.aria-label]="g.label"
                    [attr.data-testid]="'pi-dep-group-' + g.key"
                  >
                    <p class="group__head">
                      <strong>{{ g.label }}</strong>
                      @if (g.provisional) {
                        <span
                          class="pill tone-warn"
                          [attr.data-testid]="'pi-dep-provisional-' + g.key"
                        >
                          provisional — n = {{ g.episodeCount }} (fewer than {{ sufficient(g) }})
                        </span>
                      } @else {
                        <span class="pill tone-ok">n = {{ g.episodeCount }}</span>
                      }
                    </p>
                    <p class="members">
                      <span class="muted">Members:</span>
                      @for (m of g.members; track m) {
                        @if (strategyOf(m); as sid) {
                          <a [routerLink]="strategyRoute(sid)" [attr.title]="m"
                            >Strategy #{{ sid }}</a
                          >
                        } @else {
                          <code>{{ m }}</code>
                        }
                      }
                    </p>
                    <div class="split small" [attr.data-testid]="'pi-dep-split-' + g.key">
                      <strong>Split condition:</strong>
                      {{ g.splitCondition ?? 'not stated by the engine' }}
                      @if (thresholdsOf(g); as t) {
                        <div class="muted">Thresholds: {{ t }}</div>
                      }
                    </div>
                    @if (g.sampleNote) {
                      <p class="small muted">{{ g.sampleNote }}</p>
                    }
                    <details class="ev">
                      <summary>
                        Evidence ({{ g.evidence.length }}){{
                          g.episodes.length
                            ? ' · ' + g.episodes.length + ' joint-loss episode(s)'
                            : ''
                        }}{{ g.sampleRows.length ? ' · sample of ' + g.sampleRows.length : '' }}
                      </summary>
                      <ul class="small">
                        @for (e of g.evidence; track $index) {
                          <li>
                            <span class="pill">{{ e.kind }}</span> {{ e.detail }}
                            @if (e.numerator !== undefined && e.denominator !== undefined) {
                              <span class="muted"
                                >({{ e.numerator }} / {{ e.denominator
                                }}{{
                                  e.threshold !== undefined ? ', threshold ' + e.threshold : ''
                                }})</span
                              >
                            } @else if (e.value !== undefined) {
                              <span class="muted">({{ e.value }})</span>
                            }
                          </li>
                        }
                      </ul>
                      @if (g.episodes.length) {
                        <div
                          class="rk-table-wrap"
                          tabindex="0"
                          role="region"
                          [attr.aria-label]="'Joint-loss episodes of ' + g.label + ' table'"
                        >
                          <table class="rk-table" [attr.data-testid]="'pi-dep-episodes-' + g.key">
                            <caption class="sr-only"
                              >Joint-loss episodes with the shared exposure before each
                              loss</caption
                            >
                            <thead>
                              <tr>
                                <th scope="col">Days (account clock)</th>
                                <th scope="col">Members</th>
                                <th scope="col" class="num"
                                  >Loss{{ currency() ? ' (' + currency() + ')' : '' }}</th
                                >
                                <th scope="col">Cause</th>
                                <th scope="col">Shared exposure before the loss</th>
                              </tr>
                            </thead>
                            <tbody>
                              @for (ep of g.episodes; track $index) {
                                <tr>
                                  <td
                                    >{{ ep.fromDay
                                    }}{{ ep.toDay !== ep.fromDay ? ' → ' + ep.toDay : '' }}</td
                                  >
                                  <td class="small">{{ (ep.members ?? []).join(', ') }}</td>
                                  <td class="num">{{ loss(ep.loss) }}</td>
                                  <td class="small"
                                    >{{ ep.cause
                                    }}{{ ep.causeDetail ? ' — ' + ep.causeDetail : '' }}</td
                                  >
                                  <td class="small">
                                    {{
                                      ep.cause === 'economic'
                                        ? exposure(ep.commonExposure)
                                        : 'not economic (operational cause)'
                                    }}
                                  </td>
                                </tr>
                              }
                            </tbody>
                          </table>
                        </div>
                      }
                      @if (g.sampleRows.length) {
                        <details class="small">
                          <summary>Raw engine sample ({{ g.sampleRows.length }} row(s))</summary>
                          <ul>
                            @for (s of g.sampleRows; track $index) {
                              <li
                                ><code>{{ json(s) }}</code></li
                              >
                            }
                          </ul>
                        </details>
                      }
                    </details>
                  </article>
                }
              </rk-section>
            }
          }

          @if (d.report; as rep) {
            @if (rep.pairs.length) {
              <details class="panel" data-testid="pi-dep-pairs">
                <summary>Every pair ({{ rep.pairs.length }})</summary>
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Pair measures table"
                >
                  <table class="rk-table">
                    <caption class="sr-only">Pairwise measures</caption>
                    <thead>
                      <tr>
                        <th scope="col">Pair</th>
                        <th scope="col">Lineage</th>
                        <th scope="col" class="num">Decision overlap</th>
                        <th scope="col" class="num">Joint losing days</th>
                        <th scope="col" class="num">Daily correlation</th>
                        <th scope="col">Shared</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (p of rep.pairs; track p.a + p.b) {
                        <tr>
                          <td
                            ><code>{{ p.a }}</code> · <code>{{ p.b }}</code></td
                          >
                          <td class="small">
                            {{ p.lineage.length ? p.lineage.join('; ') : 'none known'
                            }}{{
                              p.descriptorDifference ? ' — differs: ' + p.descriptorDifference : ''
                            }}
                          </td>
                          <td class="num">
                            {{ p.matchedDecisions }} of {{ min(p.decisionsA, p.decisionsB) }} ({{
                              (p.decisionOverlap * 100).toFixed(0)
                            }}
                            %)
                          </td>
                          <td class="num"
                            >{{ p.jointLossDays }} ({{ (p.jointShare * 100).toFixed(0) }} %)</td
                          >
                          <td class="num">{{
                            p.dailyCorrelation === null ? 'n/a' : p.dailyCorrelation.toFixed(2)
                          }}</td>
                          <td class="small">
                            {{ p.sharedCurrencies.join(', ') || 'no currency'
                            }}{{ p.sameVenue ? ' · venue' : '' }}{{ p.sameFeed ? ' · feed' : '' }} ·
                            sessions {{ (p.sessionSimilarity * 100).toFixed(0) }} %
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </details>
            }
          }
        </div>
      }
    </rk-section>
  `,
})
export class PiDependenciesPageComponent implements OnInit {
  private readonly api = inject(PiAuthorApiService);
  private readonly ctx = inject(PiAccountContext);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly kinds = GROUP_KINDS;
  readonly utc = utc;
  readonly utcDate = utcDate;
  readonly money = money;
  readonly exposure = exposureText;
  readonly min = Math.min;
  readonly strategyOf = strategyIdOfKey;
  readonly strategyRoute = tradingRoute.strategy;
  /** The account currency (the groups DTO carries none): from the account shell's read, null = unlabelled. */
  readonly currency = computed(() => this.ctx.currency());
  readonly readAt = signal<string | null | undefined>(undefined);
  loss(v: number | null | undefined): string {
    return rkMoney(v, this.currency());
  }
  readonly storedWindow = computed(() => {
    const g = this.views()[0];
    return g?.windowFromUtc && g.windowToUtc
      ? ` over ${utc(g.windowFromUtc)} → ${utc(g.windowToUtc)}`
      : '';
  });
  readonly kpis = computed<RkKpi[]>(() => {
    const d = this.data();
    if (!d) return [];
    const by = this.byKind();
    const all = this.views();
    const prov = all.filter((g) => g.provisional).length;
    const tiles: RkKpi[] = GROUP_KINDS.map((k) => ({
      label: GROUP_KIND_LABEL[k],
      value: num(by[k].length),
      unit: 'groups',
      testId: 'pi-dep-kpi-' + k,
    }));
    tiles.push({
      label: 'Provisional',
      value: num(prov),
      caption: `of ${all.length} groups — fewer than ${SUFFICIENT_EPISODES} episodes`,
      tone: prov ? 'warn' : undefined,
    });
    tiles.push({
      label: 'Average correlation',
      value: d.report?.averageCorrelation == null ? null : d.report.averageCorrelation.toFixed(2),
      caption: d.report ? 'pairwise daily, this window' : 'computed with “Discover now”',
    });
    return tiles;
  });
  from = '';
  to = '';

  readonly fresh = signal(false);
  readonly loading = signal(false);
  readonly state = signal<PanelState<AccountGroupsDto>>(LOADING);
  readonly panel = computed(() =>
    this.state().status === 'ready'
      ? { status: 'idle' as const, data: null, message: null }
      : this.state(),
  );
  readonly data = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly views = computed(() => groupViews(this.data()));
  readonly byKind = computed(() => {
    const out = {} as Record<StrategyGroupKind, GroupView[]>;
    for (const k of GROUP_KINDS) out[k] = this.views().filter((g) => g.kind === k);
    return out;
  });

  ngOnInit(): void {
    this.load(false);
    if (this.activity) {
      const sub = this.activity.changes('groups').subscribe((t) => {
        if (this.fresh()) return; // a computed-now view is not replaced by a push
        if (t.event?.tradingAccountId != null && t.event.tradingAccountId !== this.ctx.accountId())
          return;
        this.load(false, true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  label(k: StrategyGroupKind): string {
    return GROUP_KIND_LABEL[k];
  }
  help(k: StrategyGroupKind): string {
    return GROUP_KIND_HELP[k];
  }
  sufficient(g: GroupView): number {
    const t = g.thresholds['sufficientEpisodes'];
    return typeof t === 'number' ? t : SUFFICIENT_EPISODES;
  }
  thresholdsOf(g: GroupView): string {
    return thresholdText(g.thresholds);
  }
  json(v: unknown): string {
    return JSON.stringify(v);
  }

  discover(): void {
    this.load(true);
  }

  load(fresh: boolean, quiet = false): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.fresh.set(fresh);
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .groups(id, {
        fresh,
        fromUtc: fresh ? dateInputToIso(this.from) : null,
        toUtc: fresh ? dateInputToIso(this.to, true) : null,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.readAt.set(new Date().toISOString());
          this.state.set(
            envelopeState(r, 'The engine refused the dependency groups.', () => false),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the dependency groups.'));
        },
      });
  }
}
