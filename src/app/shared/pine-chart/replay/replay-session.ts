import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, type Observable } from 'rxjs';
import { ApiError } from '@core/api/api.types';
import { formatUnits } from '../core/quantity';
import type { PineChartData } from '../model/chart-data';
import { mergeOutputs } from '../model/merge-outputs';
import { canStepSource, REPLAY_SOURCE_REFUSAL } from './replay-source';
import type {
  PineBar,
  PineDeclaration,
  PineReplayFrame,
  PineReplayPosition,
  PineReplayStartRequest,
  PineReplayStartResponse,
  PineReplayStepRequest,
  PineRunRequest,
} from '../model/pine-outputs.types';

/** The §5 calls a replay needs (ScriptingRunService implements it). */
export interface ReplayApi {
  startReplay(request: PineReplayStartRequest): Observable<PineReplayStartResponse>;
  stepReplay(sessionId: string, request: PineReplayStepRequest): Observable<PineReplayFrame>;
  stopReplay(sessionId: string): Observable<unknown>;
}

/** A preview can change its transport between runs. An id is local to its API. */
type OpenReplay = { id: string; api: ReplayApi };

export type ReplayStatus =
  'idle' | 'starting' | 'ready' | 'stepping' | 'playing' | 'ended' | 'error';

/** Bars per second while playing. */
export const REPLAY_SPEEDS = [1, 2, 5, 10, 20] as const;

/**
 * The strategy position after a replay frame, as the controls print it: "long 100,000 units @
 * 1.17012 P/L +12.40", "flat", or null when the frame carries no size. The size is the emulator's,
 * in Pine units — never broker lots.
 */
export function replayPositionText(p: PineReplayPosition | null | undefined): string | null {
  if (!p) return null;
  const size = typeof p.size === 'number' && Number.isFinite(p.size) ? p.size : null;
  if (size === null) return null;
  if (size === 0) return 'flat';
  const parts = [`${size > 0 ? 'long' : 'short'} ${formatUnits(Math.abs(size))}`];
  if (typeof p.avgPrice === 'number') parts.push(`@ ${p.avgPrice}`);
  if (typeof p.openProfit === 'number')
    parts.push(`P/L ${p.openProfit >= 0 ? '+' : ''}${p.openProfit.toFixed(2)}`);
  return parts.join(' ');
}

export interface ReplayTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const browserTimers: ReplayTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/**
 * One Bar Replay session (§5): start at a bar, step 1/5/20 bars, play/pause at a speed, stop.
 *
 * The first frame is the snapshot up to the start bar; every step's frame is appended — new bars
 * concatenated (a bar the engine re-sends replaces the old copy), per-bar outputs spliced by bar
 * index, whole-exported state (drawings, tables, logs) replaced — so `data` is always a complete
 * chart input the chart can extend in place. Requests never overlap: playing schedules the next
 * step only after the previous frame lands.
 */
export interface ReplayBookmark {
  version: 1;
  start: number;
  bar: number;
  fingerprint: string;
}

export class ReplaySession {
  private identity = '';
  private resumed = false;

  readonly status = signal<ReplayStatus>('idle');
  readonly blocked = signal(false);
  readonly error = signal<string | null>(null);
  /** Accumulated chart input (null when no session). */
  readonly data = signal<PineChartData | null>(null);
  /** bar_index of the last replayed bar. */
  readonly barIndex = signal<number | null>(null);
  readonly startBar = signal<number | null>(null);
  readonly position = signal<PineReplayPosition | null>(null);
  /** Bars per second while playing. */
  readonly speed = signal<number>(2);

  private opened: OpenReplay | null = null;
  /** A refusal makes no API call. Dispose prior sessions on Stop, teardown
   * or the next permitted replay, including an open that answered late. */
  private retired: OpenReplay[] | null = null;
  private timer: unknown = null;
  private busy = false;
  /** Bumped by stop()/start() so late responses of an abandoned session are ignored. */
  private generation = 0;

  private readonly apiOf: () => ReplayApi;

  constructor(
    api: ReplayApi | (() => ReplayApi),
    private readonly timers: ReplayTimers = browserTimers,
  ) {
    this.apiOf = typeof api === 'function' ? api : () => api;
  }

  get active(): boolean {
    return this.opened !== null;
  }

  /** Both the editor and monitors can replace the request during playback. */
  checkSource(request: PineRunRequest | null): boolean {
    if (canStepSource({ pineSource: request?.source, strategyId: request?.strategyId })) {
      if (this.blocked()) {
        this.blocked.set(false);
        this.error.set(null);
        this.status.set('idle');
      }
      return true;
    }
    this.retired ??= [];
    this.clearSession();
    this.blocked.set(true);
    this.error.set(REPLAY_SOURCE_REFUSAL);
    this.status.set('error');
    return false;
  }

  async start(
    request: PineRunRequest,
    startBar: number,
    declaration: PineDeclaration | null,
  ): Promise<void> {
    if (!this.checkSource(request)) return;
    this.stop();
    const gen = ++this.generation;
    this.status.set('starting');
    this.error.set(null);
    this.startBar.set(startBar);
    try {
      const api = this.apiOf();
      const res = await firstValueFrom(
        api.startReplay({ ...request, startBar: Math.max(0, Math.trunc(startBar)) }),
      );
      const opened = { api, id: res.sessionId };
      if (gen !== this.generation) {
        this.release(opened);
        return;
      }
      this.opened = opened;
      this.identity = JSON.stringify([res.fingerprint, request, declaration]);
      const f = res.frame;
      this.data.set({
        bars: f.bars,
        outputs: f.outputsDelta,
        report: f.report ?? null,
        declaration,
      });
      this.barIndex.set(f.barIndex >= 0 ? f.barIndex : startBar);
      this.position.set(f.position ?? null);
      this.status.set('ready');
    } catch (e) {
      if (gen !== this.generation) return;
      this.fail(e);
    }
  }

  /** Steps `bars` bars; resolves false when the replay reached the end or failed. */
  async step(bars: number): Promise<boolean> {
    if (!this.opened || this.busy) return false;
    const { api, id } = this.opened;
    const gen = this.generation;
    const playing = this.status() === 'playing';
    this.busy = true;
    if (!playing) this.status.set('stepping');
    try {
      const frame = await firstValueFrom(
        api.stepReplay(id, { bars: Math.max(1, Math.min(500, Math.trunc(bars))) }),
      );
      if (gen !== this.generation) return false;
      if (frame.bars.length === 0) {
        this.clearTimer();
        this.status.set('ended');
        return false;
      }
      const prev = this.data();
      this.data.set({
        bars: appendBars(prev?.bars ?? [], frame.bars),
        outputs: mergeOutputs(prev?.outputs ?? null, frame.outputsDelta),
        report: frame.report ?? prev?.report ?? null,
        declaration: prev?.declaration ?? null,
      });
      if (frame.barIndex >= 0) this.barIndex.set(frame.barIndex);
      this.position.set(frame.position ?? null);
      if (this.status() !== 'playing') this.status.set('ready');
      return true;
    } catch (e) {
      if (gen !== this.generation) return false;
      this.clearTimer();
      this.fail(e);
      return false;
    } finally {
      if (gen === this.generation) this.busy = false;
    }
  }

  play(): void {
    if (!this.opened || this.status() === 'playing') return;
    if (this.status() === 'ended' || this.status() === 'error') return;
    this.status.set('playing');
    this.schedule(0);
  }

  pause(): void {
    this.clearTimer();
    if (this.status() === 'playing') this.status.set('ready');
  }

  setSpeed(barsPerSecond: number): void {
    this.speed.set(Math.max(0.1, barsPerSecond));
  }

  describeBar(): string {
    const bar = this.data()?.bars.at(-1);
    if (!bar) return 'No replay bar available.';
    const index = this.barIndex();
    const details = [
      'Bar ' + index,
      Number.isFinite(new Date(bar.t).getTime())
        ? new Date(bar.t).toISOString()
        : 'Time unavailable',
      'Open ' + bar.o,
      'High ' + bar.h,
      'Low ' + bar.l,
      'Close ' + bar.c,
      'Volume ' + bar.v,
      'Position ' + (replayPositionText(this.position()) ?? 'unavailable'),
    ];
    for (const trade of this.data()?.report?.trades ?? []) {
      if (trade.entryBarIndex === index || (!trade.isOpen && trade.exitBarIndex === index))
        details.push('Trade #' + trade.number);
      const side = trade.direction + ' ' + trade.qty;
      if (trade.entryBarIndex === index) details.push('Entry ' + side + ' at ' + trade.entryPrice);
      if (!trade.isOpen && trade.exitBarIndex === index) {
        details.push('Exit ' + side + ' at ' + (trade.exitPrice ?? 'unknown price'));
        if (trade.exitLeg) details.push(trade.exitLeg);
      }
    }
    return details.join(' · ');
  }

  async bookmark(): Promise<ReplayBookmark> {
    const start = this.startBar();
    const bar = this.barIndex();
    const data = this.data();
    if (!data || start === null || bar === null || this.busy || !this.identity)
      throw new Error('Pause on a completed bar to copy a bookmark.');
    if (!globalThis.crypto?.subtle)
      throw new Error('Replay bookmarks require secure browser storage and hashing.');
    // Export only the digest and offsets. Never persist the script, broker data or a session token.
    const bytes = new TextEncoder().encode(
      JSON.stringify([this.identity, start, bar, data.bars, data.outputs, this.position()]),
    );
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    const fingerprint = Array.from(new Uint8Array(hash), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('');
    return { version: 1, start, bar, fingerprint };
  }

  async resume(
    mark: ReplayBookmark,
    request: PineRunRequest,
    decl: PineDeclaration | null,
  ): Promise<void> {
    if (!this.checkSource(request) || this.resumed || this.busy) return;
    this.resumed = true;
    let gen = this.generation;
    try {
      if (
        !mark ||
        mark.version !== 1 ||
        !Number.isSafeInteger(mark.start) ||
        mark.start < 0 ||
        !Number.isSafeInteger(mark.bar) ||
        mark.bar < mark.start ||
        mark.bar > 1_000_000 ||
        !/^[a-f0-9]{64}$/.test(mark.fingerprint)
      )
        throw new Error('Invalid replay bookmark.');
      const opening = this.start(request, mark.start, decl);
      gen = this.generation;
      await opening;
      if (gen !== this.generation || this.error()) return;
      // Preserve the historical/realtime split. Each step stays inside the ordinary 500-bar API limit.
      while ((this.barIndex() ?? -1) < mark.bar) {
        const index = this.barIndex() ?? -1;
        if (!(await this.step(mark.bar - index)) || (this.barIndex() ?? -1) <= index) break;
        if (gen !== this.generation) return;
      }
      if (gen !== this.generation || this.error()) return;
      const actual = await this.bookmark();
      if (mark.fingerprint !== actual.fingerprint)
        throw new Error(
          'Script, inputs, data or replay results changed. The bookmark no longer matches.',
        );
    } catch (err) {
      if (gen !== this.generation) return;
      this.stop();
      this.error.set(err instanceof Error ? err.message : 'Cannot resume bookmark.');
      this.status.set('error');
    } finally {
      this.resumed = false;
    }
  }

  /** Ends the session (DELETE) and clears the replayed data. */
  stop(): void {
    const retired = this.retired;
    this.retired = null;
    if (retired) for (const opened of retired) this.release(opened);
    this.blocked.set(false);
    this.clearSession();
  }

  private release(opened: OpenReplay): void {
    if (this.retired) this.retired.push(opened);
    else opened.api.stopReplay(opened.id).subscribe({ error: () => undefined });
  }

  private clearSession(): void {
    this.generation++;
    this.clearTimer();
    this.busy = false;
    const opened = this.opened;
    this.opened = null;
    this.identity = '';
    if (opened) this.release(opened);
    this.data.set(null);
    this.barIndex.set(null);
    this.position.set(null);
    this.startBar.set(null);
    this.error.set(null);
    this.status.set('idle');
  }

  private schedule(delay: number): void {
    this.clearTimer();
    this.timer = this.timers.setTimeout(async () => {
      this.timer = null;
      if (this.status() !== 'playing') return;
      const ok = await this.step(1);
      if (ok && this.status() === 'playing') this.schedule(1000 / this.speed());
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = null;
  }

  private fail(e: unknown): void {
    this.status.set('error');
    this.error.set(replayErrorMessage(e));
    if (isExpired(e)) this.opened = null;
  }
}

/** New frame bars after the ones held; a re-sent bar (same or earlier time) replaces the tail. */
export function appendBars(held: readonly PineBar[], incoming: readonly PineBar[]): PineBar[] {
  if (!incoming.length) return [...held];
  if (!held.length) return [...incoming];
  const firstNew = incoming[0].t;
  let keep = held.length;
  while (keep > 0 && held[keep - 1].t >= firstNew) keep--;
  return [...held.slice(0, keep), ...incoming];
}

function isExpired(e: unknown): boolean {
  if (e instanceof HttpErrorResponse) return e.status === 404 || e.status === 410;
  if (e instanceof ApiError) return e.isNotFound;
  return false;
}

export function replayErrorMessage(e: unknown): string {
  if (isExpired(e))
    return 'The replay session expired (sessions end after 30 minutes idle). Start it again.';
  if (e instanceof ApiError) return e.message || 'The engine rejected the replay request.';
  if (e instanceof HttpErrorResponse) {
    if (e.status === 0) return 'The engine is unreachable.';
    return `Replay failed (HTTP ${e.status}).`;
  }
  return e instanceof Error ? e.message : 'Replay failed.';
}
