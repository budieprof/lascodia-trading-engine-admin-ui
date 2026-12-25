import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
  ofTotal,
  ratioPct,
  utcStamp,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import { writeFailure } from '@features/research-studio/model/panel-state';

import {
  REBUILD_WORD,
  backlogAgeText,
  coverageOf,
  coverageTotalsOf,
  entriesOf,
  studyIdOfKey,
} from '../../model/feature-logic';
import { FeatureActivityService } from '../../services/feature-activity.service';
import { FeatureApiService } from '../../services/feature-api.service';
import { FeatureStatusStore } from '../../services/feature-status.store';

/**
 * Catalogue status: is every feature catalogued, when was it last built, and what is waiting. The switches (platform and
 * organisation), the last build / scan, COVERAGE of the last build per enumerated kind (catalogued of enumerated, with
 * the missing keys — a kind the build did not report reads "unknown", no build reads "unknown", never complete), counts
 * by kind and timing, equivalences, queued evaluations and the data limits that qualify every number. `smx.admin` may
 * request a rebuild (typed REBUILD). Counts are the engine's over what the viewer may see: a private study's features
 * are in none of them.
 */
@Component({
  selector: 'app-feature-status',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkFactGridComponent,
    RkChipComponent,
    RkStateComponent,
    RkSkeletonComponent,
    RkConfirmActionComponent,
  ],
  styles: [
    `
      .bars {
        display: flex;
        flex-direction: column;
        gap: 10px;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .bar-row {
        display: grid;
        grid-template-columns: minmax(80px, 110px) minmax(0, 1fr);
        gap: 4px 12px;
        align-items: center;
        min-width: 0;
      }
      .bar-kind {
        font-size: 12.5px;
        font-weight: 600;
      }
      .bar-main {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
      }
      .bar-line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 10px;
        font-size: 12.5px;
        font-variant-numeric: tabular-nums;
      }
      .track {
        position: relative;
        height: 8px;
        border-radius: 4px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        border: 1px solid var(--rk-hairline, var(--border));
        overflow: hidden;
      }
      .fill {
        position: absolute;
        inset: 0 auto 0 0;
        background: var(--rk-tone-info);
        border-radius: 3px 0 0 3px;
      }
      .track.unknown {
        border-style: dashed;
        background: transparent;
      }
      .muted {
        color: var(--text-secondary);
        font-size: 12px;
      }
      details summary {
        cursor: pointer;
        font-size: 12px;
        color: var(--text-secondary);
      }
      details summary:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .rk-table-wrap {
        max-height: 240px;
        overflow: auto;
        margin-top: 4px;
      }
      .rk-table-wrap:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      code {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
        overflow-wrap: anywhere;
      }
      .counts {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
        gap: 12px 20px;
      }
      .counts h4 {
        margin: 0 0 4px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .counts dl {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 2px 12px;
        margin: 0;
        font-size: 12.5px;
      }
      .counts dd {
        margin: 0;
        text-align: right;
        font-variant-numeric: tabular-nums;
        font-weight: 600;
      }
      a {
        color: var(--accent);
      }
      a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
        border-radius: 3px;
      }
      .note {
        margin: 0;
        font-size: 12.5px;
      }
      .note--warn {
        padding: 8px 12px;
        border: 1px solid color-mix(in srgb, var(--rk-tone-warn) 45%, transparent);
        border-left: 3px solid var(--rk-tone-warn);
        border-radius: 8px;
      }
      .note--ok {
        padding: 8px 12px;
        border: 1px solid color-mix(in srgb, var(--rk-tone-ok) 45%, transparent);
        border-left: 3px solid var(--rk-tone-ok);
        border-radius: 8px;
      }
      .note--bad {
        padding: 8px 12px;
        border: 1px solid color-mix(in srgb, var(--rk-tone-bad) 45%, transparent);
        border-left: 3px solid var(--rk-tone-bad);
        border-radius: 8px;
      }
      .reason {
        font-size: 11.5px;
        color: var(--text-secondary);
        max-width: 28ch;
      }
      .rail-list {
        margin: 0;
        padding-left: 16px;
        font-size: 12.5px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="SMX · Feature catalogue · status"
      title="Catalogue status"
      lede="Is every feature catalogued, when was it last built, and what is waiting — the engine's counts over what you may see."
      [kpis]="kpis()"
      kpiLabel="Catalogue at a glance"
      [asOf]="s() ? store.readAt() : undefined"
      source="engine GET features/status · a private study's features are in no count"
      [rail]="!!s()"
      railLabel="What the status means"
      testId="fc-status-shell"
    >
      <ng-container rkStatus>
        @if (s(); as st) {
          <rk-chip [state]="switchChip()!" />
          @if (st.lastError) {
            <rk-chip tone="bad" label="Last pass failed" />
          }
        }
      </ng-container>
      <ng-container rkActions>
        <app-refresh-button [refreshing]="store.loading()" (refresh)="refresh()" />
        <rk-confirm-action
          label="Request a rebuild…"
          title="Request a full rebuild?"
          summary="The worker rebuilds the whole catalogue on its next pass."
          [changes]="rebuildChanges"
          [unchanged]="rebuildUnchanged"
          undo="Nothing to undo: a rebuild re-reads the sources; any version it writes is kept like every other version."
          [word]="word"
          confirmLabel="Request rebuild"
          [busy]="busy()"
          busyLabel="Requesting…"
          [disabled]="!canAdmin"
          testId="fc-rebuild"
          (confirmed)="rebuild()"
        />
        @if (!canAdmin) {
          <span class="reason" data-testid="fc-rebuild-reason"
            >A rebuild needs <code>smx.admin</code>.</span
          >
        }
      </ng-container>

      <ng-container rkNotice>
        @if (notice(); as n) {
          <p
            class="note"
            [class]="'note note--' + n.tone"
            role="status"
            data-testid="fc-rebuild-notice"
          >
            {{ n.text }}
          </p>
        }
        @if (store.refreshError(); as e) {
          <p class="note note--warn" role="status" data-testid="fc-refresh-error">
            Could not refresh — showing the answer read at {{ stamp(store.readAt()) }}. {{ e }}
            <button type="button" class="btn btn-sm" (click)="store.load(true)">Retry</button>
          </p>
        }
      </ng-container>

      @if (store.state().status === 'loading') {
        <rk-skeleton shape="kpis" [count]="6" label="Loading the catalogue status…" />
        <rk-skeleton shape="table" [count]="4" />
      } @else {
        <rk-state
          [panel]="store.state()"
          permission="smx.read"
          why="the catalogue status is an smx.read view"
          (retry)="store.load()"
        />
      }

      @if (s(); as s) {
        <rk-section
          title="Coverage of the last build"
          hint="Track = what each source enumerates; fill = what the catalogue holds. Declared features are not enumerated."
          testId="fc-coverage"
        >
          @if (coverage(); as rows) {
            <ul class="bars">
              @for (c of rows; track c.kind) {
                <li class="bar-row" [attr.data-testid]="'fc-cov-' + c.kind">
                  <span class="bar-kind">{{ c.kind }}</span>
                  <div class="bar-main">
                    @if (c.known) {
                      <div class="track" aria-hidden="true">
                        <span class="fill" [style.width.%]="pct(c.catalogued, c.enumerated)"></span>
                      </div>
                      <div class="bar-line">
                        <span>{{ ofTotal(c.catalogued, c.enumerated) }} catalogued</span>
                        <span class="muted">{{ ratioPct(c.catalogued, c.enumerated) }}</span>
                        @if (c.complete) {
                          <rk-chip tone="ok" label="complete" size="sm" />
                        } @else {
                          <rk-chip tone="bad" [label]="c.gap + ' not catalogued'" size="sm" />
                        }
                      </div>
                      @if (c.missing.length) {
                        <details [open]="c.missing.length <= 8">
                          <summary>
                            Missing keys ·
                            {{
                              c.missingTruncated
                                ? 'first ' + c.missing.length + ' of ' + c.gap
                                : c.missing.length
                            }}
                          </summary>
                          <div
                            class="rk-table-wrap"
                            tabindex="0"
                            role="region"
                            [attr.aria-label]="c.kind + ' missing keys table'"
                          >
                            <table class="rk-table rk-table--compact">
                              <caption class="sr-only">
                                {{ c.kind }} features the source enumerates but the catalogue does
                                not hold
                              </caption>
                              <thead>
                                <tr>
                                  <th scope="col">Key</th>
                                  <th scope="col">Source</th>
                                </tr>
                              </thead>
                              <tbody>
                                @for (k of c.missing; track k) {
                                  <tr>
                                    <td
                                      ><code>{{ k }}</code></td
                                    >
                                    <td>
                                      @if (sourceOf(k); as src) {
                                        <a [routerLink]="src.route">{{ src.label }}</a>
                                      } @else {
                                        <span class="muted">hand-authored vector slot</span>
                                      }
                                    </td>
                                  </tr>
                                }
                              </tbody>
                            </table>
                          </div>
                        </details>
                      }
                    } @else {
                      <div class="track unknown" aria-hidden="true"></div>
                      <div class="bar-line">
                        <rk-chip tone="neutral" label="unknown" size="sm" />
                        <span class="muted"
                          >the last build did not report this kind: coverage unknown</span
                        >
                      </div>
                    }
                  </div>
                </li>
              }
              <li class="bar-row" data-testid="fc-cov-Declared">
                <span class="bar-kind">Declared</span>
                <div class="bar-line">
                  <rk-chip tone="neutral" label="not enumerated" size="sm" />
                  <span class="muted"
                    >declared by people —
                    {{
                      declared() === null ? 'count not sent' : num(declared()) + ' current'
                    }}</span
                  >
                </div>
              </li>
            </ul>
          } @else {
            <p class="note" data-testid="fc-cov-none">
              No build recorded yet: coverage is unknown, not complete.
            </p>
          }
        </rk-section>

        <rk-section title="Switches and passes" testId="fc-switches">
          @if (!s.platformEnabled || !s.enabled) {
            <p class="note note--warn" role="status" data-testid="fc-off">
              The catalogue is off
              {{ !s.platformEnabled ? 'for the platform' : 'for this organisation' }} ({{
                s.source
              }}): nothing is built or evaluated, and a declaration or evaluation request is
              refused.
            </p>
          }
          <rk-fact-grid [facts]="switchFacts()" [columns]="3" />
        </rk-section>

        <rk-section
          title="Current features (visible to you)"
          hint="Each count opens the catalogue filtered to it."
          testId="fc-counts"
        >
          <div class="counts">
            <div>
              <h4>By kind</h4>
              <dl>
                @for (k of byKind(); track k.key) {
                  <dt>{{ k.key }}</dt>
                  <dd>
                    <a [routerLink]="['entries']" [queryParams]="{ kind: k.key }">{{ k.value }}</a>
                  </dd>
                }
              </dl>
            </div>
            <div>
              <h4>By timing</h4>
              <dl>
                @for (t of byTiming(); track t.key) {
                  <dt>{{ t.key }}</dt>
                  <dd>
                    <a [routerLink]="['entries']" [queryParams]="{ timing: t.key }">{{
                      t.value
                    }}</a>
                  </dd>
                }
              </dl>
            </div>
            <div>
              <h4>Equivalences and evaluations</h4>
              <dl>
                <dt>Equivalences — reported, never merged</dt>
                <dd
                  ><a routerLink="equivalences">{{ s.equivalences }}</a></dd
                >
                <dt>Of which renamed copies</dt>
                <dd>
                  <a routerLink="equivalences" [queryParams]="{ renamed: true }">{{
                    s.renamedEquivalences
                  }}</a>
                </dd>
                <dt>Evaluations queued</dt>
                <dd>
                  <a
                    routerLink="evaluations"
                    [queryParams]="{ status: 'Queued' }"
                    data-testid="fc-queued-link"
                    >{{ s.evaluationsQueued }}</a
                  >
                </dd>
                <dt>Oldest waiting</dt>
                <dd data-testid="fc-backlog-age">
                  @if (backlog(); as b) {
                    {{ b.age }}
                    <span class="muted">(requested {{ b.since }}; engine time {{ b.at }})</span>
                  } @else {
                    <span class="muted">nothing waiting</span>
                  }
                </dd>
              </dl>
            </div>
          </div>
        </rk-section>
      }

      <ng-container rkRail>
        @if (s(); as s) {
          <rk-section
            title="Data limits"
            hint="What qualifies every number on this page."
            [level]="3"
          >
            <ul class="rail-list" data-testid="fc-limits">
              @for (l of s.dataLimits; track $index) {
                <li>{{ l }}</li>
              } @empty {
                <li>The engine stated no data limit.</li>
              }
            </ul>
          </rk-section>
          <rk-section title="What this means" [level]="3">
            <ul class="rail-list">
              <li>
                Complete means every feature a source enumerates has a catalogue entry; with no
                build, or a kind the build did not report, coverage is unknown.
              </li>
              <li>
                Counts exclude a private study's features for anyone who cannot open the study —
                nothing withheld is counted.
              </li>
              <li>Equivalent features are reported side by side; neither is merged or removed.</li>
            </ul>
          </rk-section>
          <rk-section title="Provenance" [level]="3">
            <div class="chips">
              <rk-chip kind="fact" key="source" [label]="s.source" />
              <rk-chip kind="fact" key="timing" label="timing-v1" [mono]="true" />
              <rk-chip kind="fact" key="lineage" label="lineage-v1" [mono]="true" />
            </div>
          </rk-section>
        }
      </ng-container>
    </rk-page-shell>
  `,
})
export class FeatureStatusPageComponent implements OnInit {
  private readonly api = inject(FeatureApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(FeatureActivityService, { optional: true });
  private readonly shared = inject(FeatureStatusStore, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  /** The shell's store (one status read for the area), or this page's own outside the shell. */
  readonly store = this.shared ?? new FeatureStatusStore(this.api);

  readonly canAdmin = this.auth.hasPermission(Permission.SmxAdmin);
  readonly word = REBUILD_WORD;
  readonly num = num;
  readonly ofTotal = ofTotal;
  readonly ratioPct = ratioPct;
  readonly rebuildChanges = [
    'The worker rebuilds the whole catalogue on its next pass.',
    'A new version is written only where a definition, lineage or timing changed.',
  ];
  readonly rebuildUnchanged = [
    'Nothing is deleted.',
    'No research, risk, sizing or strategy changes.',
  ];
  readonly busy = signal(false);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly s = computed(() => this.store.status());
  readonly coverage = computed(() =>
    this.s()?.lastBuildAtUtc === null ? null : coverageOf(this.s() ?? null),
  );
  readonly totals = computed(() => coverageTotalsOf(this.s() ?? null));
  readonly byKind = computed(() => entriesOf(this.s()?.currentByKind));
  readonly byTiming = computed(() => entriesOf(this.s()?.currentByTiming));
  readonly declared = computed(() => {
    const v = this.s()?.currentByKind?.['Declared'];
    return typeof v === 'number' ? v : null;
  });

  readonly switchChip = computed<RkState | null>(() => {
    const s = this.s();
    if (!s) return null;
    if (!s.platformEnabled) return { tone: 'warn', label: 'Off for the platform' };
    if (!s.enabled) return { tone: 'warn', label: 'Off for this organisation' };
    return { tone: 'ok', label: 'On' };
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const s = this.s();
    if (!s) return [];
    const t = this.totals();
    const built = !!s.lastBuildAtUtc && !!t;
    const kinds = Object.values(s.currentByKind ?? {}).filter((v) => typeof v === 'number');
    const timing = s.currentByTiming ?? {};
    const n = (v: unknown) => (typeof v === 'number' ? num(v) : null);
    return [
      {
        label: 'Coverage',
        value: built ? ofTotal(t!.catalogued, t!.enumerated) : 'unknown',
        caption: built
          ? `${ratioPct(t!.catalogued, t!.enumerated)} catalogued of enumerated`
          : 'no build recorded — never assumed complete',
        tone: built ? (t!.complete ? 'ok' : 'bad') : 'neutral',
        testId: 'fc-kpi-coverage',
      },
      {
        label: 'Current features',
        value: kinds.length ? num(kinds.reduce((a, b) => a + b, 0)) : null,
        unit: 'features',
        caption: 'summed from the per-kind counts',
      },
      { label: 'Predictors', value: n(timing['Predictor']), unit: 'features' },
      {
        label: 'Diagnostics',
        value: n(timing['Diagnostic']),
        unit: 'features',
        caption: 'never evaluated as predictors',
      },
      {
        label: 'Equivalences',
        value: num(s.equivalences),
        unit: 'pairs',
        caption: `${num(s.renamedEquivalences)} renamed copies`,
      },
      {
        label: 'Evaluations queued',
        value: num(s.evaluationsQueued),
        unit: 'evaluations',
        caption: backlogAgeText(s.evaluationsBacklogAgeSeconds)
          ? `queued or running · oldest waiting ${backlogAgeText(s.evaluationsBacklogAgeSeconds)}`
          : 'queued or running',
      },
    ];
  });

  /** The evaluation backlog's age as the ENGINE measured it (to its `atUtc`); null = nothing waiting or not sent. */
  readonly backlog = computed(() => {
    const s = this.s();
    const age = backlogAgeText(s?.evaluationsBacklogAgeSeconds);
    if (!s || !age || !s.evaluationsOldestQueuedAtUtc) return null;
    return {
      age,
      since: utcStamp(s.evaluationsOldestQueuedAtUtc),
      at: s.atUtc ? utcStamp(s.atUtc) : 'not sent',
    };
  });

  readonly switchFacts = computed<RkFact[]>(() => {
    const s = this.s();
    if (!s) return [];
    const facts: RkFact[] = [
      { label: 'Platform', value: s.platformEnabled ? 'on' : 'off' },
      { label: 'Organisation', value: s.enabled ? 'on' : 'off', aside: `source ${s.source}` },
      {
        label: 'Last build',
        value: s.lastBuildAtUtc ? utcStamp(s.lastBuildAtUtc) : null,
        empty: 'never built',
      },
      {
        label: 'Last equivalence scan',
        value: s.lastScanAtUtc ? utcStamp(s.lastScanAtUtc) : null,
        empty: 'never scanned',
      },
      {
        label: 'Rebuild requested',
        value: s.rebuildRequestedAtUtc
          ? `${utcStamp(s.rebuildRequestedAtUtc)} — runs on the next pass`
          : 'no',
      },
    ];
    if (s.lastError)
      facts.push({
        label: 'Last error',
        value: s.lastError,
        wide: true,
        testId: 'fc-last-error',
        aside: 'the engine’s words',
      });
    return facts;
  });

  ngOnInit(): void {
    this.store.ensure();
    // The shell re-reads its store on the area's activity; a page outside the shell follows the feed itself.
    if (!this.shared && this.activity) {
      const sub = this.activity.changes().subscribe(() => this.store.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  refresh(): void {
    this.store.load(this.store.state().status === 'ready');
  }

  stamp(iso: string | null): string {
    return utcStamp(iso);
  }

  pct(part: number | null, total: number | null): number {
    if (part === null || total === null || total <= 0) return 0;
    return Math.min(100, Math.max(0, (part / total) * 100));
  }

  /** Where a missing key comes from: a symbolic feature or a Studio study (vector slots have no page). */
  sourceOf(key: string): { label: string; route: string | (string | number)[] } | null {
    const study = studyIdOfKey(key);
    if (study !== null)
      return { label: `Studio study #${study}`, route: ['/research-studio', study] };
    if (key.startsWith('symbolic:'))
      return { label: 'Symbolic features', route: '/ml-models/symbolic-features' };
    return null;
  }

  rebuild(): void {
    this.busy.set(true);
    this.api.rebuild().subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r?.status) {
          this.notice.set({
            tone: 'ok',
            text: `${r.message || 'Rebuild requested'}: the worker rebuilds on its next pass.`,
          });
          this.store.load(true);
        } else if (r?.responseCode === '-202-approval')
          this.notice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
        else
          this.notice.set({ tone: 'bad', text: r?.message || 'The engine refused the rebuild.' });
      },
      error: (e) => {
        this.busy.set(false);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The engine refused the rebuild.').message,
        });
      },
    });
  }
}
