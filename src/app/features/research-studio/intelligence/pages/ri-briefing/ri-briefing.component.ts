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

import type { PagedData, ResponseData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  age,
  count,
  utcStamp,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { RiPagerComponent } from '../../components/ri-kit/ri-pager.component';
import { RiRailComponent, type RiHint } from '../../components/ri-kit/ri-rail.component';
import { RiRefComponent } from '../../components/ri-kit/ri-ref.component';
import { RiStaleComponent } from '../../components/ri-kit/ri-stale.component';
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import { briefingHeadline, stageEntries } from '../../model/ri-briefing';
import { riRef, type RiRelated } from '../../model/ri-links';
import { riState, rkToneOf } from '../../model/ri-states';
import { decisionItem } from '../../model/ri-stopping';
import { readInt, readStr, writeQuery } from '../../model/ri-url';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService } from '../../services/ri-api.service';
import type { ResearchBriefing, ResearchLoopStatus } from '../../types/ri.types';

const PAGE = 20;

/**
 * Briefing (FR-16; plan §10, vision §9): a RECORD of what the research system did and concluded — daily in the
 * organisation's time zone, or on demand. Nothing waits for it: acknowledging is optional and changes nothing in the
 * research flow. Items link to what they talk about; the narrative is written by the Briefing agent and shown as
 * untrusted text. Beside it, the research loop at a glance (`investigations/status`). "Brief me now" spends LLM budget,
 * so it is confirmed first (coordinator decision 2026-12-22). Every time is UTC and says so.
 */
@Component({
  selector: 'app-ri-briefing',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkConfirmActionComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiPagerComponent,
    RiRailComponent,
    RiRefComponent,
    RiStaleComponent,
    RiTranscriptComponent,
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
      .items {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .items li {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 8px;
        padding: 6px 0;
        border-top: 1px solid var(--rk-hairline);
      }
      .items li:first-child {
        border-top: 0;
      }
      .items .text {
        flex: 1 1 320px;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .items .refs {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .would {
        flex-basis: 100%;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .sections {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .bars {
        list-style: none;
        margin: 0 0 10px;
        padding: 0;
        display: grid;
        gap: 4px;
      }
      .bars li {
        display: grid;
        grid-template-columns: minmax(0, 170px) minmax(0, 1fr) 44px;
        align-items: center;
        gap: 8px;
        font-size: 12.5px;
      }
      .bar {
        height: 10px;
        border-radius: 0 3px 3px 0;
        background: var(--rk-tone-info);
        min-width: 2px;
      }
      .bars .n {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 14px;
        align-items: center;
      }
      .cell-sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .ack-note {
        font-size: 12px;
        color: var(--text-secondary);
      }
      .ackline {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
    `,
  ],
  template: `
    <rk-page-shell
      [eyebrow]="eyebrow()"
      [title]="shown() ? headline().text : 'Briefing'"
      titleTestId="ri-briefing-headline"
      [facts]="facts()"
      [factColumns]="3"
      [kpis]="kpis()"
      kpiLabel="Research loop at a glance"
      [asOf]="loopReadAt()"
      source="investigations/status"
      [rail]="!!shown()"
      railLabel="Related records and what this means"
      testId="ri-briefing-current"
    >
      <ng-container rkStatus>
        @if (shown(); as b) {
          <rk-chip tone="neutral" [label]="b.kind === 'OnDemand' ? 'On demand' : 'Daily'" />
          <rk-chip [state]="statusState()" />
          <span data-testid="ri-briefing-ack" class="ackline">
            @if (b.acknowledgedAtUtc) {
              <rk-chip
                tone="ok"
                [label]="
                  'Acknowledged ' +
                  stamp(b.acknowledgedAtUtc) +
                  (b.acknowledgedBy ? ' by ' + b.acknowledgedBy : '')
                "
              />
            } @else if (b.status === 'Delivered') {
              <rk-chip tone="warn" label="Not acknowledged" />
            }
          </span>
        }
      </ng-container>
      <ng-container rkActions>
        <rk-confirm-action
          label="Brief me now…"
          title="Build a briefing now?"
          confirmLabel="Brief me now"
          summary="The Briefing agent builds an on-demand briefing now. This spends LLM budget (the organisation's tokens); the daily briefing still comes on its own."
          [changes]="[
            'A new on-demand briefing is built and listed here.',
            'LLM tokens are spent from the organisation’s budget.',
          ]"
          [unchanged]="[
            'Research itself — nothing waits for a briefing.',
            'The daily briefing and its schedule.',
          ]"
          undo="Cannot be undone (the tokens are spent)."
          [busy]="requesting()"
          busyLabel="Requesting…"
          testId="ri-briefing-request"
          (confirmed)="requestNow()"
        />
        @if (shown(); as b) {
          @if (!b.acknowledgedAtUtc && b.status === 'Delivered') {
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="acking()"
              data-testid="ri-briefing-acknowledge"
              (click)="acknowledge(b)"
            >
              {{ acking() ? 'Acknowledging…' : 'Acknowledge' }}
            </button>
          }
          @if (!isLatest()) {
            <button
              type="button"
              class="btn btn-sm"
              data-testid="ri-briefing-back"
              (click)="backToLatest()"
            >
              Back to the latest
            </button>
          }
        }
        <app-refresh-button [refreshing]="loading()" (refresh)="loadAll()" />
      </ng-container>
      <div rkLede>
        @if (shown()?.summary; as s) {
          <p class="lede" data-testid="ri-briefing-summary">{{ s }}</p>
        }
        <p class="lede">
          A record of what research did and concluded. It is never awaited: reading or acknowledging
          it is optional{{
            shown() && !shown()!.acknowledgedAtUtc && shown()!.status === 'Delivered'
              ? ' — nothing waits for it'
              : ''
          }}.
        </p>
      </div>

      <ng-container rkNotice>
        @if (notice(); as n) {
          <p
            [class]="'notice notice--' + n.tone"
            [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
            data-testid="ri-briefing-notice"
          >
            <span>{{ n.text }}</span>
            <button
              type="button"
              class="btn btn-sm"
              (click)="notice.set(null)"
              aria-label="Dismiss message"
            >
              ×
            </button>
          </p>
        }
        <app-ri-stale [message]="staleMessage()" [readAt]="loopReadAt()" (retry)="loadAll()" />
      </ng-container>

      @if (state().status === 'loading') {
        <div data-testid="rs-panel-loading">
          <rk-skeleton shape="facts" [count]="6" label="Loading the latest briefing…" />
        </div>
      } @else {
        <rk-state
          [panel]="state()"
          emptyText="No briefing yet — the first daily briefing is built after research has run for a day (or ask for one now)."
          (retry)="loadLatest()"
        />
      }

      @if (shown(); as b) {
        @if (b.status === 'Failed') {
          <rk-state
            status="error"
            title="The briefing could not be built"
            [message]="b.failureReason ?? 'The engine gave no reason.'"
            (retry)="loadLatest()"
          />
        } @else if (b.nothingMaterial) {
          <p class="notice notice--ok" role="status" data-testid="ri-briefing-nothing">
            <span>Nothing material changed. No finding, mandate, run or switch needs a look.</span>
          </p>
        } @else {
          <div class="sections">
            @for (s of b.sections ?? []; track s.title) {
              <rk-section [title]="s.title" [count]="s.items.length" countNoun="items">
                <ul class="items" data-testid="ri-briefing-items">
                  @for (item of s.items; track item.key) {
                    <li>
                      @if (s.title === 'Decisions') {
                        @let di = decision(item.text);
                        <span class="text" data-testid="ri-briefing-decision">{{
                          di.decision
                        }}</span>
                        @if (di.whatWouldChange) {
                          <div class="would" data-testid="ri-briefing-would-change">
                            <strong>What would change this decision:</strong>
                            {{ di.whatWouldChange }}
                          </div>
                        }
                      } @else {
                        <span class="text">{{ item.text }}</span>
                      }
                      <span class="refs">
                        @for (l of item.links; track l) {
                          <app-ri-ref [ref]="l" />
                        }
                      </span>
                    </li>
                  }
                </ul>
              </rk-section>
            } @empty {
              @if (b.status === 'Requested') {
                <rk-state
                  status="empty"
                  [compact]="true"
                  title="Being built"
                  message="The Briefing agent is building it; it appears here when it is delivered."
                />
              }
            }
          </div>
        }

        @if (b.narrative) {
          <details class="panel">
            <summary>Narrative (written by the Briefing agent — untrusted text)</summary>
            <app-ri-transcript
              [text]="b.narrative"
              [allUntrusted]="true"
              untrustedLabel="Narrative written by the Briefing agent — untrusted"
            />
          </details>
        }
      }

      <rk-section
        title="Research loop"
        testId="ri-briefing-loop"
        hint="Investigations by stage and the Director's queue, as the engine reports them now."
        [count]="loop().data?.queue?.length ?? null"
        countNoun="queued investigations"
      >
        @if (loop().status === 'loading') {
          <rk-skeleton shape="table" [count]="4" label="Loading the research loop…" />
        } @else {
          <rk-state [panel]="loop()" emptyText="The loop has not started." (retry)="loadLoop()" />
        }
        @if (loop().data; as l) {
          @if (stages().length) {
            <ul class="bars" aria-label="Investigations by stage" data-testid="ri-briefing-stages">
              @for (s of stages(); track s.stage) {
                <li>
                  <rk-chip [state]="stageState(s.stage)" size="sm" />
                  <span
                    class="bar"
                    [style.width.%]="(s.count / stageMax()) * 100"
                    aria-hidden="true"
                  ></span>
                  <span class="n">{{ s.count }}</span>
                </li>
              }
            </ul>
          }
          @if (l.queue.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Director's queue table"
            >
              <table class="rk-table">
                <caption class="sr-only"> Queue </caption>
                <thead>
                  <tr>
                    <th scope="col">Investigation</th>
                    <th scope="col">Stage</th>
                    <th scope="col">Owner role</th>
                    <th scope="col">Run</th>
                    <th scope="col" class="num">Priority (score)</th>
                    <th scope="col" class="num">Decision value (0–1)</th>
                    <th scope="col">Programme · question</th>
                    <th scope="col">Last finding</th>
                    <th scope="col">Updated (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (i of l.queue; track i.id) {
                    <tr>
                      <th scope="row">
                        <a [routerLink]="['/research-studio/intelligence/investigations', i.id]"
                          >#{{ i.id }} {{ i.title }}</a
                        >
                        @if (i.exploration) {
                          <div><rk-chip tone="info" label="Exploration" size="sm" /></div>
                        }
                      </th>
                      <td><rk-chip [state]="stageState(i.stage)" size="sm" /></td>
                      <td>{{ i.activeRole ?? '—' }}</td>
                      <td>
                        @if (i.activeRunId) {
                          <app-ri-ref kind="run" [id]="i.activeRunId" />
                        } @else {
                          <span class="muted">none running</span>
                        }
                      </td>
                      <td class="num">{{ i.priority.toFixed(2) }}</td>
                      <td class="num">{{ i.decisionValue.toFixed(2) }}</td>
                      <td>
                        @if (i.programmeId) {
                          <app-ri-ref kind="programme" [id]="i.programmeId" />
                        }
                        @if (i.questionId) {
                          <app-ri-ref kind="question" [id]="i.questionId" />
                        }
                        @if (!i.programmeId && !i.questionId) {
                          <span class="muted">—</span>
                        }
                      </td>
                      <td>
                        @if (i.lastFindingId) {
                          <app-ri-ref kind="finding" [id]="i.lastFindingId" />
                          <div class="cell-sub">
                            <rk-chip [state]="evidence(i.lastFindingEvidenceState)" size="sm" />
                          </div>
                        } @else {
                          <span class="muted">none yet</span>
                        }
                      </td>
                      <td class="muted">{{ stamp(i.updatedAtUtc) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      </rk-section>

      <rk-section
        title="Earlier briefings"
        [count]="list().data?.pager?.totalItemCount ?? null"
        countNoun="briefings"
        [flush]="false"
      >
        <div rkToolbar class="filters">
          <label>
            Kind
            <select
              [ngModel]="kind()"
              (ngModelChange)="kind.set($event); page.set(1); loadList(); syncUrl()"
              data-testid="ri-briefing-kind"
            >
              <option value="">All</option>
              <option value="Daily">Daily</option>
              <option value="OnDemand">On demand</option>
            </select>
          </label>
          <label class="row">
            <input
              type="checkbox"
              [ngModel]="unacknowledged()"
              (ngModelChange)="unacknowledged.set($event); page.set(1); loadList(); syncUrl()"
              data-testid="ri-briefing-unack"
            />
            Not acknowledged only
          </label>
        </div>
        @if (list().status === 'loading') {
          <rk-skeleton shape="table" [count]="5" label="Loading earlier briefings…" />
        } @else {
          <rk-state [panel]="list()" emptyText="No briefings match." (retry)="loadList()" />
        }
        @if (list().data; as pg) {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Earlier briefings table"
          >
            <table class="rk-table" data-testid="ri-briefing-list">
              <caption class="sr-only"> Earlier briefings </caption>
              <thead>
                <tr>
                  <th scope="col">Date (local)</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Status</th>
                  <th scope="col" class="num">Items</th>
                  <th scope="col">Summary</th>
                  <th scope="col">Acknowledged (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (r of pg.data; track r.id) {
                  <tr [attr.data-testid]="'ri-briefing-row-' + r.id">
                    <th scope="row">
                      <button
                        type="button"
                        class="link-btn"
                        [attr.aria-current]="shown()?.id === r.id ? 'true' : null"
                        (click)="open(r.id)"
                      >
                        {{ r.localDate }}
                      </button>
                      <div class="cell-sub">{{ r.timeZoneId }}</div>
                    </th>
                    <td>{{ r.kind === 'OnDemand' ? 'On demand' : r.kind }}</td>
                    <td><rk-chip [state]="briefingState(r.status)" size="sm" /></td>
                    <td class="num">{{ r.itemCount }}</td>
                    <td class="clip">
                      {{
                        r.status === 'Failed'
                          ? 'Failed' + (r.failureReason ? ': ' + r.failureReason : '')
                          : r.nothingMaterial
                            ? 'Nothing material changed'
                            : r.summary
                      }}
                    </td>
                    <td>
                      @if (r.acknowledgedAtUtc) {
                        {{ stamp(r.acknowledgedAtUtc) }}
                        @if (r.acknowledgedBy) {
                          <div class="cell-sub">by {{ r.acknowledgedBy }}</div>
                        }
                      } @else {
                        <span class="muted">not yet</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <app-ri-pager
            [page]="page()"
            [size]="pageSize"
            [shown]="pg.data.length"
            [total]="pg.pager.totalItemCount"
            label="Earlier briefings pages"
            (go)="go($event)"
          />
        }
      </rk-section>

      <ng-container rkRail>
        <app-ri-rail
          [related]="related()"
          [hints]="hints()"
          [provenance]="provenance()"
          testIdPrefix="ri-briefing-rail"
        />
      </ng-container>
    </rk-page-shell>
  `,
})
export class RiBriefingPageComponent implements OnInit {
  private readonly api = inject(RiAgentsApiService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly pageSize = PAGE;

  readonly state = signal<PanelState<ResearchBriefing>>(IDLE);
  readonly latest = signal<ResearchBriefing | null>(null);
  readonly selected = signal<ResearchBriefing | null>(null);
  readonly shown = computed(() => this.selected() ?? this.latest());
  readonly isLatest = computed(() => !this.selected() || this.selected()?.id === this.latest()?.id);
  readonly headline = computed(() => {
    const b = this.shown();
    return b ? briefingHeadline(b) : { tone: 'muted' as const, text: '' };
  });
  readonly loading = signal(false);
  readonly requesting = signal(false);
  readonly acking = signal(false);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  /** A quiet refresh that failed while data stayed on screen. */
  readonly staleMessage = signal<string | null>(null);

  readonly loop = signal<PanelState<ResearchLoopStatus>>(IDLE);
  readonly loopReadAt = signal<string | null | undefined>(undefined);
  readonly stages = computed(() => stageEntries(this.loop().data?.byStage));
  readonly stageMax = computed(() => Math.max(1, ...this.stages().map((s) => s.count)));

  readonly list = signal<PanelState<PagedData<ResearchBriefing>>>(IDLE);
  readonly kind = signal('');
  readonly unacknowledged = signal(false);
  readonly page = signal(1);

  readonly eyebrow = computed(() => {
    const b = this.shown();
    if (!b) return 'Research Intelligence · briefing';
    return `Briefing #${b.id} · ${b.kind === 'OnDemand' ? 'on demand' : 'daily'} · ${b.localDate} (${b.timeZoneId})`;
  });

  readonly statusState = computed<RkState>(() => this.briefingState(this.shown()?.status ?? null));

  readonly facts = computed<RkFact[]>(() => {
    const b = this.shown();
    if (!b) return [];
    return [
      {
        label: 'Period (UTC)',
        value: `${utcStamp(b.periodStartUtc)} – ${utcStamp(b.periodEndUtc)}`,
        wide: true,
      },
      {
        label: 'Delivered',
        value: b.deliveredAtUtc ? utcStamp(b.deliveredAtUtc) : null,
        aside: b.deliveredVia ? `via ${b.deliveredVia}` : undefined,
        empty: b.status === 'Requested' ? 'not yet' : 'not recorded',
      },
      { label: 'Items', value: b.itemCount, unit: b.itemCount === 1 ? 'item' : 'items' },
      { label: 'Time zone', value: b.timeZoneId },
      { label: 'Record version', value: `v${b.version}`, mono: true },
      ...(b.failureReason
        ? [{ label: 'Failure reason', value: b.failureReason, wide: true } as RkFact]
        : []),
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const l = this.loop().data;
    if (!l) return [];
    const open = this.stages()
      .filter((s) => s.stage !== 'Closed' && s.stage !== 'Stopped')
      .reduce((n, s) => n + s.count, 0);
    return [
      {
        label: 'Open blocking objections',
        value: l.openBlockingObjections,
        caption: 'objections visible to you',
        tone: l.openBlockingObjections > 0 ? 'bad' : undefined,
        testId: 'ri-briefing-blocking',
      },
      {
        label: 'Pending triggers',
        value: l.pendingTriggers,
        caption: 'waiting to start or reopen work',
        tone: l.pendingTriggers > 0 ? 'warn' : undefined,
      },
      {
        label: 'Open confirmation requests',
        value: l.openConfirmationRequests,
        caption: 'see Autonomous deployment',
        tone: l.openConfirmationRequests > 0 ? 'info' : undefined,
      },
      {
        label: 'Investigations open',
        value: open,
        caption: 'all stages except closed / stopped',
      },
      {
        label: 'Queue',
        value: l.queue.length,
        unit: l.queue.length === 1 ? 'investigation' : 'investigations',
        caption: "in the Director's queue",
      },
      {
        label: "Director's last ranking",
        value: l.latestRankingAtUtc ? age(l.latestRankingAtUtc) : null,
        caption: l.latestRankingAtUtc ? utcStamp(l.latestRankingAtUtc) : 'not ranked yet',
        testId: 'ri-briefing-ranking',
      },
    ];
  });

  /** The records the shown briefing links to, most mentioned first (≤ 8). */
  readonly related = computed<RiRelated[]>(() => {
    const b = this.shown();
    const counts = new Map<string, number>();
    for (const s of b?.sections ?? [])
      for (const i of s.items) for (const l of i.links) counts.set(l, (counts.get(l) ?? 0) + 1);
    const rows: RiRelated[] = [];
    for (const [ref, n] of [...counts.entries()].sort((a, c) => c[1] - a[1]).slice(0, 8)) {
      const r = riRef(ref);
      if (!r) continue;
      rows.push({
        kind: r.kind,
        label: r.id,
        route: r.route,
        query: r.query,
        aside: n > 1 ? `${n} items` : undefined,
      });
    }
    rows.push({
      kind: 'Autonomous deployment',
      label: 'Confirmations & handoffs',
      route: ['/research-studio/intelligence/deployment'],
    });
    rows.push({
      kind: 'Agent proposals',
      label: 'Proposals',
      route: ['/research-studio/intelligence/proposals'],
    });
    return rows;
  });

  readonly hints = computed<RiHint[]>(() => {
    const b = this.shown();
    const l = this.loop().data;
    const out: RiHint[] = [];
    if (b?.status === 'Failed')
      out.push({
        tone: 'bad',
        text: `This briefing failed${b.failureReason ? `: ${b.failureReason}` : ''}. Research itself is unaffected.`,
      });
    if (l && l.openBlockingObjections > 0)
      out.push({
        tone: 'bad',
        text: `${count(l.openBlockingObjections, 'blocking objection')} open across the loop; the objection register on each investigation is the authority.`,
      });
    if (b && b.status === 'Delivered' && !b.acknowledgedAtUtc)
      out.push({
        tone: 'neutral',
        text: 'Not acknowledged — optional; nothing waits for it.',
      });
    if (b && b.nothingMaterial)
      out.push({ tone: 'ok', text: 'Nothing material changed in this period.' });
    else if (b?.sections?.length)
      out.push({
        tone: rkToneOf(this.headline().tone),
        text: `${count(b.itemCount, 'item')} across ${count(b.sections.length, 'section')}.`,
      });
    return out.slice(0, 3);
  });

  readonly provenance = computed(() => {
    const b = this.shown();
    if (!b) return [];
    return [
      { key: 'record', label: `#${b.id}`, mono: true },
      { key: 'v', label: b.version, mono: true },
      { key: 'kind', label: b.kind === 'OnDemand' ? 'on demand' : 'daily' },
      ...(b.deliveredVia ? [{ key: 'via', label: b.deliveredVia }] : []),
    ];
  });

  ngOnInit(): void {
    const q = this.route.snapshot.queryParams;
    this.kind.set(readStr(q, 'kind'));
    this.unacknowledged.set(readStr(q, 'unack') === 'true');
    this.page.set(readInt(q, 'page', 1) ?? 1);
    const briefing = readInt(q, 'briefing');
    this.loadAll();
    if (briefing) this.open(briefing, false);
    if (this.activity) {
      const sub = this.activity.changes('briefing').subscribe(() => {
        if (!this.loading()) this.loadAll(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  briefingState(status: string | null): RkState {
    return riState('briefing', status);
  }

  stageState(stage: string): RkState {
    return riState('stage', stage);
  }

  evidence(state: string | null): RkState {
    return riState('evidence', state);
  }

  /** RI-10 Decisions item: the decision apart from "what would change this decision". */
  decision(text: string) {
    return decisionItem(text);
  }

  /** Filters, page and the opened briefing live in the URL (no history entry). */
  syncUrl(): void {
    const sel = this.selected();
    writeQuery(this.router, this.route, {
      kind: this.kind() || null,
      unack: this.unacknowledged() ? 'true' : null,
      page: this.page() > 1 ? this.page() : null,
      briefing: sel && sel.id !== this.latest()?.id ? sel.id : null,
    });
  }

  loadAll(quiet = false): void {
    if (!quiet) this.staleMessage.set(null);
    this.loadLatest(quiet);
    this.loadLoop(quiet);
    this.loadList(quiet);
  }

  private stale(message: string | null): void {
    this.staleMessage.set(message ?? 'The engine did not answer.');
  }

  loadLatest(quiet = false): void {
    this.loading.set(true);
    if (!quiet || !this.latest()) this.state.set(LOADING);
    this.api.latestBriefing().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.setLatest(r, quiet);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        const s = failureState<ResearchBriefing>(e, 'The briefing could not be read.');
        if (quiet && this.latest()) {
          if (s.status !== 'notFound') this.stale(s.message);
          return;
        }
        // `-14` "No briefing yet" (HTTP 404 with the envelope) is a successful read with nothing in it.
        this.state.set(
          s.status === 'notFound' ? { status: 'empty', data: null, message: null } : s,
        );
      },
    });
  }

  private setLatest(r: ResponseData<ResearchBriefing>, quiet: boolean): void {
    const s = envelopeState(r, 'The briefing could not be read.');
    if (s.status === 'notFound') {
      this.latest.set(null);
      this.state.set({ status: 'empty', data: null, message: null });
      return;
    }
    if (quiet && s.status !== 'ready' && this.latest()) {
      this.stale(s.message);
      return;
    }
    this.latest.set(s.data);
    // The current briefing is shown by the page itself (the panel state only renders the non-ready states).
    this.state.set(s.status === 'ready' ? { status: 'idle', data: null, message: null } : s);
  }

  loadLoop(quiet = false): void {
    if (!quiet || !this.loop().data) this.loop.set(LOADING);
    this.api.loopStatus().subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The loop status could not be read.');
        if (quiet && s.status !== 'ready' && this.loop().data) {
          this.stale(s.message);
          return;
        }
        this.loop.set(s);
        this.loopReadAt.set(new Date().toISOString());
      },
      error: (e: unknown) => {
        const s = failureState<ResearchLoopStatus>(e, 'The loop status could not be read.');
        if (quiet && this.loop().data) {
          this.stale(s.message);
          return;
        }
        this.loop.set(s);
      },
    });
  }

  loadList(quiet = false): void {
    if (!quiet || !this.list().data) this.list.set(LOADING);
    this.api
      .briefings({
        kind: this.kind() || null,
        unacknowledged: this.unacknowledged() ? true : null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          const s = envelopeState(r, 'The briefings could not be read.', (d) => !d.data?.length);
          if (quiet && s.status !== 'ready' && this.list().data) {
            if (s.status !== 'empty') this.stale(s.message);
            return;
          }
          this.list.set(s);
        },
        error: (e: unknown) => {
          const s = failureState<PagedData<ResearchBriefing>>(
            e,
            'The briefings could not be read.',
          );
          if (quiet && this.list().data) {
            this.stale(s.message);
            return;
          }
          this.list.set(s);
        },
      });
  }

  go(p: number): void {
    this.page.set(p);
    this.loadList();
    this.syncUrl();
  }

  open(id: number, sync = true): void {
    if (id === this.latest()?.id) {
      this.selected.set(null);
      if (sync) this.syncUrl();
      return;
    }
    this.api.briefing(id).subscribe({
      next: (r) => {
        if (r.status && r.data) {
          this.selected.set(r.data);
          if (sync) this.syncUrl();
        } else
          this.notice.set({ tone: 'bad', text: r.message ?? 'The briefing could not be read.' });
      },
      error: (e: unknown) =>
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The briefing could not be read.').message,
        }),
    });
  }

  backToLatest(): void {
    this.selected.set(null);
    this.syncUrl();
  }

  acknowledge(b: ResearchBriefing): void {
    this.acking.set(true);
    this.api.acknowledgeBriefing(b.id).subscribe({
      next: (r) => {
        this.acking.set(false);
        if (!r.status || !r.data) {
          this.notice.set({ tone: 'bad', text: r.message ?? 'The acknowledgement was refused.' });
          return;
        }
        this.replace(r.data);
        this.loadList(true);
      },
      error: (e: unknown) => {
        this.acking.set(false);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The acknowledgement was refused.').message,
        });
      },
    });
  }

  /** Confirmed first (it spends LLM budget — coordinator decision 2026-12-22). */
  requestNow(): void {
    this.requesting.set(true);
    this.api.requestBriefing().subscribe({
      next: (r) => {
        this.requesting.set(false);
        if (!r.status || !r.data) {
          this.notice.set({ tone: 'bad', text: r.message ?? 'The briefing request was refused.' });
          return;
        }
        this.selected.set(r.data);
        this.notice.set({
          tone: 'ok',
          text: `Briefing #${r.data.id} ${r.data.status === 'Requested' ? 'requested — it appears here when it is built' : r.data.status.toLowerCase()}.`,
        });
        this.loadList(true);
      },
      error: (e: unknown) => {
        this.requesting.set(false);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The briefing request was refused.').message,
        });
      },
    });
  }

  private replace(b: ResearchBriefing): void {
    if (this.latest()?.id === b.id) this.latest.set(b);
    if (this.selected()?.id === b.id) this.selected.set(b);
  }
}
