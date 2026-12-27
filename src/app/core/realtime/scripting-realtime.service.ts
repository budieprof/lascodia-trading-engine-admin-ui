import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import {
  HubConnection,
  HubConnectionBuilder,
  HubConnectionState,
  LogLevel,
} from '@microsoft/signalr';
import { Observable, Subject, filter, share } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import type { ScriptSessionFrame, ScriptSessionSubscription } from '@core/api/scripting.types';
import { backoffMs } from './realtime.service';
import { hubConnectPlan } from './hub-auth';

/** The event the scripting hub pushes (SS-I3): a warm chart session's changes, at most one a second per session. */
export const SCRIPT_FRAME_EVENT = 'scriptFrame';

/**
 * The console's connection to the engine's SCRIPTING hub (`/api/hubs/scripting`, scripting API §3c) — separate from the
 * trading hub (`RealtimeService`, `/api/hubs/trading`) because the engine may serve `scripting/*` from another process
 * (SS-I4): a warm chart session lives in the process that ran it, and its frames come from there.
 *
 * <p>Lazy: nothing connects until a session is subscribed, and the connection is let go when the last one leaves.
 * Subscriptions are standing — re-issued on every (re)connect — and `reconnected$` tells subscribers to resync
 * (`GET scripting/sessions/{id}/frame?sinceSeq=`): frames pushed while the connection was down are not replayed.</p>
 */
@Injectable({ providedIn: 'root' })
export class ScriptingRealtimeService {
  private readonly auth = inject(AuthService);
  private readonly runtime = inject(RUNTIME_CONFIG);

  private connection: HubConnection | null = null;
  private starting: Promise<void> | null = null;
  /** An outstanding BFF ticket belongs to the rooms that requested it. */
  private roomGeneration = 0;
  private readonly frames = new Subject<ScriptSessionFrame>();
  private readonly reconnects = new Subject<void>();
  private readonly standing = new Map<string, (() => boolean) | undefined>();
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private restartAttempt = 0;
  /** Until when warm sessions are not worth asking for: the hub could not be reached (client ms). */
  private unusableUntil = 0;
  /** SS-I5: the engine takes `SubscribeScriptSessionPatches` (false once it said it does not). */
  private patches = true;

  /** How long a hub that could not be reached is left alone before warm sessions are asked for again. */
  static readonly RETRY_AFTER_MS = 5 * 60_000;

  readonly state = signal<HubConnectionState>(HubConnectionState.Disconnected);
  readonly isConnected = computed(() => this.state() === HubConnectionState.Connected);

  /** Every frame of every subscribed session. */
  readonly frames$: Observable<ScriptSessionFrame> = this.frames.pipe(share());
  /** The connection came back: frames may have been missed — resync every session. */
  readonly reconnected$: Observable<void> = this.reconnects.pipe(share());

  constructor() {
    inject(DestroyRef).onDestroy(() => void this.stop());
  }

  /**
   * Whether a run should ask the engine to keep it warm: false for a while after the hub could not be reached (a
   * session nobody can follow is engine memory for nothing — the chart then re-runs per tick as before).
   */
  usable(): boolean {
    return Date.now() >= this.unusableUntil;
  }

  /** Frames of one session. */
  framesOf(sessionId: string): Observable<ScriptSessionFrame> {
    return this.frames$.pipe(filter((f) => f.sessionId === sessionId));
  }

  /**
   * Joins `script:{sessionId}` now (connecting first) and on every later connection. Resolves with where the session
   * stands, or null when the engine does not know it (ended, another process, not connected yet — the standing join
   * is retried on connect).
   */
  async subscribe(
    sessionId: string,
    current?: () => boolean,
  ): Promise<ScriptSessionSubscription | null> {
    this.standing.set(sessionId, current);
    await this.ensureConnected();
    return this.join(sessionId, current);
  }

  /**
   * SS-I5: joins asking for patch frames (only what changed); an engine without `SubscribeScriptSessionPatches` refuses
   * the call, and the plain join (full frames) is used from then on.
   */
  private async join(
    sessionId: string,
    current?: () => boolean,
  ): Promise<ScriptSessionSubscription | null> {
    // A connection, another room or the first join attempt can take
    // longer than the chart's access to this particular calculation.
    const stale = () => current && (this.standing.get(sessionId) !== current || !current());
    if (stale()) return null;
    const c = this.connection;
    if (!c || c.state !== HubConnectionState.Connected) return null;
    if (this.patches) {
      try {
        return (
          ((await c.invoke(
            'SubscribeScriptSessionPatches',
            sessionId,
          )) as ScriptSessionSubscription | null) ?? null
        );
      } catch (err) {
        // An engine from before SS-I5 answers "Method does not exist": full frames from then on. Anything else (a
        // dropped connection) is a failed join, as for the plain one.
        if (!/does not exist/i.test(String((err as Error)?.message ?? err))) return null;
        if (stale()) return null;
        this.patches = false;
      }
    }
    return this.invoke<ScriptSessionSubscription | null>('SubscribeScriptSession', sessionId);
  }

  /** Drop an old reader's room without invoking a hub method under new credentials. */
  forget(sessionId: string): void {
    if (this.standing.delete(sessionId) && !this.standing.size) void this.closeRooms();
  }

  private closeRooms(): Promise<void> {
    this.roomGeneration++;
    this.starting = null;
    return this.stop();
  }

  /** Leaves the room and stops re-joining it; the last one out closes the connection. */
  async unsubscribe(sessionId: string): Promise<void> {
    const guarded = this.standing.get(sessionId);
    if (!this.standing.delete(sessionId)) return;
    await this.invoke('UnsubscribeScriptSession', sessionId);
    if (this.standing.size === 0) await (guarded ? this.closeRooms() : this.stop());
  }

  private async ensureConnected(): Promise<void> {
    if (this.connection && this.connection.state === HubConnectionState.Connected) return;
    if (!this.starting) {
      const request = this.start().finally(() => {
        if (this.starting === request) this.starting = null;
      });
      this.starting = request;
    }
    await this.starting;
  }

  private async start(): Promise<void> {
    if (!this.auth.isAuthenticated()) return;
    if (this.connection && this.connection.state !== HubConnectionState.Disconnected) return;
    const base = this.runtime.apiBaseUrl.replace(/\/$/, '');
    // As the trading hub does it (hub-auth.ts): legacy = token per attempt + SignalR's reconnect;
    // BFF = one single-use ticket per connection, reconnects through scheduleRestart().
    const generation = this.roomGeneration;
    const current = () => generation === this.roomGeneration;
    const plan = await hubConnectPlan(this.auth, `${base}/api/hubs/scripting`);
    if (!current()) return;
    if (!plan) {
      this.state.set(HubConnectionState.Disconnected);
      this.scheduleRestart();
      return;
    }
    let builder = new HubConnectionBuilder().withUrl(plan.url, plan.options);
    if (plan.autoReconnect) {
      builder = builder.withAutomaticReconnect({
        nextRetryDelayInMilliseconds: (ctx) => backoffMs(ctx.previousRetryCount),
      });
    }
    const connection = builder.configureLogging(LogLevel.Warning).build();
    connection.on(SCRIPT_FRAME_EVENT, (payload: unknown) => {
      if (current() && isFrame(payload)) this.frames.next(payload);
    });
    connection.onreconnecting(() => {
      if (current()) this.state.set(HubConnectionState.Reconnecting);
    });
    connection.onreconnected(() => {
      if (!current()) return;
      this.state.set(HubConnectionState.Connected);
      void this.rejoin().then(() => {
        if (current()) this.reconnects.next();
      });
    });
    connection.onclose(() => {
      if (!current()) return;
      this.state.set(HubConnectionState.Disconnected);
      this.scheduleRestart();
    });
    this.connection = connection;
    try {
      await connection.start();
      if (!current()) return;
      this.state.set(connection.state);
      this.restartAttempt = 0;
      this.unusableUntil = 0;
      await this.rejoin();
    } catch {
      if (!current()) return;
      this.state.set(HubConnectionState.Disconnected);
      this.unusableUntil = Date.now() + ScriptingRealtimeService.RETRY_AFTER_MS;
      this.scheduleRestart();
    }
  }

  /** Only while someone is subscribed: a page without warm sessions holds no connection. */
  private scheduleRestart(): void {
    if (this.restartTimer !== null || this.standing.size === 0 || !this.auth.isAuthenticated())
      return;
    this.state.set(HubConnectionState.Reconnecting);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.connection = null;
      const generation = this.roomGeneration;
      void this.start().then(() => {
        if (generation === this.roomGeneration && this.isConnected()) this.reconnects.next();
      });
    }, backoffMs(this.restartAttempt++));
  }

  private async rejoin(): Promise<void> {
    for (const [id, current] of [...this.standing]) await this.join(id, current);
  }

  private async stop(): Promise<void> {
    if (this.restartTimer !== null) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    const c = this.connection;
    this.connection = null;
    this.state.set(HubConnectionState.Disconnected);
    if (c) {
      try {
        await c.stop();
      } catch {
        /* best effort */
      }
    }
  }

  private async invoke<T = void>(method: string, ...args: unknown[]): Promise<T | null> {
    const c = this.connection;
    if (!c || c.state !== HubConnectionState.Connected) return null;
    try {
      return ((await c.invoke(method, ...args)) as T) ?? null;
    } catch {
      return null;
    }
  }
}

function isFrame(p: unknown): p is ScriptSessionFrame {
  const f = p as Partial<ScriptSessionFrame> | null;
  return !!f && typeof f.sessionId === 'string' && typeof f.seq === 'number';
}
