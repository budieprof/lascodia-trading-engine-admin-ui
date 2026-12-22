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

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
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
  imports: [FormsModule, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .group {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 8px 10px;
        margin: 8px 0;
      }
      .split {
        border-left: 4px solid var(--accent, #2563eb);
        padding: 4px 8px;
        margin: 6px 0;
      }
    `,
  ],
  template: `
    <div class="panel__head">
      <h3>Dependencies</h3>
      <app-refresh-button [refreshing]="loading()" (refresh)="load(fresh())" />
    </div>
    <p class="small muted" role="note">
      Groups come from evidence with denominators: lineage, overlapping decisions, shared
      currencies, sessions, venue, feed, joint losing days and daily correlation. Feed outages and
      execution delays are never called economic risk. Unknown lineage never counts as different.
    </p>

    <form class="filters" (ngSubmit)="discover()" aria-label="Discover dependencies now">
      <label>
        From (UTC date)
        <input class="input" type="date" name="from" [(ngModel)]="from" data-testid="pi-dep-from" />
      </label>
      <label>
        To (UTC date)
        <input class="input" type="date" name="to" [(ngModel)]="to" data-testid="pi-dep-to" />
      </label>
      <button type="submit" class="btn btn-sm" data-testid="pi-dep-discover">
        Discover now (read-only)
      </button>
      @if (fresh()) {
        <button type="button" class="btn btn-sm" (click)="load(false)" data-testid="pi-dep-stored">
          Show stored groups
        </button>
      }
    </form>

    <app-rs-panel-state [state]="panel()" (retry)="load(fresh())" />

    @if (data(); as d) {
      <p class="small" data-testid="pi-dep-origin">
        @if (d.report) {
          Computed now, not stored ({{ d.report.engineVersion }}) —
          {{ utc(d.report.windowFromUtc) }} → {{ utc(d.report.windowToUtc) }}.
          @if (d.report.averageCorrelation !== null) {
            Average pairwise daily correlation {{ d.report.averageCorrelation.toFixed(2) }}.
          }
        } @else if (d.stored) {
          Stored by the dependency worker, computed {{ utc(d.computedAtUtc) }}.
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
        <section
          class="panel"
          [attr.aria-labelledby]="'pi-dep-k-' + kind"
          [attr.data-testid]="'pi-dep-kind-' + kind"
        >
          <h4 [id]="'pi-dep-k-' + kind">{{ label(kind) }} ({{ list.length }})</h4>
          <p class="small muted">{{ help(kind) }}</p>
          @for (g of list; track g.key) {
            <article
              class="group"
              [attr.aria-label]="g.label"
              [attr.data-testid]="'pi-dep-group-' + g.key"
            >
              <p>
                <strong>{{ g.label }}</strong>
                @if (g.provisional) {
                  <span class="pill tone-warn" [attr.data-testid]="'pi-dep-provisional-' + g.key">
                    provisional — n = {{ g.episodeCount }} (fewer than {{ sufficient(g) }})
                  </span>
                } @else {
                  <span class="pill tone-ok">n = {{ g.episodeCount }}</span>
                }
              </p>
              <p class="small">
                Members:
                @for (m of g.members; track m) {
                  <code>{{ m }}</code>{{ $last ? '' : ', ' }}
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
              <h5>Evidence</h5>
              <ul class="small">
                @for (e of g.evidence; track $index) {
                  <li>
                    <span class="pill">{{ e.kind }}</span> {{ e.detail }}
                    @if (e.numerator !== undefined && e.denominator !== undefined) {
                      <span class="muted"
                        >({{ e.numerator }} / {{ e.denominator
                        }}{{ e.threshold !== undefined ? ', threshold ' + e.threshold : '' }})</span
                      >
                    } @else if (e.value !== undefined) {
                      <span class="muted">({{ e.value }})</span>
                    }
                  </li>
                }
              </ul>
              @if (g.episodes.length) {
                <div
                  class="tbl-wrap"
                  tabindex="0"
                  [attr.aria-label]="'Joint-loss episodes of ' + g.label"
                >
                  <table class="tbl" [attr.data-testid]="'pi-dep-episodes-' + g.key">
                    <caption class="sr-only">
                      Joint-loss episodes with the shared exposure before each loss
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Days (account clock)</th>
                        <th scope="col">Members</th>
                        <th scope="col">Loss</th>
                        <th scope="col">Cause</th>
                        <th scope="col">Shared exposure before the loss</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (ep of g.episodes; track $index) {
                        <tr>
                          <td>
                            {{ ep.fromDay }}{{ ep.toDay !== ep.fromDay ? ' → ' + ep.toDay : '' }}
                          </td>
                          <td class="small">{{ (ep.members ?? []).join(', ') }}</td>
                          <td>{{ money(ep.loss) }}</td>
                          <td class="small">
                            {{ ep.cause }}{{ ep.causeDetail ? ' — ' + ep.causeDetail : '' }}
                          </td>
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
                  <summary>Sample ({{ g.sampleRows.length }} row(s))</summary>
                  <ul>
                    @for (s of g.sampleRows; track $index) {
                      <li>
                        <code>{{ json(s) }}</code>
                      </li>
                    }
                  </ul>
                </details>
              }
            </article>
          } @empty {
            <p class="small muted">
              No {{ label(kind).toLowerCase() }} group{{ d.report ? ' in this window' : '' }}.
            </p>
          }
        </section>
      }

      @if (d.report; as rep) {
        @if (rep.pairs.length) {
          <details class="panel" data-testid="pi-dep-pairs">
            <summary>Every pair ({{ rep.pairs.length }})</summary>
            <div class="tbl-wrap" tabindex="0" role="region" aria-label="Pair measures">
              <table class="tbl">
                <caption class="sr-only">
                  Pairwise measures
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Pair</th>
                    <th scope="col">Lineage</th>
                    <th scope="col">Decision overlap</th>
                    <th scope="col">Joint losing days</th>
                    <th scope="col">Daily correlation</th>
                    <th scope="col">Shared</th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of rep.pairs; track p.a + p.b) {
                    <tr>
                      <td>
                        <code>{{ p.a }}</code> · <code>{{ p.b }}</code>
                      </td>
                      <td class="small">
                        {{ p.lineage.length ? p.lineage.join('; ') : 'none known'
                        }}{{
                          p.descriptorDifference ? ' — differs: ' + p.descriptorDifference : ''
                        }}
                      </td>
                      <td>
                        {{ p.matchedDecisions }} of {{ min(p.decisionsA, p.decisionsB) }} ({{
                          (p.decisionOverlap * 100).toFixed(0)
                        }}
                        %)
                      </td>
                      <td>{{ p.jointLossDays }} ({{ (p.jointShare * 100).toFixed(0) }} %)</td>
                      <td>
                        {{ p.dailyCorrelation === null ? 'n/a' : p.dailyCorrelation.toFixed(2) }}
                      </td>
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
    }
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
