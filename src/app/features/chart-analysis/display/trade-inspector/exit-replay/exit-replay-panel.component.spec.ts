import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiService } from '@core/api/api.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { declareSignalIo } from '@shared/testing/jit-signal-io';

import { ExitReplayPanelComponent } from './exit-replay-panel.component';
import type { ExitReplayDto, ExitReplayOutcome } from './exit-replay.types';

declareSignalIo(ExitReplayPanelComponent, { inputs: ['positionId', 'paperExecutionId'] });

const outcome = (over: Partial<ExitReplayOutcome> = {}): ExitReplayOutcome => ({
  source: 'replayed',
  entryUtc: '2026-12-20T10:00:00Z',
  entryPrice: 1.1,
  exitUtc: '2026-12-20T14:00:00Z',
  exitPrice: 1.104,
  exitReason: 'Target',
  exitComment: null,
  lots: 0.3,
  netPnl: 120,
  grossPnl: 122,
  commission: -2,
  swap: 0,
  r: 1.2,
  initialStop: 1.097,
  finalStop: 1.097,
  takeProfit: 1.104,
  bars: 4,
  censored: false,
  ...over,
});

const DTO: ExitReplayDto = {
  id: 55,
  investigationId: null,
  subjectKind: 'Position',
  subjectId: 42,
  strategyId: 9,
  tradingAccountId: 71,
  symbol: 'EURUSD',
  timeframe: 'H1',
  status: 'Completed',
  failure: null,
  trialId: 9001,
  rule: {
    stop: null,
    exits: [{ catalogueKey: 'exit.trailing@1', parameters: {} }],
    keepTarget: false,
  },
  ruleHash: 'abcdef0123456789',
  windowFromUtc: '2026-12-20T10:00:00Z',
  windowToUtc: '2026-12-22T10:00:00Z',
  computeSeconds: 1.4,
  createdAtUtc: '2026-12-25T10:00:00Z',
  existing: false,
  result: {
    schema: 'lab-exit-replay-result/1',
    subject: {
      kind: 'Position',
      id: 42,
      strategyId: 9,
      tradingAccountId: 71,
      symbol: 'EURUSD',
      timeframe: 'H1',
      direction: 'Long',
      lots: 0.3,
      initialStop: 1.097,
      takeProfit: 1.104,
      riskDistance: 0.003,
    },
    original: outcome({ source: 'recorded', netPnl: 118 }),
    control: outcome({ netPnl: 120 }),
    proposed: outcome({ netPnl: 150, r: 1.5, exitReason: 'Trailing', censored: true }),
    delta: {
      exitShiftMinutes: 60,
      netPnl: 32,
      r: 0.3,
      netPnlVersusControl: 30,
      rVersusControl: 0.3,
    },
    laterTrades: [
      {
        subjectKind: 'Position',
        id: 43,
        direction: 'Long',
        entryUtc: '2026-12-20T15:00:00Z',
        exitUtc: '2026-12-20T18:00:00Z',
        netPnl: -40,
        change: 'NotEntered',
        reason: 'still in the trade',
      },
    ],
    freedInterval: null,
    legFailures: [],
    limitations: ['Spread from the recorded bar, not ticks.'],
    engineNotes: [],
    costModelKey: 'fx-default',
    proposedSourceHash: 'p',
    controlSourceHash: 'c',
    reversedAtUtc: null,
  },
};

/** C19: every engine call is a stub; nothing leaves the test. */
describe('ExitReplayPanelComponent (C19)', () => {
  let fixture: ComponentFixture<ExitReplayPanelComponent>;
  let post: ReturnType<typeof vi.fn>;
  let get: ReturnType<typeof vi.fn>;
  const write = vi.fn(() => {
    throw new Error('the panel only posts exit replays');
  });

  function setup(
    grants: string[],
    reply: unknown = { status: true, responseCode: '00', data: DTO },
  ) {
    post = vi.fn((path: string) => {
      if (path !== '/alpha-lab/exit-replays') throw new Error('unexpected POST ' + path);
      return reply instanceof Subject || (reply as { subscribe?: unknown })?.subscribe
        ? reply
        : of(reply);
    });
    get = vi.fn(() => of({ status: true, responseCode: '00', data: { ...DTO, existing: true } }));
    TestBed.configureTestingModule({
      imports: [ExitReplayPanelComponent],
      providers: [
        provideAuthWithPermissions(...grants),
        { provide: ApiService, useValue: { get, post, put: write, patch: write, delete: write } },
      ],
    });
    fixture = TestBed.createComponent(ExitReplayPanelComponent);
    fixture.componentRef.setInput('positionId', 42);
    fixture.detectChanges();
  }
  const q = (id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(
      `[data-testid="${id}"]`,
    ) as HTMLElement | null;
  const addTrailing = () => {
    (q('exit-replay-add-exit') as HTMLButtonElement).click();
    const keep = q('exit-replay-keep-target') as HTMLInputElement;
    keep.checked = false;
    keep.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };

  afterEach(() => fixture?.destroy());

  it('runs one replay only after the confirm step, and compares the proposal with the control', () => {
    setup(['lab.read', 'lab.investigate']);
    addTrailing();
    expect(q('exit-replay-problems')).toBeNull();
    (q('exit-replay-run') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(post).not.toHaveBeenCalled();
    expect(q('exit-replay-confirm')!.textContent).toContain('recorded as a trial');
    (q('exit-replay-run-confirmed') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).toEqual({
      positionId: 42,
      proposedRule: {
        stop: null,
        exits: [{ catalogueKey: 'exit.fixed-target@1', parameters: {} }],
        keepTarget: false,
      },
    });
    expect(q('exit-replay-basis')!.textContent).toContain('compared with the control');
    expect(q('exit-replay-delta')!.textContent).toContain('+30.00');
    const table = q('exit-replay-table')!.textContent!;
    expect(table).toContain('Control (original rule, replayed)');
    expect(table).toContain('still open at the 500-bar horizon');
    expect(q('exit-replay-later')!.textContent).toContain('Would not have been entered');
    expect(q('exit-replay-limitations')!.textContent).toContain('Spread from the recorded bar');
    expect(write).not.toHaveBeenCalled();
  });

  it('says "Exit replays are switched off" on -503', () => {
    setup(
      ['lab.investigate'],
      throwError(() => ({ status: 503, error: { responseCode: '-503' } })),
    );
    addTrailing();
    (q('exit-replay-run') as HTMLButtonElement).click();
    fixture.detectChanges();
    (q('exit-replay-run-confirmed') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(q('exit-replay-refusal')!.textContent).toContain('Exit replays are switched off.');
    expect(q('exit-replay-result')).toBeNull();
  });

  it("says exit replays aren't available on an engine without the route (plain 404 or a non-envelope answer)", () => {
    setup(
      ['lab.investigate'],
      throwError(() => ({ status: 404, error: 'Not Found' })),
    );
    addTrailing();
    (q('exit-replay-run') as HTMLButtonElement).click();
    fixture.detectChanges();
    (q('exit-replay-run-confirmed') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(q('exit-replay-refusal')!.textContent).toContain(
      'Exit replays aren’t available on this engine yet.',
    );
  });

  it('reads a 2xx answer that is not an envelope as not available', () => {
    setup(['lab.investigate'], '<!doctype html><html></html>');
    addTrailing();
    (q('exit-replay-run') as HTMLButtonElement).click();
    fixture.detectChanges();
    (q('exit-replay-run-confirmed') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(q('exit-replay-refusal')!.getAttribute('data-kind')).toBe('unavailable');
  });

  it('offers no run without lab.investigate, and reads a stored replay with lab.read', () => {
    setup(['lab.read']);
    addTrailing();
    expect((q('exit-replay-run') as HTMLButtonElement).disabled).toBe(true);
    const lookup = q('exit-replay-lookup') as HTMLInputElement;
    lookup.value = '55';
    lookup.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    (q('exit-replay-open') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(get).toHaveBeenCalledWith('/alpha-lab/exit-replays/55', { silent: true });
    expect(q('exit-replay-existing')).not.toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('blocks a refused block before sending', () => {
    setup(['lab.investigate']);
    (q('exit-replay-add-exit') as HTMLButtonElement).click();
    fixture.detectChanges();
    const ta = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-testid="exit-replay-exit-0"] textarea',
    ) as HTMLTextAreaElement;
    ta.value = 'not json';
    ta.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(q('exit-replay-problems')!.textContent).toContain('not valid JSON');
    expect((q('exit-replay-run') as HTMLButtonElement).disabled).toBe(true);
  });

  it('needs lab access to show anything', () => {
    setup([]);
    expect(q('exit-replay-no-access')).not.toBeNull();
  });
});
