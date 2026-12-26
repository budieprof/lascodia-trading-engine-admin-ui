import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Subscription } from 'rxjs';
import { DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';

/**
 * One entity an analysis answer named, resolved by the engine to a route the operator can open.
 * Mirrors `AnswerCitation` on the server; carried on the turn's tool columns.
 */
interface AnswerCitationLink {
  kind: string;
  id: number;
  text: string;
  route: string;
}
import { MarkdownPipe } from '@shared/pipes/markdown.pipe';
import {
  describeAction,
  humaniseBody,
  longTextFields,
  type ActionImpact,
} from '@shared/components/chat/action-impact';
import { MarkdownCopyDirective } from '@shared/directives/markdown-copy.directive';
import { MarketDataService } from '@core/services/market-data.service';
import { AlgoEngineerService, type AgentRoute } from '@core/services/algo-engineer.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import type {
  SpotAnalysisFollowUpTurnDto,
  AnalysisMonitorDto,
  TradeRecommendationDto,
  AlgoEngineerRunStateDto,
} from '@core/api/api.types';
import { EngineerRunBarComponent } from '@shared/components/engineer-chat/engineer-run-bar.component';
import { EngineerTurnComponent } from '@shared/components/engineer-chat/engineer-turn.component';
import type { ResolveApprovalOptions } from '@shared/components/engineer-chat/approval-resolution';
import { EngineerThinkingComponent } from '@shared/components/engineer-chat/engineer-thinking.component';
import {
  ENGINEER_HINTS,
  WIRE_HINTS,
  groupTurns,
  isRunLive,
  isStatus,
  latestThinkingIndex,
  reuseUnchangedItems,
  runPresence,
  type ChatItem,
} from '@shared/components/engineer-chat/engineer-turns';
import {
  isPinnedToBottom,
  isTransportLoss,
  jumpLabel,
  lostRequestState,
  mergeOptimisticTurns,
  threadTail,
} from './chat-live';
import { UI_ACTION_TOOL, parseUiAction } from './ui-action';
import { PreflightBadgeComponent } from './preflight-badge.component';
import { CardSafetyComponent } from './card-safety.component';
import { BatchReviewComponent } from './batch-review.component';
import { AssistantProgressComponent } from './assistant-progress.component';
import {
  ACK_LABEL,
  ACK_REQUIRED_CODE,
  approveBlockedByAck,
  actionStatusLabel,
  approveBlockedByReason,
  approveBlockedByWord,
  confirmationReasonOf,
  confirmationWordOf,
  errorEnvelope,
  WORD_REQUIRED_CODE,
} from './card-safety';
import { flattenCardOutcome, type FlattenOutcome } from '@shared/utils/flatten-outcome';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import {
  ACCEPT_ATTR,
  formatBytes,
  readAttachments,
  type Attachment,
} from '@core/assistant/attachments';
import { UiCommandService } from '@core/assistant/ui-command.service';
import { ApiService } from '@core/api/api.service';
import { structuralEqual } from '@core/signals/structural-equal';
import {
  SpotRecChartComponent,
  type SpotRecChartLevel,
  type SpotRecChartRec,
} from '@shared/components/spot-rec-chart/spot-rec-chart.component';
import {
  RecFileEditorComponent,
  type RecFileOverrides,
  type RecFileSeed,
} from '@shared/components/rec-file-editor/rec-file-editor.component';
import { AnalysisVisualComponent } from '@shared/components/analysis-visual/analysis-visual.component';
import { TurnScreenshotComponent } from '@shared/components/turn-screenshot/turn-screenshot.component';
import { parseVisualSpec, type VisualSpec } from '@shared/components/analysis-visual/visual-spec';
import { AnnotatedPriceChartComponent } from '@shared/components/annotated-price-chart/annotated-price-chart.component';
import { openOrDownloadBlob } from '@shared/utils/download';
import {
  parsePriceChartSpec,
  type PriceChartSpec,
} from '@shared/components/annotated-price-chart/price-annotations';

/** Day-boundary rule for the thread's date dividers — lives with the grouping that applies it. */
export { startsNewLocalDay } from '@shared/components/engineer-chat/engineer-turns';

/**
 * One-line rendering of the model's original proposal, for a rec the operator
 * edited on the way to filing. Null when the rec was filed unchanged (the engine
 * writes the block only for an edited rec) or the payload is unusable.
 */
function describeModelOriginal(
  o:
    | {
        action?: string;
        entryPrice?: number;
        stopLoss?: number | null;
        takeProfit?: number | null;
        confidence?: number;
      }
    | null
    | undefined,
): string | null {
  if (!o || typeof o.entryPrice !== 'number' || !o.action) return null;
  const fmt = (n: number | null | undefined) => (typeof n === 'number' ? String(n) : '—');
  const conf = typeof o.confidence === 'number' ? `, conf ${Math.round(o.confidence * 100)}%` : '';
  return `${o.action} @ ${fmt(o.entryPrice)}, SL ${fmt(o.stopLoss)}, TP ${fmt(o.takeProfit)}${conf}`;
}

/** A chat-generated recommendation parsed from a "recommend" tool turn. */
/**
 * A rec that can actually be filed: it has a direction and an entry.
 *
 * A "Hold" card renders — that is the whole point, it shows the market an agent passed on — but
 * it has no trade in it. Narrowing here rather than widening the editor's seed keeps the editor
 * unable to file a direction that was never proposed.
 */
type DirectionalChatRec = ParsedChatRec & { action: 'Buy' | 'Sell'; entryPrice: number };

interface ParsedChatRec {
  symbol: string;
  timeframe: string;
  asOfUtc: string;
  action: 'Buy' | 'Sell' | 'Hold';
  /**
   * Null on a "Hold" card, which is an agent showing the market it looked at and passed on.
   * There are no levels to draw — the value is the chart and the reason, not a trade.
   */
  entryPrice: number | null;
  /* Nullable: the engine allows a filed rec to carry no target (Tier-2 can
     supply one), and a card must still render the trade that exists. */
  stopLoss: number | null;
  takeProfit: number | null;
  confidencePct: number | null;
  riskRewardRatio: number | null;
  rationale: string;
  filedSignalId: number | null;
  /** The recommendation id this card was recorded under — what a monitor files it by. */
  recommendationId: number | null;
  /**
   * Suppresses the "file this signal" action.
   *
   * Set by agents that decide for themselves what to file. A hand-file button under a plan the
   * Patient Trader's checker REFUSED would be an invitation to route around the one gate that
   * exists to stop an unsurvivable stop reaching the book.
   */
  readOnly: boolean;
  /** Where this proposal stands, for agents that track a plan past the proposal. */
  statusNote: string | null;
  /**
   * True for a trigger condition rather than a trade.
   *
   * A scenario card has no entry, stop or target — it is one price an agent said it would react
   * at. It renders the level on the chart instead of a position, and must never offer to file.
   */
  isScenario: boolean;
  /** The agent's probability for this branch, shown instead of a confidence. */
  probabilityPct: number | null;
  /** Bare levels drawn on the chart: this branch's own, plus its siblings faintly. */
  chartLevels: SpotRecChartLevel[];
  /**
   * True for the card that opens a view: the market as it stood when the opinion was formed,
   * with every level the view named drawn together at equal weight.
   */
  isMarketState: boolean;
  /** The agent's regime label, shown on the market-state card's badge. */
  regime: string | null;
  /** True when the operator edited the proposal before filing it. */
  operatorModified: boolean;
  /** The operator's stated reason for the edit, when they gave one. */
  operatorNote: string | null;
  /**
   * What the model originally proposed, present only on an edited rec. The
   * top-level fields above describe what was actually FILED — a filed card must
   * show the signal that exists, not the one the model wrote — so this is what
   * keeps the model's own output visible next to it.
   */
  modelOriginal: string | null;
  chartRecs: SpotRecChartRec[];
}

/**
 * Interactive follow-up chat for an LLM spot analysis. Given the analysis's
 * `llmInvocationId`, it loads any existing conversation thread and lets the
 * operator ask free-text follow-up questions ("Why refuse the sell-stop?",
 * "What would flip you to a long?"). Each question re-prompts the deep-tier LLM
 * server-side with the ORIGINAL market snapshot + analysis + prior turns in
 * context, so answers stay grounded even though the provider keeps no session.
 *
 * Conversations are persisted per analysis (engine-side), so the thread
 * rehydrates whenever the same analysis is reopened. Non-streaming: a "Thinking…"
 * spinner shows while the reply is generated, then the full markdown answer
 * lands. Reused by the trading-chart analysis dialog and the per-tile
 * spot-analysis modal — anywhere a `MarketAnalysisResultDto` is on screen.
 */
/**
 * Most recent turns a thread will load.
 *
 * A spot-analysis chat is one analysis and a few questions, so this never bites there. The
 * Patient Trader's per-market journal never ends — roughly two thousand turns a year for a single
 * market — and loading all of it would stall the panel on open.
 */
const MAX_THREAD_TURNS = 300;

/**
 * An admin-assistant turn saying the question PAUSED, not ended: the engine spent one
 * request's round cap / wall clock while the model was still working. The client resumes it
 * straight away, so a long task never stops mid-way on a per-request limit.
 */
export function isCheckpointTurn(t: SpotAnalysisFollowUpTurnDto | null | undefined): boolean {
  if (!t || t.role !== 'Assistant' || t.toolName !== 'run_notice' || !t.toolResultJson)
    return false;
  try {
    return (JSON.parse(t.toolResultJson) as { kind?: string }).kind === 'checkpoint';
  } catch {
    return false;
  }
}

@Component({
  selector: 'app-analysis-chat',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MarkdownPipe,
    SpotRecChartComponent,
    RecFileEditorComponent,
    AnalysisVisualComponent,
    AnnotatedPriceChartComponent,
    MarkdownCopyDirective,
    DatePipe,
    EngineerRunBarComponent,
    EngineerTurnComponent,
    EngineerThinkingComponent,
    TurnScreenshotComponent,
    PreflightBadgeComponent,
    CardSafetyComponent,
    BatchReviewComponent,
    AssistantProgressComponent,
    TypedConfirmComponent,
  ],
  template: `
    <section
      class="chat"
      appMarkdownCopy
      [class.fill]="fillHeight()"
      aria-label="Analysis follow-up chat"
    >
      @if (llmInvocationId() && showIdBar()) {
        <div class="chat-idbar">
          <span class="idbar-label">Conversation ID</span>
          <button
            type="button"
            class="idbar-id"
            (click)="copyId()"
            [title]="
              copied()
                ? 'Copied to clipboard'
                : 'Click to copy — share this to have a conversation reviewed'
            "
          >
            <span class="idbar-hash">#{{ llmInvocationId() }}</span>
            <span class="idbar-copy">{{ copied() ? '✓ copied' : '⧉ copy' }}</span>
          </button>
        </div>
      }

      @if (isAgent()) {
        <app-engineer-run-bar
          [run]="runState()"
          [loaded]="runLoaded()"
          [stopping]="stopping()"
          [message]="stopMessage()"
          (stop)="stopRun()"
        />
      }

      @if (monitorsEnabled() && recs().length > 0) {
        <div class="trecs">
          <div class="monitors-head">
            Trades proposed in this conversation ({{ recs().length }}) — each has an id a monitor
            can file
          </div>
          @for (r of recs(); track r.id) {
            <div class="trec">
              <div class="trec-line">
                <span class="trec-id">Rec #{{ r.id }}</span>
                <span
                  class="mon-dir"
                  [class.buy]="r.direction === 'Buy'"
                  [class.sell]="r.direction === 'Sell'"
                  >{{ r.direction }}</span
                >
                <span class="trec-levels">
                  {{ r.orderType ?? '' }} {{ r.entryPrice ?? '—' }} · SL {{ r.stopLoss ?? '—' }} ·
                  TP
                  {{ r.takeProfit ?? '—' }}
                </span>
                <span
                  class="trec-status"
                  [attr.data-status]="r.status"
                  [title]="r.statusReason ?? ''"
                >
                  {{ r.status }}
                  @if (r.tradeSignalId) {
                    → signal #{{ r.tradeSignalId }}
                  } @else if (r.status === 'Parked' && r.pendingSignalRecId) {
                    as #{{ r.pendingSignalRecId }}
                  }
                </span>
              </div>
              @if (r.statusReason && r.status !== 'Filed') {
                <div class="trec-reason" [title]="r.statusReason">{{ r.statusReason }}</div>
              }
              @if (r.watchingMonitorId) {
                <div class="trec-watch">
                  👁 Monitor #{{ r.watchingMonitorId }} files it when price nears the entry
                </div>
              } @else if (recActionable(r)) {
                <div class="trec-actions">
                  <button
                    type="button"
                    [disabled]="recBusyId() !== null"
                    (click)="armRec(r, 'direct')"
                    title="When price comes within half an ATR of the entry, file this exact card — no new analysis — so it rests at the broker before the touch"
                  >
                    {{
                      recBusyId() === r.id && recBusyWhat() === 'direct'
                        ? 'Arming…'
                        : 'File near entry'
                    }}
                  </button>
                  <button
                    type="button"
                    [disabled]="recBusyId() !== null"
                    (click)="armRec(r, 'confirm')"
                    title="At the entry, re-check the market first and file this card only if the re-check agrees"
                  >
                    {{
                      recBusyId() === r.id && recBusyWhat() === 'confirm'
                        ? 'Arming…'
                        : 'Re-check near entry, then file'
                    }}
                  </button>
                  <button
                    type="button"
                    class="trec-file"
                    [class.confirming]="recConfirmId() === r.id"
                    [disabled]="recBusyId() !== null"
                    (click)="fileRec(r)"
                    title="File this card as a signal now, through the normal risk gates"
                  >
                    {{
                      recBusyId() === r.id && recBusyWhat() === 'file'
                        ? 'Filing…'
                        : recConfirmId() === r.id
                          ? 'Confirm — file now'
                          : 'File now'
                    }}
                  </button>
                </div>
              }
              @if (recError()?.id === r.id) {
                <div class="trec-error">{{ recError()?.message }}</div>
              }
            </div>
          }
        </div>
      }

      @if (monitorsEnabled() && monitors().length > 0) {
        <div class="monitors">
          <div class="monitors-head">👁 Active monitors ({{ monitors().length }})</div>
          @for (mon of monitors(); track mon.id) {
            <div class="monitor">
              <div class="monitor-text">
                <span class="monitor-intent-line">
                  @if (mon.origin === 'hunter') {
                    <span class="hunter-badge" title="Armed by the SpotSweep patient hunter"
                      >hunter</span
                    >
                    @if (mon.plannedDirection) {
                      <span
                        class="mon-dir"
                        [class.buy]="mon.plannedDirection === 'Buy'"
                        [class.sell]="mon.plannedDirection === 'Sell'"
                        >{{ mon.plannedDirection }}</span
                      >
                    }
                  }
                  <span class="monitor-intent" [title]="mon.intentText">{{ mon.intentText }}</span>
                </span>
                <span class="monitor-meta">
                  {{ mon.symbol }} {{ mon.timeframe }} ·
                  {{ mon.evaluationMode === 'LlmAssisted' ? 'LLM-judged' : 'live check' }} ·
                  {{ mon.recurring ? 'recurring' : 'one-shot' }} · fired {{ mon.triggerCount }}/{{
                    mon.maxTriggers
                  }}
                  @if (mon.lastEvalNote) {
                    ·
                    <span class="monitor-note" [title]="mon.lastEvalNote">{{
                      mon.lastEvalNote
                    }}</span>
                  }
                </span>
              </div>
              <button
                type="button"
                class="monitor-cancel"
                [disabled]="cancellingId() === mon.id"
                (click)="cancelMonitor(mon)"
                title="Cancel this monitor"
              >
                {{ cancellingId() === mon.id ? '…' : '✕' }}
              </button>
            </div>
          }
        </div>
      }

      <div class="chat-log" #log (scroll)="onLogScroll()">
        @if (loading()) {
          <div class="chat-state"><span class="spinner"></span> Loading conversation…</div>
        }

        @if (opener(); as op) {
          @if (openerAt(); as at) {
            <div class="day-sep">
              <span>{{ at | date: 'EEE d MMM y' }}</span>
            </div>
          }
          <div class="msg">
            <div class="bubble md opener" [innerHTML]="op | markdown"></div>
            @if (openerAt(); as at) {
              <time class="msg-time" [attr.datetime]="at" [title]="at | date: 'full'">{{
                at | date: timeFormat
              }}</time>
            }
          </div>
        }

        @for (item of items(); track item.key; let i = $index) {
          @if (item.newDay) {
            <div class="day-sep">
              <span>{{ item.turn.createdAtUtc | date: 'EEE d MMM y' }}</span>
            </div>
          }
          @if (item.type === 'thinking') {
            <!-- The agent thinking out loud — live narration while it works, foldable once done. -->
            <div class="msg">
              <app-engineer-thinking
                [item]="item"
                [live]="narrationLive()"
                [latest]="i === latestThinkingIdx()"
                [presence]="presenceText()"
              />
              <time
                class="msg-time"
                [attr.datetime]="itemTime(item)"
                [title]="itemTime(item) | date: 'full'"
                >{{ itemTime(item) | date: timeFormat }}</time
              >
            </div>
          } @else if (isHarnessItem(item)) {
            <!-- Algo-engineer harness turns: tool strip, plan, approval, report, run notice. -->
            <div class="msg">
              <app-engineer-turn
                [item]="item"
                [resolvingId]="resolvingId()"
                [resolveError]="resolveError()"
                (resolve)="
                  resolve($event.turn, $event.confirm, {
                    reason: $event.reason,
                    amendedArgs: $event.amendedArgs,
                  })
                "
              />
              <time
                class="msg-time"
                [attr.datetime]="itemTime(item)"
                [title]="itemTime(item) | date: 'full'"
                >{{ itemTime(item) | date: timeFormat }}</time
              >
            </div>
          } @else {
            @let m = item.turn;
            @switch (m.role) {
              @case ('Assistant') {
                <div class="msg">
                  <div class="bubble md" [innerHTML]="m.content | markdown"></div>

                  <!-- Entities the answer named, resolved to links by the engine. An analysis
                       that cites "signal 8663" should let the reader open signal 8663 rather
                       than go and find it, which in practice means not checking. -->
                  @if (citationsOf(m); as cites) {
                    @if (cites.length) {
                      <div class="citations">
                        <span class="cite-label">Mentions</span>
                        @for (c of cites; track c.kind + c.id) {
                          <a class="cite" [routerLink]="c.route" [title]="c.text"
                            >{{ c.kind }} {{ c.id }}</a
                          >
                        }
                      </div>
                    }
                  }

                  <div class="msg-foot">
                    <time
                      class="msg-time"
                      [attr.datetime]="m.createdAtUtc"
                      [title]="m.createdAtUtc | date: 'full'"
                      >{{ m.createdAtUtc | date: timeFormat }}</time
                    >
                    @if (!busy()) {
                      <!-- Retire takes the answer out of CONTEXT so it can be replaced. A bad
                           reply otherwise stays in the transcript, is re-sent every turn, and
                           conditions everything after it. -->
                      <button
                        type="button"
                        class="turn-action"
                        (click)="retireTurn(m)"
                        title="Take this answer out of the conversation's context so you can ask again. The record is kept."
                      >
                        Retry from here
                      </button>
                      <!-- Fork branches the thread, inheriting the snapshot, so an alternative
                           costs nothing to explore and the original line survives. -->
                      <button
                        type="button"
                        class="turn-action"
                        (click)="forkHere(m)"
                        title="Branch the conversation at this point — the original is untouched."
                      >
                        Branch here
                      </button>
                    }
                  </div>
                </div>
              }
              @case ('User') {
                <div class="msg user">
                  <!--
                    One column for everything the operator sent. .msg is a horizontal row, so
                    without this wrapper the screenshot and the attachment chips land BESIDE
                    the bubble and are clipped against the panel edge.
                  -->
                  <div class="msg-body">
                    <div class="bubble">{{ m.content }}</div>
                    <!--
                      The frame the assistant was shown. Without it the operator has to take
                      the answer on trust — there is no way to tell a correct reading from a
                      confident one, or to see that something was covering half the chart.
                    -->
                    @if (m.hasScreenshot) {
                      <app-turn-screenshot [turnId]="m.id" />
                    }
                    @if (m.attachments?.length) {
                      <div class="sent-attachments">
                        @for (a of m.attachments; track a.index) {
                          <button
                            type="button"
                            class="chip"
                            (click)="openAttachment(m.id, a.index, a.name)"
                            [title]="a.mediaType + ' · ' + sizeOf(a.bytes)"
                          >
                            {{ a.mediaType.startsWith('image/') ? '🖼' : '📄' }} {{ a.name }}
                          </button>
                        }
                      </div>
                    }
                  </div>
                  <time
                    class="msg-time"
                    [attr.datetime]="m.createdAtUtc"
                    [title]="m.createdAtUtc | date: 'full'"
                    >{{ m.createdAtUtc | date: timeFormat }}</time
                  >
                </div>
              }
              @case ('Tool') {
                @if (m.toolName === 'recommend' && parseRec(m); as rec) {
                  <div class="msg">
                    <div class="rec-card" [attr.data-filed]="rec.filedSignalId !== null">
                      <div class="rec-head">
                        <span
                          class="rec-badge"
                          [class.buy]="rec.action === 'Buy'"
                          [class.sell]="rec.action === 'Sell'"
                          [class.hold]="
                            rec.action === 'Hold' && !rec.isScenario && !rec.isMarketState
                          "
                          [class.scenario]="rec.isScenario"
                          [class.market-state]="rec.isMarketState"
                        >
                          @if (rec.isMarketState) {
                            🗺 Market state · {{ rec.symbol }} · {{ rec.timeframe }}
                          } @else if (rec.isScenario) {
                            ◈ If–then · {{ rec.symbol }} · {{ rec.timeframe }}
                          } @else if (rec.action === 'Hold') {
                            ⏸ Stood aside · {{ rec.symbol }} · {{ rec.timeframe }}
                          } @else {
                            📌 {{ rec.action }} {{ rec.symbol }} · {{ rec.timeframe }}
                            @if (rec.recommendationId) {
                              · Rec #{{ rec.recommendationId }}
                            }
                          }
                        </span>
                        @if (rec.isMarketState) {
                          <span class="rec-conf">
                            @if (rec.regime) {
                              {{ rec.regime }} ·
                            }
                            {{
                              rec.action === 'Buy'
                                ? 'leaning buy'
                                : rec.action === 'Sell'
                                  ? 'leaning sell'
                                  : 'no lean'
                            }}
                            @if (rec.confidencePct !== null) {
                              · {{ rec.confidencePct }}%
                            }
                          </span>
                        } @else if (rec.isScenario) {
                          <span class="rec-conf">
                            @if (rec.probabilityPct !== null) {
                              {{ rec.probabilityPct }}% ·
                            }
                            {{
                              rec.action === 'Buy'
                                ? 'upside branch'
                                : rec.action === 'Sell'
                                  ? 'downside branch'
                                  : 'no decisive move'
                            }}
                          </span>
                        } @else if (rec.action !== 'Hold') {
                          <span class="rec-conf"
                            >conf {{ rec.confidencePct === null ? '—' : rec.confidencePct + '%' }}
                            @if (rec.riskRewardRatio !== null) {
                              · R:R {{ rec.riskRewardRatio }}
                            }
                          </span>
                        }
                      </div>
                      <!-- A stand-aside has no levels; the chart and the reason are the content. -->
                      @if (rec.entryPrice !== null) {
                        <div class="rec-levels">
                          <span class="lvl entry">Entry {{ rec.entryPrice }}</span>
                          <span class="lvl sl">SL {{ rec.stopLoss ?? '—' }}</span>
                          <span class="lvl tp">TP {{ rec.takeProfit ?? '—' }}</span>
                        </div>
                      }
                      <app-spot-rec-chart
                        [symbol]="rec.symbol"
                        [timeframe]="rec.timeframe"
                        [asOfUtc]="rec.asOfUtc"
                        [recommendations]="rec.chartRecs"
                        [levels]="rec.chartLevels"
                        [historyBars]="80"
                        [fullWidthLevels]="true"
                      />
                      @if (rec.rationale) {
                        <div class="rec-rationale md" [innerHTML]="rec.rationale | markdown"></div>
                      }
                      @if (rec.filedSignalId !== null) {
                        <div class="rec-filed">
                          ✓ Filed as signal #{{ rec.filedSignalId }}
                          @if (rec.operatorModified) {
                            <span class="rec-edited">· edited before filing</span>
                          }
                        </div>
                        @if (rec.modelOriginal; as orig) {
                          <div class="rec-original">
                            Model proposed: <span class="mono">{{ orig }}</span>
                            @if (rec.operatorNote) {
                              <span class="rec-note">— {{ rec.operatorNote }}</span>
                            }
                          </div>
                        }
                      } @else if (rec.readOnly) {
                        @if (rec.statusNote) {
                          <div class="rec-status">{{ rec.statusNote }}</div>
                        }
                      } @else if (editingId() === m.id && asDirectional(rec); as drec) {
                        <app-rec-file-editor
                          [seed]="recSeed(drec)"
                          [busy]="filingId() === m.id"
                          [error]="fileError()"
                          (filed)="fileSignal(m, $event)"
                          (cancelled)="closeEditor()"
                        />
                      } @else {
                        @if (rec.recommendationId && watcherOf(rec.recommendationId); as monId) {
                          <div class="rec-status">
                            👁 Monitor #{{ monId }} files this card when price nears the entry
                          </div>
                        }
                        <div class="rec-actions">
                          <button
                            type="button"
                            class="file-signal"
                            [disabled]="filingId() !== null"
                            (click)="openEditor(m)"
                          >
                            ⚡ File as signal
                          </button>
                          @if (rec.recommendationId && !watcherOf(rec.recommendationId)) {
                            <button
                              type="button"
                              class="file-signal"
                              [disabled]="recBusyId() !== null"
                              (click)="armRecById(rec.recommendationId, 'direct')"
                              title="When price comes within half an ATR of the entry, file this exact card as a signal — no new analysis — so it is resting at the broker before price touches it"
                            >
                              {{
                                recBusyId() === rec.recommendationId
                                  ? 'Arming…'
                                  : '📍 File near entry'
                              }}
                            </button>
                          }
                          <span class="rec-hint">review or adjust the levels, then file</span>
                        </div>
                        @if (rec.recommendationId && recError()?.id === rec.recommendationId) {
                          <div class="trec-error">{{ recError()?.message }}</div>
                        }
                      }
                    </div>
                    <time
                      class="msg-time"
                      [attr.datetime]="m.createdAtUtc"
                      [title]="m.createdAtUtc | date: 'full'"
                      >{{ m.createdAtUtc | date: timeFormat }}</time
                    >
                  </div>
                } @else if (m.toolName === 'chart' && parseChart(m); as viz) {
                  <!-- The analyst drawing its own argument. Rendered as the turn itself rather
                       than folded into a tool disclosure: a chart nobody expands is a chart
                       nobody reads, and the claim it carries belongs in the flow of the
                       conversation beside the prose that interprets it. -->
                  <div class="msg">
                    <app-analysis-visual [spec]="viz" />
                    <time
                      class="msg-time"
                      [attr.datetime]="m.createdAtUtc"
                      [title]="m.createdAtUtc | date: 'full'"
                      >{{ m.createdAtUtc | date: timeFormat }}</time
                    >
                  </div>
                } @else if (m.toolName === 'price_chart' && parsePriceChart(m); as pc) {
                  <div class="msg">
                    <app-annotated-price-chart [spec]="pc" />
                    <time
                      class="msg-time"
                      [attr.datetime]="m.createdAtUtc"
                      [title]="m.createdAtUtc | date: 'full'"
                      >{{ m.createdAtUtc | date: timeFormat }}</time
                    >
                  </div>
                } @else {
                  <div class="msg">
                    <details class="tool">
                      <summary>
                        🔧 {{ m.toolName }} <span class="tool-hint">pulled live data</span>
                      </summary>
                      <div class="tool-body">
                        @if (m.toolArgsJson && m.toolArgsJson !== '{}') {
                          <pre class="tool-pre">args: {{ m.toolArgsJson }}</pre>
                        }
                        <pre class="tool-pre">{{ m.toolResultJson }}</pre>
                      </div>
                    </details>
                    <time
                      class="msg-time"
                      [attr.datetime]="m.createdAtUtc"
                      [title]="m.createdAtUtc | date: 'full'"
                      >{{ m.createdAtUtc | date: timeFormat }}</time
                    >
                  </div>
                }
              }
              @case ('ActionProposal') {
                <div class="msg">
                  <div
                    class="action-card"
                    [attr.data-status]="(m.actionStatus || 'Pending').toLowerCase()"
                  >
                    <div class="action-head">
                      <span class="action-badge">{{
                        m.toolName === 'ui_action' ? '🖥 Page command' : '⚡ Proposed action'
                      }}</span>
                      <span class="action-status">{{ actionStatusLabel(m.actionStatus) }}</span>
                    </div>
                    <!-- The engine's dry run of this write (display only — approve / dismiss
                         below are unchanged). Absent on page commands and literal http calls. -->
                    <app-preflight-badge [toolName]="m.toolName" [toolArgsJson]="m.toolArgsJson" />
                    <!-- Outside-text provenance (+ the acknowledgement tick) and, once confirmed,
                         the undo. The tick gates "Confirm & run" below. -->
                    <app-card-safety
                      [turn]="m"
                      [acknowledged]="acked().has(m.id)"
                      [refusal]="resolveError()?.turnId === m.id ? resolveError()!.message : null"
                      (ackChange)="setAck(m.id, $event)"
                      (threadChanged)="messages.set($event)"
                      (reload)="reloadThread()"
                    />
                    <!-- A change the console guards with a typed word (PAUSE, REVOKE …) keeps it here: the
                         engine refuses the confirm (-28) without it, so "Confirm & run" waits for it too. -->
                    @if (
                      isPendingStatus(m.actionStatus) && confirmationWordOf(m.toolArgsJson);
                      as cw
                    ) {
                      <div class="card-word" data-testid="card-typed-word">
                        @if (cw.why) {
                          <p class="card-word-why">{{ cw.why }}</p>
                        }
                        <app-typed-confirm
                          [word]="cw.word"
                          [typed]="typedFor(m.id)"
                          (typedChange)="setTyped(m.id, $event)"
                        />
                      </div>
                    }
                    <!-- D13: a reviewed research card runs only with the operator's own reason (-28 without it). -->
                    @if (
                      isPendingStatus(m.actionStatus) && confirmationReasonOf(m.toolArgsJson);
                      as cr
                    ) {
                      <label class="card-reason" data-testid="card-reason">
                        <span
                          >Your reason (at least {{ cr.min }} characters, recorded with the
                          change)</span
                        >
                        <textarea
                          rows="2"
                          maxlength="1000"
                          [value]="reasonFor(m.id)"
                          (input)="setReason(m.id, $any($event.target).value)"
                        ></textarea>
                      </label>
                    }
                    <!--
                      A page command is not an engine call, so the http_action rendering below
                      cannot describe it: it has no method and no path, and the generic
                      fallback announced it as "not a call this console recognises" — which
                      reads as a warning about a command the operator themselves asked for.
                    -->
                    @if (uiActionOf(m); as ua) {
                      <div class="impact" data-severity="low">
                        <strong>{{ ua.command }}</strong>
                        @if (ua.detail) {
                          <span> — {{ ua.detail }}</span>
                        }
                      </div>
                      @if (ua.outcome) {
                        <div class="action-summary">{{ ua.outcome }}</div>
                      }
                    }
                    <!--
                    The proposal's own prose. The http_action producer puts everything in
                    toolArgsJson and leaves this empty, but the algo-engineer posts a written
                    proposal as the turn CONTENT — which used to render as nothing at all: a
                    badge, a status, and 1,168 silently discarded characters.
                  -->
                    @if (m.content) {
                      <div class="action-body md" [innerHTML]="m.content | markdown"></div>
                    }
                    @if (m.toolName !== 'ui_action' && parseAction(m); as pa) {
                      @if (impactOf(pa); as impact) {
                        <div class="impact" [attr.data-severity]="impact.severity">
                          <strong>{{ impact.verb }}</strong>
                          <span> — {{ impact.subject }}</span>
                        </div>
                      }
                      @if (pa.summary) {
                        <div class="action-summary md" [innerHTML]="pa.summary | markdown"></div>
                      }
                      @if (bodyRows(pa); as rows) {
                        @if (rows.length > 0) {
                          <dl class="impact-rows">
                            @for (row of rows; track row.label) {
                              <dt>{{ row.label }}</dt>
                              <dd>{{ row.value }}</dd>
                            }
                          </dl>
                        }
                      }
                      @for (field of longFields(pa); track field.label) {
                        <details class="raw-call long-text">
                          <summary>{{ field.label }} ({{ field.lines }} lines)</summary>
                          <pre class="tool-pre">{{ field.text }}</pre>
                        </details>
                      }
                      <details class="raw-call">
                        <summary>Raw call</summary>
                        <code class="action-call">{{ pa.method }} {{ pa.path }}</code>
                        @if (pa.body) {
                          <pre class="tool-pre">{{ pa.body }}</pre>
                        }
                      </details>
                    }
                    @if (isPendingStatus(m.actionStatus)) {
                      <div class="action-actions">
                        <button
                          type="button"
                          class="confirm"
                          [disabled]="
                            resolvingId() !== null ||
                            ackBlocked(m) ||
                            wordBlocked(m) ||
                            reasonBlocked(m)
                          "
                          [title]="
                            ackBlocked(m)
                              ? ackHint
                              : wordBlocked(m)
                                ? wordHint(m)
                                : reasonBlocked(m)
                                  ? 'Give your reason first'
                                  : ''
                          "
                          (click)="resolve(m, true)"
                        >
                          {{ resolvingId() === m.id ? 'Running…' : 'Confirm & run' }}
                        </button>
                        <button
                          type="button"
                          class="dismiss"
                          [disabled]="resolvingId() !== null"
                          (click)="resolve(m, false)"
                        >
                          Dismiss
                        </button>
                      </div>
                    } @else if (m.toolResultJson) {
                      <!-- A flatten only queues closes; an incomplete one must not hide in the result. -->
                      @if (flattenOf(m); as fo) {
                        <p
                          class="flatten-outcome"
                          data-testid="card-flatten-outcome"
                          [attr.data-kind]="fo.kind"
                          [attr.role]="fo.kind === 'queued' ? 'status' : 'alert'"
                        >
                          {{ fo.message }}
                        </p>
                      }
                      <details class="tool">
                        <summary>result ({{ m.actionStatus }})</summary>
                        <pre class="tool-pre">{{ m.toolResultJson }}</pre>
                      </details>
                    }
                  </div>
                  <time
                    class="msg-time"
                    [attr.datetime]="m.createdAtUtc"
                    [title]="m.createdAtUtc | date: 'full'"
                    >{{ m.createdAtUtc | date: timeFormat }}</time
                  >
                </div>
              }
            }
          }
        }

        <!--
          Shown for the WHOLE time the assistant is working, pinned under the newest item. It
          used to hide whenever a thinking block existed — but charts and tool strips land below
          that block, and the previous turn's block counted too, so the thread sat looking
          finished while work was still running. The operator asked to always see it.

          Keyed on narrationLive, not sending: the page-command path finishes the ask early and
          does the rest of the work inside the resolve, so reading sending() alone left the thread
          looking idle for the longest stretch of the turn.
        -->
        <!-- Two or more cards waiting: decide them together. -->
        <app-batch-review
          [turns]="messages()"
          [disabled]="resolvingId() !== null || sending()"
          (threadChanged)="messages.set($event)"
        />

        <!-- The live status line: the engine's progress events while a question runs (also
             after reopening the thread mid-question), "Thinking…" when there are none. -->
        <div class="msg" [hidden]="!narrationLive() && !progressShown()">
          <app-assistant-progress
            [llmInvocationId]="llmInvocationId()"
            [live]="narrationLive()"
            [startedAtUtc]="lastQuestionAt()"
            (shown)="progressShown.set($event)"
          />
        </div>

        @if (error()) {
          <div class="chat-state error">{{ error() }}</div>
        }

        <!-- A question left at a checkpoint with nobody resuming it: the page was closed or
             reloaded mid-answer, or Stop was pressed. Without this it sat there looking busy. -->
        @if (pausedTail()) {
          <div class="chat-state paused">
            This question paused before it finished.
            <button type="button" class="continue-paused" (click)="continuePaused()">
              Continue
            </button>
          </div>
        }

        @if (!loading() && messages().length === 0 && !sending() && !error() && !opener()) {
          <div class="chat-empty">{{ emptyText() }}</div>
        }

        <!-- Only while the reader has scrolled away from the bottom: the log stops following
             the stream, and this is how they get back to it. -->
        @if (!pinned()) {
          <button type="button" class="jump" (click)="jumpToLatest()">{{ jumpText() }}</button>
        }
      </div>

      @if (isAgent()) {
        <div class="hints" role="group" aria-label="Quick replies">
          @for (h of agentHints(); track h.label) {
            <button
              type="button"
              class="hint"
              [class.hint-stop]="h.send === null"
              [disabled]="
                h.send === null ? !runLive() || stopping() : sending() || !llmInvocationId()
              "
              [title]="h.send === null ? 'Stop the running agent' : 'Send “' + h.send + '”'"
              (click)="useHint(h.send)"
            >
              {{ h.label }}
            </button>
          }
        </div>
      }

      @if (pending().length || attachError()) {
        <div class="attach-tray">
          @for (a of pending(); track a.name + a.bytes) {
            <span class="chip" [title]="a.mediaType">
              {{ a.mediaType.startsWith('image/') ? '🖼' : '📄' }} {{ a.name }}
              <span class="muted">{{ sizeOf(a.bytes) }}</span>
              <button type="button" (click)="dropAttachment(a)" aria-label="Remove attachment">
                ✕
              </button>
            </span>
          }
          @if (attachError(); as err) {
            <span class="chip refused" [title]="err">⚠ {{ err }}</span>
          }
        </div>
      }

      <!--
        Drop target is the whole composer, not just the button: dragging a file onto a chat
        and having nothing happen is the failure people report as "it does not support
        attachments".
      -->
      <form
        class="chat-input"
        [class.dropping]="dropping()"
        (submit)="send($event)"
        (dragover)="onDragOver($event)"
        (dragleave)="dropping.set(false)"
        (drop)="onDrop($event)"
      >
        <button
          type="button"
          class="attach"
          (click)="fileInput.click()"
          [disabled]="sending()"
          title="Attach images or text files (csv, json, markdown, logs)"
          aria-label="Attach a file"
        >
          📎
        </button>
        <input
          #fileInput
          type="file"
          multiple
          hidden
          [accept]="acceptAttr"
          (change)="onFilesPicked($event)"
        />
        <textarea
          rows="2"
          [value]="question()"
          [disabled]="sending()"
          [placeholder]="composerPlaceholder()"
          (input)="question.set($any($event.target).value)"
          (keydown)="onKeydown($event)"
          (paste)="onPaste($event)"
          aria-label="Follow-up question"
        ></textarea>
        @if (sending() && !isAgent()) {
          <!-- The assistant has no work budget, so the operator is what ends a question. -->
          <button
            type="button"
            class="stop-asking"
            (click)="stopAsking()"
            title="Stop the assistant — what it has already read stays on the thread"
          >
            Stop
          </button>
        } @else {
          <button
            type="submit"
            [disabled]="
              sending() || (!question().trim() && !pending().length) || !llmInvocationId()
            "
          >
            Send
          </button>
        }
      </form>
    </section>
  `,
  styles: [
    `
      .card-word {
        margin: 6px 0;
        padding: 6px 8px;
        border: 1px solid var(--border);
        border-radius: 6px;
      }
      .flatten-outcome {
        margin: 6px 0;
        padding: 6px 8px;
        border: 1px solid var(--loss);
        border-radius: 6px;
        font-size: 0.85rem;
        overflow-wrap: anywhere;
      }
      .flatten-outcome[data-kind='queued'] {
        border-color: var(--border);
      }
      .card-word-why {
        margin: 0 0 4px;
        font-size: 0.82rem;
      }
      .card-reason {
        display: flex;
        flex-direction: column;
        gap: 3px;
        margin: 6px 0;
        font-size: 0.85rem;
      }
      .card-reason textarea {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 5px 8px;
        background: transparent;
        color: inherit;
        font: inherit;
      }

      /* The bubble, its screenshot and its chips stack; the timestamp stays beside the whole
         stack because this column is a single flex item of .msg. min-width:0 lets a long
         unbroken word shrink instead of forcing the column past the panel. */
      .msg-body {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 4px;
        min-width: 0;
        max-width: 100%;
      }
      .sent-attachments {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        justify-content: flex-end;
        max-width: 100%;
      }
      .sent-attachments .chip {
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .sent-attachments .chip {
        cursor: pointer;
        background: var(--bg-primary);
        font-size: 11px;
        padding: 2px 8px;
        border-radius: 999px;
        border: 1px solid var(--border);
        text-decoration: none;
        color: inherit;
      }

      .attach-tray {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        padding: 6px 10px 0;
      }
      .attach-tray .chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 2px 8px;
        font-size: 11px;
        border: 1px solid var(--border);
        border-radius: 999px;
        background: var(--bg-secondary, #f6f7f9);
      }
      .attach-tray .chip.refused {
        border-color: #ef5350;
        color: #ef5350;
      }
      .attach-tray .chip button {
        border: none;
        background: none;
        cursor: pointer;
        padding: 0;
        line-height: 1;
        color: inherit;
      }
      .chat-input .attach {
        border: none;
        background: none;
        cursor: pointer;
        font-size: 16px;
        padding: 0 6px;
      }
      /* The whole composer lights up, so it is obvious where a dragged file will land. */
      .chat-input.dropping {
        outline: 2px dashed #2962ff;
        outline-offset: -2px;
      }

      .chat {
        display: flex;
        flex-direction: column;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        overflow: hidden;
      }
      /* Shareable conversation id — pinned to the top of every chat so an
         operator can quote it ("take a look at #12345") for a review. */
      .chat-idbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        padding: 5px var(--space-3);
        border-bottom: 1px solid var(--border);
        background: var(--bg-secondary);
      }
      .idbar-label {
        font-size: 10px;
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-tertiary);
      }
      .idbar-id {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 2px 8px;
        border: 1px solid var(--border);
        border-radius: var(--radius-full);
        background: var(--bg-primary);
        color: var(--text-secondary);
        font-size: var(--text-xs);
        cursor: pointer;
        font-variant-numeric: tabular-nums;
      }
      .idbar-id:hover {
        border-color: var(--accent);
        color: var(--text-primary);
      }
      .idbar-hash {
        font-weight: var(--font-semibold);
        font-family: var(--font-mono, monospace);
      }
      .idbar-copy {
        font-size: 10px;
        color: var(--text-tertiary);
      }
      /* Full-page mode: fill the container; the log grows instead of capping. */
      .chat.fill {
        height: 100%;
        border: none;
        border-radius: 0;
      }
      .chat.fill .chat-log {
        flex: 1;
        max-height: none;
      }
      /* Opener (analysis brief) reads as prose, not a chat bubble. */
      .bubble.opener {
        max-width: 100%;
        background: transparent;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        padding: var(--space-3);
      }
      .chat-log {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        padding: var(--space-3);
        max-height: 320px;
        overflow-y: auto;
      }
      /* Bounded: a brief rarely proposes more than three trades, but nothing here may grow the
         header without limit. */
      .trecs {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: var(--space-2) var(--space-3);
        border-bottom: 1px solid var(--border);
        max-height: 220px;
        overflow-y: auto;
      }
      .trec {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .trec-line {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        font-size: var(--text-xs);
      }
      .trec-id {
        font-weight: var(--font-semibold);
        font-variant-numeric: tabular-nums;
        color: var(--text-primary);
      }
      .trec-levels {
        font-variant-numeric: tabular-nums;
        color: var(--text-secondary);
      }
      .trec-status {
        font-size: 10px;
        padding: 1px 6px;
        border-radius: var(--radius-full);
        background: var(--bg-tertiary);
        color: var(--text-secondary);
      }
      .trec-status[data-status='Filed'] {
        background: rgba(52, 199, 89, 0.16);
        color: var(--success, #16a34a);
      }
      .trec-status[data-status='Rejected'] {
        background: rgba(255, 59, 48, 0.12);
        color: var(--danger, #dc2626);
      }
      .trec-status[data-status='Parked'] {
        background: color-mix(in srgb, var(--accent) 14%, transparent);
        color: var(--accent);
      }
      .trec-reason,
      .trec-watch {
        font-size: 10px;
        color: var(--text-tertiary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .trec-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .trec-actions button {
        font-size: 10px;
        padding: 2px 8px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm, 4px);
        background: var(--bg-primary);
        color: var(--text-primary);
        cursor: pointer;
      }
      .trec-actions button:hover:not(:disabled) {
        border-color: var(--accent);
      }
      .trec-actions button:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .trec-actions .trec-file.confirming {
        border-color: var(--loss);
        color: var(--loss);
      }
      .trec-error {
        font-size: 10px;
        color: var(--loss);
      }
      .monitors {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: var(--space-2) var(--space-3);
        border-bottom: 1px solid var(--border);
        background: color-mix(in srgb, var(--accent) 5%, transparent);
      }
      .monitors-head {
        font-size: 10px;
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-secondary);
      }
      .monitor {
        display: flex;
        align-items: center;
        gap: var(--space-2);
      }
      .monitor-text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }
      .monitor-intent-line {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }
      .monitor-intent {
        flex: 1;
        min-width: 0;
        font-size: var(--text-xs);
        color: var(--text-primary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      /* Patient-hunter provenance badge — violet, matching the sweep cockpit. */
      .hunter-badge {
        flex: none;
        font-size: 9px;
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        padding: 1px 6px;
        border-radius: var(--radius-full);
        background: rgba(175, 82, 222, 0.16);
        color: #8944b8;
      }
      .mon-dir {
        flex: none;
        font-size: 9px;
        font-weight: var(--font-semibold);
        padding: 1px 6px;
        border-radius: var(--radius-full);
        background: var(--bg-tertiary);
        color: var(--text-secondary);
      }
      .mon-dir.buy {
        background: rgba(52, 199, 89, 0.16);
        color: var(--success, #16a34a);
      }
      .mon-dir.sell {
        background: rgba(255, 59, 48, 0.14);
        color: var(--danger, #dc2626);
      }
      .monitor-meta {
        font-size: 10px;
        color: var(--text-tertiary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .monitor-note {
        font-style: italic;
      }
      .monitor-cancel {
        flex: none;
        width: 22px;
        height: 22px;
        border: 1px solid var(--border);
        background: var(--bg-primary);
        color: var(--text-tertiary);
        border-radius: 50%;
        cursor: pointer;
        line-height: 1;
      }
      .monitor-cancel:hover {
        color: var(--loss);
        border-color: var(--loss);
      }
      .monitor-cancel:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      /* "Jump to latest" — sticky to the floor of the log, so it stays reachable however far
         up the reader has scrolled. */
      .jump {
        position: sticky;
        bottom: 2px;
        align-self: center;
        z-index: 2;
        margin-top: auto;
        padding: 3px 12px;
        font: inherit;
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        border: 1px solid var(--border);
        border-radius: var(--radius-full);
        background: var(--bg-secondary);
        color: var(--text-secondary);
        box-shadow: var(--shadow-sm, 0 1px 3px rgb(0 0 0 / 12%));
        cursor: pointer;
      }
      .jump:hover {
        border-color: var(--accent);
        color: var(--text-primary);
      }
      .chat-empty {
        font-size: var(--text-xs);
        color: var(--text-tertiary);
        line-height: 1.5;
        padding: var(--space-2) 0;
      }
      .chat-state {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: var(--text-xs);
        color: var(--text-secondary);
        padding: var(--space-1) 0;
      }
      .chat-state.error {
        color: var(--loss);
      }
      .continue-paused {
        font: inherit;
        color: var(--text-primary);
        background: transparent;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        padding: 2px 10px;
        cursor: pointer;
      }
      .msg {
        display: flex;
        justify-content: flex-start;
        /* Bottom-aligned so the timestamp sits on the bubble's last line, not floating
           beside a tall block of markdown. */
        align-items: flex-end;
        gap: 6px;
      }
      .msg.user {
        justify-content: flex-end;
      }
      /* Timestamps read outward from the bubble: after it for the agent, before it for the
         operator, so the column of times never cuts through the middle of the thread. */
      .msg-time {
        flex: none;
        font-size: var(--text-xs, 11px);
        font-variant-numeric: tabular-nums;
        color: var(--text-tertiary, var(--text-secondary));
        opacity: 0.75;
        padding-bottom: 2px;
        white-space: nowrap;
      }
      .msg.user .msg-time {
        order: -1;
      }
      /* Per-turn controls sit with the timestamp rather than on the bubble: they are about the
         turn, not part of what the model said, and an answer should not be framed by buttons. */
      .msg-foot {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        flex: none;
        padding-bottom: 2px;
      }
      .turn-action {
        border: none;
        background: none;
        padding: 0;
        font: inherit;
        font-size: var(--text-xs, 11px);
        color: var(--text-tertiary, var(--text-secondary));
        cursor: pointer;
        opacity: 0;
        transition: opacity 120ms ease;
        white-space: nowrap;
      }
      /* Revealed on hover or keyboard focus — present when wanted, quiet when not. Focus-visible
         is not optional here: hover-only controls are unreachable by keyboard. */
      .msg:hover .turn-action,
      .turn-action:focus-visible {
        opacity: 1;
      }
      .turn-action:hover {
        color: var(--accent, var(--text-primary));
        text-decoration: underline;
      }
      @media (prefers-reduced-motion: reduce) {
        .turn-action {
          transition: none;
        }
      }
      /* Citations are always visible — an unopened link is the thing that stops a claim being
         checked, so hiding them behind hover would defeat the point. */
      .citations {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin-top: 4px;
      }
      .cite-label {
        font-size: var(--text-xs, 11px);
        color: var(--text-tertiary, var(--text-secondary));
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .cite {
        font-size: var(--text-xs, 11px);
        font-variant-numeric: tabular-nums;
        padding: 1px 7px;
        border-radius: var(--radius-full, 999px);
        background: var(--bg-secondary, rgba(127, 127, 127, 0.12));
        color: var(--text-secondary);
        text-decoration: none;
        white-space: nowrap;
      }
      .cite:hover,
      .cite:focus-visible {
        color: var(--accent, var(--text-primary));
        background: color-mix(in srgb, var(--accent, #888) 14%, transparent);
      }
      .day-sep {
        display: flex;
        align-items: center;
        gap: 10px;
        margin: 6px 0 2px;
        color: var(--text-secondary);
        font-size: var(--text-xs, 11px);
      }
      .day-sep::before,
      .day-sep::after {
        content: '';
        flex: 1;
        border-top: 1px solid var(--border);
      }
      .bubble {
        max-width: 85%;
        padding: 7px 11px;
        border-radius: 12px;
        font-size: var(--text-sm);
        line-height: 1.5;
        word-break: break-word;
      }
      /* Assistant bubble: neutral surface, left-aligned. */
      .msg .bubble:not(.thinking) {
        background: var(--bg-tertiary);
        color: var(--text-primary);
        border-bottom-left-radius: 4px;
      }
      /* Operator bubble: accent, right-aligned. */
      .msg.user .bubble {
        background: var(--accent);
        color: #fff;
        border-bottom-left-radius: 12px;
        border-bottom-right-radius: 4px;
        white-space: pre-wrap;
      }
      .bubble.thinking {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        color: var(--text-secondary);
        background: var(--bg-tertiary);
      }
      /* Tool turn — a collapsible, low-emphasis note that the model pulled data. */
      .tool {
        width: 100%;
        border: 1px dashed var(--border);
        border-radius: 8px;
        background: var(--bg-secondary);
        font-size: var(--text-xs);
      }
      .tool > summary {
        cursor: pointer;
        padding: 5px 9px;
        color: var(--text-secondary);
        list-style: none;
      }
      .tool-hint {
        color: var(--text-tertiary);
        font-size: 10px;
      }
      .tool-body {
        padding: 0 9px 8px;
      }
      .tool-pre {
        margin: 4px 0 0;
        padding: 7px 9px;
        background: var(--bg-tertiary);
        border-radius: 6px;
        font-size: 11px;
        line-height: 1.45;
        white-space: pre-wrap;
        word-break: break-word;
        max-height: 220px;
        overflow: auto;
      }
      /* Action proposal — an operator-gated card. */
      .action-card {
        width: 100%;
        border: 1px solid var(--accent);
        border-radius: 10px;
        padding: 9px 11px;
        background: color-mix(in srgb, var(--accent) 7%, transparent);
      }
      .action-card[data-status='dismissed'] {
        border-color: var(--border);
        background: var(--bg-secondary);
        opacity: 0.7;
      }
      .action-card[data-status='confirmed'] {
        border-color: #1d8a3e;
        background: rgba(29, 138, 62, 0.08);
      }
      .action-card[data-status='failed'] {
        border-color: var(--loss);
        background: color-mix(in srgb, var(--loss) 8%, transparent);
      }
      .action-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 5px;
      }
      .action-badge {
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
      }
      .action-status {
        font-size: 10px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-secondary);
      }
      .action-summary {
        margin: 0 0 6px;
        font-size: var(--text-sm);
        line-height: 1.45;
      }
      /* Severity is the first thing read, so it carries colour and weight; the raw call
         is one disclosure away rather than the headline. */
      .impact {
        font-size: var(--text-sm);
        line-height: 1.5;
        padding: var(--space-2) var(--space-3);
        border-radius: var(--radius-sm);
        border-left: 3px solid var(--text-tertiary);
        background: var(--bg-tertiary);
        margin-bottom: var(--space-2);
      }
      .impact[data-severity='danger'] {
        border-left-color: var(--loss, #ff3b30);
        background: rgba(255, 59, 48, 0.08);
      }
      .impact[data-severity='warn'] {
        border-left-color: var(--warning, #ff9500);
        background: rgba(255, 149, 0, 0.08);
      }
      .impact[data-severity='unknown'] {
        border-left-color: var(--warning, #ff9500);
        border-left-style: dashed;
      }
      .impact-rows {
        display: grid;
        grid-template-columns: minmax(90px, auto) 1fr;
        gap: 2px var(--space-3);
        margin: 0 0 var(--space-2);
        font-size: var(--text-xs);
      }
      .impact-rows dt {
        color: var(--text-tertiary);
      }
      .impact-rows dd {
        margin: 0;
        color: var(--text-primary);
        overflow-wrap: anywhere;
      }
      .long-text .tool-pre {
        max-height: 360px;
        overflow: auto;
        white-space: pre;
      }
      .raw-call > summary {
        cursor: pointer;
        font-size: var(--text-xs);
        color: var(--text-tertiary);
        margin-bottom: var(--space-1);
      }
      .action-call {
        display: block;
        font-family: var(--font-mono, monospace);
        font-size: 11px;
        padding: 5px 8px;
        background: var(--bg-tertiary);
        border-radius: 6px;
        word-break: break-all;
      }
      .action-actions {
        display: flex;
        gap: 8px;
        margin-top: 9px;
      }
      .action-actions button {
        padding: 6px 13px;
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        border-radius: var(--radius-full);
        cursor: pointer;
      }
      .action-actions .confirm {
        border: 1px solid var(--accent);
        background: var(--accent);
        color: #fff;
      }
      .action-actions .dismiss {
        border: 1px solid var(--border);
        background: var(--bg-primary);
        color: var(--text-secondary);
      }
      .action-actions button:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      /* ── Chat-generated recommendation card ─────────────────────────────── */
      .rec-card {
        border: 1px solid var(--accent);
        border-radius: var(--radius-lg, 10px);
        background: var(--bg-primary);
        padding: 11px 13px;
        max-width: 96%;
        box-shadow: 0 1px 3px rgb(0 0 0 / 8%);
      }
      .rec-card[data-filed='true'] {
        border-color: var(--success, #16a34a);
      }
      .rec-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 7px;
      }
      .rec-badge {
        font-weight: var(--font-semibold, 600);
        font-size: var(--text-sm);
      }
      .rec-badge.buy {
        color: var(--success, #16a34a);
      }
      .rec-badge.sell {
        color: var(--danger, #dc2626);
      }
      .rec-conf {
        font-size: var(--text-xs);
        color: var(--text-secondary);
      }
      .rec-levels {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 12px;
        margin-bottom: 8px;
        font-size: var(--text-xs);
        font-variant-numeric: tabular-nums;
      }
      .rec-levels .lvl.entry {
        color: var(--text-primary);
      }
      .rec-levels .lvl.sl {
        color: var(--danger, #dc2626);
      }
      .rec-levels .lvl.tp {
        color: var(--success, #16a34a);
      }
      .rec-rationale {
        margin: 8px 0 0;
        font-size: var(--text-xs);
        color: var(--text-secondary);
        line-height: 1.45;
      }
      .rec-actions {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-top: 10px;
      }
      .rec-actions .file-signal {
        padding: 6px 14px;
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        border-radius: var(--radius-full);
        border: 1px solid var(--accent);
        background: var(--accent);
        color: #fff;
        cursor: pointer;
      }
      .rec-actions .file-signal:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .rec-hint {
        font-size: var(--text-xs);
        color: var(--text-tertiary, var(--text-secondary));
      }
      .rec-filed {
        margin-top: 10px;
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        color: var(--success, #16a34a);
      }
      /* A read-only proposal's standing — an agent that files for itself, or a plan its own
         checker refused. Deliberately quieter than .rec-filed: it is a state, not an outcome. */
      /* The card that opens a view — visually the heading of the group that follows it. */
      .rec-badge.market-state {
        background: color-mix(in srgb, var(--text-primary, #0f172a) 12%, transparent);
        color: var(--text-primary, #0f172a);
      }
      .rec-badge.scenario {
        background: color-mix(in srgb, var(--accent) 14%, transparent);
        color: var(--accent);
      }
      .rec-badge.hold {
        background: color-mix(in srgb, var(--text-secondary, #64748b) 16%, transparent);
        color: var(--text-secondary, #64748b);
      }
      .rec-status {
        margin-top: 8px;
        padding: 5px 9px;
        border-radius: var(--radius-sm, 6px);
        background: color-mix(in srgb, var(--text-secondary, #64748b) 10%, transparent);
        color: var(--text-secondary, #64748b);
        font-size: 12px;
      }
      .rec-edited {
        font-weight: var(--font-normal, 400);
        color: var(--warning, #b45309);
      }
      .rec-original {
        margin-top: 4px;
        font-size: var(--text-xs);
        color: var(--text-tertiary, var(--text-secondary));
      }
      .rec-original .mono {
        font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
      }
      .rec-original .rec-note {
        font-style: italic;
      }
      /* The pre-file editor replaces the action row, so it owns the same gap. */
      app-rec-file-editor {
        display: block;
        margin-top: 10px;
      }
      /* Markdown children are rendered via [innerHTML]; emulated encapsulation
         can't reach them, so keep only container-level rules here — the global
         .md styles in styles.scss handle headings/lists/etc. */
      .bubble.md {
        max-width: 92%;
      }
      .bubble.md > :first-child {
        margin-top: 0;
      }
      .bubble.md > :last-child {
        margin-bottom: 0;
      }
      .hints {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        padding: 6px var(--space-2) 0;
        border-top: 1px solid var(--border);
        background: var(--bg-secondary);
      }
      .hints + .chat-input {
        border-top: none;
      }
      .hint {
        font: inherit;
        font-size: 11px;
        padding: 2px 10px;
        border-radius: var(--radius-full);
        border: 1px solid var(--border);
        background: var(--bg-primary);
        color: var(--text-secondary);
        cursor: pointer;
      }
      .hint:hover:not(:disabled) {
        border-color: var(--accent);
        color: var(--text-primary);
      }
      .hint-stop:not(:disabled) {
        color: var(--loss);
      }
      .hint:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .chat-input {
        display: flex;
        gap: var(--space-2);
        padding: var(--space-2);
        border-top: 1px solid var(--border);
        background: var(--bg-secondary);
      }
      .chat-input textarea {
        flex: 1;
        resize: none;
        font: inherit;
        font-size: var(--text-sm);
        padding: 6px 9px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        color: var(--text-primary);
      }
      .chat-input textarea:disabled {
        opacity: 0.6;
      }
      .chat-input button {
        align-self: flex-end;
        padding: 7px 14px;
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        border: 1px solid var(--accent);
        background: var(--accent);
        color: #fff;
        border-radius: var(--radius-full);
        cursor: pointer;
      }
      .chat-input button:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .chat-input button.stop-asking {
        border-color: var(--loss);
        background: var(--loss);
      }
      .spinner {
        width: 13px;
        height: 13px;
        border: 2px solid var(--border);
        border-top-color: var(--accent);
        border-radius: 50%;
        animation: chat-spin 0.6s linear infinite;
        flex: none;
      }
      @keyframes chat-spin {
        to {
          transform: rotate(360deg);
        }
      }
    `,
  ],
})
export class AnalysisChatComponent {
  private readonly router = inject(Router);
  private readonly marketData = inject(MarketDataService);
  private readonly algoEngineer = inject(AlgoEngineerService);
  private readonly realtime = inject(RealtimeService);
  private readonly uiCommands = inject(UiCommandService);
  private readonly api = inject(ApiService);

  /** LlmInvocation id of the analysis being discussed (the thread anchor).
   *  When it changes (operator re-ran the analysis) the thread reloads. */
  readonly llmInvocationId = input.required<number>();

  /** Optional analysis brief rendered as the conversation opener (first
   *  assistant message) — used by the full-page chat so the brief + follow-ups
   *  scroll as one thread. */
  readonly opener = input<string | null>(null);

  /** When the opener was produced (the analysis's `invokedAt`), so the anchor turn carries a
   *  timestamp like every other turn. Optional: callers that pass no opener have none. */
  readonly openerAt = input<string | null>(null);

  /** When true the chat fills its container height (full-page use) instead of
   *  the default capped log height (embedded-in-modal use). */
  readonly fillHeight = input<boolean>(false);

  /**
   * Optional: called at send time to describe what the operator is looking at, and passed
   * with the question. The admin assistant supplies it; a spot-analysis thread has no page
   * beyond the analysis itself and leaves it null.
   */
  readonly contextProvider = input<(() => unknown | null) | null>(null);

  /**
   * Called at send time for a frame of the operator's screen, when they are sharing one.
   *
   * <p>Async because capturing a frame is: the provider grabs it from a live track. Returns
   * null whenever nothing is being shared, which is the normal case.</p>
   */
  readonly screenshotProvider = input<(() => Promise<string | null>) | null>(null);

  /**
   * Chat-created live monitors belong to a spot analysis. An assistant thread has none, so
   * it opts out rather than firing a request that can only ever return an empty list.
   */
  readonly showMonitors = input<boolean>(true);

  /** Empty-thread hint. The default speaks to a spot analysis; other hosts pass their own. */
  readonly emptyHint = input<string>(
    'Ask a follow-up about this analysis — e.g. “Why refuse the sell-stop?” or “What would flip you to a long?”',
  );

  /** Composer placeholder. */
  readonly placeholder = input<string>('Ask a follow-up question…');

  /** The "Conversation ID · copy" strip. Hosts with their own header suppress it. */
  readonly showIdBar = input<boolean>(true);

  /**
   * The conversation's Kind label (`Spot`, `Engineer`, `Wire`, …) when the host knows it. An
   * `Engineer` thread gets the algo-engineer run header, folds every tool call into a strip, uses
   * its own composer placeholder + quick replies, and never shows the spot-analysis monitors strip.
   */
  readonly kind = input<string | null>(null);

  /** True for an algo-engineer work-order conversation. */
  protected readonly isEngineer = computed(() => this.kind() === 'Engineer');

  /** True for a Wire market-intelligence briefing. */
  protected readonly isWire = computed(() => this.kind() === 'Wire');

  /**
   * True for EITHER agent thread — the run harness is not engineer-specific.
   *
   * <p>The run bar, the tool strip, the harness turn rendering and the stop button were all gated on
   * `isEngineer`, so a Wire briefing showed none of them: no status, no step count, no cost, no tool
   * calls, and no way to interrupt. That is not because Wire lacked the capability — a run is keyed
   * by its session anchor and both controllers delegate to the same handlers — it is because this
   * one comparison excluded it. Conversation #30119 spent $0.67 across three runs, invisibly, and a
   * tool defect that had been returning wrong data since Wire shipped could not be seen in the UI at
   * all.</p>
   */
  protected readonly isAgent = computed(() => this.isEngineer() || this.isWire());

  /** Which control plane this thread's run-state and stop calls go to. */
  private readonly agentRoute = computed<AgentRoute>(() =>
    this.isWire() ? 'wire' : 'algo-engineer',
  );

  /**
   * Monitors are shown wherever the host allows them — INCLUDING an Engineer thread. An
   * algo-engineer work order can arm the platform's long-horizon watchers, and the operator has
   * to be able to see one and cancel it from the conversation that created it. (These are not the
   * run bar's watch chips: those are short-lived, in-run waits on an engine job.)
   */
  protected readonly monitorsEnabled = computed(() => this.showMonitors());

  protected readonly composerPlaceholder = computed(() => {
    if (this.isEngineer())
      return 'Message the algo-engineer — a follow-up instruction, a question, or “continue”…';
    if (this.isWire())
      return 'Message Wire — a follow-up, a currency to decompose, or “what changed?”…';
    return this.placeholder();
  });

  protected readonly emptyText = computed(() => {
    if (this.isEngineer())
      return 'The work order is starting — the plan, tool calls, approvals and findings stream in here live.';
    if (this.isWire())
      return 'The briefing is starting — Wire’s reads, its reasoning and its answer stream in here live.';
    return this.emptyHint();
  });

  protected readonly engineerHints = ENGINEER_HINTS;

  /** Quick replies, per agent. Wire's are the questions its own tools answer. */
  protected readonly agentHints = computed(() => (this.isWire() ? WIRE_HINTS : ENGINEER_HINTS));

  /**
   * The thread. Structural equality on purpose: with a streaming agent the thread is refetched
   * about once a second, and most of those refetches carry a payload identical to the one on
   * screen. On reference equality every one of them re-ran the grouping and repainted the log.
   */
  protected readonly messages = signal<SpotAnalysisFollowUpTurnDto[]>([], {
    equal: structuralEqual,
  });
  protected readonly question = signal('');
  protected readonly loading = signal(false);
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Id of the action proposal currently being confirmed/dismissed, or null. */
  protected readonly resolvingId = signal<number | null>(null);
  /** The last resolve failure, with the card it belongs to, so that card can render it itself. */
  protected readonly resolveError = signal<{ turnId: number; message: string } | null>(null);
  /** Cards whose outside-text acknowledgement the operator ticked (gates their Confirm). */
  protected readonly acked = signal<ReadonlySet<number>>(new Set());
  protected readonly ackHint = `Tick “${ACK_LABEL}” first`;
  /** The progress line has something to show while the host itself is idle (reopened mid-question). */
  protected readonly progressShown = signal(false);
  /** When the newest question was asked — the progress line's elapsed time. */
  protected readonly lastQuestionAt = computed(() => {
    const t = this.messages();
    for (let i = t.length - 1; i >= 0; i--) if (t[i].role === 'User') return t[i].createdAtUtc;
    return null;
  });
  /** Active monitors created from this analysis (refetched on every tickle — hence structural). */
  protected readonly monitors = signal<AnalysisMonitorDto[]>([], { equal: structuralEqual });
  /** Monitor id currently being cancelled, or null. */
  protected readonly cancellingId = signal<number | null>(null);

  /** Every trade this analysis proposed, each with the id a monitor files it by. */
  protected readonly recs = signal<TradeRecommendationDto[]>([], { equal: structuralEqual });
  protected readonly recBusyId = signal<number | null>(null);
  protected readonly recBusyWhat = signal<'direct' | 'confirm' | 'file' | null>(null);
  /** "File now" places a trade, so it takes a second click on the same row. */
  protected readonly recConfirmId = signal<number | null>(null);
  protected readonly recError = signal<{ id: number; message: string } | null>(null);
  /** Id of the recommendation turn currently being filed as a signal, or null. */
  protected readonly filingId = signal<number | null>(null);
  /** Id of the recommendation turn whose pre-file editor is open, or null. */
  protected readonly editingId = signal<number | null>(null);
  /** Server error from the last filing attempt — rendered inside the editor. */
  protected readonly fileError = signal<string | null>(null);
  /** Brief "copied" confirmation after the operator copies the conversation id. */
  protected readonly copied = signal(false);

  /** Engineer threads: the session's latest run (null = none yet / not loaded). */
  protected readonly runState = signal<AlgoEngineerRunStateDto | null>(null, {
    equal: structuralEqual,
  });
  /** True once the first run-state fetch for the bound conversation settled. */
  protected readonly runLoaded = signal(false);
  protected readonly stopping = signal(false);
  protected readonly stopMessage = signal<{ text: string; ok: boolean } | null>(null);
  protected readonly runLive = computed(() => isRunLive(this.runState()?.status));
  /** Out-of-order guard: only the newest run-state response may land. */
  private runStateSeq = 0;

  /** The last render items handed to the template — the baseline every refresh is diffed against. */
  private prevItems: ChatItem[] = [];

  /**
   * The thread as render items — consecutive tool calls folded into one strip, thinking passages
   * folded into one block, harness turn kinds classified, day boundaries marked (against the
   * opener for the first turn, so the date is not drawn twice).
   *
   * Items the refresh did not change keep their previous object identity, so an OnPush child only
   * re-renders when its own content actually moved. Without that, a streaming run repainted every
   * card in the thread once a second.
   */
  protected readonly items = computed(() => {
    const next = groupTurns(this.messages(), this.isAgent(), this.openerAt());
    const stable = reuseUnchangedItems(this.prevItems, next);
    this.prevItems = stable;
    return stable;
  });

  /** Index of the newest thinking block — the only one that can be the live narration. */
  protected readonly latestThinkingIdx = computed(() => latestThinkingIndex(this.items()));

  /**
   * Is anything being written right now? An agent thread (Engineer or Wire) knows from its run
   * state; a plain analysis thread that streams thoughts has no run bar, so an in-flight ask is the
   * liveness signal there.
   *
   * <p>A resolve counts. When the assistant proposes page commands the ASK returns early — the
   * browser has to run them — and the work then continues inside the resolve call, which is the
   * longest part of the turn. Reading only `sending()` made the console go completely still at
   * exactly the moment there was most to wait for, with no way to tell it apart from finished.</p>
   */
  protected readonly narrationLive = computed(
    () => this.runLive() || this.sending() || this.resolvingId() !== null,
  );

  /** What the agent is doing right now, in words. Shared by the run bar and the live block. */
  protected readonly presence = computed(() => runPresence(this.runState()));
  protected readonly presenceText = computed(() => this.presence().text);

  /** Items rendered by `<app-engineer-turn>` rather than the chat's own bubbles and cards. */
  protected isHarnessItem(item: ChatItem): boolean {
    if (item.type === 'tools') return true;
    if (item.type !== 'turn') return false;
    return (
      item.kind === 'plan' ||
      item.kind === 'approval' ||
      item.kind === 'report' ||
      item.kind === 'notice' ||
      item.kind === 'decision'
    );
  }

  /** A strip or a thinking block is stamped with its latest turn; every other item with its own. */
  protected itemTime(item: ChatItem): string {
    return item.type === 'turn' ? item.turn.createdAtUtc : item.last.createdAtUtc;
  }

  protected setAck(turnId: number, on: boolean): void {
    this.acked.update((s) => {
      const next = new Set(s);
      if (on) next.add(turnId);
      else next.delete(turnId);
      return next;
    });
  }

  protected ackBlocked(m: SpotAnalysisFollowUpTurnDto): boolean {
    return approveBlockedByAck(m.toolArgsJson, this.acked().has(m.id));
  }

  /** What the operator has typed into each card's confirmation-word field, by card id. */
  protected readonly typedWords = signal<ReadonlyMap<number, string>>(new Map());
  protected readonly confirmationWordOf = confirmationWordOf;

  protected typedFor(turnId: number): string {
    return this.typedWords().get(turnId) ?? '';
  }

  protected setTyped(turnId: number, typed: string): void {
    this.typedWords.update((m) => new Map(m).set(turnId, typed));
  }

  protected wordBlocked(m: SpotAnalysisFollowUpTurnDto): boolean {
    return approveBlockedByWord(m.toolArgsJson, this.typedFor(m.id));
  }

  /** The operator's reason typed into a D13 card, by card id. */
  protected readonly cardReasons = signal<ReadonlyMap<number, string>>(new Map());
  protected readonly confirmationReasonOf = confirmationReasonOf;
  protected readonly actionStatusLabel = actionStatusLabel;

  protected reasonFor(turnId: number): string {
    return this.cardReasons().get(turnId) ?? '';
  }

  protected setReason(turnId: number, reason: string): void {
    this.cardReasons.update((m) => new Map(m).set(turnId, reason));
  }

  protected reasonBlocked(m: SpotAnalysisFollowUpTurnDto): boolean {
    return approveBlockedByReason(m.toolArgsJson, this.reasonFor(m.id));
  }

  protected wordHint(m: SpotAnalysisFollowUpTurnDto): string {
    const cw = confirmationWordOf(m.toolArgsJson);
    return cw ? `Type ${cw.word} first` : '';
  }

  /** Re-read the open thread (an undo that partly ran changed its card). */
  protected reloadThread(): void {
    const id = this.llmInvocationId();
    if (id) this.refreshThreadSilently(id);
  }

  /** Case-insensitive: the confirm buttons must not vanish because a writer spelled it `pending`. */
  protected isPendingStatus(status: string | null | undefined): boolean {
    return isStatus(status, 'Pending');
  }

  /**
   * Turn timestamps show SECONDS, not just hours and minutes. An agent run posts several
   * turns inside one minute — conversation 24272 has four between 05:56:25 and 05:56:44 —
   * so `HH:mm` would stamp them all identically and tell the reader nothing about order or
   * pace. The engine sends UTC with a `Z`, and DatePipe renders in the viewer's timezone;
   * the `title` carries the full date for anyone reconciling against an engine log.
   */
  protected readonly timeFormat = 'HH:mm:ss';

  /** Memoised parsed recommendations, keyed by turn id + payload so the chart's
   *  inputs stay reference-stable across change detection (a fresh array every
   *  CD would make the self-fetching chart re-query candles each cycle). */
  private readonly recCache = new Map<string, ParsedChatRec | null>();

  private readonly logEl = viewChild<ElementRef<HTMLDivElement>>('log');

  /** True while the log sits at (or within a few pixels of) the bottom — then it follows the stream. */
  protected readonly pinned = signal(true);
  /** Turns that arrived while the reader was scrolled away. */
  protected readonly newSince = signal(0);
  protected readonly jumpText = computed(() => jumpLabel(this.newSince()));
  private lastCount = 0;

  /** Cheap enough for a scroll handler: one layout read, and the signal only fires on a flip. */
  protected onLogScroll(): void {
    const el = this.logEl()?.nativeElement;
    if (!el) return;
    const atBottom = isPinnedToBottom(el);
    this.pinned.set(atBottom);
    if (atBottom) this.newSince.set(0);
  }

  protected jumpToLatest(): void {
    this.pinned.set(true);
    this.newSince.set(0);
    this.scrollToBottom('smooth');
  }

  private scrollToBottom(behavior: ScrollBehavior): void {
    const el = this.logEl()?.nativeElement;
    if (!el) return;
    // `scrollTo` rather than assigning scrollTop so the jump affordance can animate; the
    // follow-the-stream path stays instant, which is what makes growing text read as typing
    // instead of as a page that keeps sliding.
    if (typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior });
    else el.scrollTop = el.scrollHeight; // jsdom / very old engines have no element scrollTo
  }

  /** Debounce timer coalescing a burst of realtime tickles (the agentic ask loop
   *  persists several turns in quick succession) into one silent thread refresh. */
  private liveReloadTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // Carry out any page command the assistant proposed that needs no permission. Reads the
    // thread signal so it fires on the reply that created the card and on every refresh after
    // — `autoRan` is what stops the second of those repeating the command.
    effect(() => {
      const turns = this.messages();
      untracked(() => this.autoRunUiActions(turns));
    });

    // Load (or reload) the thread + monitors whenever the anchor id changes —
    // including the first render and after the operator re-runs the analysis.
    //
    // Untracked on purpose: the loaders read other signals (monitorsEnabled, isEngineer), and a
    // late-arriving conversation Kind must not re-run the clear-and-spinner thread load.
    effect(() => {
      const id = this.llmInvocationId();
      untracked(() => this.loadThread(id));
    });
    effect(() => {
      const id = this.llmInvocationId();
      const enabled = this.monitorsEnabled();
      untracked(() => (enabled ? this.loadMonitors(id) : this.monitors.set([])));
      untracked(() => (enabled ? this.loadRecs(id) : this.recs.set([])));
    });

    // Agent threads (Engineer or Wire): (re)load the run header whenever the conversation is bound
    // or turns out to be an agent one (the host may learn the Kind after the id).
    effect(() => {
      const id = this.llmInvocationId();
      const agent = this.isAgent();
      untracked(() => {
        this.runState.set(null);
        this.runLoaded.set(false);
        this.stopMessage.set(null);
        if (agent && id) this.loadRunState(id);
      });
    });

    // Follow the newest turn — but ONLY while the log is already parked at the bottom.
    //
    // A streaming run rewrites its last turn about once a second. The old rule scrolled to the
    // bottom on every one of those, which meant an operator reading something further up had the
    // log yanked out from under them once a second. Now: pinned → follow; scrolled away → leave
    // the scroll position exactly where they put it and count what they are missing.
    effect(() => {
      const count = this.messages().length;
      this.sending();
      untracked(() => {
        if (this.pinned()) {
          this.newSince.set(0);
          queueMicrotask(() => this.scrollToBottom('auto'));
        } else if (count > this.lastCount) {
          this.newSince.update((n) => n + (count - this.lastCount));
        }
        this.lastCount = count;
      });
    });

    // Live updates: the engine tickles `analysisConversationChanged` with the
    // anchor id whenever a turn is added / resolved / filed on ANY conversation
    // (by this operator in another tab, by another operator, or by a monitor
    // firing). When it's the thread we're showing, silently refresh so new turns,
    // flipped action statuses, and filed-signal badges appear without a reload.
    inject(DestroyRef).onDestroy(() => this.clearLostWatch());
    this.realtime.connect();
    this.realtime
      .on<{ llmInvocationId: number }>('analysisConversationChanged')
      .pipe(takeUntilDestroyed())
      .subscribe((p) => {
        if (!p || p.llmInvocationId !== this.llmInvocationId()) return;
        this.scheduleLiveReload();
      });
  }

  /**
   * Coalesce tickles and refresh the open thread.
   *
   * An Engineer thread refreshes even while the operator's own send is in flight: the agent
   * narrates into the thread as it works, and an `ask` that runs for minutes would otherwise
   * freeze the stream for exactly as long as the operator is waiting. The optimistic copy of
   * their message survives that refresh (`mergeOptimisticTurns`). Other chats keep the original
   * rule — they stream nothing, so a concurrent fetch would only race the send's own reload.
   */
  private scheduleLiveReload(): void {
    if (this.liveReloadTimer) clearTimeout(this.liveReloadTimer);
    this.liveReloadTimer = setTimeout(() => {
      const id = this.llmInvocationId();
      // The run header refreshes on every tickle, even mid-send: the agent's status line is
      // exactly what the operator is watching while their message is in flight.
      if (id && this.isAgent()) this.loadRunState(id);
      if (!id || (this.sending() && !this.isAgent())) return;
      this.refreshThreadSilently(id);
      this.loadMonitors(id);
      this.loadRecs(id);
    }, 400);
  }

  /** Refetch the thread WITHOUT the clear-and-spinner of loadThread, so a live
   *  update swaps the list in place rather than blanking the log. */
  private refreshThreadSilently(id: number): void {
    this.marketData.getAnalysisFollowUps(id, undefined, MAX_THREAD_TURNS).subscribe({
      next: (res) => {
        if (this.llmInvocationId() !== id) return;
        if (res?.status && res.data) {
          // The rec cache is keyed on turn id + payload, so a rec that was stamped Filed misses
          // on its own. Clearing it here instead threw away every parse once a second, and each
          // miss hands the self-fetching rec chart a fresh input array — which made it re-query
          // candles on every tickle.
          this.messages.set(mergeOptimisticTurns(res.data, this.messages()));
        }
      },
      error: () => {
        /* transient — the next tickle or a manual action will refresh */
      },
    });
  }

  private loadThread(llmInvocationId: number): void {
    this.messages.set([]);
    this.error.set(null);
    // A different conversation starts at its own bottom, with nothing "missed".
    this.prevItems = [];
    this.lastCount = 0;
    this.pinned.set(true);
    this.newSince.set(0);
    if (!llmInvocationId) return;

    this.loading.set(true);
    this.marketData.getAnalysisFollowUps(llmInvocationId, undefined, MAX_THREAD_TURNS).subscribe({
      next: (res) => {
        this.loading.set(false);
        // Guard against a stale response landing after the anchor changed.
        if (this.llmInvocationId() !== llmInvocationId) return;
        if (res?.status && res.data) this.messages.set(res.data);
      },
      error: () => {
        this.loading.set(false);
      },
    });
  }

  /** Copy the conversation id (the LlmInvocation id) to the clipboard so the
   *  operator can quote it when asking for a conversation to be reviewed. */
  protected copyId(): void {
    const id = this.llmInvocationId();
    if (!id) return;
    navigator.clipboard
      ?.writeText(String(id))
      .then(() => {
        this.copied.set(true);
        setTimeout(() => this.copied.set(false), 1500);
      })
      .catch(() => {
        /* clipboard blocked (e.g. insecure context) — the id stays visible */
      });
  }

  protected onKeydown(ev: KeyboardEvent): void {
    // Enter sends; Shift+Enter inserts a newline.
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      this.send();
    }
  }

  protected async send(ev?: Event): Promise<void> {
    ev?.preventDefault();
    const q = this.question().trim();
    const id = this.llmInvocationId();
    if (!q || this.sending() || !id) return;

    // Optimistically show the operator's question immediately.
    const optimistic: SpotAnalysisFollowUpTurnDto = {
      id: -Date.now(),
      llmInvocationId: id,
      role: 'User',
      content: q,
      createdAtUtc: new Date().toISOString(),
    };
    this.messages.update((m) => [...m, optimistic]);
    this.question.set('');
    this.sending.set(true);
    this.stopped = false;
    this.error.set(null);
    const sinceId = threadTail(this.messages())?.id ?? 0;

    let pageContext: unknown | null = null;
    try {
      pageContext = this.contextProvider()?.() ?? null;
    } catch {
      /* describing the page must never block the question */
    }

    let screenshot: string | null = null;
    try {
      screenshot = (await this.screenshotProvider()?.()) ?? null;
    } catch {
      /* the same rule as the page context: losing the picture must not lose the question */
    }

    // Taken and cleared BEFORE the request: a send that fails should not silently re-send
    // the same files on the next attempt, and leaving them in the tray implies they are
    // still going.
    const attachments = this.pending();
    this.pending.set([]);
    this.attachError.set(null);

    this.askSub = this.marketData
      .askAnalysisFollowUp(id, q, pageContext ?? undefined, screenshot, attachments)
      .subscribe({
        next: (res) => {
          if (this.llmInvocationId() !== id) {
            this.sending.set(false);
            return; // anchor changed mid-flight
          }
          if (res?.status && res.data) {
            this.afterAnswer(id, res.data, 0);
          } else {
            this.sending.set(false);
            this.error.set(res?.message || 'The model did not return a response. Try again.');
          }
        },
        error: (err) => {
          if (isTransportLoss(err) && !this.isAgent()) {
            this.watchLostRequest(id, sinceId, err);
            return;
          }
          this.sending.set(false);
          this.error.set(err?.message ?? 'Follow-up failed. Is the engine reachable?');
        },
      });
  }

  /**
   * Reload the whole thread so any tool turns and a pending action proposal appear — the ask
   * endpoint returns only the final turn — and, when that turn is a checkpoint, resume the
   * question. `sending` stays up across the chain: to the operator it is one answer.
   */
  private afterAnswer(id: number, last: SpotAnalysisFollowUpTurnDto, resumes: number): void {
    const paused = isCheckpointTurn(last) && !this.stopped;
    this.marketData.getAnalysisFollowUps(id, undefined, MAX_THREAD_TURNS).subscribe({
      next: (t) => {
        if (!paused) this.sending.set(false);
        if (this.llmInvocationId() !== id) return;
        if (t?.status && t.data) this.messages.set(t.data);
      },
      error: () => {
        if (!paused) this.sending.set(false);
      },
    });
    if (paused) this.resumePaused(id, resumes + 1);
  }

  /** Carry on a question that paused at a checkpoint. */
  private resumePaused(id: number, resumes: number): void {
    if (this.stopped) {
      this.sending.set(false);
      return;
    }
    this.sending.set(true);
    const sinceId = threadTail(this.messages())?.id ?? 0;
    this.askSub = this.marketData.resumeAnalysisFollowUp(id).subscribe({
      next: (res) => {
        if (this.llmInvocationId() !== id) {
          this.sending.set(false);
          return; // anchor changed mid-flight — the thread keeps its checkpoint
        }
        if (res?.status && res.data) {
          this.afterAnswer(id, res.data, resumes);
        } else {
          this.sending.set(false);
          this.error.set(
            res?.message || 'The assistant could not continue. Reply "continue" to retry.',
          );
        }
      },
      error: (err) => {
        if (isTransportLoss(err)) {
          this.watchLostRequest(id, sinceId, err);
          return;
        }
        this.sending.set(false);
        this.error.set(
          err?.message ?? 'The assistant could not continue. Reply "continue" to retry.',
        );
      },
    });
  }

  /** How often a lost request's thread is re-read, and how long a silent thread is trusted. */
  private static readonly LOST_POLL_MS = 4_000;
  private static readonly LOST_GIVE_UP_MS = 10 * 60_000;
  private lostTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Follow a question whose request was lost on the way back.
   *
   * <p>A long segment outlives the transport: the tunnel in front of the console gives up at
   * about 100 s, and one model round writing four scripts ran 166 s. The engine finishes
   * regardless and leaves a checkpoint, but the reply saying "resume me" went to a connection
   * that no longer existed, so the question sat paused for good (conversation #40936). The
   * thread is the durable record, so read where the question stands from there instead.</p>
   */
  private watchLostRequest(id: number, sinceId: number, err: unknown): void {
    this.clearLostWatch();
    let seenId = sinceId;
    let quietSince = Date.now();
    const fail = (message: string) => {
      this.sending.set(false);
      this.error.set(message);
    };
    const poll = () => {
      this.lostTimer = null;
      if (this.stopped) return;
      if (this.llmInvocationId() !== id) return this.sending.set(false);
      this.marketData.getAnalysisFollowUps(id, undefined, MAX_THREAD_TURNS).subscribe({
        next: (res) => {
          if (this.stopped) return;
          if (this.llmInvocationId() !== id) return this.sending.set(false);
          const thread = res?.status && res.data ? res.data : null;
          if (!thread) return again();
          this.messages.set(mergeOptimisticTurns(thread, this.messages()));
          const state = lostRequestState(thread, sinceId, isCheckpointTurn);
          const tailId = threadTail(thread)?.id ?? 0;
          if (tailId !== seenId) {
            seenId = tailId;
            quietSince = Date.now();
          }
          if (state === 'paused') return this.resumePaused(id, 1);
          if (state === 'answered') {
            this.sending.set(false);
            this.loadMonitors(id);
            this.loadRecs(id);
            return;
          }
          if (state === 'lost')
            return fail(
              (err as { message?: string })?.message ??
                'Follow-up failed. Is the engine reachable?',
            );
          again();
        },
        error: () => again(),
      });
    };
    const again = () => {
      if (Date.now() - quietSince > AnalysisChatComponent.LOST_GIVE_UP_MS)
        return fail('Lost contact with the assistant. Reply "continue" to pick it up.');
      this.lostTimer = setTimeout(poll, AnalysisChatComponent.LOST_POLL_MS);
    };
    poll();
  }

  private clearLostWatch(): void {
    if (this.lostTimer) clearTimeout(this.lostTimer);
    this.lostTimer = null;
  }

  /** The thread ends on a checkpoint and nothing here is resuming it. */
  protected readonly pausedTail = computed(
    () =>
      !this.sending() &&
      !this.loading() &&
      this.resolvingId() === null &&
      !this.isAgent() &&
      isCheckpointTurn(threadTail(this.messages())),
  );

  /** Resume a question found paused — the operator's click, so a second tab cannot race it. */
  protected continuePaused(): void {
    const id = this.llmInvocationId();
    if (!id || this.sending()) return;
    this.stopped = false;
    this.error.set(null);
    this.resumePaused(id, 1);
  }

  /** The request answering the current question (the first ask or a resume). */
  private askSub: Subscription | null = null;
  /** Set by Stop: no further resume is sent for this question. */
  private stopped = false;

  /**
   * End the current assistant question.
   *
   * <p>With no work budget, a question runs until it is answered — the operator is the only
   * limit, so there must be a way to exercise it. Aborting the request cancels the engine's
   * loop, which posts an "interrupted" note; a question paused between segments simply is not
   * resumed. Either way what was already read stays on the thread, and "continue" picks it up.</p>
   */
  protected stopAsking(): void {
    this.stopped = true;
    this.clearLostWatch();
    this.askSub?.unsubscribe();
    this.askSub = null;
    this.sending.set(false);
    const id = this.llmInvocationId();
    if (!id) return;
    this.marketData.getAnalysisFollowUps(id, undefined, MAX_THREAD_TURNS).subscribe({
      next: (t) => {
        if (this.llmInvocationId() === id && t?.status && t.data) this.messages.set(t.data);
      },
    });
  }

  /** Parse an ActionProposal's args JSON into a display-friendly call spec. */
  /** What this proposal will do, in the operator's terms. */
  protected impactOf(pa: { method: string; path: string }): ActionImpact {
    return describeAction(pa.method, pa.path);
  }

  /** The request body as label/value rows, so the card shows what changes rather than JSON. */
  protected bodyRows(pa: { body: string | null }): Array<{ label: string; value: string }> {
    if (!pa.body) return [];
    try {
      return humaniseBody(JSON.parse(pa.body));
    } catch {
      return [];
    }
  }

  /** Scripts and other long text in the body, shown as readable text rather than escaped JSON. */
  protected longFields(pa: {
    body: string | null;
  }): Array<{ label: string; text: string; lines: number }> {
    if (!pa.body) return [];
    try {
      return longTextFields(JSON.parse(pa.body));
    } catch {
      return [];
    }
  }

  /** What to say about a card that ran a flatten; null for every other card. */
  protected flattenOf(m: SpotAnalysisFollowUpTurnDto): FlattenOutcome | null {
    return flattenCardOutcome(this.parseAction(m)?.path, m.actionStatus, m.toolResultJson);
  }

  protected parseAction(
    m: SpotAnalysisFollowUpTurnDto,
  ): { method: string; path: string; body: string | null; summary: string } | null {
    if (!m.toolArgsJson) return null;
    try {
      const a = JSON.parse(m.toolArgsJson) as {
        method?: string;
        path?: string;
        summary?: string;
        body?: unknown;
      };
      // The assistant addresses operations by operationId; the spot chat's http_action
      // carries a literal method + path. Render either.
      const withOp = a as typeof a & { operationId?: string; route?: Record<string, unknown> };
      const opPath = withOp.operationId ? String(withOp.operationId).replace(/_/g, ' · ') : '';
      return {
        method: (a.method || (withOp.operationId ? '' : 'POST')).toUpperCase(),
        path: a.path || opPath,
        summary: a.summary || '',
        body:
          a.body == null
            ? null
            : typeof a.body === 'string'
              ? a.body
              : JSON.stringify(a.body, null, 2),
      };
    } catch {
      return null;
    }
  }

  /** Confirm (execute) or dismiss a proposed action; the engine returns the
   *  full refreshed thread.
   *
   *  `opts` carries the operator's reason and, on an algo-engineer approval card,
   *  their edited values. A refusal (a bad amendment, a policy block) comes back
   *  as `status:false` with a message the OPERATOR needs to read next to the card
   *  they are looking at — so it is routed there as well as to the thread's error
   *  line, and the composer that raised it is left standing with its text intact. */
  protected resolve(
    m: SpotAnalysisFollowUpTurnDto,
    confirm: boolean,
    opts?: ResolveApprovalOptions,
  ): void {
    if (this.resolvingId() !== null) return;

    // A page command runs HERE, not on the engine. Run it first, then report what happened —
    // the engine records the outcome rather than executing anything, so if this ran the other
    // way round the thread would say "Confirmed" for a command that never executed.
    if (confirm && m.toolName === UI_ACTION_TOOL) {
      void this.runUiAction(m, opts);
      return;
    }

    let options: ResolveApprovalOptions | undefined =
      confirm && this.acked().has(m.id) ? { ...opts, acknowledgeUntrusted: true } : opts;
    if (confirm && confirmationWordOf(m.toolArgsJson))
      options = { ...options, typedConfirmation: this.typedFor(m.id) };
    if (confirm && confirmationReasonOf(m.toolArgsJson))
      options = { ...options, reason: this.reasonFor(m.id) };
    this.postResolve(m, confirm, options);
  }

  /** The plain resolve round-trip, once any client-side work is done. */
  private postResolve(
    m: SpotAnalysisFollowUpTurnDto,
    confirm: boolean,
    opts?: ResolveApprovalOptions,
  ): void {
    const id = this.llmInvocationId();
    this.resolvingId.set(m.id);
    this.error.set(null);
    this.resolveError.set(null);
    this.marketData.resolveFollowUpAction(m.id, confirm, opts).subscribe({
      next: (res) => {
        this.resolvingId.set(null);
        if (this.llmInvocationId() !== id) return;
        if (res?.status && res.data) {
          this.messages.set(res.data);
          // The resolve may have resumed the question, and that resume may itself have paused.
          const tail = res.data[res.data.length - 1];
          if (isCheckpointTurn(tail)) this.resumePaused(id, 1);
        } else
          this.failResolve(m, res?.message || 'Could not resolve the action.', res?.responseCode);
        // A confirmed action may have created a monitor — refresh the strip.
        this.loadMonitors(id);
        // An approval wakes the agent's run — pick up its new status.
        if (this.isAgent()) this.loadRunState(id);
      },
      error: (err: unknown) => {
        this.resolvingId.set(null);
        const e = errorEnvelope(err);
        this.failResolve(m, e.message ?? 'Action failed. Is the engine reachable?', e.code);
      },
    });
  }

  /**
   * Run a page command the assistant proposed, then report the outcome.
   *
   * <p>Only commands a MOUNTED page registered can run — {@link UiCommandService} refuses
   * anything else — so a model that invents a command name, or names a real one after the
   * operator has navigated away, gets a refusal rather than a surprise.</p>
   */
  private async runUiAction(
    m: SpotAnalysisFollowUpTurnDto,
    opts?: ResolveApprovalOptions,
  ): Promise<void> {
    const call = parseUiAction(m.toolArgsJson);
    if (!call) {
      this.postResolve(m, false, {
        ...opts,
        reason: 'The proposed page command could not be read.',
      });
      return;
    }
    this.resolvingId.set(m.id);
    const result = await this.uiCommands.execute(call.command, call.args);
    this.resolvingId.set(null);
    // Confirm either way: the card records what happened, and a failed command is a fact the
    // thread should carry, not something to hide by dismissing the card.
    this.postResolve(m, true, {
      ...opts,
      clientOk: result.ok,
      clientOutcome: result.message,
      ...splitClientData(result.data),
    });
  }

  /**
   * Carry out the page commands that need no permission.
   *
   * <p>Most chart commands are view changes the operator could make from the toolbar in one
   * click and undo in one more. Routing those through an approval card would make asking the
   * assistant slower than not asking it, which is the whole reason it exists. Only a command
   * the page marked `confirm` — the ones that destroy work — waits for a click.</p>
   */
  private autoRunUiActions(turns: readonly SpotAnalysisFollowUpTurnDto[]): void {
    if (this.resolvingId() !== null) return;
    const pending = turns.find(
      (t) =>
        t.role === 'ActionProposal' &&
        t.toolName === UI_ACTION_TOOL &&
        this.isPendingStatus(t.actionStatus) &&
        !this.autoRan.has(t.id),
    );
    if (!pending) return;
    const call = parseUiAction(pending.toolArgsJson);
    if (!call) return;
    if (!this.uiCommands.has(call.command)) return;
    if (this.uiCommands.requiresConfirmation(call.command)) return;
    // Once per turn: the thread is refetched after every resolve, and re-running on each
    // refresh would repeat the command.
    this.autoRan.add(pending.id);
    void this.runUiAction(pending);
  }

  /**
   * A page command card, described for the operator.
   *
   * <p>Returns null for every other kind of proposal so the engine-call rendering keeps the
   * card to itself.</p>
   */
  protected uiActionOf(
    m: SpotAnalysisFollowUpTurnDto,
  ): { command: string; detail: string; outcome: string } | null {
    if (m.toolName !== UI_ACTION_TOOL) return null;
    const call = parseUiAction(m.toolArgsJson);
    if (!call) return { command: 'Unreadable page command', detail: '', outcome: '' };
    const detail = Object.entries(call.args)
      .map(([k, v]) => `${k}: ${String(v)}`)
      .join(', ');
    let outcome = '';
    try {
      const r = m.toolResultJson ? (JSON.parse(m.toolResultJson) as Record<string, unknown>) : null;
      const text = r?.['outcome'] ?? r?.['reason'];
      if (typeof text === 'string') outcome = text;
    } catch {
      /* a card with an unreadable result still renders its command */
    }
    return { command: call.command, detail, outcome };
  }

  // ── Attachments ──────────────────────────────────────────────────────────
  protected readonly acceptAttr = ACCEPT_ATTR;
  protected readonly pending = signal<Attachment[]>([]);
  protected readonly dropping = signal(false);
  /** Why the last file was refused, shown as a chip until the next attempt. */
  protected readonly attachError = signal<string | null>(null);

  /**
   * Open one attachment in a new tab.
   *
   * <p>Fetched as a blob rather than linked directly: that route is permission-gated, and a
   * plain `<a href>` navigation carries no Authorization header, so it would 401 — the same
   * reason the turn screenshot is fetched this way.</p>
   */
  protected async openAttachment(turnId: number, index: number, name?: string): Promise<void> {
    const blob = await this.api.getBlob(
      `/market-data/analyze/follow-up/${turnId}/attachment/${index}`,
    );
    if (!blob) {
      this.error.set('That attachment could not be loaded.');
      return;
    }
    // Only a raster image is opened (as a same-origin blob: document it could not script); an
    // SVG / HTML / PDF the server labels as such is downloaded as opaque bytes instead.
    openOrDownloadBlob(blob, name || `attachment-${turnId}-${index}`);
  }

  protected sizeOf(bytes: number): string {
    return formatBytes(bytes);
  }

  protected dropAttachment(target: Attachment): void {
    this.pending.update((list) => list.filter((a) => a !== target));
  }

  protected async onFilesPicked(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    await this.accept(Array.from(input.files ?? []));
    // Clear the input or picking the SAME file twice in a row fires no change event.
    input.value = '';
  }

  protected onDragOver(ev: DragEvent): void {
    if (!ev.dataTransfer?.types.includes('Files')) return;
    ev.preventDefault();
    this.dropping.set(true);
  }

  protected async onDrop(ev: DragEvent): Promise<void> {
    if (!ev.dataTransfer?.files.length) return;
    ev.preventDefault();
    this.dropping.set(false);
    await this.accept(Array.from(ev.dataTransfer.files));
  }

  /**
   * Pasting an image straight into the composer.
   *
   * <p>This is how a screenshot usually arrives — ⌘⇧4 then ⌘V — and without it the operator
   * has to save to disk first for no reason. Text paste is left entirely alone: it is the
   * normal case and must keep working.</p>
   */
  protected async onPaste(ev: ClipboardEvent): Promise<void> {
    const files = Array.from(ev.clipboardData?.files ?? []);
    if (files.length === 0) return;
    ev.preventDefault();
    await this.accept(files);
  }

  private async accept(files: File[]): Promise<void> {
    if (files.length === 0) return;
    const { attachments, refused } = await readAttachments(files, this.pending().length);
    if (attachments.length) this.pending.update((list) => [...list, ...attachments]);
    this.attachError.set(refused.length ? refused.join('; ') : null);
  }

  /** Turn ids already auto-run, so a thread refresh cannot replay them. */
  private readonly autoRan = new Set<number>();

  /**
   * An approval card renders its own failure, so the thread's error line stays quiet for it — the
   * same sentence in two places reads as two problems. Every other proposal has no card of its own
   * to show it on, so those keep the line.
   */
  private failResolve(m: SpotAnalysisFollowUpTurnDto, message: string, code?: string | null): void {
    if (code === ACK_REQUIRED_CODE) {
      // The engine wants the outside-text check (the card stays pending): untick and say so on the card.
      this.setAck(m.id, false);
      message = `Not run — ${message.replace(/\.?$/, '.')} Tick “${ACK_LABEL}” and approve again.`;
    }
    if (code === WORD_REQUIRED_CODE) {
      // The typed word was missing or wrong (the card stays pending): clear the field and say so on the card.
      this.setTyped(m.id, '');
      message = `Not run — ${message.replace(/\.?$/, '.')}`;
    }
    this.resolveError.set({ turnId: m.id, message });
    // Approval cards (and every engine-write card, via its safety strip) show it themselves.
    if (m.toolName !== 'approval' && m.role !== 'ActionProposal') this.error.set(message);
  }

  /**
   * Parse a "chart" tool turn into a visual spec, or null so the caller falls back to the generic
   * tool disclosure — which is the right rendering for a spec this build does not understand
   * (a chart type added engine-side before the UI ships) as well as for a rejected call, whose
   * payload is an `error` the reader still wants to see.
   *
   * <p>Memoised on turn id + payload for the same reason `parseRec` is: a fresh object on every
   * change-detection pass is a new `input` to a self-fetching chart, which would re-query its
   * candle window once per cycle.</p>
   */
  protected parseChart(m: SpotAnalysisFollowUpTurnDto): VisualSpec | null {
    return this.cachedSpec(m, 'chart', parseVisualSpec) as VisualSpec | null;
  }

  /** Parse a "price_chart" tool turn into its annotation layer. Same fallback and memoisation. */
  protected parsePriceChart(m: SpotAnalysisFollowUpTurnDto): PriceChartSpec | null {
    return this.cachedSpec(m, 'price_chart', parsePriceChartSpec) as PriceChartSpec | null;
  }

  private readonly vizCache = new Map<string, VisualSpec | PriceChartSpec | null>();

  private cachedSpec(
    m: SpotAnalysisFollowUpTurnDto,
    toolName: string,
    parse: (json: string) => VisualSpec | PriceChartSpec | null,
  ): VisualSpec | PriceChartSpec | null {
    if (m.toolName !== toolName || !m.toolResultJson) return null;
    const key = `${m.id}:${m.toolResultJson}`;
    const cached = this.vizCache.get(key);
    if (cached !== undefined) return cached;
    const parsed = parse(m.toolResultJson);
    this.vizCache.set(key, parsed);
    return parsed;
  }

  /** Parse a "recommend" tool turn's payload into a chart-ready recommendation.
   *  Returns null when the payload is missing/invalid so the caller falls back
   *  to the generic tool rendering. Memoised for input stability. */
  protected parseRec(m: SpotAnalysisFollowUpTurnDto): ParsedChatRec | null {
    if (m.toolName !== 'recommend' || !m.toolResultJson) return null;
    const key = `${m.id}:${m.toolResultJson}`;
    const cached = this.recCache.get(key);
    if (cached !== undefined) return cached;

    let parsed: ParsedChatRec | null = null;
    try {
      const r = JSON.parse(m.toolResultJson) as {
        symbol?: string;
        timeframe?: string;
        asOfUtc?: string;
        action?: string;
        entryPrice?: number;
        stopLoss?: number | null;
        takeProfit?: number | null;
        confidence?: number;
        riskRewardRatio?: number | null;
        rationale?: string;
        filedSignalId?: number | null;
        recommendationId?: number | null;
        readOnly?: boolean;
        statusNote?: string | null;
        kind?: string;
        regime?: string | null;
        probability?: number | null;
        triggerLevel?: number | null;
        triggerOp?: string | null;
        levels?: {
          price?: number | null;
          op?: string | null;
          direction?: string | null;
          isSelf?: boolean;
        }[];
        operatorModified?: boolean;
        operatorNote?: string | null;
        modelOriginal?: {
          action?: string;
          entryPrice?: number;
          stopLoss?: number | null;
          takeProfit?: number | null;
          confidence?: number;
          riskRewardRatio?: number | null;
        } | null;
      };
      const action =
        r.action === 'Buy' || r.action === 'Sell' || r.action === 'Hold' ? r.action : null;
      // Entry is the only level a directional card cannot be drawn without. Requiring SL and
      // TP too meant a filed rec whose target the operator cleared fell back to
      // a raw-JSON blob — the card vanished at exactly the moment it mattered.
      //
      // A Hold has no levels at all and must NOT be held to that: it is the market an agent
      // looked at and declined, and requiring an entry would drop the card and with it the
      // chart, which is the only thing a decline has to show.
      const hasEntry = typeof r.entryPrice === 'number';
      // Neither a branch nor a market-state card is a trade, whatever else the payload says.
      const isScenario = r.kind === 'scenario';
      const isMarketState = r.kind === 'view';
      if (action && r.symbol && (hasEntry || action === 'Hold' || isScenario || isMarketState)) {
        parsed = {
          symbol: r.symbol,
          timeframe: r.timeframe || 'H1',
          asOfUtc: r.asOfUtc || new Date().toISOString(),
          action,
          entryPrice: hasEntry ? (r.entryPrice as number) : null,
          stopLoss: typeof r.stopLoss === 'number' ? r.stopLoss : null,
          takeProfit: typeof r.takeProfit === 'number' ? r.takeProfit : null,
          // `?? 0` printed "conf 0%" for a rec that simply carried no confidence —
          // a fabricated value indistinguishable from a genuine zero. Null means unknown
          // and renders as "conf —".
          confidencePct: typeof r.confidence === 'number' ? Math.round(r.confidence * 100) : null,
          riskRewardRatio: r.riskRewardRatio ?? null,
          rationale: r.rationale || '',
          filedSignalId: r.filedSignalId ?? null,
          recommendationId: typeof r.recommendationId === 'number' ? r.recommendationId : null,
          readOnly: r.readOnly === true,
          statusNote: r.statusNote || null,
          isScenario,
          isMarketState,
          regime: r.regime || null,
          probabilityPct:
            typeof r.probability === 'number' ? Math.round(r.probability * 100) : null,
          // The branch's own level solid and labelled; its siblings faint, because where a
          // trigger sits relative to the others is most of what makes it readable.
          chartLevels: (r.levels ?? [])
            .filter((lv) => typeof lv.price === 'number')
            .map((lv) => ({
              price: lv.price as number,
              label: `${(lv.op ?? '').toUpperCase()} ${lv.price}`,
              tone:
                lv.direction === 'Up'
                  ? 'up'
                  : lv.direction === 'Down'
                    ? 'down'
                    : ('neutral' as const),
              muted: lv.isSelf !== true,
            })) as SpotRecChartLevel[],
          operatorModified: r.operatorModified === true,
          operatorNote: r.operatorNote || null,
          modelOriginal: describeModelOriginal(r.modelOriginal),
          chartRecs: hasEntry
            ? [
                {
                  label: `${action} ${r.symbol}`,
                  action,
                  entryPrice: r.entryPrice as number,
                  stopLoss: typeof r.stopLoss === 'number' ? r.stopLoss : null,
                  takeProfit: typeof r.takeProfit === 'number' ? r.takeProfit : null,
                },
              ]
            : [],
        };
      }
    } catch {
      parsed = null;
    }
    this.recCache.set(key, parsed);
    return parsed;
  }

  /** Seed the inline editor from a parsed rec. */
  /** The rec as a filable one, or null when it is a stand-aside with nothing to file. */
  protected asDirectional(rec: ParsedChatRec): DirectionalChatRec | null {
    return !rec.isScenario && !rec.isMarketState && rec.action !== 'Hold' && rec.entryPrice !== null
      ? (rec as DirectionalChatRec)
      : null;
  }

  protected recSeed(rec: DirectionalChatRec): RecFileSeed {
    return {
      symbol: rec.symbol,
      action: rec.action,
      entryPrice: rec.entryPrice,
      stopLoss: rec.stopLoss,
      takeProfit: rec.takeProfit,
      confidence: rec.confidencePct === null ? null : rec.confidencePct / 100,
    };
  }

  /** True while a retire/branch call is in flight — both controls hide rather than double-fire. */
  protected readonly turnActionBusy = signal(false);

  /** Convenience for the template: any operation that should hide the per-turn controls. */
  protected busy(): boolean {
    return this.turnActionBusy() || this.sending() || this.filingId() !== null;
  }

  /**
   * Entities the engine resolved out of this answer, for the "Mentions" row.
   *
   * Stored on the turn's tool columns — unused on an Assistant turn — so the links need no second
   * round trip. Parsing is defensive and cached: a malformed payload renders no links rather than
   * breaking the bubble the operator came to read.
   */
  protected citationsOf(m: SpotAnalysisFollowUpTurnDto): AnswerCitationLink[] {
    if (m.toolName !== 'citations' || !m.toolResultJson) return [];
    const cached = this.citationCache.get(m.id);
    if (cached !== undefined) return cached;

    let parsed: AnswerCitationLink[] = [];
    try {
      const raw = JSON.parse(m.toolResultJson) as AnswerCitationLink[];
      parsed = Array.isArray(raw)
        ? raw.filter(
            (c) => c && typeof c.kind === 'string' && typeof c.id === 'number' && !!c.route,
          )
        : [];
    } catch {
      parsed = [];
    }
    this.citationCache.set(m.id, parsed);
    return parsed;
  }

  private readonly citationCache = new Map<number, AnswerCitationLink[]>();

  /**
   * Take an answer out of the conversation's context so it can be replaced.
   *
   * A bad reply can otherwise only be argued with: it stays in the transcript, is re-sent on every
   * subsequent turn, and conditions everything after it. Everything AFTER the retired turn goes too
   * — a later answer written knowing this one is not a coherent continuation once it is gone — so
   * the operator is told how much is being removed before it happens.
   */
  protected retireTurn(m: SpotAnalysisFollowUpTurnDto): void {
    if (this.busy()) return;
    if (
      !confirm(
        'Take this answer (and anything after it) out of the conversation, so you can ask again?\n\n' +
          'The record is kept — this only changes what the model sees next.',
      )
    )
      return;

    const id = this.llmInvocationId();
    this.turnActionBusy.set(true);
    this.error.set(null);
    this.marketData.retireTurn(m.id).subscribe({
      next: (res) => {
        this.turnActionBusy.set(false);
        if (this.llmInvocationId() !== id) return;
        if (res?.status) {
          this.citationCache.clear();
          // Silent refetch: the turns are already gone server-side, and a clear-and-spinner
          // would make a deliberate edit look like the thread reloading from scratch.
          this.refreshThreadSilently(id);
        } else {
          // Refused — most often a resolved approval card in the removed range, which may have
          // executed a live call. The engine's own words are more useful than a generic failure.
          this.error.set(res?.message ?? 'That turn could not be retired.');
        }
      },
      error: () => {
        this.turnActionBusy.set(false);
        this.error.set('That turn could not be retired.');
      },
    });
  }

  /**
   * Branch the conversation at this turn.
   *
   * The branch inherits the original snapshot and analysis, so exploring an alternative costs
   * nothing extra and the original line survives untouched. Approval cards come across as inert
   * history: a pending decision is never offered twice.
   */
  protected forkHere(m: SpotAnalysisFollowUpTurnDto): void {
    if (this.busy()) return;

    const id = this.llmInvocationId();
    if (id === null) return;

    this.turnActionBusy.set(true);
    this.error.set(null);
    this.marketData.forkConversation(id, m.id).subscribe({
      next: (res) => {
        this.turnActionBusy.set(false);
        if (res?.status && res.data) {
          // Navigating is the point — the operator asked to work on the branch.
          void this.router.navigate(['/conversations', res.data.conversationId]);
        } else {
          this.error.set(res?.message ?? 'The conversation could not be branched.');
        }
      },
      error: () => {
        this.turnActionBusy.set(false);
        this.error.set('The conversation could not be branched.');
      },
    });
  }

  /** Open the pre-filled editor on one rec card. */
  protected openEditor(m: SpotAnalysisFollowUpTurnDto): void {
    if (this.filingId() !== null) return;
    this.fileError.set(null);
    this.editingId.set(m.id);
  }

  protected closeEditor(): void {
    if (this.filingId() !== null) return;
    this.editingId.set(null);
    this.fileError.set(null);
  }

  /** File a chat-generated recommendation as a live signal through the risk
   *  gates. `overrides` carries the operator's edits and is empty when they
   *  filed the model's values untouched; the engine returns the full refreshed
   *  thread (the rec turn comes back stamped "Filed").
   *
   *  The blind `confirm()` this used to open is gone — the editor itself is the
   *  deliberate step, and it shows the operator the exact geometry they are
   *  about to commit instead of asking them to trust a sentence. */
  protected fileSignal(m: SpotAnalysisFollowUpTurnDto, overrides: RecFileOverrides): void {
    if (this.filingId() !== null) return;
    const id = this.llmInvocationId();
    this.filingId.set(m.id);
    this.error.set(null);
    this.fileError.set(null);
    this.marketData.fileFollowUpSignal(m.id, overrides).subscribe({
      next: (res) => {
        this.filingId.set(null);
        if (this.llmInvocationId() !== id) return;
        if (res?.status && res.data) {
          this.recCache.clear(); // filed turn re-parses with its new filedSignalId
          this.editingId.set(null);
          this.messages.set(res.data);
        } else {
          // Kept on the editor, not the thread-level error strip: a rejected
          // level is something the operator fixes right here in the form.
          this.fileError.set(res?.message || 'Could not file the signal.');
        }
      },
      error: (err) => {
        this.filingId.set(null);
        this.fileError.set(err?.message ?? 'Filing failed. Is the engine reachable?');
      },
    });
  }

  /** Fetch the agent session's latest run for the header. A failure keeps the last state. */
  private loadRunState(sessionId: number): void {
    const seq = ++this.runStateSeq;
    this.algoEngineer.getRunState(sessionId, this.agentRoute()).subscribe({
      next: (res) => {
        if (seq !== this.runStateSeq || this.llmInvocationId() !== sessionId) return;
        this.runLoaded.set(true);
        if (res?.status) this.runState.set(res.data ?? null);
      },
      error: () => {
        if (seq !== this.runStateSeq || this.llmInvocationId() !== sessionId) return;
        this.runLoaded.set(true);
      },
    });
  }

  /** Stop the agent session's active run. Shared by the header button and the "stop" chip. */
  protected stopRun(): void {
    const id = this.llmInvocationId();
    if (!id || this.stopping()) return;
    this.stopping.set(true);
    this.stopMessage.set(null);
    this.algoEngineer.stopRun(id, this.agentRoute()).subscribe({
      next: (res) => {
        this.stopping.set(false);
        if (this.llmInvocationId() !== id) return;
        const d = res?.data;
        if (res?.status && d?.stopped) {
          this.stopMessage.set({
            text: d.message || 'Stop requested — the agent halts at its next step.',
            ok: true,
          });
        } else {
          this.stopMessage.set({
            text: d?.message || res?.message || 'Could not stop the run.',
            ok: false,
          });
        }
        this.loadRunState(id);
      },
      error: (err) => {
        this.stopping.set(false);
        if (this.llmInvocationId() !== id) return;
        this.stopMessage.set({
          text: err?.error?.message ?? err?.message ?? 'Stop failed. Is the engine reachable?',
          ok: false,
        });
      },
    });
  }

  /** A composer quick reply: `null` is the "stop" chip, anything else is sent as a message. */
  protected useHint(text: string | null): void {
    if (text === null) {
      this.stopRun();
      return;
    }
    if (this.sending()) return;
    this.question.set(text);
    this.send();
  }

  /** Load the active monitors created from this analysis. */
  private loadMonitors(llmInvocationId: number): void {
    if (!llmInvocationId) {
      this.monitors.set([]);
      return;
    }
    if (!this.monitorsEnabled()) {
      this.monitors.set([]);
      return;
    }
    this.marketData.getAnalysisMonitors(llmInvocationId, true).subscribe({
      next: (res) => {
        if (this.llmInvocationId() !== llmInvocationId) return;
        this.monitors.set(res?.status && res.data ? res.data : []);
      },
      error: () => {
        /* non-fatal — the monitors strip just stays empty */
      },
    });
  }

  /** Load the trades this analysis proposed. */
  private loadRecs(llmInvocationId: number): void {
    if (!llmInvocationId || !this.monitorsEnabled()) {
      this.recs.set([]);
      return;
    }
    this.marketData.getTradeRecommendations(llmInvocationId).subscribe({
      next: (res) => {
        if (this.llmInvocationId() !== llmInvocationId) return;
        this.recs.set(res?.status && res.data ? res.data : []);
      },
      error: () => {
        /* non-fatal — the strip just stays empty */
      },
    });
  }

  /**
   * Whether offering File / Arm makes sense. The engine has the final say (it refuses a card
   * overtaken by price or too old); this only hides buttons that can never succeed.
   */
  protected recActionable(r: TradeRecommendationDto): boolean {
    if (r.status === 'Filed' || r.status === 'Parked' || r.status === 'Withdrawn') return false;
    if (r.status === 'Rejected') return (r.statusReason ?? '').startsWith('[EntryTooFar]');
    return r.entryPrice !== null && r.stopLoss !== null;
  }

  /** The monitor already armed to file this recommendation, if any. */
  protected watcherOf(recommendationId: number): number | null {
    return this.recs().find((x) => x.id === recommendationId)?.watchingMonitorId ?? null;
  }

  protected armRec(r: TradeRecommendationDto, mode: 'direct' | 'confirm'): void {
    this.armRecById(r.id, mode);
  }

  protected armRecById(recId: number, mode: 'direct' | 'confirm'): void {
    if (this.recBusyId() !== null) return;
    const id = this.llmInvocationId();
    this.recConfirmId.set(null);
    this.recError.set(null);
    this.recBusyId.set(recId);
    this.recBusyWhat.set(mode);
    this.marketData.armTradeRecommendation(recId, mode).subscribe({
      next: (res) => {
        this.recBusyId.set(null);
        this.recBusyWhat.set(null);
        if (!res?.status)
          this.recError.set({ id: recId, message: res?.message || 'Could not arm.' });
        this.loadRecs(id);
        this.loadMonitors(id);
      },
      error: (err) => {
        this.recBusyId.set(null);
        this.recBusyWhat.set(null);
        this.recError.set({ id: recId, message: err?.error?.message || 'Could not arm.' });
      },
    });
  }

  protected fileRec(r: TradeRecommendationDto): void {
    if (this.recBusyId() !== null) return;
    if (this.recConfirmId() !== r.id) {
      this.recConfirmId.set(r.id);
      return;
    }
    const id = this.llmInvocationId();
    this.recConfirmId.set(null);
    this.recError.set(null);
    this.recBusyId.set(r.id);
    this.recBusyWhat.set('file');
    this.marketData.fileTradeRecommendation(r.id).subscribe({
      next: (res) => {
        this.recBusyId.set(null);
        this.recBusyWhat.set(null);
        if (!res?.status)
          this.recError.set({ id: r.id, message: res?.message || 'Could not file.' });
        this.loadRecs(id);
      },
      error: (err) => {
        this.recBusyId.set(null);
        this.recBusyWhat.set(null);
        this.recError.set({ id: r.id, message: err?.error?.message || 'Could not file.' });
      },
    });
  }

  /** Cancel (deactivate) a monitor, then refresh the strip. */
  protected cancelMonitor(mon: AnalysisMonitorDto): void {
    if (this.cancellingId() !== null) return;
    const id = this.llmInvocationId();
    this.cancellingId.set(mon.id);
    this.marketData.cancelAnalysisMonitor(mon.id).subscribe({
      next: () => {
        this.cancellingId.set(null);
        this.monitors.update((list) => list.filter((x) => x.id !== mon.id));
      },
      error: () => {
        this.cancellingId.set(null);
        this.loadMonitors(id);
      },
    });
  }
}

/**
 * Split a page command's result data for the wire: a `{buffer:{name,text}}` hand-off travels as
 * `clientBuffer` (written into the assistant's buffer store, never echoed into the thread), and
 * everything else as `clientData`, which the assistant reads as the command's result.
 */
export function splitClientData(
  data: unknown,
): Pick<ResolveApprovalOptions, 'clientData' | 'clientBuffer'> {
  if (data === undefined || data === null) return {};
  if (typeof data === 'object' && !Array.isArray(data) && 'buffer' in data) {
    const { buffer, ...rest } = data as { buffer: unknown } & Record<string, unknown>;
    const b = buffer as { name?: unknown; text?: unknown } | null;
    const clientBuffer =
      b && typeof b.name === 'string' && typeof b.text === 'string'
        ? { name: b.name, text: b.text }
        : null;
    return {
      ...(clientBuffer ? { clientBuffer } : {}),
      ...(Object.keys(rest).length ? { clientData: rest } : {}),
    };
  }
  return { clientData: data };
}
