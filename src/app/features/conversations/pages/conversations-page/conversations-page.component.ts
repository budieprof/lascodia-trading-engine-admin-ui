import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { conversationsOverview } from './conversations-overview.logic';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { AnalysisChatComponent } from '@shared/components/analysis-chat/analysis-chat.component';
import {
  SpotRecChartComponent,
  type SpotRecChartRec,
  type SpotRecChartMarker,
} from '@shared/components/spot-rec-chart/spot-rec-chart.component';
import {
  RecFileEditorComponent,
  type RecFileOverrides,
  type RecFileSeed,
} from '@shared/components/rec-file-editor/rec-file-editor.component';
import { MarketDataService } from '@core/services/market-data.service';
import { AlgoEngineerService } from '@core/services/algo-engineer.service';
import { WireService } from '@core/services/wire.service';
import { NotificationService } from '@core/notifications/notification.service';
import { CurrencyPairsService } from '@core/services/currency-pairs.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import { isRunLive, runStatusLabel } from '@shared/components/engineer-chat/engineer-turns';
import type {
  AnalysisConversationSummaryDto,
  AnalysisConversationDetailDto,
  AnalysisFiledSignalDto,
  AnalysisParkedRecDto,
  ConversationChainNodeDto,
  MarketAnalysisRecommendationDto,
  ResponseData,
} from '@core/api/api.types';
import type { Observable } from 'rxjs';

/** Analysis types the New-analysis launcher supports (spot + directed
 *  limit/stop proposals + the longer-horizon macro brief + the two agents: an algo-engineer
 *  work order and a Wire market-intelligence briefing). */
type AnalysisMode =
  'spot' | 'limitBuy' | 'limitSell' | 'stopBuy' | 'stopSell' | 'macro' | 'engineer' | 'wire';

/** The agent modes — they take a free-text instruction instead of a symbol/timeframe, and launch a
 *  background run on a host service rather than returning an analysis inline. */
const AGENT_MODES: ReadonlySet<AnalysisMode> = new Set<AnalysisMode>(['engineer', 'wire']);

/**
 * ChatGPT-style full-page conversation view. Every LLM analysis is a resumable
 * conversation: the left rail lists them (newest first, searchable), and the
 * main pane opens the analysis brief + the full follow-up thread (tools,
 * actions, monitors) via the shared `<app-analysis-chat>`. "New analysis" runs
 * a fresh spot analysis, which becomes a new conversation.
 */
@Component({
  selector: 'app-conversations-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // A full-height page (LayoutComponent lays .content out as a column for it): the two panes
  // take what the header leaves instead of `100vh − 250px`, which overshot by ~23px and
  // scrolled the whole page under a list that scrolls on its own.
  host: { class: 'fill-height' },
  imports: [
    DatePipe,
    DecimalPipe,
    FormsModule,
    RelativeTimePipe,
    PageHeaderComponent,
    AnalysisChatComponent,
    SpotRecChartComponent,
    RecFileEditorComponent,
  ],
  template: `
    <div class="page">
      <app-page-header
        title="Conversations"
        subtitle="Every LLM analysis is a resumable thread — ask follow-ups, pull live data, set monitors, or file a signal"
      >
        <span class="conv-count muted">
          {{ totalItems() | number }} conversation{{ totalItems() === 1 ? '' : 's' }}
        </span>
      </app-page-header>
      <div class="conv-page">
        <!-- ── Left rail: conversation list ── -->
        <aside class="conv-list">
          <div class="conv-list-head">
            @if (!newOpen()) {
              <button type="button" class="new-btn" (click)="newOpen.set(true)">
                + New analysis
              </button>
            } @else {
              <form class="new-form" (submit)="runNew($event)">
                <select class="new-mode" [(ngModel)]="newMode" name="mode" [disabled]="running()">
                  @for (m of analysisModes; track m.value) {
                    <option [value]="m.value">{{ m.label }}</option>
                  }
                </select>
                @if (isAgentMode) {
                  <textarea
                    class="new-instruction"
                    [(ngModel)]="newInstruction"
                    name="instr"
                    rows="3"
                    [disabled]="running()"
                    [placeholder]="instructionPlaceholder"
                  ></textarea>
                  @if (newMode === 'engineer') {
                    <div class="new-order-opts">
                      <label
                        class="new-budget"
                        title="Spend cap for this order. Leave empty for the algo-engineer's default."
                      >
                        <span>Budget (USD)</span>
                        <input
                          type="number"
                          min="0.01"
                          step="0.5"
                          inputmode="decimal"
                          placeholder="default"
                          [(ngModel)]="newBudgetUsd"
                          name="budget"
                          [disabled]="running()"
                        />
                      </label>
                      <label
                        class="new-readonly"
                        title="The agent may investigate and propose, but not change anything live"
                      >
                        <input
                          type="checkbox"
                          [(ngModel)]="newReadOnly"
                          name="readOnly"
                          [disabled]="running()"
                        />
                        Read-only for this order
                      </label>
                    </div>
                  }
                } @else {
                  <select
                    class="new-symbol"
                    [(ngModel)]="newSymbol"
                    name="sym"
                    [disabled]="running() || symbols().length === 0"
                  >
                    @if (symbols().length === 0) {
                      <option value="" disabled>Loading symbols…</option>
                    } @else {
                      <option value="" disabled>Symbol…</option>
                      @for (s of symbols(); track s) {
                        <option [value]="s">{{ s }}</option>
                      }
                    }
                  </select>
                  <select
                    class="new-tf"
                    [(ngModel)]="newTimeframe"
                    name="tf"
                    [disabled]="running() || newMode === 'macro'"
                    [title]="newMode === 'macro' ? 'Macro analysis always anchors on D1' : ''"
                  >
                    @for (tf of timeframes; track tf) {
                      <option [value]="tf">{{ tf }}</option>
                    }
                  </select>
                }
                <div class="new-actions">
                  <button
                    type="submit"
                    class="new-run"
                    [disabled]="!canRunNew()"
                    [title]="runBlockedReason()"
                  >
                    {{ runLabel() }}
                  </button>
                  <button
                    type="button"
                    class="new-cancel"
                    [disabled]="running()"
                    (click)="closeNew()"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            }

            <input
              class="conv-search"
              placeholder="Search symbol, #id, or signal:id…"
              title="Symbol (EURUSD) · a number or #id matches both a conversation id and a signal id (labelled) · force one with signal:8566 or conv:19120"
              [value]="search()"
              (input)="onSearch($event)"
            />

            <!-- Thirteen chips in one hidden-scrollbar row: the fade says there are more, and
                 a mouse wheel scrolls it (a vertical wheel could not reach "Assistant" on). -->
            <div
              class="conv-kinds"
              role="group"
              aria-label="Filter by conversation type"
              [class.more-right]="!kindsAtEnd()"
              (scroll)="onKindsScroll($event)"
              (wheel)="onKindsWheel($event)"
            >
              @for (k of kindFilters; track k.value) {
                <button
                  type="button"
                  class="kind-chip"
                  [class.active]="kindFilter() === k.value"
                  [attr.data-kind]="k.value || null"
                  [title]="
                    k.value
                      ? 'Show only ' + k.label + ' conversations'
                      : 'Show all conversation types'
                  "
                  (click)="setKind(k.value)"
                >
                  {{ k.label }}
                </button>
              }
            </div>
          </div>

          <div class="conv-items">
            @for (c of conversations(); track c.llmInvocationId) {
              <button
                type="button"
                class="conv-item"
                [class.active]="selectedId() === c.llmInvocationId"
                (click)="select(c)"
              >
                <div class="conv-item-top">
                  @if (isRunLive(c.runStatus)) {
                    <span
                      class="run-dot"
                      [attr.data-status]="c.runStatus"
                      [title]="'Algo-engineer: ' + runStatusLabel(c.runStatus)"
                      [attr.aria-label]="'Algo-engineer: ' + runStatusLabel(c.runStatus)"
                    ></span>
                  }
                  <span class="conv-kind" [attr.data-kind]="c.kind">{{ c.kind }}</span>
                  <span class="conv-sym">{{ conversationTitle(c) }}</span>
                  <span class="conv-time">{{ c.lastActivityAtUtc | relativeTime }}</span>
                </div>
                @if (c.matchReason) {
                  <div class="conv-match">{{ c.matchReason }}</div>
                }
                <div class="conv-preview">{{ c.preview }}</div>
                @if (c.followUpCount > 0 || c.activeMonitorCount > 0) {
                  <div class="conv-badges">
                    @if (c.followUpCount > 0) {
                      <span class="badge">💬 {{ c.followUpCount }}</span>
                    }
                    @if (c.activeMonitorCount > 0) {
                      <span class="badge mon">👁 {{ c.activeMonitorCount }}</span>
                    }
                  </div>
                }
              </button>
            } @empty {
              @if (!listError()) {
                <div class="conv-empty">
                  {{ loading() ? 'Loading…' : 'No conversations yet — run a new analysis.' }}
                </div>
              }
            }
            @if (listError(); as le) {
              <div class="conv-empty conv-error" role="alert">
                Could not load conversations — {{ le }}
              </div>
            }

            @if (hasMore()) {
              <button type="button" class="load-more" [disabled]="loading()" (click)="loadMore()">
                {{ loading() ? 'Loading…' : 'Load more' }}
              </button>
            }
          </div>
        </aside>

        <!-- ── Main pane: the conversation ── -->
        <main class="conv-main">
          @if (selectedId(); as id) {
            @if (detail(); as d) {
              <header class="conv-header">
                <span class="conv-kind" [attr.data-kind]="d.kind">{{ d.kind }}</span>
                <strong>{{ conversationTitle(d) }}</strong>
                <span class="muted">{{ d.model }} · {{ d.invokedAt | date: 'MMM d, HH:mm' }}</span>
                <button
                  type="button"
                  class="conv-id"
                  (click)="copyId(id)"
                  [title]="copiedId() === id ? 'Copied' : 'Copy conversation ID'"
                >
                  #{{ id }} <span class="conv-id-copy">{{ copiedId() === id ? '✓' : '⧉' }}</span>
                </button>
              </header>

              <!-- Provenance chain. A monitor-driven review used to render as an island: it
                   names its origin in prose ("View #903 was written at 12:23Z") while nothing
                   let the reader get there. Steps that ARE conversations are clickable; a
                   monitor or a fire is a record, shown but inert. -->
              @if (d.chain?.length) {
                <nav class="conv-chain" aria-label="Conversation history">
                  <ol>
                    @for (n of d.chain; track $index) {
                      <li
                        class="chain-node"
                        [attr.data-kind]="n.kind"
                        [class.is-current]="n.isCurrent"
                        [class.is-link]="!n.isCurrent && !!n.llmInvocationId"
                      >
                        <button
                          type="button"
                          (click)="openChainNode(n)"
                          [disabled]="n.isCurrent || !n.llmInvocationId"
                          [title]="n.detail ?? n.label"
                        >
                          <span class="chain-kind">{{ n.kind }}</span>
                          <span class="chain-label">{{ n.label }}</span>
                          @if (n.atUtc) {
                            <span class="chain-at">{{ n.atUtc | date: 'MMM d, HH:mm' }}</span>
                          }
                        </button>
                        @if (n.detail) {
                          <p class="chain-detail">{{ n.detail }}</p>
                        }
                      </li>
                    }
                  </ol>
                </nav>
              }
            } @else if (detailLoading()) {
              <header class="conv-header"><span class="spinner"></span> Loading…</header>
            }
            @if (detail(); as d) {
              @if (chartRecs().length > 0) {
                <div class="conv-recs">
                  <div class="rec-controls">
                    <div class="rec-seg">
                      <span class="rec-lbl">TF</span>
                      @for (tf of chartTimeframes; track tf) {
                        <button
                          type="button"
                          [class.active]="chartTf() === tf"
                          (click)="chartTf.set(tf)"
                        >
                          {{ tf }}
                        </button>
                      }
                    </div>
                    <div class="rec-seg">
                      <span class="rec-lbl">Bars</span>
                      @for (n of barCountOptions; track n) {
                        <button
                          type="button"
                          [class.active]="chartBars() === n"
                          (click)="chartBars.set(n)"
                        >
                          {{ n }}
                        </button>
                      }
                    </div>
                  </div>
                  <app-spot-rec-chart
                    [symbol]="d.symbol"
                    [timeframe]="chartTf()"
                    [asOfUtc]="d.chartAsOfUtc ?? d.invokedAt"
                    [recommendations]="chartRecs()"
                    [historyBars]="chartBars()"
                    [fullWidthLevels]="true"
                    [collapsible]="true"
                    [live]="!d.chartAsOfUtc"
                    [fillMarker]="chartFillMarker()"
                    [exitMarker]="chartExitMarker()"
                  >
                    <div legendActions class="rec-signals">
                      @for (item of actionableRecs(); track item.index) {
                        <span class="rs-conf" [title]="'Model confidence for this recommendation'"
                          >{{ item.r.action }} · conf
                          {{ confPct(item.r) === null ? '—' : confPct(item.r) + '%' }}</span
                        >
                        @if (filedFor(item.r); as f) {
                          <span class="rs-filed" [attr.data-status]="f.status.toLowerCase()"
                            >✓ Signal #{{ f.signalId }} · {{ f.status }}</span
                          >
                        } @else if (parkedFor(item.r); as p) {
                          <span class="rs-parked" [attr.data-state]="p.state.toLowerCase()"
                            >📥 Parked #{{ p.pendingRecId }} · {{ p.state }}
                            @if (p.terminalReason) {
                              · {{ p.terminalReason }}
                            } @else {
                              · until {{ p.parkExpiresAt | date: 'HH:mm' }}
                            }
                            @if (p.resultingTradeSignalId) {
                              · → Signal #{{ p.resultingTradeSignalId }}
                            }
                          </span>
                        } @else {
                          <button
                            type="button"
                            class="rs-create"
                            [class.active]="editingIndex() === item.index"
                            [disabled]="creatingIndex() !== null"
                            (click)="toggleRecEditor(item.index)"
                          >
                            {{ creatingIndex() === item.index ? 'Creating…' : '⚡ Create signal' }}
                          </button>
                        }
                      }
                    </div>
                  </app-spot-rec-chart>

                  <!-- The editor sits below the chart rather than inside the
                       legend strip: the legend is a one-line summary, and a form
                       crammed into it would push the chart controls off-screen. -->
                  @if (editingRec(); as er) {
                    <app-rec-file-editor
                      [seed]="er.seed"
                      [busy]="creatingIndex() === er.index"
                      [error]="createError()"
                      (filed)="createSignal(er.index, $event)"
                      (cancelled)="closeRecEditor()"
                    />
                  }
                </div>
              }
            }
            <div class="conv-chat">
              <app-analysis-chat
                [llmInvocationId]="id"
                [opener]="openerText()"
                [openerAt]="detail()?.invokedAt ?? null"
                [fillHeight]="true"
                [kind]="selectedKind()"
              />
            </div>
          } @else {
            <div class="conv-placeholder">
              @let ov = overview();
              @if (ov.sample > 0) {
                <div class="ov">
                  <h3 class="ov-title">Your recent conversations</h3>
                  <p class="muted ov-sub">
                    Pick one on the left to resume it, or start a new analysis. Figures below cover
                    the {{ ov.sample }} most recent{{ kindFilter() ? ' of this kind' : '' }} of
                    {{ totalItems() | number }}.
                  </p>
                  <div class="ov-tiles">
                    <div class="ov-tile">
                      <span class="ov-num">{{ totalItems() | number }}</span><span class="ov-lbl"
                        >conversations</span
                      >
                    </div>
                    <div class="ov-tile">
                      <span class="ov-num">{{ ov.followUps | number }}</span><span class="ov-lbl"
                        >follow-up turns</span
                      >
                    </div>
                    <div class="ov-tile">
                      <span class="ov-num">{{ ov.activeMonitors }}</span><span class="ov-lbl"
                        >live monitors on {{ ov.withMonitors }} thread(s)</span
                      >
                    </div>
                    <div class="ov-tile">
                      <span class="ov-num">{{ ov.symbols }}</span><span class="ov-lbl"
                        >symbols</span
                      >
                    </div>
                  </div>
                  <div class="ov-kinds" aria-label="Conversations by kind">
                    @for (k of ov.byKind; track k.kind) {
                      <div class="ov-kind">
                        <span class="ov-kind-name">{{ k.kind }}</span>
                        <span class="ov-bar"><span [style.width.%]="k.pct"></span></span>
                        <span class="ov-kind-n">{{ k.count }}</span>
                      </div>
                    }
                  </div>
                  <h4 class="ov-h">Resume</h4>
                  <ul class="ov-resume">
                    @for (c of ov.resume; track c.llmInvocationId) {
                      <li>
                        <button type="button" (click)="select(c)">
                          <span class="ov-r-head"
                            ><strong>{{
                              c.symbol !== '—' ? c.symbol + ' ' + c.timeframe : c.kind
                            }}</strong>
                            <span class="muted"
                              >#{{ c.llmInvocationId }} ·
                              {{ c.lastActivityAtUtc | date: 'MMM d, HH:mm' }}</span
                            ></span
                          >
                          <span class="ov-r-body muted">{{ c.preview || c.kind }}</span>
                          @if (c.activeMonitorCount > 0) {
                            <span class="ov-r-mon">{{ c.activeMonitorCount }} live monitor(s)</span>
                          }
                        </button>
                      </li>
                    }
                  </ul>
                </div>
              } @else {
                <div class="placeholder-inner">
                  <div class="placeholder-emoji">💬</div>
                  <p>Select a conversation to resume it, or run a new analysis.</p>
                  <p class="muted">
                    Every LLM analysis is a conversation — ask follow-ups, pull live data, or set up
                    monitors, and pick it back up any time.
                  </p>
                </div>
              }
            </div>
          }
        </main>
      </div>
    </div>
  `,
  styles: [
    `
      /* Full height, with the panes OUT of flow as the chart page's are. In flow, the list's rows
         were the page's intrinsic height, and the shell's column (.content, then .layout) grew to
         it: the page ran to ~3000px and the list never scrolled inside its pane. */
      :host {
        display: block;
        position: relative;
        height: 100%;
        min-height: 580px;
      }
      .page {
        position: absolute;
        inset: 0;
        padding: var(--space-2) 0;
        display: flex;
        flex-direction: column;
      }
      .conv-count {
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      /* Header block (~100px) sits above the two panes; the panes fill the
         rest of the page so the thread scrolls inside, not the page. */
      .conv-page {
        display: flex;
        gap: var(--space-4);
        flex: 1;
        min-height: 0;
      }
      .conv-list {
        flex: none;
        width: 320px;
        display: flex;
        flex-direction: column;
        border: 1px solid var(--border);
        border-radius: var(--radius-md, 10px);
        background: var(--bg-secondary);
        overflow: hidden;
      }
      .conv-list-head {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        padding: var(--space-3);
        border-bottom: 1px solid var(--border);
      }
      .new-btn,
      .new-run,
      .new-cancel,
      .load-more {
        font: inherit;
        cursor: pointer;
        border-radius: var(--radius-sm);
      }
      .new-btn {
        padding: 8px 12px;
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        border: 1px solid var(--accent);
        background: var(--accent);
        color: #fff;
      }
      .new-form {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .new-symbol,
      .new-tf,
      .new-mode,
      .new-instruction,
      .conv-search {
        font: inherit;
        font-size: var(--text-sm);
        padding: 6px 9px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        color: var(--text-primary);
      }
      .new-instruction {
        resize: vertical;
        min-height: 60px;
        line-height: 1.4;
      }
      .new-order-opts {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px 12px;
        font-size: var(--text-xs);
        color: var(--text-secondary);
      }
      .new-budget {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .new-budget input {
        width: 80px;
        font: inherit;
        padding: 4px 7px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        color: var(--text-primary);
      }
      .new-readonly {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        cursor: pointer;
      }
      /* One scrollable row: ten chips wrapped onto two ragged lines in a
         320px rail. Horizontal scroll with the bar hidden keeps the rail
         compact; the active chip is still reachable by scrolling. */
      .conv-kinds {
        display: flex;
        flex-wrap: nowrap;
        gap: 4px;
        margin-top: 6px;
        overflow-x: auto;
        scrollbar-width: none;
        padding-bottom: 2px;
      }
      .conv-kinds::-webkit-scrollbar {
        display: none;
      }
      .conv-kinds.more-right {
        mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent);
      }
      .kind-chip {
        flex-shrink: 0;
        font: inherit;
        font-size: var(--text-xs);
        line-height: 1;
        padding: 4px 8px;
        border: 1px solid var(--border);
        border-radius: 999px;
        background: var(--bg-primary);
        color: var(--text-secondary);
        cursor: pointer;
      }
      .kind-chip:hover {
        border-color: var(--accent);
        color: var(--text-primary);
      }
      .kind-chip.active {
        background: var(--accent);
        border-color: var(--accent);
        color: #fff;
      }
      .new-actions {
        display: flex;
        gap: 6px;
      }
      .new-run {
        flex: 1;
        padding: 6px 10px;
        border: 1px solid var(--accent);
        background: var(--accent);
        color: #fff;
        font-size: var(--text-xs);
      }
      .new-cancel {
        padding: 6px 10px;
        border: 1px solid var(--border);
        background: var(--bg-primary);
        color: var(--text-secondary);
        font-size: var(--text-xs);
      }
      .new-run:disabled,
      .new-cancel:disabled,
      .load-more:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .conv-items {
        flex: 1;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
      }
      .conv-item {
        text-align: left;
        font: inherit;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        gap: 3px;
        padding: var(--space-3);
        border: none;
        border-bottom: 1px solid var(--border);
        border-left: 3px solid transparent;
        background: transparent;
        color: inherit;
      }
      .conv-item:hover {
        background: var(--bg-tertiary);
      }
      .conv-item.active {
        background: var(--bg-tertiary);
        border-left-color: var(--accent);
      }
      .conv-item-top {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .conv-sym {
        font-weight: var(--font-semibold);
        font-size: var(--text-sm);
      }
      .conv-time {
        margin-left: auto;
        font-size: 10px;
        color: var(--text-tertiary);
        white-space: nowrap;
      }
      /* An agent run is alive on this conversation. Pulses while the agent works; steady amber
         when it waits on the operator; steady green while it only watches. */
      .run-dot {
        flex: none;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--accent);
      }
      .run-dot[data-status='Working'] {
        animation: conv-run-pulse 1.2s ease-in-out infinite;
      }
      .run-dot[data-status='WaitingForOperator'] {
        background: var(--warning);
      }
      .run-dot[data-status='Watching'] {
        background: var(--profit);
      }
      @keyframes conv-run-pulse {
        50% {
          opacity: 0.35;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .run-dot[data-status='Working'] {
          animation: none;
        }
      }
      .conv-kind {
        font-size: 9px;
        font-weight: var(--font-bold);
        text-transform: uppercase;
        letter-spacing: 0.03em;
        padding: 1px 6px;
        border-radius: var(--radius-full);
        background: var(--bg-tertiary);
        color: var(--text-secondary);
      }
      .conv-kind[data-kind='Spot'] {
        background: rgba(59, 130, 246, 0.15);
        color: #2563eb;
      }
      .conv-kind[data-kind='Macro'] {
        background: rgba(139, 92, 246, 0.15);
        color: #7c3aed;
      }
      .conv-kind[data-kind='Stop'],
      .conv-kind[data-kind='Limit'] {
        background: rgba(234, 88, 12, 0.15);
        color: #ea580c;
      }
      .conv-kind[data-kind='Guard'] {
        background: rgba(13, 148, 136, 0.15);
        color: #0d9488;
      }
      .conv-kind[data-kind='Engineer'] {
        background: rgba(217, 70, 239, 0.15);
        color: #c026d3;
      }
      .conv-kind[data-kind='Wire'] {
        background: rgba(202, 138, 4, 0.15);
        color: #ca8a04;
      }
      .conv-kind[data-kind='Patient'] {
        background: rgba(6, 148, 162, 0.15);
        color: #0694a2;
      }
      .conv-kind[data-kind='Review'] {
        background: rgba(79, 70, 229, 0.15);
        color: #4f46e5;
      }
      .conv-match {
        display: inline-block;
        margin: 2px 0 3px;
        padding: 1px 7px;
        border-radius: var(--radius-full);
        background: color-mix(in srgb, var(--accent) 14%, transparent);
        color: var(--accent);
        font-size: 10px;
        font-weight: var(--font-semibold);
        font-variant-numeric: tabular-nums;
      }
      .conv-preview {
        font-size: var(--text-xs);
        color: var(--text-secondary);
        line-height: 1.4;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .conv-badges {
        display: flex;
        gap: 6px;
      }
      .badge {
        font-size: 10px;
        color: var(--text-tertiary);
      }
      .conv-empty,
      .load-more {
        padding: var(--space-4);
        text-align: center;
        font-size: var(--text-xs);
        color: var(--text-tertiary);
      }
      .conv-error {
        color: var(--loss);
      }
      .load-more {
        border: none;
        background: transparent;
        color: var(--accent);
      }
      .conv-main {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        border: 1px solid var(--border);
        border-radius: var(--radius-md, 10px);
        background: var(--bg-primary);
        overflow: hidden;
      }
      .conv-header {
        flex: none;
        display: flex;
        align-items: center;
        gap: var(--space-2);
        padding: var(--space-3) var(--space-4);
        border-bottom: 1px solid var(--border);
        font-size: var(--text-base);
      }
      .muted {
        color: var(--text-tertiary);
        font-size: var(--text-xs);
        font-weight: var(--font-normal);
      }

      /* ── Provenance chain ──────────────────────────────────────────────
         Reads top-down as history: what was thought, what was armed, what
         tripped it, what was then decided. The current step is anchored by
         a filled marker so the reader's place is obvious at a glance. */
      .conv-chain {
        flex: none;
        padding: var(--space-3) var(--space-4);
        border-bottom: 1px solid var(--border);
        background: var(--surface-2, transparent);
      }
      .conv-chain ol {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
      }
      .chain-node {
        position: relative;
        padding-left: var(--space-4);
      }
      /* The spine, drawn per-node so it stops cleanly at the last step. */
      .chain-node::before {
        content: '';
        position: absolute;
        left: 4px;
        top: 1.15em;
        bottom: calc(-1 * var(--space-1));
        width: 1px;
        background: var(--border);
      }
      .chain-node:last-child::before {
        display: none;
      }
      .chain-node::after {
        content: '';
        position: absolute;
        left: 1px;
        top: 0.5em;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        border: 1px solid var(--border-strong, var(--border));
        background: var(--surface-1, var(--surface-2, transparent));
      }
      .chain-node.is-current::after {
        background: var(--accent, currentColor);
        border-color: var(--accent, currentColor);
      }
      .chain-node > button {
        display: flex;
        align-items: baseline;
        gap: var(--space-2);
        width: 100%;
        padding: 0;
        border: 0;
        background: none;
        text-align: left;
        color: inherit;
        font: inherit;
        font-size: var(--text-xs);
      }
      .chain-node.is-link > button {
        cursor: pointer;
      }
      .chain-node.is-link > button:hover .chain-label,
      .chain-node.is-link > button:focus-visible .chain-label {
        text-decoration: underline;
      }
      .chain-node > button:disabled {
        cursor: default;
      }
      .chain-kind {
        flex: none;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        font-size: 10px;
        color: var(--text-tertiary);
        min-width: 4.5rem;
      }
      .chain-label {
        color: var(--text-secondary, inherit);
      }
      .chain-node.is-current .chain-label {
        color: var(--text-primary, inherit);
        font-weight: var(--font-medium, 500);
      }
      .chain-at {
        margin-left: auto;
        flex: none;
        color: var(--text-tertiary);
        font-size: 10px;
      }
      .chain-detail {
        margin: 2px 0 0;
        padding-left: 4.5rem;
        color: var(--text-tertiary);
        font-size: 11px;
        line-height: 1.45;
        /* The intent is the useful part; two lines is enough to recognise it. */
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      @media (max-width: 720px) {
        .chain-node > button {
          flex-wrap: wrap;
        }
        .chain-at {
          margin-left: 0;
        }
        .chain-detail {
          padding-left: 0;
        }
      }
      .conv-id {
        margin-left: auto;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 2px 9px;
        border: 1px solid var(--border);
        border-radius: var(--radius-full);
        background: var(--bg-secondary);
        color: var(--text-secondary);
        font-size: var(--text-xs);
        font-family: var(--font-mono, monospace);
        font-variant-numeric: tabular-nums;
        cursor: pointer;
      }
      .conv-id:hover {
        border-color: var(--accent);
        color: var(--text-primary);
      }
      .conv-id-copy {
        color: var(--text-tertiary);
      }
      .conv-recs {
        flex: none;
        padding: var(--space-3) var(--space-4);
        border-bottom: 1px solid var(--border);
        background: var(--bg-secondary);
      }
      .rs-conf {
        font-size: var(--text-xs, 11px);
        color: var(--text-secondary);
        padding: 2px 6px;
        border: 1px solid var(--border);
        border-radius: 3px;
      }
      /* Parked reads as pending, not as success or failure — it is neither yet. */
      .rs-parked {
        font-size: var(--text-xs, 11px);
        padding: 2px 6px;
        border-radius: 3px;
        border: 1px solid var(--border);
        background: var(--bg-tertiary);
        color: var(--text-primary);
      }
      .rs-parked[data-state='rejected'],
      .rs-parked[data-state='expired'] {
        opacity: 0.7;
        text-decoration: line-through;
      }

      .rec-controls {
        display: flex;
        align-items: center;
        gap: var(--space-4);
        margin-bottom: var(--space-2);
        flex-wrap: wrap;
      }
      .rec-signals {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        font-size: var(--text-xs);
      }
      .rs-create {
        padding: 5px 13px;
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        border-radius: var(--radius-full);
        border: 1px solid var(--accent);
        background: var(--accent);
        color: #fff;
        cursor: pointer;
      }
      .rs-create:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .rs-filed {
        font-weight: var(--font-medium);
        color: var(--success, #16a34a);
      }
      .rs-filed[data-status='expired'],
      .rs-filed[data-status='rejected'],
      .rs-filed[data-status='cancelled'] {
        color: var(--text-tertiary, var(--text-secondary));
      }
      .rec-seg {
        display: flex;
        align-items: center;
        gap: 2px;
      }
      .rec-lbl {
        font-size: 10px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-tertiary);
        margin-right: 4px;
      }
      .rec-seg button {
        font: inherit;
        font-size: var(--text-xs);
        padding: 3px 10px;
        border: 1px solid var(--border);
        background: var(--bg-primary);
        color: var(--text-secondary);
        cursor: pointer;
      }
      .rec-seg button:not(:first-of-type) {
        border-left: none;
      }
      .rec-seg button:first-of-type {
        border-radius: var(--radius-sm) 0 0 var(--radius-sm);
      }
      .rec-seg button:last-of-type {
        border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
      }
      .rec-seg button.active {
        background: var(--accent);
        border-color: var(--accent);
        color: #fff;
      }
      .conv-chat {
        flex: 1;
        min-height: 0;
      }
      .conv-placeholder {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: var(--space-8);
      }
      .placeholder-inner {
        max-width: 420px;
      }
      .ov {
        width: 100%;
        max-width: 640px;
        text-align: left;
        align-self: flex-start;
      }
      .ov-title {
        margin: 0 0 4px;
        font-size: var(--text-lg);
      }
      .ov-sub {
        margin: 0 0 var(--space-4);
        font-size: var(--text-sm);
      }
      .ov-tiles {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-2);
        margin-bottom: var(--space-4);
      }
      .ov-tile {
        display: flex;
        flex-direction: column;
        padding: var(--space-3);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
      }
      .ov-num {
        font-size: var(--text-xl);
        font-weight: var(--font-semibold);
      }
      .ov-lbl,
      .ov-kind-n {
        font-size: var(--text-xs);
        color: var(--text-secondary);
      }
      .ov-kinds {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-bottom: var(--space-4);
      }
      .ov-kind {
        display: grid;
        grid-template-columns: 110px minmax(0, 1fr) 40px;
        align-items: center;
        gap: var(--space-2);
        font-size: var(--text-sm);
      }
      .ov-bar {
        height: 6px;
        border-radius: 3px;
        background: var(--bg-tertiary);
        overflow: hidden;
      }
      .ov-bar span {
        display: block;
        height: 100%;
        background: var(--accent);
      }
      .ov-h {
        margin: 0 0 var(--space-2);
        font-size: var(--text-sm);
      }
      .ov-resume {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      .ov-resume button {
        width: 100%;
        text-align: left;
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: var(--space-2) var(--space-3);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        background: var(--bg-secondary);
        color: var(--text-primary);
        font: inherit;
        cursor: pointer;
      }
      .ov-resume button:hover {
        border-color: var(--accent);
      }
      .ov-r-head {
        display: flex;
        justify-content: space-between;
        gap: var(--space-2);
        font-size: var(--text-sm);
      }
      .ov-r-body {
        font-size: var(--text-xs);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ov-r-mon {
        font-size: 11px;
        color: var(--profit);
      }
      @media (max-width: 900px) {
        .ov-tiles {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      .placeholder-emoji {
        font-size: 40px;
        margin-bottom: var(--space-3);
      }
      .placeholder-inner p {
        margin: 0 0 var(--space-2);
        color: var(--text-secondary);
        line-height: 1.5;
      }
      .spinner {
        width: 14px;
        height: 14px;
        border: 2px solid var(--border);
        border-top-color: var(--accent);
        border-radius: 50%;
        animation: conv-spin 0.6s linear infinite;
      }
      @keyframes conv-spin {
        to {
          transform: rotate(360deg);
        }
      }
    `,
  ],
})
export class ConversationsPageComponent {
  private readonly marketData = inject(MarketDataService);
  private readonly notify = inject(NotificationService);
  private readonly pairsService = inject(CurrencyPairsService);
  private readonly realtime = inject(RealtimeService);
  private readonly route = inject(ActivatedRoute);
  private readonly algoEngineer = inject(AlgoEngineerService);
  private readonly wire = inject(WireService);

  protected readonly timeframes = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];

  /** Active currency-pair symbols for the New-analysis dropdown (from the
   *  engine's CurrencyPair catalogue). */
  protected readonly symbols = signal<readonly string[]>([]);

  protected readonly conversations = signal<AnalysisConversationSummaryDto[]>([]);
  protected readonly loading = signal(false);
  protected readonly totalItems = signal(0);
  protected readonly search = signal('');
  private page = 1;
  private readonly pageSize = 30;

  /** Conversation-type filter. '' = all. Values are the server Kind labels (see KindLabel). */
  protected readonly kindFilter = signal<string>('');
  /** The chip row is scrolled to its right end (no fade then). */
  protected readonly kindsAtEnd = signal(false);

  protected onKindsScroll(ev: Event): void {
    const el = ev.target as HTMLElement;
    this.kindsAtEnd.set(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2);
  }

  /** A vertical wheel scrolls the chip row sideways; a trackpad's own sideways swipe is left alone. */
  protected onKindsWheel(ev: WheelEvent): void {
    if (Math.abs(ev.deltaX) >= Math.abs(ev.deltaY)) return;
    const el = ev.currentTarget as HTMLElement;
    if (el.scrollWidth <= el.clientWidth) return;
    el.scrollLeft += ev.deltaY;
    ev.preventDefault();
  }
  protected readonly kindFilters: ReadonlyArray<{ value: string; label: string }> = [
    { value: '', label: 'All' },
    { value: 'Spot', label: 'Spot' },
    { value: 'Macro', label: 'Macro' },
    { value: 'Guard', label: 'Guard' },
    { value: 'Journal', label: 'Journal' },
    { value: 'Memory', label: 'Memory' },
    { value: 'Stop', label: 'Stop' },
    { value: 'Limit', label: 'Limit' },
    { value: 'Engineer', label: 'Engineer' },
    { value: 'Wire', label: 'Wire' },
    { value: 'Assistant', label: 'Assistant' },
    { value: 'Patient', label: 'Patient' },
    { value: 'Review', label: 'Plan review' },
  ];

  protected readonly selectedId = signal<number | null>(null);
  protected readonly detail = signal<AnalysisConversationDetailDto | null>(null);
  protected readonly detailLoading = signal(false);
  /** Conversation id most recently copied to the clipboard (for the ✓ tick). */
  protected readonly copiedId = signal<number | null>(null);

  protected readonly newOpen = signal(false);
  protected newSymbol = '';
  protected newTimeframe = 'H1';
  protected newMode: AnalysisMode = 'spot';
  /** Free-text instruction for the agent modes (ignored by the analysis modes). */
  protected newInstruction = '';
  /** Engineer mode: optional spend cap for this order (USD). Empty = the host's default. */
  protected newBudgetUsd: number | null = null;
  /** Engineer mode: the order may investigate and propose, but change nothing live. */
  protected newReadOnly = false;

  protected readonly isRunLive = isRunLive;
  protected readonly runStatusLabel = runStatusLabel;

  /** The open conversation's Kind — from the detail once loaded, else from its rail row, so the
   *  chat knows it is an Engineer thread from the first render rather than after the detail fetch. */
  protected readonly selectedKind = computed<string | null>(() => {
    const d = this.detail();
    const id = this.selectedId();
    if (d && d.llmInvocationId === id) return d.kind;
    return this.conversations().find((c) => c.llmInvocationId === id)?.kind ?? null;
  });

  /** Budget as sent: a positive number, or undefined when left empty. NaN / ≤ 0 is invalid. */
  private get budgetValue(): number | undefined | 'invalid' {
    const v = this.newBudgetUsd as unknown;
    if (v === null || v === undefined || v === '') return undefined;
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) && n > 0 ? n : 'invalid';
  }

  /** Why Run is disabled, or '' when it is not. Every mode that needs an instruction gets one. */
  protected runBlockedReason(): string {
    if (this.running()) return '';
    if (this.isAgentMode) {
      if (!this.newInstruction.trim()) return 'Write an instruction first';
      if (this.newMode === 'engineer' && this.budgetValue === 'invalid')
        return 'Budget must be a positive number of dollars, or empty for the default';
      return '';
    }
    return this.newSymbol.trim() ? '' : 'Pick a symbol first';
  }

  protected canRunNew(): boolean {
    return !this.running() && this.runBlockedReason() === '';
  }

  /** Agent modes launch a background run; analysis modes run inline. */
  protected runLabel(): string {
    switch (this.newMode) {
      case 'engineer':
        return this.running() ? 'Launching…' : 'Launch work order';
      case 'wire':
        return this.running() ? 'Asking…' : 'Ask Wire';
      default:
        return this.running() ? 'Running…' : 'Run';
    }
  }

  /** True for the agent modes, which take an instruction rather than a symbol + timeframe. */
  protected get isAgentMode(): boolean {
    return AGENT_MODES.has(this.newMode);
  }

  /** Prompt text for the instruction box — each agent gets an example in its own idiom. */
  protected get instructionPlaceholder(): string {
    return this.newMode === 'wire'
      ? "Ask Wire — e.g. 'USD pressure is \u22120.44 today. Decompose it, and tell me whether it is already priced.'"
      : "Work order for the algo-engineer \u2014 e.g. 'EURUSD Buy in London is bleeding; investigate the stop geometry and propose a fix.'";
  }
  protected readonly running = signal(false);

  /** Analysis types the "New analysis" launcher supports — mirrors the
   *  spot-analysis modal / watchlist actions (spot + directed limit/stop
   *  proposals + the longer-horizon macro brief). */
  protected readonly analysisModes: { value: AnalysisMode; label: string }[] = [
    { value: 'spot', label: 'Spot' },
    { value: 'limitBuy', label: 'Limit Buy' },
    { value: 'limitSell', label: 'Limit Sell' },
    { value: 'stopBuy', label: 'Stop Buy' },
    { value: 'stopSell', label: 'Stop Sell' },
    { value: 'macro', label: 'Macro' },
    { value: 'engineer', label: 'Engineer' },
    { value: 'wire', label: 'Wire' },
  ];

  /** Overview shown in the right pane until a conversation is picked. */
  protected readonly overview = computed(() => conversationsOverview(this.conversations()));

  protected readonly hasMore = computed(() => this.conversations().length < this.totalItems());
  protected readonly openerText = computed(() => this.detail()?.analysis ?? null);

  /**
   * Row / pane title. Symbol + timeframe when the conversation has them; the
   * engine sends "—" placeholders for the global kinds (Memory, Engineer,
   * Wire), which rendered as "MEMORY — —" with no title at all.
   */
  protected conversationTitle(c: {
    kind: string;
    symbol: string | null;
    timeframe: string | null;
  }): string {
    const real = (v: string | null | undefined) => {
      const s = (v ?? '').trim();
      return s && s !== '—' && s !== '-' && s !== '–' ? s : '';
    };
    const parts = [real(c.symbol), real(c.timeframe)].filter((p) => p.length > 0);
    if (parts.length > 0) return parts.join(' ');
    switch (c.kind) {
      case 'Assistant':
        return 'Assistant session';
      case 'Memory':
        return 'Trading memory';
      case 'Journal':
        return 'Signal journal';
      case 'Engineer':
        return 'Work order';
      case 'Wire':
        return 'Wire briefing';
      case 'Guard':
        return 'Signal guard';
      case 'Macro':
        return 'Macro brief';
      case 'Patient':
        return 'Patient Trader';
      case 'Review':
        return 'Plan review';
      default:
        return 'Untitled';
    }
  }

  // ── Recommendation chart ──
  protected readonly chartTimeframes = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];
  protected readonly barCountOptions = [60, 120, 240, 500];
  /** Chart timeframe — defaults to (and resets with) the analysis timeframe. */
  protected readonly chartTf = linkedSignal(() => this.detail()?.timeframe ?? 'H1');
  /** History bars shown before the signal-fire line. */
  protected readonly chartBars = signal(120);
  /** Actionable recs mapped for the reusable spot-rec chart (Hold/no-entry dropped). */
  protected readonly chartRecs = computed<SpotRecChartRec[]>(() => {
    const d = this.detail();
    if (!d?.recommendations) return [];
    return d.recommendations
      .filter((r) => r.action !== 'Hold' && r.entryPrice != null)
      .map((r, i) => ({
        label: `#${i + 1} ${r.action}`,
        action: r.action,
        entryPrice: r.entryPrice,
        stopLoss: r.stopLoss,
        takeProfit: r.takeProfit,
      }));
  });

  /** Where the journal's signal filled (blue triangle) — null for a normal analysis. */
  protected readonly chartFillMarker = computed<SpotRecChartMarker | null>(() =>
    this.toChartMarker(this.detail()?.fillMarker),
  );
  /** Where the journal's signal exited — TP star / SL x — null for a normal analysis. */
  protected readonly chartExitMarker = computed<SpotRecChartMarker | null>(() =>
    this.toChartMarker(this.detail()?.exitMarker),
  );

  private toChartMarker(
    m: { timeUtc: string; price: number; label: string; kind: string } | null | undefined,
  ): SpotRecChartMarker | null {
    if (!m) return null;
    const kind = m.kind === 'tp' ? 'tp' : m.kind === 'sl' ? 'sl' : 'fill';
    return { time: m.timeUtc, price: m.price, label: m.label, kind };
  }

  /** Actionable recommendations paired with their ORIGINAL index in the full
   *  recommendation list — the index the persist-signal endpoint expects. */
  protected readonly actionableRecs = computed<
    { r: MarketAnalysisRecommendationDto; index: number }[]
  >(() => {
    const d = this.detail();
    if (!d?.recommendations) return [];
    return d.recommendations
      .map((r, index) => ({ r, index }))
      .filter(({ r }) => r.action !== 'Hold' && r.entryPrice != null);
  });

  /** Recommendation index currently being filed as a signal, or null. */
  protected readonly creatingIndex = signal<number | null>(null);
  /** Recommendation index whose pre-file editor is open, or null. */
  protected readonly editingIndex = signal<number | null>(null);
  /** Server error from the last create attempt — rendered inside the editor. */
  protected readonly createError = signal<string | null>(null);

  /** The open editor's seed, or null when no editor is open. Recomputes if the
   *  detail refetches under it, so the form never outlives its recommendation. */
  protected readonly editingRec = computed<{ index: number; seed: RecFileSeed } | null>(() => {
    const idx = this.editingIndex();
    if (idx === null) return null;
    const d = this.detail();
    const rec = d?.recommendations?.[idx];
    if (!rec || rec.entryPrice == null) return null;
    if (rec.action !== 'Buy' && rec.action !== 'Sell') return null;
    return {
      index: idx,
      seed: {
        symbol: d!.symbol,
        action: rec.action,
        entryPrice: rec.entryPrice,
        stopLoss: rec.stopLoss ?? null,
        takeProfit: rec.takeProfit ?? null,
        confidence: typeof rec.confidence === 'number' ? rec.confidence : null,
      },
    };
  });

  protected toggleRecEditor(index: number): void {
    if (this.creatingIndex() !== null) return;
    this.createError.set(null);
    this.editingIndex.update((cur) => (cur === index ? null : index));
  }

  protected closeRecEditor(): void {
    if (this.creatingIndex() !== null) return;
    this.editingIndex.set(null);
    this.createError.set(null);
  }

  /** The signal already filed for a recommendation (matched by direction +
   *  entry, the same keys the create path dedupes on), or null. */
  protected filedFor(rec: MarketAnalysisRecommendationDto): AnalysisFiledSignalDto | null {
    const filed = this.detail()?.filedSignals;
    if (!filed?.length || rec.entryPrice == null) return null;
    const tol = Math.abs(rec.entryPrice) * 1e-5 + 1e-9;
    return (
      filed.find(
        (f) => f.direction === rec.action && Math.abs(f.entryPrice - rec.entryPrice!) <= tol,
      ) ?? null
    );
  }

  /** The parked pending-rec for a recommendation, or null.
   *
   *  A rec whose entry sits too far from live price is PARKED as a PendingSignalRec with
   *  a TTL rather than filed. Without this the parked case fell through to the "Create
   *  signal" button — the conversation showed no sign the analysis had already acted on
   *  it. Live 2026-09-01 #25682: a USDJPY Buy parked six pips below mid and later died on
   *  re-validation, with nothing on screen ever saying so. */
  protected parkedFor(rec: MarketAnalysisRecommendationDto): AnalysisParkedRecDto | null {
    const parked = this.detail()?.parkedRecommendations;
    if (!parked?.length || rec.entryPrice == null) return null;
    const tol = Math.abs(rec.entryPrice) * 1e-5 + 1e-9;
    return (
      parked.find(
        (p) => p.direction === rec.action && Math.abs(p.entryPrice - rec.entryPrice!) <= tol,
      ) ?? null
    );
  }

  /** Confidence as a whole percent, or null when the rec carried none — rendered "—"
   *  rather than a fabricated 0%. */
  protected confPct(rec: MarketAnalysisRecommendationDto): number | null {
    return typeof rec.confidence === 'number' ? Math.round(rec.confidence * 100) : null;
  }

  /** File one analysis recommendation as a live signal through the risk gates,
   *  then refetch the detail so the "Signal #N" badge replaces the button.
   *
   *  `overrides` is what the editor emitted. It always carries the geometry the
   *  operator is looking at — derived levels for a thin-framework rec, which the
   *  server cannot reconstruct, or their own edits — so it is sent whole rather
   *  than diffed against the stored rec. */
  protected createSignal(index: number, overrides: RecFileOverrides): void {
    if (this.creatingIndex() !== null) return;
    const d = this.detail();
    const id = d?.llmInvocationId;
    const seed = this.editingRec()?.seed;
    if (!id || !seed) return;
    this.creatingIndex.set(index);
    this.createError.set(null);
    this.marketData
      .persistSignalFromAnalysis(id, index, {
        entryPrice: seed.entryPrice,
        stopLoss: seed.stopLoss,
        takeProfit: seed.takeProfit,
        ...overrides,
      })
      .subscribe({
        next: (res) => {
          this.creatingIndex.set(null);
          if (res?.status && res.data != null) {
            this.editingIndex.set(null);
            this.notify.success(`Signal #${res.data} created`);
            // Refetch so filedSignals + status reflect the new signal.
            this.marketData.getAnalysisConversation(id).subscribe({
              next: (d) => {
                if (this.detail()?.llmInvocationId === id && d?.status && d.data)
                  this.detail.set(d.data);
              },
            });
          } else {
            // Kept on the editor as well as the toast: a rejected level is
            // something the operator fixes in the form that is still open.
            this.createError.set(
              res?.message || 'Could not create signal from this recommendation.',
            );
            this.notify.error(res?.message || 'Could not create signal from this recommendation.');
          }
        },
        error: (err) => {
          this.creatingIndex.set(null);
          this.createError.set(err?.message ?? 'Failed to create signal.');
          this.notify.error(err?.message ?? 'Failed to create signal.');
        },
      });
  }

  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  /** Coalesces a burst of realtime tickles (an ask loop persists several turns
   *  in quick succession) into one refresh pass. */
  private liveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly pendingChangedIds = new Set<number>();

  constructor() {
    this.load(true);
    this.loadSymbols();

    // Deep link: /conversations?conversation=19120 opens that thread directly.
    // Selection is otherwise an internal signal with no route representation, so
    // nothing outside this page could link to a specific conversation — which
    // made "open the thread that created this monitor" impossible from the
    // monitors cockpit and the notification bell.
    const deepLinkId = Number(this.route.snapshot.queryParamMap.get('conversation'));
    if (Number.isFinite(deepLinkId) && deepLinkId > 0) this.openConversation(deepLinkId);

    // Live conversation list: the engine tickles `analysisConversationChanged`
    // with an anchor id whenever a conversation is created or its thread changes
    // (a turn added by any operator/tab, a monitor firing, a new analysis run
    // elsewhere). Coalesce and refresh so the rail stays current hands-free.
    this.realtime.connect();
    this.realtime
      .on<{ llmInvocationId: number }>('analysisConversationChanged')
      .pipe(takeUntilDestroyed())
      .subscribe((p) => {
        if (!p?.llmInvocationId) return;
        this.pendingChangedIds.add(p.llmInvocationId);
        this.scheduleLiveRefresh();
      });
  }

  private scheduleLiveRefresh(): void {
    if (this.liveTimer) clearTimeout(this.liveTimer);
    this.liveTimer = setTimeout(() => this.applyLiveRefresh(), 500);
  }

  /**
   * Apply a coalesced batch of conversation-changed tickles to the rail.
   *  - Unfiltered first page (the common case): reload page 1 so brand-new
   *    conversations appear at the top and bumps/counts are canonical.
   *  - Searching or paginated: update only the already-visible rows in place
   *    (preserving the search's match labels + pagination), so a badge/bump
   *    still lands without yanking the view.
   * Always refresh the open conversation's detail so the main-pane chart's
   * filed-signal badges stay live.
   */
  private applyLiveRefresh(): void {
    const ids = [...this.pendingChangedIds];
    this.pendingChangedIds.clear();
    if (ids.length === 0) return;

    const selected = this.selectedId();
    if (selected != null && ids.includes(selected)) this.refreshDetail(selected);

    if (!this.search().trim() && this.page === 1) {
      this.load(true);
      return;
    }

    const visible = new Set(this.conversations().map((c) => c.llmInvocationId));
    ids.filter((id) => visible.has(id)).forEach((id) => this.refreshRow(id));
  }

  /** Refetch one conversation's live-changing fields (counts, last activity,
   *  preview) by id and merge them in place, then re-sort newest-first. Keeps the
   *  row's existing kind/symbol/match label from the current search. */
  private refreshRow(id: number): void {
    this.marketData.listAnalysisConversations({ conversationId: id }, 1, 1).subscribe({
      next: (res) => {
        const updated = res?.data?.items?.[0];
        if (!updated) return;
        this.conversations.update((list) =>
          list
            .map((c) =>
              c.llmInvocationId === id
                ? {
                    ...c,
                    followUpCount: updated.followUpCount,
                    activeMonitorCount: updated.activeMonitorCount,
                    lastActivityAtUtc: updated.lastActivityAtUtc,
                    preview: updated.preview,
                    runStatus: updated.runStatus ?? null,
                  }
                : c,
            )
            .slice()
            .sort(
              (a, b) =>
                new Date(b.lastActivityAtUtc).getTime() - new Date(a.lastActivityAtUtc).getTime(),
            ),
        );
      },
      error: () => {
        /* transient — the next tickle refreshes */
      },
    });
  }

  /** Silently refetch the open conversation's detail (recommendations, filed
   *  signals) so main-pane badges reflect a chat-filed signal without a reselect. */
  private refreshDetail(id: number): void {
    this.marketData.getAnalysisConversation(id).subscribe({
      next: (res) => {
        if (this.selectedId() !== id) return;
        if (res?.status && res.data) this.detail.set(res.data);
      },
      error: () => {
        /* non-fatal */
      },
    });
  }

  /** Load active currency-pair symbols for the New-analysis dropdown. */
  private loadSymbols(): void {
    this.pairsService.list({ currentPage: 1, itemCountPerPage: 500 }).subscribe({
      next: (res) => {
        const syms = Array.from(
          new Set(
            (res?.data?.data ?? [])
              .filter((p) => p.isActive && (p.symbol ?? '').trim().length > 0)
              .map((p) => (p.symbol ?? '').trim().toUpperCase()),
          ),
        ).sort();
        this.symbols.set(syms);
        // Default the launcher to the first symbol so Run is immediately usable.
        if (!this.newSymbol && syms.length > 0) this.newSymbol = syms[0];
      },
      error: () => {
        /* leave the dropdown empty — the operator can still type via search */
      },
    });
  }

  /**
   * Parse the single search box into a typed filter. Signal-id and
   * conversation-id spaces OVERLAP (the same number can be both), so a bare or
   * "#"-prefixed number searches BOTH and the results are labelled (matchReason).
   * Explicit prefixes force one interpretation:
   *  - "signal:8565" / "sig 8565"   → signal id only (the conversation that produced it)
   *  - "conv:8565" / "c:8565"       → conversation id only (the "#N" chip)
   *  - "#8565" / "8565"             → ambiguous → match both, labelled
   *  - "eurusd" / "gbp"             → symbol substring (default)
   */
  private parseSearch(raw: string): {
    symbol?: string;
    conversationId?: number;
    signalId?: number;
    anyId?: number;
  } {
    const s = raw.trim();
    if (!s) return {};
    const sig = s.match(/^(?:signal|sig)\s*[:#]?\s*(\d+)$/i);
    if (sig) return { signalId: Number(sig[1]) };
    const conv = s.match(/^(?:conv(?:ersation)?|c)\s*[:#]?\s*(\d+)$/i);
    if (conv) return { conversationId: Number(conv[1]) };
    const num = s.match(/^#?\s*(\d+)$/);
    if (num) return { anyId: Number(num[1]) };
    return { symbol: s };
  }

  /** Select a conversation-type filter chip and reload from page 1. Re-clicking is a no-op. */
  protected setKind(value: string): void {
    if (this.kindFilter() === value) return;
    this.kindFilter.set(value);
    this.load(true);
  }

  /** Bumped by every list load; a response from a superseded load is dropped. */
  private loadSeq = 0;
  /** The list read was refused or failed (shown in the rail, not as "no conversations"). */
  protected readonly listError = signal<string | null>(null);

  /**
   * Load a page of the rail. Only the LATEST load's answer is applied: a live-refresh reset that
   * lands after a "Load more" (or vice versa) used to replace or append out of order, dropping a
   * page or appending page 2 onto a fresh page 1 and duplicating rows. Appends are de-duplicated
   * by id as well, since the list can shift between pages while a load is in flight.
   */
  private load(reset: boolean): void {
    if (reset) this.page = 1;
    const seq = ++this.loadSeq;
    const page = this.page;
    this.loading.set(true);
    const filter = { ...this.parseSearch(this.search()), kind: this.kindFilter() || null };
    this.marketData.listAnalysisConversations(filter, page, this.pageSize).subscribe({
      next: (res) => {
        if (seq !== this.loadSeq) return;
        this.loading.set(false);
        if (!res?.status || !res.data) {
          this.listError.set(res?.message || 'the engine refused the request.');
          if (!reset) this.page = Math.max(1, page - 1); // the page was not loaded; let Load more retry it
          return;
        }
        this.listError.set(null);
        this.totalItems.set(res.data.totalItems);
        const items = res.data.items;
        this.conversations.update((list) => {
          if (reset) return items;
          const seen = new Set(list.map((c) => c.llmInvocationId));
          return [...list, ...items.filter((c) => !seen.has(c.llmInvocationId))];
        });
      },
      error: (err: unknown) => {
        if (seq !== this.loadSeq) return;
        this.loading.set(false);
        this.listError.set(
          err instanceof Error && err.message ? err.message : 'the request failed.',
        );
        if (!reset) this.page = Math.max(1, page - 1);
      },
    });
  }

  protected loadMore(): void {
    this.page += 1;
    this.load(false);
  }

  /** Copy the conversation id to the clipboard so it can be quoted in a review. */
  protected copyId(id: number): void {
    navigator.clipboard
      ?.writeText(String(id))
      .then(() => {
        this.copiedId.set(id);
        setTimeout(() => this.copiedId.set(null), 1500);
      })
      .catch(() => {
        /* clipboard blocked — the id stays visible in the header */
      });
  }

  protected onSearch(ev: Event): void {
    this.search.set((ev.target as HTMLInputElement).value);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.load(true), 300);
  }

  protected select(c: AnalysisConversationSummaryDto): void {
    if (this.selectedId() === c.llmInvocationId) return;
    this.detail.set(null);
    this.openConversation(c.llmInvocationId);
  }

  protected closeNew(): void {
    this.newOpen.set(false);
    const syms = this.symbols();
    this.newSymbol = syms.length > 0 ? syms[0] : '';
  }

  protected runNew(ev: Event): void {
    ev.preventDefault();
    if (this.running()) return;

    // The agent modes are a different beast: they launch a background run on a host service (no
    // symbol/timeframe) and return the anchor conversation to open.
    if (this.newMode === 'engineer') {
      this.launchWorkOrder();
      return;
    }
    if (this.newMode === 'wire') {
      this.launchBriefing();
      return;
    }

    const sym = this.newSymbol.trim().toUpperCase();
    if (!sym) return;
    const tf = this.newTimeframe;
    const mode = this.newMode;
    this.running.set(true);

    // Route to the matching analysis endpoint. All variants return a result
    // carrying llmInvocationId, so the success path is shared.
    const call$ = (
      mode === 'limitBuy'
        ? this.marketData.proposeLimit(sym, tf, 'Buy', 'closed')
        : mode === 'limitSell'
          ? this.marketData.proposeLimit(sym, tf, 'Sell', 'closed')
          : mode === 'stopBuy'
            ? this.marketData.proposeStop(sym, tf, 'Buy', 'closed')
            : mode === 'stopSell'
              ? this.marketData.proposeStop(sym, tf, 'Sell', 'closed')
              : mode === 'macro'
                ? this.marketData.analyzeMacro(sym, tf)
                : this.marketData.analyzeMarket(sym, tf, false, 'closed')
    ) as Observable<ResponseData<{ llmInvocationId: number }>>;

    const label = this.analysisModes.find((m) => m.value === mode)?.label ?? 'Analysis';

    call$.subscribe({
      next: (res) => {
        this.running.set(false);
        if (res?.status && res.data) {
          this.notify.success(`${label} ready — ${sym}${mode === 'macro' ? '' : ' ' + tf}`);
          this.closeNew();
          this.load(true); // prepend the new conversation to the list
          this.openConversation(res.data.llmInvocationId);
        } else {
          this.notify.error(res?.message || 'Analysis returned no result.');
        }
      },
      error: (err) => {
        this.running.set(false);
        this.notify.error(err?.message ?? 'Analysis failed. Is the engine reachable?');
      },
    });
  }

  /** Launch an algo-engineer work order (Engineer mode). Fire-and-forget on the host: the endpoint
   *  returns as soon as the Engineer conversation exists; the agent's reasoning then streams onto it
   *  live via SignalR. */
  private launchWorkOrder(): void {
    const instruction = this.newInstruction.trim();
    const budget = this.budgetValue;
    if (!instruction || budget === 'invalid') return;
    this.running.set(true);
    this.algoEngineer
      .startWorkOrder(instruction, { maxBudgetUsd: budget ?? null, readOnly: this.newReadOnly })
      .subscribe({
        next: (res) => {
          this.running.set(false);
          if (res?.status && res.data) {
            this.notify.success(
              res.data.status === 'delivered'
                ? 'Work order delivered to the algo-engineer.'
                : 'Algo-engineer work order launched.',
            );
            this.newInstruction = '';
            this.newBudgetUsd = null;
            this.newReadOnly = false;
            this.closeNew();
            this.load(true); // prepend the new Engineer conversation to the list
            this.openConversation(res.data.sessionLlmInvocationId);
          } else {
            this.notify.error(res?.message || 'Could not launch the work order.');
          }
        },
        error: (err) => {
          this.running.set(false);
          this.notify.error(
            err?.error?.message ??
              err?.message ??
              'Work order failed. Is the algo-engineer service running?',
          );
        },
      });
  }

  /** Ask Wire (Wire mode). Fire-and-forget on the host, same shape as a work order: the endpoint
   *  returns as soon as the Wire conversation exists; Wire's reasoning then streams onto it live
   *  via SignalR. */
  private launchBriefing(): void {
    const instruction = this.newInstruction.trim();
    if (!instruction) return;
    this.running.set(true);
    this.wire.askWire(instruction).subscribe({
      next: (res) => {
        this.running.set(false);
        if (res?.status && res.data) {
          this.notify.success('Wire briefing launched.');
          this.newInstruction = '';
          this.closeNew();
          this.load(true); // prepend the new Wire conversation to the list
          this.openConversation(res.data.sessionLlmInvocationId);
        } else {
          this.notify.error(res?.message || 'Could not launch the briefing.');
        }
      },
      error: (err) => {
        this.running.set(false);
        this.notify.error(
          err?.error?.message ?? err?.message ?? 'Briefing failed. Is the Wire service running?',
        );
      },
    });
  }

  /**
   * Open the conversation a chain node points at. Nodes that are records rather than
   * conversations — a monitor, a fire — carry no invocation id and are inert.
   */
  protected openChainNode(n: ConversationChainNodeDto): void {
    if (n.isCurrent || !n.llmInvocationId) return;
    this.detail.set(null);
    this.openConversation(n.llmInvocationId);
  }

  /** Select + load a conversation by its anchor invocation id. */
  protected openConversation(llmInvocationId: number): void {
    if (this.selectedId() !== llmInvocationId) {
      // A recommendation editor (and its last error) belongs to the conversation it was opened
      // on; carried over, it would file against the next conversation's recommendation index.
      this.editingIndex.set(null);
      this.createError.set(null);
    }
    this.selectedId.set(llmInvocationId);
    this.detailLoading.set(true);
    this.marketData.getAnalysisConversation(llmInvocationId).subscribe({
      next: (d) => {
        // A late answer for a conversation the operator has already left must not overwrite
        // the one now open.
        if (this.selectedId() !== llmInvocationId) return;
        this.detailLoading.set(false);
        if (d?.status && d.data) this.detail.set(d.data);
      },
      error: () => {
        if (this.selectedId() === llmInvocationId) this.detailLoading.set(false);
      },
    });
  }
}
