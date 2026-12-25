import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import {
  HubConnection,
  HubConnectionBuilder,
  HubConnectionState,
  LogLevel,
} from '@microsoft/signalr';
import { Observable, Subject, filter, map, share } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { hubConnectPlan, legacyHubToken } from './hub-auth';

// Canonical event-name table. These match the method names the engine-side
// relay handlers push (see `RealtimeRelayHandlers.cs` in the API project).
// Anything else is dropped so malformed payloads don't reach the UI.
export const REALTIME_EVENTS = [
  'orderCreated',
  'orderFilled',
  'orderCancelled',
  'orderModified',
  'positionOpened',
  'positionClosed',
  'positionUpdated',
  'externalExposureChanged',
  'tradeSignalCreated',
  'mlModelActivated',
  'vaRBreach',
  'emergencyFlatten',
  'optimizationCompleted',
  'backtestCompleted',
  'sentimentSnapshotCreated',
  'auditDecisionLogged',
  'strategyActivated',
  'strategyHealthSnapshotCreated',
  'strategyAllocationRebalanced',
  'strategyCapacityProfileUpdated',
  'strategyVariantPromoted',
  'optimizationApproved',
  // ── Emitted by the engine all along, but absent from this allowlist until
  //    2026-09-09 — and the allowlist is what `connection.on(...)` is built
  //    from, so every one of these was pushed by the engine and dropped on the
  //    floor by the client. Verified against the `NotifyAsync` call sites in
  //    the API project. ──
  'strategyUpdated',
  'strategyRetired',
  'mlModelRetired',
  'mlDriftRecoveryTriggered',
  'compositeMLCatalogueDriftDropAlert',
  'lifecycleRationaleEmitted',
  'promotionReviewCompleted',
  'governanceDwellAlarm',
  'reflectionEntryResolved',
  'spotSweepProgress',
  'patientTraderChanged',
  // ── Position lifecycle (PRD-V2 FR-5.8) ──
  // Pushed directly by the 5 position-management command handlers
  // (Open / Close / ReceivePositionDelta / ReceivePositionSnapshot /
  // OrderFilledEventHandler) after their SaveChanges. Bypasses the
  // integration-event bus because this is admin-UI telemetry rather
  // than a cross-instance domain event.
  'positionLifecycleEvent',
  // ── Presence (hub-invoked, not bus-relayed) ──
  'presenceJoined',
  'presenceLeft',
  // ── Notification bell (NotificationDispatcherWorker tickles every client
  //    when the unified feed's source-table max-timestamp advances) ──
  'notificationsChanged',
  // ── Conversations chat page (analysis command handlers + follow-up turn
  //    writers + AnalysisMonitorWorker push a { llmInvocationId } tickle when a
  //    conversation is created or its thread changes — see
  //    AnalysisChatRealtimeBroadcaster). Drives live left-rail + chat thread. ──
  'analysisConversationChanged',
  // ── Live progress of a long assistant question ({ llmInvocationId, questionTurnId, phase,
  //    round, tools, message, model, escalated, atUtc }) — the chat's status line while it works. ──
  'assistantProgress',
  // ── The final answer as it is written ({ llmInvocationId, questionTurnId, round, seq, text, reset,
  //    final }) — appended live in the chat; the saved answer replaces it. ──
  'assistantAnswerDelta',
  // ── Analysis-monitor lifecycle (AnalysisMonitorWorker). `Fired` carries the
  //    verdict + any generated signal ids and is what the chat strip renders as a
  //    turn; `Changed` is the broader tickle covering EVERY transition — expiry,
  //    invalidation, error escalation, forced fire — which previously happened
  //    with no outward sign at all. Drives the /analysis-monitors cockpit. ──
  'analysisMonitorFired',
  'analysisMonitorInvalidated',
  'analysisMonitorChanged',
  // A fire nobody acknowledged in time. Without this in the allowlist the client
  // silently drops it, which is the one event where silence is the failure.
  'analysisMonitorEscalated',
  // ── Live price stream, room-scoped to `price:{SYMBOL}` (PriceUpdatedRealtimeRelay,
  //    throttled ~1 Hz). Only reaches clients that called SubscribePrice — used by
  //    the spot-rec chart's live-price marker. ──
  'priceUpdated',
  // ── In-app alert delivery (contract C2, 2026-10-09): a chart or script alert fired on the
  //    InApp channel (IInAppAlertPublisher, broadcast). Drives the alert pop-ups. ──
  'alertFired',
  // ── Chart drawings (DR-I3, 2026-10-09): an operator's drawings changed on these symbols
  //    ({ symbols, origin }, broadcast, no drawing and no operator in it). A chart showing one of
  //    them reloads its own drawings unless `origin` is its own tab. ──
  'chartDrawingsChanged',
  // ── Chart scripts (2026-12-04): a saved chart script was saved or restored, or a script strategy's script was saved —
  //    `{ chartScriptId | strategyId, revision }` to the organisation, no source. A chart showing it runs the new state. ──
  'chartScriptChanged',
  // ── Live data for the chart's panes (EV-1, 2026-10-09). `economicEventActualRecorded`: a release's actual was stored
  //    — the row as the calendar pane lists it (forecast, actual, Beat/Miss), folded in place instead of polled.
  //    `newsArticleIngested`: an article is stored WITH its currency labels — `{ id, title, source, currencies,
  //    firstSeenUtc, publishedAtUtc }`; the news pane re-reads when it concerns the pair. Warm chart sessions'
  //    `scriptFrame` is NOT here: it comes on the scripting hub (`ScriptingRealtimeService`, `/api/hubs/scripting`). ──
  'economicEventActualRecorded',
  'newsArticleIngested',
  // ── Research Studio (engine W2, `ResearchStudioRealtimeRelay`): `{ tenantId, studyId, eventId, kind, subjectType,
  //    subjectId, summary, atUtc }` to the work's organisation after an append-only history row commits. A tickle: the
  //    studio reads the rows by cursor (`studies/{id}/events?after=`), so a missed push only delays the view. ──
  'researchStudioActivity',
  // ── Research Studio W11 (same relay and audience): `researchStudioBindingRevision` `{ tenantId, eventId, kind, studyId,
  //    bindingId, revisionId, previousRevisionId, restoredRevisionId, releaseId, phase, state (Staged | Active | Failed |
  //    RolledBack), atUtc, summary }` and `researchStudioReplicaReport` `{ …, bindingId, revisionId, processKey, role, state
  //    (Loaded | Failed), loadMilliseconds, maxVectorDifference, error }`. Tickles: the bindings page re-reads the binding. ──
  'researchStudioBindingRevision',
  'researchStudioReplicaReport',
  // ── Research Studio review fix (2026-12-16): `researchStudioReproduction` `{ id, tenantId, eventId, dedupeKey, kind,
  //    studyId, reproductionRunId, sourceRunId, status (Matched | Diverged), firstDivergenceStage, rowsCompared,
  //    rowsMatched, atUtc, summary }` when a reproduction run publishes its report. A tickle: the source run's and the
  //    reproduction run's pages re-read `runs/{id}/reproductions` (`services/reproduction-watch.service.ts`). ──
  'researchStudioReproduction',
  // ── Research Intelligence (engine RI A1/A3; audience: the organisation's intel.read holders — hub group
  //    `tenant:{id}:perm:intel.read`, engine F-3 — and, for loop / memory events, their question's audience: sealed →
  //    dropped, private study → its readers). `researchIntelligenceActivity` `{ tenantId, dedupeKey, eventId, kind
  //    (mandate.issued | run.started | switch.tenantPaused | autonomy.promoted | design.recorded | critic.passRecorded |
  //    …), subjectType, subjectId, summary, atUtc }` from the durable outbox (at least once, deterministic id) and `researchFreshnessChanged`
  //    `{ tenantId, source, changes[{ symbol, timeframe, periodStart, family, before, after, effectiveTrialCount }],
  //    totalChanges, truncated, atUtc }`. Tickles: `RiActivityService` re-reads the views they concern. ──
  'researchIntelligenceActivity',
  'researchFreshnessChanged',
  // ── Portfolio Intelligence (engine PI-1…PI-4; audience: the organisation's portfolio.read holders — hub group
  //    `tenant:{id}:perm:portfolio.read`, engine F-3). `portfolioIntelligenceActivity` — PI-1 history `{ tenantId,
  //    dedupeKey, eventId, kind (objective.versioned | rules.versioned | member.changed | timeline.updated |
  //    reconciliation.completed | stream.captureStarted), subjectType, subjectId, tradingAccountId, summary, atUtc }` and
  //    PI-2 comparisons `{ kind: comparison.queued|completed|deferred|refused|stale|failed, subjectType:
  //    'PortfolioComparison', subjectId, tradingAccountId, status, summary, atUtc }` (at least once, deterministic ids).
  //    Tickles: `PiActivityService` re-reads the views they concern. ──
  'portfolioIntelligenceActivity',
  // ── SMX SX-1 discovery queues (engine feat/ri 87d57c2fd; per-person audience: active members holding smx.read at push
  //    time). `smxDiscoveryActivity` has the RI activity shape `{ id, tenantId, dedupeKey, eventId, kind (discovery.
  //    budgetsAllotted|admitted|revisitRefused|revisitWouldRefuse|reserved|dispatchRefused|ranked|settled|reopened|
  //    reportPublished|policy.changed [subjectType policy, b7b089312: split or totals changed]), subjectType, subjectId,
  //    summary, atUtc }`; discovery.* no longer rides researchIntelligenceActivity.
  //    Tickles: `DiscoveryActivityService` re-reads the discovery views. ──
  'smxDiscoveryActivity',
  // ── SMX SX-3 feature catalogue (engine feat/sx3): `smxFeatureActivity` `{ …RI activity shape, kind: features.changed }`
  //    — NEUTRAL (no feature, study or count), to the organisation's active members holding smx.read. A tickle:
  //    `FeatureActivityService` re-reads the catalogue views. ──
  'smxFeatureActivity',
  // ── SMX SX-5 execution intelligence (engine feat/sx5): `smxExecutionActivity` (RI activity shape) with `execution.
  //    chainsRecorded|divergenceRecorded|routed|stopped|reopened`, to smx.read holders only. Tickles:
  //    `ExecutionActivityService` re-reads the execution views. ──
  'smxExecutionActivity',
  // ── SMX SX-4 strategy dossier (engine feat/ri 548e89e6d): `smxStrategyActivity` (RI activity shape) with `strategy.
  //    admissionRecorded|retirementDiagnosed|rehabilitationProposed|rehabilitationProgressed`, to smx.read holders only.
  //    Tickles: `DossierActivityService` re-reads the dossier views. ──
  'smxStrategyActivity',
  // ── SMX SX-2 market intelligence (engine gap G1, 2026-12-23): `smxMarketActivity` (RI activity shape) with `market.
  //    recordsRecorded|detectorErrorsJudged|interpretationAdded|declineFlagged|comparisonQueued|comparisonStarted|
  //    comparisonCompleted|comparisonFailed`, to smx.read holders only (fail closed). Tickles: `MarketActivityService`
  //    re-reads the market views. ──
  'smxMarketActivity',
  // ── Strategy discovery (engine plan §5.17, `StrategyDiscoveryEventKinds`): `strategyDiscoveryActivity` (RI activity
  //    shape) with `sd.campaign.commissioned|started|paused|resumed|cancelled|interrupted|stage|completed|stopped`,
  //    `sd.family.discovered`, `sd.attempts.progress` (counts only, ≤ 1 per campaign per 5 s), `sd.confirmation.
  //    reserved|confirmed|failed`, `sd.handoff.created`, `sd.settings.changed` — per person, sd.read holders at push time.
  //    Tickles: `SdActivityService` re-reads the discovery views. ──
  'strategyDiscoveryActivity',
  // ── Alpha Research Laboratory (engine plan §5.11, LW-F `AlphaLabRealtime`): `alphaLabActivity` `{ tenantId, dedupeKey,
  //    eventId, kind, subjectType, subjectId, summary, atUtc }` with `lab.investigation.opened|running|completed|
  //    interrupted|cancelled|refused`, `lab.attribution.completed`, `lab.calibration.progress` (counts only, ≤ 1 per run per
  //    5 s), `lab.calibration.completed`, `lab.settings.changed` — lab.read holders at push time (fail closed). Ids and
  //    counts only. Tickles: `LabActivityService` re-reads the laboratory views. ──
  'alphaLabActivity',
  // ── Market-data integrity (2026-12-14, platform audience only — House's group, never broadcast).
  //    `liveFallbackChanged`: a symbol entered / left the live-price fallback, its serving source changed, an unsafe
  //    secondary was refused, or an operator changed an override or the settings. `marketDataIntegrityViolation`: a
  //    reconciliation violation was opened, seen again, acknowledged or resolved. `marketDataReconciliationCompleted`:
  //    a run (scheduled or "run now") finished. Drive `/market-data/integrity`. ──
  'liveFallbackChanged',
  'marketDataIntegrityViolation',
  'marketDataReconciliationCompleted',
] as const;
export type RealtimeEventName = (typeof REALTIME_EVENTS)[number];

export interface RealtimeMessage<T = unknown> {
  name: RealtimeEventName;
  payload: T;
  receivedAt: number;
}

/** Longest gap between reconnection attempts. */
export const MAX_RETRY_MS = 30_000;

/**
 * How long to wait before attempt number `attempt` (0-based).
 *
 * <p>Exponential to 30s and then flat — it never returns null, which is how SignalR is told to
 * stop. The default policy stops after four tries, and a console that gives up after 42 seconds is
 * a console that is offline every time the operator was away from their desk.</p>
 *
 * <p>Jittered so that a fleet of tabs reconnecting after an engine redeploy arrives spread out
 * rather than as one synchronised burst against a server that has just started.</p>
 */
export function backoffMs(attempt: number): number {
  const base = Math.min(MAX_RETRY_MS, 1000 * 2 ** Math.min(attempt, 5));
  return Math.round(base / 2 + Math.random() * (base / 2));
}

/**
 * Owns the single SignalR connection to `/api/hubs/trading` for the whole
 * tab. Consumer services subscribe to `events$` and filter by name; the
 * connection is lazy-started on the first subscription and kept alive until
 * the authoritative auth token goes away.
 *
 * Legacy sign-in passes the JWT via the query-string `access_token` because
 * browsers can't send `Authorization` headers on WebSocket upgrades — the
 * engine's `OnMessageReceived` hook only honours that on `/api/hubs` paths (E1
 * in DESIGN_DOCS.md). With `bffAuth` on there is no token: each connection
 * presents a single-use `?ticket=` from `POST /bff/ws-ticket` (see hub-auth.ts).
 */
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly runtime = inject(RUNTIME_CONFIG);

  private connection: HubConnection | null = null;
  private readonly messages = new Subject<RealtimeMessage>();

  readonly events$: Observable<RealtimeMessage> = this.messages.pipe(share());

  /** Current connection state, mirrored into a signal for UI status badges. */
  readonly state = signal<HubConnectionState>(HubConnectionState.Disconnected);
  readonly isConnected = computed(() => this.state() === HubConnectionState.Connected);

  /** Pending restart, so the outer retry loop never stacks two timers. */
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  /** How many times the OUTER loop has retried; reset on every successful connect. */
  private restartAttempt = 0;

  /** True only when the operator signed out or the app is being torn down. */
  private manualStop = false;

  /**
   * Bumped by every {@link disconnect}. An {@link openConnection} still awaiting its ticket or its
   * `start()` when the generation moves on belongs to a session that has ended: it must neither
   * start a hub nor keep one it already started.
   */
  private generation = 0;

  constructor() {
    // When the auth token disappears (logout/idle-timeout) we tear the
    // connection down — otherwise SignalR would keep reconnecting against
    // a server that no longer trusts us and the engine would refuse the
    // upgrade with a 401 loop.
    this.destroyRef.onDestroy(() => this.disconnect());

    // A dropped connection usually outlives its cause: the laptop wakes, the wifi returns, the
    // operator comes back to the tab. Waiting out a 30s backoff in those moments is needless —
    // the console should be live by the time they have finished looking at it.
    if (typeof window !== 'undefined') {
      const wake = () => this.retryNow();
      window.addEventListener('online', wake);
      const visible = () => {
        if (document.visibilityState === 'visible') wake();
      };
      document.addEventListener('visibilitychange', visible);
      this.destroyRef.onDestroy(() => {
        window.removeEventListener('online', wake);
        document.removeEventListener('visibilitychange', visible);
      });
    }
  }

  /**
   * Connect if the user is authenticated. Idempotent — calling while already
   * connected (or connecting) resolves immediately. Safe to call from
   * multiple features; the shared singleton dedupes.
   */
  async connect(): Promise<void> {
    this.manualStop = false;
    // One attempt at a time: the ticket round trip (BFF) or the legacy cookie-ticket fetch is an
    // await between "no connection yet" and "connection assigned", and two overlapping calls
    // (sign-in effect + wake-up) would otherwise open two hubs.
    if (!this.connecting) {
      const attempt: Promise<void> = this.openConnection(this.generation).finally(() => {
        // Only clear OUR attempt: a disconnect + connect may already have started the next one.
        if (this.connecting === attempt) this.connecting = null;
      });
      this.connecting = attempt;
    }
    return this.connecting;
  }

  private connecting: Promise<void> | null = null;

  /** True when the attempt of generation `gen` no longer belongs to a live session. */
  private superseded(gen: number): boolean {
    return this.manualStop || gen !== this.generation;
  }

  private async openConnection(gen: number): Promise<void> {
    if (!this.auth.isAuthenticated()) return;
    if (this.connection && this.connection.state !== HubConnectionState.Disconnected) return;

    // Legacy: cookie-backed sessions store a sentinel in `_token` — we have no real
    // JWT here, so swap the cookie for a short-lived ticket on each
    // (re)connect. Legacy bearer-token sessions return the real token and
    // skip the round trip. A session with nothing to present does not connect.
    if (this.auth.mode === 'legacy' && !(await legacyHubToken(this.auth))) return;
    // Signed out while the ticket was on its way: start nothing.
    if (this.superseded(gen)) return;

    const base = this.runtime.apiBaseUrl.replace(/\/$/, '');
    // BFF: a single-use ticket in the URL, WebSockets only, no negotiation (hub-auth.ts).
    // Legacy: per ATTEMPT, not per connect. A cookie session's ticket is short-lived by design,
    // and closing over one meant every reconnect after it expired re-presented the same dead
    // ticket and was refused — so a connection that dropped after the ticket aged out could
    // never come back, however many times it tried.
    const plan = await hubConnectPlan(this.auth, `${base}/api/hubs/trading`);
    if (this.superseded(gen)) return;
    if (!plan) {
      // No ticket (engine unreachable, or the session just ended): try again later.
      this.scheduleRestart();
      return;
    }

    let builder = new HubConnectionBuilder().withUrl(plan.url, plan.options);
    if (plan.autoReconnect) {
      // The DEFAULT policy gives up after four attempts (0s, 2s, 10s, 30s) and closes for good.
      // A trading console is meant to stay connected: a laptop that sleeps through lunch, or an
      // engine redeployed while the tab is open, both outlast 42 seconds, and what the operator
      // gets is a stale page wearing an "offline" banner that never clears. (With a single-use
      // ticket the outer loop below reconnects instead, with a fresh ticket each time.)
      builder = builder.withAutomaticReconnect({
        nextRetryDelayInMilliseconds: (ctx) => backoffMs(ctx.previousRetryCount),
      });
    }
    const connection = builder.configureLogging(LogLevel.Warning).build();

    // SignalR can finish dispatching buffered callbacks after stop() or token revocation.
    const current = () =>
      this.connection === connection && !this.superseded(gen) && this.auth.isAuthenticated();

    // Register a handler per canonical event name. SignalR dispatches by
    // method name; anything the server sends outside this list never reaches
    // the UI stream.
    for (const name of REALTIME_EVENTS) {
      connection.on(name, (payload: unknown) => {
        if (current()) this.messages.next({ name, payload, receivedAt: Date.now() });
      });
    }

    connection.onreconnecting(() => {
      if (current()) this.state.set(HubConnectionState.Reconnecting);
    });
    connection.onreconnected(() => {
      if (!current()) return;
      this.state.set(HubConnectionState.Connected);
      // The hub drops a connection's groups when it drops the connection, so a
      // reconnect starts in no rooms at all. Without this the page stays on
      // screen looking live and silently receives nothing ever again.
      void this.replayStanding(connection);
    });
    // SignalR's own retry loop can still end — a close during the handshake, or a server that
    // refuses outright, closes without ever entering Reconnecting. This is the outer loop that
    // makes "connected" the steady state rather than a phase the page passes through once.
    connection.onclose(() => {
      // A connection this service no longer holds (replaced, or stopped by a sign-out) says
      // nothing about the current one.
      if (this.connection !== connection) return;
      this.connection = null;
      this.state.set(HubConnectionState.Disconnected);
      this.scheduleRestart();
    });

    this.connection = connection;
    try {
      await connection.start();
      if (!current()) {
        // Signed out (or replaced) while the handshake was in flight: never keep a hub the
        // session no longer owns.
        if (this.connection === connection) this.connection = null;
        await connection.stop().catch(() => undefined);
        return;
      }
      this.state.set(connection.state);
      this.restartAttempt = 0;
      await this.replayStanding(connection);
    } catch {
      if (this.superseded(gen) || this.connection !== connection) return;
      // A failed FIRST start never reaches withAutomaticReconnect — that only covers a
      // connection that was established and then lost. Without its own retry, opening the
      // console a moment before the engine is ready left it offline until a manual reload.
      this.state.set(HubConnectionState.Disconnected);
      this.scheduleRestart();
    }
  }

  /**
   * Try again later, for as long as the operator is signed in.
   *
   * <p>Never gives up on its own. The only things that stop it are signing out and the service
   * being destroyed, both of which set {@link manualStop} — an idle console must be reconnected
   * when the operator comes back to it, not waiting to be reloaded.</p>
   */
  private scheduleRestart(): void {
    if (this.manualStop || this.reconnectTimer !== null) return;
    if (!this.auth.isAuthenticated()) return;

    // Reconnecting, not Disconnected: a retry is scheduled, so the console should say it is
    // coming back rather than that it has stopped. "Offline" is reserved for a connection with
    // nothing behind it — which, now, only means signed out. The operator read the old wording
    // as final, and under the four-attempt default policy it was.
    this.state.set(HubConnectionState.Reconnecting);

    const delay = backoffMs(this.restartAttempt++);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      // Drop the dead instance so `connect()` builds a new one. Only a Disconnected one: a live
      // reference is never dropped without stop(), or it would keep running unseen.
      if (this.connection?.state === HubConnectionState.Disconnected) this.connection = null;
      void this.connect();
    }, delay);
  }

  /** Come back immediately when the machine does, instead of waiting out the backoff. */
  private retryNow(): void {
    if (this.manualStop || this.isConnected()) return;
    // An attempt is already under way (ticket fetch, handshake, or SignalR's own reconnect).
    // Starting another — and dropping the reference to the one in flight — used to leave the
    // console "Connected" on an orphaned hub that had joined no rooms.
    if (this.connecting) return;
    if (this.connection && this.connection.state !== HubConnectionState.Disconnected) return;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.restartAttempt = 0;
    if (this.connection?.state === HubConnectionState.Disconnected) this.connection = null;
    void this.connect();
  }

  async disconnect(): Promise<void> {
    // Signing out is the one close that must NOT be retried: the server no longer trusts this
    // session, and an outer loop would sit there being refused.
    this.manualStop = true;
    // Any attempt still in flight belongs to the ended session (see openConnection).
    this.generation++;
    this.connecting = null;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.restartAttempt = 0;
    const connection = this.connection;
    this.connection = null;
    // Rooms belong to the signed-in user. A transient network reconnect retains them,
    // but a subsequent login must explicitly subscribe to its own rooms.
    this.standing.clear();
    this.state.set(HubConnectionState.Disconnected);
    if (connection) {
      try {
        await connection.stop();
      } catch {
        /* best-effort */
      }
    }
  }

  /**
   * Room joins that must survive a slow start and a reconnect.
   *
   * <p>`invoke` is a soft no-op while the connection is not yet up, which is correct for presence
   * but silently wrong for a subscription: the caller believes it is in the room and waits forever
   * for events the server was never asked to send. On localhost the hub is connected within
   * milliseconds so the join always landed; through the Cloudflare tunnel the negotiate, upgrade
   * and auth take long enough that the chart's `SubscribePrice` ran FIRST and did nothing — the
   * page then sat there live-looking and price-less, which is exactly how it was reported.</p>
   *
   * <p>Keyed by room so a repeated join is idempotent and a leave can remove it.</p>
   */
  private readonly standing = new Map<string, { method: string; args: unknown[] }>();

  /**
   * Join a hub room now if possible, and again on every future connection.
   *
   * <p>Records the intent first, so a join issued before the connection is up is applied the
   * moment it comes up rather than dropped.</p>
   */
  async join(room: string, method: string, ...args: unknown[]): Promise<void> {
    this.standing.set(room, { method, args });
    await this.invoke(method, ...args);
  }

  /** Leave a room and stop re-applying it. */
  async leave(room: string, method: string, ...args: unknown[]): Promise<void> {
    this.standing.delete(room);
    await this.invoke(method, ...args);
  }

  /** Re-issue every standing join. Best-effort: one bad room must not cost the others. */
  private async replayStanding(connection: HubConnection): Promise<void> {
    for (const [room, entry] of [...this.standing]) {
      if (connection !== this.connection || !this.auth.isAuthenticated()) return;
      if (this.standing.get(room) !== entry) continue;
      await this.invoke(entry.method, ...entry.args);
    }
  }

  /**
   * Typed subscription for a single event name. Emits payloads only; callers
   * that care about message metadata can use `events$` directly.
   *
   * Never completed by a sign-out: it used to be cut by a service-wide `takeUntil(stop)`, which
   * ended every ROOT subscriber for good on the first legacy logout, so after signing back in
   * those services never heard another event. Nothing flows while disconnected anyway; each
   * subscriber ends with its own lifetime (takeUntilDestroyed / unsubscribe).
   */
  on<T = unknown>(name: RealtimeEventName): Observable<T> {
    return this.events$.pipe(
      filter((m): m is RealtimeMessage<T> => m.name === name),
      map((m) => m.payload),
    );
  }

  /**
   * Invoke a hub method by name. Used by `PresenceService` for
   * `EnterRoom` / `LeaveRoom`; quietly resolves to `undefined` when the
   * connection is down so callers don't have to guard state externally.
   */
  async invoke<TResult = void>(
    methodName: string,
    ...args: unknown[]
  ): Promise<TResult | undefined> {
    const connection = this.connection;
    if (connection?.state !== HubConnectionState.Connected || !this.auth.isAuthenticated()) {
      return undefined;
    }
    try {
      const result = await connection.invoke<TResult>(methodName, ...args);
      return connection === this.connection && this.auth.isAuthenticated() ? result : undefined;
    } catch {
      // Swallow — presence failures must not crash the page. The caller
      // treats these as soft no-ops.
      return undefined;
    }
  }
}
