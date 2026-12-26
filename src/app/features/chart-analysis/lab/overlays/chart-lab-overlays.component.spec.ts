import { HttpErrorResponse } from '@angular/common/http';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiService } from '@core/api/api.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import { appStorage } from '@core/storage/app-storage';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import type { ChartLabPort } from '../chart-lab.contracts';
import {
  ChartLabOverlaysComponent,
  LAB_OVERLAYS_STORAGE_KEY,
  OVERLAY_SETTLE_MS,
  OVERLAY_WATCH_MS,
  readToggles,
} from './chart-lab-overlays.component';
import { LabOverlayPrimitive } from './lab-overlay-primitive';

const T = (iso: string) => Date.parse(iso);
const RANGE = { fromMs: T('2026-10-01T00:00:00Z'), toMs: T('2026-12-01T00:00:00Z') };

const FRESHNESS = {
  symbol: 'EURUSD',
  timeframe: 'H1',
  family: null,
  fromUtc: '2026-10-01T00:00:00Z',
  toUtc: '2026-12-01T00:00:00Z',
  state: 'DevelopmentUsed',
  maxEffectiveTrialCount: 7,
  confirmationAllowed: true,
  enforced: false,
  enforceSource: 'default',
  spentAfterTrials: 50,
  knownHistoryFromUtc: '2026-01-01T00:00:00Z',
  catalogVersion: 1,
  refusal: null,
  buckets: [
    {
      periodStart: '2026-10-01T00:00:00Z',
      timeframe: 'H1',
      family: 'direction:intraday',
      state: 'DevelopmentUsed',
      trialCount: 4,
      inheritedTrialCount: 3,
      effectiveTrialCount: 7,
      exposureCount: 2,
      confirmationSpent: false,
      spentBy: null,
      spentAtUtc: null,
      lowerBound: true,
      stored: true,
    },
    {
      periodStart: '2026-11-01T00:00:00Z',
      timeframe: 'H1',
      family: 'direction:intraday',
      state: 'Spent',
      trialCount: 1,
      inheritedTrialCount: 0,
      effectiveTrialCount: 1,
      exposureCount: 1,
      confirmationSpent: true,
      spentBy: 'holdout',
      spentAtUtc: '2026-11-20T00:00:00Z',
      lowerBound: false,
      stored: true,
    },
  ],
};

const exposureRow = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  producerKind: 'Backtest',
  producerKey: `bt:${id}`,
  actorKind: 'Person',
  actorId: 'u1',
  mandateId: null,
  symbol: 'EURUSD',
  timeframe: 'H1',
  fromUtc: '2026-10-05T00:00:00Z',
  toUtc: '2026-10-20T00:00:00Z',
  outcomeFamily: 'direction:intraday',
  familyCatalogVersion: 1,
  trialCount: 12,
  outcomesVisible: true,
  purpose: 'Development',
  occurredAtUtc: '2026-10-21T00:00:00Z',
  recordedAtUtc: '2026-10-21T00:00:00Z',
  registered: false,
  registrationId: null,
  backfilled: false,
  sourceRef: null,
  details: null,
  ...over,
});

const ok = <T>(data: T) => ({ status: true, responseCode: '00', message: 'ok', data });
const page = (rows: unknown[], total = rows.length) =>
  ok({ pager: { totalItemCount: total, currentPage: 1, itemCountPerPage: 200 }, data: rows });

describe('chart-lab overlays component (P2-D)', () => {
  let fixture: ComponentFixture<ChartLabOverlaysComponent>;
  let get: ReturnType<typeof vi.fn>;
  let replies: (path: string) => Observable<unknown>;
  let attached: LabOverlayPrimitive[];
  let detached: LabOverlayPrimitive[];
  let range: { fromMs: number; toMs: number } | null;
  let head: number | null;
  let hub: Record<string, Subject<unknown>>;
  const write = vi.fn(() => {
    throw new Error('the overlays never write');
  });

  const port = (): ChartLabPort => ({
    symbol: () => 'EURUSD',
    timeframe: () => 'H1',
    visibleRangeMs: () => range,
    replayHeadMs: () => head,
    isolatedStrategyIds: () => [],
    pickPoint: async () => null,
    cancelPick: () => undefined,
    attachPricePrimitive: (p) => {
      attached.push(p as LabOverlayPrimitive);
      return () => detached.push(p as LabOverlayPrimitive);
    },
    goTo: () => undefined,
    snapshotCanvas: () => null,
  });

  async function setup(grants: string[] = ['intel.read']) {
    get = vi.fn((path: string) => replies(path));
    hub = {
      researchFreshnessChanged: new Subject(),
      researchIntelligenceActivity: new Subject(),
    };
    TestBed.configureTestingModule({
      imports: [ChartLabOverlaysComponent],
      providers: [
        provideAuthWithPermissions(...grants),
        {
          provide: ApiService,
          useValue: { get, post: write, put: write, patch: write, delete: write },
        },
        {
          provide: RealtimeService,
          useValue: { on: (n: string) => hub[n], connect: () => Promise.resolve() },
        },
      ],
    });
    fixture = TestBed.createComponent(ChartLabOverlaysComponent);
    fixture.componentRef.setInput('port', port());
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();
  }

  const q = (id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(
      `[data-testid="${id}"]`,
    ) as HTMLElement | null;
  const text = (id: string) => q(id)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
  const toggle = (id: string, on = true) => {
    const box = q('chart-lab-overlay-toggle-' + id) as HTMLInputElement;
    box.checked = on;
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    appStorage.removeItem(LAB_OVERLAYS_STORAGE_KEY);
    attached = [];
    detached = [];
    range = { ...RANGE };
    head = null;
    replies = (path) =>
      path.startsWith('/research-intelligence/freshness')
        ? of(ok(FRESHNESS))
        : path.includes('producerKind=LaboratoryTrial')
          ? of(page([exposureRow(9, { producerKind: 'LaboratoryTrial', trialCount: 3 })]))
          : of(
              page(
                [
                  exposureRow(1),
                  exposureRow(2, {
                    fromUtc: '2026-11-01T00:00:00Z',
                    toUtc: '2026-11-30T00:00:00Z',
                  }),
                ],
                340,
              ),
            );
  });

  afterEach(() => {
    fixture?.destroy();
    vi.useRealTimers();
    appStorage.removeItem(LAB_OVERLAYS_STORAGE_KEY);
  });

  it('D-1: every overlay is off by default and nothing is read or drawn', async () => {
    await setup();
    for (const id of ['freshness', 'exposure', 'lab-trials']) {
      expect((q('chart-lab-overlay-toggle-' + id) as HTMLInputElement).checked).toBe(false);
      expect(text('chart-lab-overlay-state-' + id)).toBe('Off.');
    }
    vi.advanceTimersByTime(5000);
    expect(get).not.toHaveBeenCalled();
    expect(attached).toHaveLength(0);
    expect(readToggles(null)).toEqual({ freshness: false, exposure: false, 'lab-trials': false });
    expect(readToggles('not json')).toEqual({
      freshness: false,
      exposure: false,
      'lab-trials': false,
    });
  });

  it('D-1: toggles persist through appStorage and come back on', async () => {
    await setup();
    toggle('exposure');
    expect(JSON.parse(appStorage.getItem(LAB_OVERLAYS_STORAGE_KEY)!)).toEqual({
      freshness: false,
      exposure: true,
      'lab-trials': false,
    });
    fixture.destroy();
    TestBed.resetTestingModule();
    await setup();
    expect((q('chart-lab-overlay-toggle-exposure') as HTMLInputElement).checked).toBe(true);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][0]).toContain('/research-intelligence/exposure/list?');
  });

  it('reads each overlay with the exact query, draws it and detaches it when toggled off', async () => {
    await setup();
    toggle('freshness');
    toggle('exposure');
    toggle('lab-trials');
    const from = encodeURIComponent(new Date(RANGE.fromMs).toISOString());
    const to = encodeURIComponent(new Date(RANGE.toMs).toISOString());
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      `/research-intelligence/freshness?symbol=EURUSD&from=${from}&to=${to}&timeframe=H1`,
      `/research-intelligence/exposure/list?symbol=EURUSD&timeframe=H1&from=${from}&to=${to}&currentPage=1&itemCountPerPage=200`,
      `/research-intelligence/exposure/list?symbol=EURUSD&timeframe=H1&from=${from}&to=${to}&producerKind=LaboratoryTrial&currentPage=1&itemCountPerPage=200`,
    ]);
    expect(attached).toHaveLength(3);
    expect(attached[0].current()).toMatchObject({ kind: 'freshness' });
    expect(text('chart-lab-overlay-bucket-0')).toBe(
      '2026-10 · H1 · direction:intraday · Development used (7 trials) · lower bound',
    );
    expect(text('chart-lab-overlay-bucket-1')).toBe(
      '2026-11 · H1 · direction:intraday · Spent · confirmation spent',
    );
    expect(q('chart-lab-overlay-freshness-lower-bound')).not.toBeNull();
    expect(text('chart-lab-overlay-legend-freshness')).toContain('Development used (n trials)');
    expect(text('chart-lab-overlay-row-exposure-1')).toBe(
      'Backtest · 12 trials · 2026-10-05 00:00 UTC → 2026-10-20 00:00 UTC · Development',
    );
    expect(text('chart-lab-overlay-capped-exposure')).toBe('capped: 2 of 340');
    expect(q('chart-lab-overlay-capped-lab-trials')).toBeNull();
    expect(text('chart-lab-overlay-row-lab-trials-9')).toContain('LaboratoryTrial · 3 trials');
    expect(text('chart-lab-overlays-note')).toContain('never a result');

    toggle('exposure', false);
    expect(detached).toContain(attached[1]);
    expect(text('chart-lab-overlay-state-exposure')).toBe('Off.');
    fixture.destroy();
    expect(detached).toEqual(expect.arrayContaining(attached));
  });

  it('D-2: needs intel.read makes no read', async () => {
    await setup([]);
    toggle('freshness');
    toggle('exposure');
    vi.advanceTimersByTime(2000);
    expect(get).not.toHaveBeenCalled();
    expect(text('chart-lab-overlay-state-freshness')).toBe('Needs intel.read: no read made.');
    expect(text('chart-lab-overlay-state-exposure')).toBe('Needs intel.read: no read made.');
  });

  it('D-2: not on this engine, switched off, hidden and none in view are distinct words', async () => {
    replies = (path) =>
      path.startsWith('/research-intelligence/freshness')
        ? throwError(() => new HttpErrorResponse({ status: 404, error: '' }))
        : path.includes('LaboratoryTrial')
          ? of(page([]))
          : throwError(
              () =>
                new HttpErrorResponse({
                  status: 503,
                  error: {
                    status: false,
                    responseCode: '-503',
                    message: 'Research Intelligence is paused.',
                    data: null,
                  },
                }),
            );
    await setup();
    toggle('freshness');
    toggle('exposure');
    toggle('lab-trials');
    expect(text('chart-lab-overlay-state-freshness')).toBe(
      'Not on this engine: it does not serve research-intelligence/freshness.',
    );
    expect(text('chart-lab-overlay-state-exposure')).toBe(
      'Switched off: Research Intelligence is paused.',
    );
    expect(text('chart-lab-overlay-state-lab-trials')).toBe(
      'None in view: no laboratory trial recorded for this window.',
    );
    expect(attached).toHaveLength(0);
  });

  it('D-2: a -503 envelope is switched off and -14 is hidden', async () => {
    replies = (path) =>
      path.startsWith('/research-intelligence/freshness')
        ? of({ status: false, responseCode: '-503', message: 'Freshness is off.', data: null })
        : of({ status: false, responseCode: '-14', message: '', data: null });
    await setup();
    toggle('freshness');
    toggle('exposure');
    expect(text('chart-lab-overlay-state-freshness')).toBe('Switched off: Freshness is off.');
    expect(text('chart-lab-overlay-state-exposure')).toBe('Hidden from you or does not exist.');
  });

  it('D-2: a failed refresh keeps the rows and says so', async () => {
    await setup();
    toggle('exposure');
    expect(attached).toHaveLength(1);
    replies = () => throwError(() => new HttpErrorResponse({ status: 500, error: null }));
    range = { fromMs: RANGE.fromMs + 3_600_000, toMs: RANGE.toMs };
    vi.advanceTimersByTime(OVERLAY_WATCH_MS + OVERLAY_SETTLE_MS + 10);
    fixture.detectChanges();
    expect(get).toHaveBeenCalledTimes(2);
    expect(text('chart-lab-overlay-stale-exposure')).toMatch(
      /^Refresh failed \(The read failed: HTTP 500\): still showing the rows read at \d{4}-\d\d-\d\d \d\d:\d\d UTC\.$/,
    );
    expect(q('chart-lab-overlay-row-exposure-1')).not.toBeNull();
    expect(detached).toHaveLength(0);
  });

  it('D-4: range changes are debounced 400 ms and the previous read is aborted', async () => {
    let live = 0;
    let aborted = 0;
    const pending = () =>
      new Observable<unknown>(() => {
        live++;
        return () => {
          aborted++;
        };
      });
    await setup();
    replies = () => pending();
    toggle('freshness');
    expect(get).toHaveBeenCalledTimes(1);
    for (let i = 1; i <= 5; i++) {
      range = { fromMs: RANGE.fromMs + i * 3_600_000, toMs: RANGE.toMs };
      vi.advanceTimersByTime(OVERLAY_WATCH_MS);
    }
    expect(get).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(OVERLAY_SETTLE_MS + OVERLAY_WATCH_MS);
    expect(get).toHaveBeenCalledTimes(2);
    expect(aborted).toBe(1);
    expect(live).toBe(2);
    const from = encodeURIComponent(new Date(RANGE.fromMs + 5 * 3_600_000).toISOString());
    expect(get.mock.calls[1][0]).toContain(`from=${from}`);
    // No change: no read.
    vi.advanceTimersByTime(5000);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('tickles re-read the enabled overlays they concern, debounced', async () => {
    await setup();
    toggle('freshness');
    toggle('exposure');
    expect(get).toHaveBeenCalledTimes(2);
    hub['researchFreshnessChanged'].next({ changes: [] });
    hub['researchFreshnessChanged'].next({ changes: [] });
    vi.advanceTimersByTime(OVERLAY_SETTLE_MS + 5);
    expect(get).toHaveBeenCalledTimes(3);
    expect(get.mock.calls[2][0]).toContain('/freshness?');
    hub['researchIntelligenceActivity'].next({ kind: 'x' });
    vi.advanceTimersByTime(OVERLAY_SETTLE_MS + 5);
    expect(get).toHaveBeenCalledTimes(5);
  });

  it('D-3: in replay it reads up to the head, drops rows recorded after it and clips windows to it', async () => {
    head = T('2026-11-10T00:00:00Z');
    replies = (path) =>
      path.startsWith('/research-intelligence/freshness')
        ? of(ok(FRESHNESS))
        : of(
            page([
              exposureRow(1),
              exposureRow(2, {
                fromUtc: '2026-11-01T00:00:00Z',
                toUtc: '2026-11-30T00:00:00Z',
                recordedAtUtc: '2026-11-05T00:00:00Z',
              }),
              exposureRow(3, { recordedAtUtc: '2026-11-20T00:00:00Z' }),
            ]),
          );
    await setup();
    toggle('freshness');
    toggle('exposure');
    expect(get.mock.calls[0][0]).toContain(
      `to=${encodeURIComponent(new Date(head).toISOString())}`,
    );
    const layer = attached[1].current();
    expect(layer.kind).toBe('exposure');
    const bands = layer.kind === 'exposure' ? layer.bands : [];
    expect(bands.map((b) => b.id).sort()).toEqual([1, 2]);
    expect(bands.find((b) => b.id === 2)).toMatchObject({ toMs: head, clipped: true });
    expect(text('chart-lab-overlay-row-exposure-2')).toContain('cut at the replay head');
    expect(q('chart-lab-overlay-row-exposure-3')).toBeNull();
    expect(text('chart-lab-overlay-cut-exposure')).toContain('(1 rows hidden)');
    const strip = attached[0].current();
    const cells = strip.kind === 'freshness' ? strip.strip.cells : [];
    expect(cells.every((c) => c.toMs <= head!)).toBe(true);
    expect(text('chart-lab-overlay-cut-freshness')).toContain(
      "Freshness is the ledger's state now",
    );

    // The head moves back: the cut applies at once, before any re-read.
    head = T('2026-10-25T00:00:00Z');
    vi.advanceTimersByTime(OVERLAY_WATCH_MS);
    const now = attached[1].current();
    expect(now.kind === 'exposure' ? now.bands.map((b) => b.id) : []).toEqual([1]);
  });

  it('says so when nothing before the replay head is in view (no read)', async () => {
    head = RANGE.fromMs - 1;
    await setup();
    toggle('exposure');
    expect(get).not.toHaveBeenCalled();
    expect(text('chart-lab-overlay-state-exposure')).toBe(
      'Nothing before the replay head is in view.',
    );
  });
});
