import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HubConnectionState } from '@microsoft/signalr';
import { Subject, of, throwError, type Observable } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiService } from '@core/api/api.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { ok, paged, settle } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  labAttribution,
  labInvestigation,
  labSummary,
  labTrials,
} from '@features/research-studio/laboratory/testing/lab-fixtures';

import type { ChartLabPort, ChartSelection } from '../chart-lab.contracts';
import { ChartLabState } from '../chart-lab-state';
import { ChartLabActionsComponent } from './chart-lab-client.component';
import { AL2_TEXT, UNKNOWN_OUTCOME_TEXT } from './chart-lab-client.logic';

const ALL = ['lab.read', 'lab.investigate', 'intel.read'];

const SEL: ChartSelection = {
  schema: 'chart-selection/1',
  symbol: 'EURUSD',
  timeframe: 'H1',
  fromMs: Date.UTC(2026, 10, 2),
  toMs: Date.UTC(2026, 10, 9),
  priceLow: null,
  priceHigh: null,
  clockCutoffMs: Date.UTC(2026, 11, 26),
  strategyIds: [1208],
  note: null,
  capturedAtMs: Date.UTC(2026, 11, 26),
  digest: '0123456789abcdef',
};

const MANDATE = {
  id: 5,
  title: 'Tokyo close',
  questionId: 41,
  status: 'Active',
  budget: { computeSeconds: 7200, llmTokens: 0, trials: 200, exposureBuckets: 10 },
  spent: { computeSeconds: 1800, llmTokens: 0, trials: 64, exposureBuckets: 1 },
  reserved: { computeSeconds: 0, llmTokens: 0, trials: 0, exposureBuckets: 0 },
};

const FRESHNESS = {
  symbol: 'EURUSD',
  timeframe: 'H1',
  family: null,
  fromUtc: '2026-11-02T00:00:00Z',
  toUtc: '2026-11-09T00:00:00Z',
  state: 'DevelopmentUsed',
  maxEffectiveTrialCount: 37,
  confirmationAllowed: true,
  enforced: false,
  enforceSource: 'default',
  spentAfterTrials: 200,
  knownHistoryFromUtc: null,
  catalogVersion: 1,
  refusal: null,
  buckets: [
    {
      periodStart: '2026-11-01T00:00:00Z',
      timeframe: 'H1',
      family: 'direction:next-bar',
      state: 'DevelopmentUsed',
      trialCount: 30,
      inheritedTrialCount: 7,
      effectiveTrialCount: 37,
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
      family: 'volatility:atr',
      state: 'Untouched',
      trialCount: 0,
      inheritedTrialCount: 5,
      effectiveTrialCount: 5,
      exposureCount: 0,
      confirmationSpent: false,
      spentBy: null,
      spentAtUtc: null,
      lowerBound: false,
      stored: false,
    },
  ],
};

type Reply = unknown | (() => Observable<unknown>);

/** GET answers by path prefix (first match wins; longer prefixes first). */
function defaults(): [string, Reply][] {
  return [
    ['/alpha-lab/investigations?itemCountPerPage=1', ok(paged([]))],
    ['/alpha-lab/investigations/21/trials', ok(paged(labTrials()))],
    ['/alpha-lab/investigations/21', ok(labInvestigation({ status: 'Running', version: 4 }))],
    ['/alpha-lab/investigations?questionId=41', ok(paged([labSummary({ status: 'Running' })]))],
    ['/alpha-lab/investigations/', ok(labInvestigation())],
    ['/research-intelligence/questions/list', ok(paged([{ id: 41, title: 'Tokyo close drift' }]))],
    ['/research-intelligence/mandates/list', ok(paged([MANDATE]))],
    [
      '/research-intelligence/designs/list',
      ok(
        paged(
          [
            { id: 12, questionId: 41, title: 'Tokyo design' },
            { id: 13, questionId: 99, title: 'Other' },
          ],
          2,
          1,
          100,
        ),
      ),
    ],
    ['/research-intelligence/freshness', ok(FRESHNESS)],
  ];
}

describe('chart-lab: Laboratory tab (P2-B)', () => {
  let fixture: ComponentFixture<ChartLabActionsComponent>;
  let get: ReturnType<typeof vi.fn>;
  let post: ReturnType<typeof vi.fn>;
  let hub: Subject<unknown>;
  const writes = vi.fn(() => {
    throw new Error('the Laboratory tab only POSTs');
  });

  async function setup(
    o: {
      permissions?: string[];
      gets?: [string, Reply][];
      posts?: Record<string, Reply>;
      selection?: ChartSelection | null;
      isolated?: number[];
      questionId?: number | null;
      tab?: 'lab' | 'selection';
    } = {},
  ) {
    const routes = [...(o.gets ?? []), ...defaults()];
    const answer = (r: Reply) =>
      typeof r === 'function' ? (r as () => Observable<unknown>)() : of(r);
    get = vi.fn((path: string) => {
      const hit = routes.find(([p]) => path.startsWith(p));
      if (!hit) throw new Error('unexpected GET ' + path);
      return answer(hit[1]);
    });
    post = vi.fn((path: string) => {
      const r = o.posts?.[path];
      if (r === undefined) throw new Error('unexpected POST ' + path);
      return answer(r);
    });
    hub = new Subject();
    TestBed.configureTestingModule({
      imports: [ChartLabActionsComponent],
      providers: [
        provideRouter([]),
        provideAuthWithPermissions(...(o.permissions ?? ALL)),
        ChartLabState,
        {
          provide: ApiService,
          useValue: { get, post, put: writes, patch: writes, delete: writes },
        },
        {
          provide: RealtimeService,
          useValue: {
            state: signal(HubConnectionState.Connected),
            connect: () => Promise.resolve(),
            on: () => hub.asObservable(),
          },
        },
      ],
    });
    const state = TestBed.inject(ChartLabState);
    state.selection.set(o.selection === undefined ? SEL : o.selection);
    state.questionId.set(o.questionId === undefined ? 41 : o.questionId);
    fixture = TestBed.createComponent(ChartLabActionsComponent);
    const port = { isolatedStrategyIds: () => o.isolated ?? [] } as unknown as ChartLabPort;
    fixture.componentRef.setInput('port', port);
    state.tab.set(o.tab ?? 'lab');
    await render();
    return state;
  }
  async function render() {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await settle();
    }
  }
  const q = (id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(
      `[data-testid="${id}"]`,
    ) as HTMLElement | null;
  const text = (id: string) => q(id)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const click = async (id: string) => {
    const el = q(id);
    if (!el) throw new Error('no ' + id);
    el.click();
    await render();
  };
  const choose = async (id: string, value: string) => {
    const el = q(id) as HTMLSelectElement;
    el.value = value;
    el.dispatchEvent(new Event('change'));
    await render();
  };
  const gets = () => get.mock.calls.map((c) => c[0] as string);

  afterEach(() => {
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('reads nothing until the Laboratory tab is opened', async () => {
    const state = await setup({ tab: 'selection' });
    expect(get).not.toHaveBeenCalled();
    state.tab.set('lab');
    await render();
    expect(gets()).toContain('/alpha-lab/investigations?itemCountPerPage=1');
  });

  it('B-4: trials already spent are the engine numbers for the selection window', async () => {
    await setup();
    expect(gets()).toContain(
      '/research-intelligence/freshness?symbol=EURUSD&timeframe=H1&from=2026-11-02T00%3A00%3A00.000Z&to=2026-11-09T00%3A00%3A00.000Z',
    );
    expect(text('chart-lab-freshness-headline')).toBe(
      '37 effective trials on the most-used bucket (lower bound) · Development used',
    );
    const table = text('chart-lab-freshness-buckets');
    expect(table).toContain('direction:next-bar');
    expect(table).toContain('37 (lower bound)');
    expect(table).not.toContain('42');
  });

  it('B-2: every capability state is worded per action', async () => {
    await setup({ permissions: ['lab.read'] });
    expect(text('chart-lab-freshness-state')).toBe('Needs intel.read');
    expect(text('chart-lab-explain-state')).toBe('Needs lab.investigate');
    expect(text('chart-lab-open-state')).toBe('Needs lab.investigate');
    fixture.destroy();
    TestBed.resetTestingModule();

    await setup({
      gets: [
        [
          '/alpha-lab/investigations?itemCountPerPage=1',
          () => throwError(() => new HttpErrorResponse({ status: 404, error: '' })),
        ],
      ],
    });
    expect(text('chart-lab-explain-state')).toContain('Not on this engine');
    expect(text('chart-lab-investigations-state')).toContain('Not on this engine');
    expect(text('chart-lab-freshness-headline')).toContain('37'); // RI read is not the laboratory's
    fixture.destroy();
    TestBed.resetTestingModule();

    await setup({
      gets: [
        [
          '/alpha-lab/investigations?itemCountPerPage=1',
          () =>
            throwError(
              () =>
                new HttpErrorResponse({
                  status: 503,
                  error: {
                    status: false,
                    responseCode: '-503',
                    message: 'The laboratory is paused for this organisation.',
                  },
                }),
            ),
        ],
      ],
    });
    expect(text('chart-lab-open-state')).toBe(
      'Switched off: The laboratory is paused for this organisation.',
    );
    fixture.destroy();
    TestBed.resetTestingModule();

    await setup({ selection: null });
    expect(text('chart-lab-explain-state')).toBe('Capture a selection first.');
    fixture.destroy();
    TestBed.resetTestingModule();

    await setup({ selection: { ...SEL, strategyIds: [] }, isolated: [] });
    expect(text('chart-lab-explain-state')).toContain('Isolate a strategy first');
  });

  it('B-5: "Find similar" is disabled with the AL-2 words, for every operator', async () => {
    await setup();
    expect((q('chart-lab-find-similar') as HTMLButtonElement).disabled).toBe(true);
    expect(text('chart-lab-find-similar-state')).toBe(AL2_TEXT);
  });

  it('B-1: Explain confirms first, posts the exact body once, sets the attribution and moves to Results', async () => {
    const state = await setup({
      posts: {
        '/alpha-lab/attributions': ok(labAttribution({ attributionId: 70, strategyId: 1208 })),
      },
    });
    state.investigationId.set(21);
    await render();
    await click('chart-lab-explain-run');
    expect(post).not.toHaveBeenCalled();
    const body = text('confirm-dialog-body');
    expect(body).toContain('2ⁿ recorded coalitions');
    expect(body).toContain('development data');
    expect(body).toContain('This window can never be a confirmation window');
    expect(body).toContain("investigation #21's mandate");
    await click('chart-lab-explain-confirm');
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/alpha-lab/attributions');
    expect(post.mock.calls[0][1]).toEqual({
      subjectKind: 'Strategy',
      subjectId: 1208,
      fromUtc: '2026-11-02T00:00:00.000Z',
      toUtc: '2026-11-09T00:00:00.000Z',
      investigationId: 21,
      requestKey: 'chart:0123456789abcdef:Strategy:1208:1793577600000-1794182400000:i21',
    });
    expect(state.attributionId()).toBe(70);
    expect(state.tab()).toBe('results');
  });

  it('Explain: a refusal code is shown verbatim; nothing is retried', async () => {
    await setup({
      posts: {
        '/alpha-lab/attributions': {
          status: false,
          responseCode: '-11',
          message: 'subject.live-strategy: strategy 1208 trades a live account',
          data: null,
        },
      },
    });
    await click('chart-lab-explain-run');
    await click('chart-lab-explain-confirm');
    expect(text('chart-lab-explain-outcome')).toBe(
      'subject.live-strategy: strategy 1208 trades a live account',
    );
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('rule 12: a timed-out attribution says "outcome unknown", re-reads (E11 list, else the investigation) and never re-posts', async () => {
    const state = await setup({
      posts: {
        '/alpha-lab/attributions': () => throwError(() => new HttpErrorResponse({ status: 504 })),
      },
      gets: [
        [
          '/alpha-lab/attributions?',
          () => throwError(() => new HttpErrorResponse({ status: 404, error: '' })),
        ],
      ],
    });
    state.investigationId.set(21);
    await render();
    // the investigation's ids before the post were [7]; the re-read finds [7, 70]
    const before = get.mock.calls.length;
    const routes = get.getMockImplementation() as (path: string) => Observable<unknown>;
    get.mockImplementation((path: string) =>
      path === '/alpha-lab/investigations/21' && get.mock.calls.length > before
        ? of(ok(labInvestigation({ attributionIds: [7, 70], status: 'Running' })))
        : routes(path),
    );
    await click('chart-lab-explain-run');
    await click('chart-lab-explain-confirm');
    expect(text('chart-lab-explain-outcome')).toContain(UNKNOWN_OUTCOME_TEXT);
    expect(gets()).toContain(
      '/alpha-lab/attributions?investigationId=21&subjectKind=Strategy&subjectId=1208&currentPage=1&itemCountPerPage=20',
    );
    expect(q('chart-lab-explain-found-70')).not.toBeNull();
    expect(q('chart-lab-explain-found-7')).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);
    await click('chart-lab-explain-found-70');
    expect(state.attributionId()).toBe(70);
  });

  it('rule 12: when the E11 list answers, the re-read uses it (matching window only)', async () => {
    await setup({
      posts: {
        '/alpha-lab/attributions': () => throwError(() => new HttpErrorResponse({ status: 0 })),
      },
      gets: [
        [
          '/alpha-lab/attributions?',
          ok(
            paged([
              labAttribution({
                attributionId: 71,
                strategyId: 1208,
                windowFromUtc: '2026-11-02T00:00:00Z',
                windowToUtc: '2026-11-09T00:00:00Z',
              }),
              labAttribution({
                attributionId: 72,
                strategyId: 1208,
                windowFromUtc: '2026-10-01T00:00:00Z',
                windowToUtc: '2026-10-09T00:00:00Z',
              }),
            ]),
          ),
        ],
      ],
    });
    await click('chart-lab-explain-run');
    await click('chart-lab-explain-confirm');
    expect(q('chart-lab-explain-found-71')).not.toBeNull();
    expect(q('chart-lab-explain-found-72')).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('B-1: Open picks a mandate and a frozen design of the question, confirms, posts the exact body', async () => {
    const state = await setup({
      posts: {
        '/alpha-lab/investigations': ok({
          investigationId: 88,
          status: 'Queued',
          reason: null,
          existing: false,
        }),
      },
    });
    expect(gets().find((p) => p.startsWith('/research-intelligence/designs/list'))).toBe(
      '/research-intelligence/designs/list?status=Frozen&questionId=41&currentPage=1&itemCountPerPage=100',
    );
    expect(gets()).toContain(
      '/research-intelligence/mandates/list?status=Active&currentPage=1&itemCountPerPage=50',
    );
    expect(text('chart-lab-open-design-note')).toBe('Filtered in the browser over 2 read.');
    expect(q('chart-lab-open-design')!.textContent).not.toContain('Other');
    expect((q('chart-lab-open-run') as HTMLButtonElement).disabled).toBe(true);
    await choose('chart-lab-open-mandate', '5');
    expect(text('chart-lab-open-budget')).toContain('Trials');
    await choose('chart-lab-open-design', '12');
    await click('chart-lab-open-run');
    expect(post).not.toHaveBeenCalled();
    expect(text('confirm-dialog-body')).toContain('mandate #5');
    await click('chart-lab-open-confirm');
    expect(post.mock.calls[0][0]).toBe('/alpha-lab/investigations');
    expect(post.mock.calls[0][1]).toEqual({
      questionId: 41,
      mandateId: 5,
      designRecordId: 12,
      kind: 'FailureAttribution',
      subjectKind: 'Strategy',
      subjectId: 1208,
      windowFromUtc: '2026-11-02T00:00:00.000Z',
      windowToUtc: '2026-11-09T00:00:00.000Z',
      requestKey: 'chart:0123456789abcdef:Strategy:1208',
    });
    expect(text('chart-lab-open-outcome')).toBe(
      'Queued: investigation #88 waits for a laboratory slot.',
    );
    expect(state.investigationId()).toBe(88);
  });

  it('Open: a duplicate and an existing investigation are each worded', async () => {
    await setup({
      posts: {
        '/alpha-lab/investigations': {
          status: false,
          responseCode: '-11',
          message: 'Refused: duplicate of finding:77',
          data: {
            investigationId: 89,
            status: 'Refused',
            reason: 'duplicate of finding:77',
            existing: false,
          },
        },
      },
    });
    await choose('chart-lab-open-mandate', '5');
    await choose('chart-lab-open-design', '12');
    await click('chart-lab-open-run');
    await click('chart-lab-open-confirm');
    expect(text('chart-lab-open-outcome')).toBe(
      'Refused as a duplicate: duplicate of finding:77. Investigation #89 is stored Refused and never runs.',
    );
    fixture.destroy();
    TestBed.resetTestingModule();

    await setup({
      posts: {
        '/alpha-lab/investigations': ok(
          { investigationId: 21, status: 'Queued', reason: null, existing: true },
          'Already open',
        ),
      },
    });
    await choose('chart-lab-open-mandate', '5');
    await choose('chart-lab-open-design', '12');
    await click('chart-lab-open-run');
    await click('chart-lab-open-confirm');
    expect(text('chart-lab-open-outcome')).toContain('Already open: investigation #21');
  });

  it("lists the question's investigations, selects one, links to the laboratory and cancels with a reason + version", async () => {
    const state = await setup({ posts: { '/alpha-lab/investigations/21/cancel': ok(true) } });
    expect(gets()).toContain(
      '/alpha-lab/investigations?questionId=41&sortBy=createdAtUtc&sortDirection=desc&currentPage=1&itemCountPerPage=25',
    );
    const row = text('chart-lab-investigation-21');
    expect(row).toContain('Running');
    expect(row).toContain('64 trials');
    expect(row).toContain('budget 136 trials');
    await click('chart-lab-investigation-21');
    expect(state.investigationId()).toBe(21);
    expect(q('chart-lab-open-in-lab')!.getAttribute('href')).toBe(
      '/research-studio/lab/investigations/21',
    );
    expect(text('chart-lab-investigation-trials')).toContain(
      "trial(s) recorded (the engine's count)",
    );
    await click('chart-lab-cancel');
    const confirm = q('chart-lab-cancel-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    const reason = q('chart-lab-cancel-reason') as HTMLTextAreaElement;
    reason.value = 'wrong window';
    reason.dispatchEvent(new Event('input'));
    await render();
    expect(confirm.disabled).toBe(false);
    await click('chart-lab-cancel-confirm');
    expect(post).toHaveBeenCalledWith(
      '/alpha-lab/investigations/21/cancel',
      { reason: 'wrong window', expectedVersion: 4 },
      { silent: true },
    );
    expect(text('chart-lab-cancel-outcome')).toBe('Investigation #21 cancelled.');
  });

  it('B-3: a push re-reads only the record it names; a redelivery is dropped by dedupeKey', async () => {
    const state = await setup();
    state.investigationId.set(21);
    await render();
    get.mockClear();
    const push = (dedupeKey: string, subjectId: number) =>
      hub.next({
        dedupeKey,
        kind: 'lab.investigation.running',
        subjectType: 'lab-investigation',
        subjectId,
      });
    push('k1', 21);
    await render();
    expect(gets().sort()).toEqual(
      [
        '/alpha-lab/investigations/21',
        '/alpha-lab/investigations/21',
        '/alpha-lab/investigations/21/trials?currentPage=1&itemCountPerPage=20',
      ].sort(),
    );
    get.mockClear();
    push('k1', 21);
    await render();
    expect(get).not.toHaveBeenCalled();
    // another investigation, not listed and not opened here: nothing is read
    push('k2', 500);
    await render();
    expect(get).not.toHaveBeenCalled();
    // a calibration push: nothing of this tab
    hub.next({
      dedupeKey: 'k3',
      kind: 'lab.calibration.progress',
      subjectType: 'lab-calibration',
      subjectId: 3,
    });
    await render();
    expect(get).not.toHaveBeenCalled();
  });

  const KEY = 'chart:0123456789abcdef:Strategy:1208:1793577600000-1794182400000:i0';
  const BODY = {
    subjectKind: 'Strategy',
    subjectId: 1208,
    fromUtc: '2026-11-02T00:00:00.000Z',
    toUtc: '2026-11-09T00:00:00.000Z',
    requestKey: KEY,
  };
  const row = (status: string, existing: boolean) =>
    ok({
      ...labAttribution({
        attributionId: 70,
        strategyId: 1208,
        windowFromUtc: '2026-11-02T00:00:00Z',
        windowToUtc: '2026-11-09T00:00:00Z',
      }),
      status,
      existing,
    });
  const explainOnce = async () => {
    await click('chart-lab-explain-run');
    await click('chart-lab-explain-confirm');
  };

  it('E11: the same request re-found reads "Already recorded" and shows it in Results', async () => {
    const state = await setup({ posts: { '/alpha-lab/attributions': row('Completed', true) } });
    await explainOnce();
    expect(text('chart-lab-explain-outcome')).toContain('Already recorded: attribution #70');
    expect(state.attributionId()).toBe(70);
    expect(state.tab()).toBe('results');
  });

  it('E11: a stored Failed attribution re-found is "Already recorded … failed", never re-run', async () => {
    await setup({ posts: { '/alpha-lab/attributions': row('Failed', true) } });
    await explainOnce();
    expect(text('chart-lab-explain-outcome')).toContain(
      'Already recorded: attribution #70 failed after recording trials',
    );
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('E11: Running under another request is polled every 3 s until terminal, then polling stops', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      let reads = 0;
      const state = await setup({
        posts: { '/alpha-lab/attributions': row('Running', true) },
        gets: [
          [
            '/alpha-lab/attributions/70',
            () => of(++reads < 2 ? row('Running', true) : row('Completed', false)),
          ],
        ],
      });
      await explainOnce();
      expect(text('chart-lab-explain-outcome')).toContain('still running under another request');
      expect(reads).toBe(0);
      vi.advanceTimersByTime(3000);
      await render();
      expect(reads).toBe(1);
      expect(text('chart-lab-explain-outcome')).toContain('still running');
      vi.advanceTimersByTime(3000);
      await render();
      expect(reads).toBe(2);
      expect(text('chart-lab-explain-outcome')).toContain('Already recorded: attribution #70');
      expect(state.tab()).toBe('results');
      vi.advanceTimersByTime(9000);
      await render();
      expect(reads).toBe(2);
      expect(post).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('E11: lab.attribution.completed for the running attribution re-reads it at once', async () => {
    let reads = 0;
    const state = await setup({
      posts: { '/alpha-lab/attributions': row('Running', true) },
      gets: [['/alpha-lab/attributions/70', () => (++reads, of(row('Completed', false)))]],
    });
    await explainOnce();
    hub.next({
      dedupeKey: 'a70',
      kind: 'lab.attribution.completed',
      subjectType: 'lab-attribution',
      subjectId: 70,
    });
    await render();
    expect(reads).toBe(1);
    expect(state.attributionId()).toBe(70);
  });

  it('E11: attribution-busy offers a MANUAL "Try again" that re-sends the identical body and key', async () => {
    await setup({
      posts: {
        '/alpha-lab/attributions': {
          status: false,
          responseCode: '-11',
          message: 'attribution-busy: another request holds this key',
          data: null,
        },
      },
    });
    await explainOnce();
    expect(text('chart-lab-explain-outcome')).toContain(
      'attribution-busy: another request holds this key — nothing ran',
    );
    await settle();
    expect(post).toHaveBeenCalledTimes(1);
    await click('chart-lab-explain-try-again');
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[0][1]).toEqual(BODY);
    expect(post.mock.calls[1][1]).toEqual(BODY);
  });

  it('E11: request-key-conflict is shown verbatim', async () => {
    await setup({
      posts: {
        '/alpha-lab/attributions': {
          status: false,
          responseCode: '-11',
          message: 'request-key-conflict: the key was used for a different request',
          data: null,
        },
      },
    });
    await explainOnce();
    expect(text('chart-lab-explain-outcome')).toBe(
      'request-key-conflict: the key was used for a different request',
    );
  });

  it('rule 12 + E11: after a timeout, "Resume with the same key" re-sends the identical body', async () => {
    let n = 0;
    await setup({
      posts: {
        '/alpha-lab/attributions': () =>
          ++n === 1
            ? throwError(() => new HttpErrorResponse({ status: 504 }))
            : of(row('Completed', true)),
      },
      gets: [['/alpha-lab/attributions?', ok(paged([]))]],
    });
    await explainOnce();
    expect(text('chart-lab-explain-outcome')).toContain(UNKNOWN_OUTCOME_TEXT);
    expect(post).toHaveBeenCalledTimes(1);
    await click('chart-lab-explain-resume');
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1]).toEqual(post.mock.calls[0][1]);
    expect(post.mock.calls[1][1]).toEqual(BODY);
    expect(text('chart-lab-explain-outcome')).toContain('Already recorded: attribution #70');
  });

  it('Open: no active mandate and no frozen design record are worded; creating a design record waits for its route', async () => {
    await setup({
      gets: [
        ['/research-intelligence/mandates/list', ok(paged([]))],
        ['/research-intelligence/designs/list', ok(paged([], 0, 1, 100))],
      ],
    });
    expect(text('chart-lab-open-mandate-state')).toBe(
      'No active mandate: a mandate is issued in Research Intelligence (intel.mandate).',
    );
    expect(q('chart-lab-open-mandate-link')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/programmes',
    );
    expect(text('chart-lab-open-design-state')).toBe(
      'No frozen design record for this question yet.',
    );
    expect(q('chart-lab-open-design-note')).toBeNull();
    expect((q('chart-lab-open-design-create') as HTMLButtonElement).disabled).toBe(true);
    expect(text('chart-lab-open-design-create-state')).toBe(
      "Not available yet: waits for the engine's design-record route",
    );
    expect((q('chart-lab-open-run') as HTMLButtonElement).disabled).toBe(true);
  });

  it('E10: a server-filtered answer (every row of the question) carries no "filtered in the browser" note', async () => {
    await setup({
      gets: [
        [
          '/research-intelligence/designs/list',
          ok(paged([{ id: 12, questionId: 41, title: 'Tokyo design' }], 1, 1, 100)),
        ],
      ],
    });
    expect(q('chart-lab-open-design')).not.toBeNull();
    expect(q('chart-lab-open-design-note')).toBeNull();
    expect(q('chart-lab-open-design-more')).toBeNull();
  });

  it('U42: a withheld closest prior reads "Withheld (hidden from you)"; a hidden investigation reads -14', async () => {
    const state = await setup({
      gets: [
        [
          '/alpha-lab/investigations?questionId=41',
          ok(
            paged([
              labSummary({
                closestPriorState: 'Withheld',
                closestPriorFindingId: null,
                closestPriorSummary: 'A prior result exists.',
              }),
            ]),
          ),
        ],
        [
          '/alpha-lab/investigations/21',
          { status: false, responseCode: '-14', message: 'Investigation', data: null },
        ],
      ],
    });
    expect(text('chart-lab-investigation-21')).toContain('prior: Withheld (hidden from you)');
    state.investigationId.set(21);
    await render();
    expect(text('chart-lab-investigation-detail')).toContain('Hidden from you or does not exist');
    expect(q('chart-lab-open-in-lab')).toBeNull();
  });

  it('never calls an admin route, nor any write but the three laboratory commands', async () => {
    await setup();
    for (const p of gets()) expect(p).not.toMatch(/settings|synthetic-sets|calibrations/);
    expect(writes).not.toHaveBeenCalled();
  });
});
