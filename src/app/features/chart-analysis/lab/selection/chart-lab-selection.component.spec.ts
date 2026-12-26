import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, type ParamMap } from '@angular/router';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiService } from '@core/api/api.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import type { ChartLabPort, ChartSelection } from '../chart-lab.contracts';
import { ChartLabState } from '../chart-lab-state';
import { ChartLabSelectionComponent } from './chart-lab-selection.component';
import { CutVeilPrimitive } from './cut-veil-primitive';
import { buildSelection, selectionLine, withDigest } from './selection';
import { SelectionBandPrimitive } from './selection-primitive';
import { PROBE_PATH } from './selection-engine';
import { toWire } from './selection-wire';

const FROM = 1764000000000;
const TO = 1764086400000;

function fakePort(over: Partial<ChartLabPort> = {}) {
  const attached: unknown[] = [];
  const detached: unknown[] = [];
  const picks: ({ timeMs: number; price: number | null } | null)[] = [];
  const port: ChartLabPort & { attached: unknown[]; detached: unknown[]; picks: typeof picks } = {
    attached,
    detached,
    picks,
    symbol: () => 'EURUSD',
    timeframe: () => 'H1',
    visibleRangeMs: () => ({ fromMs: FROM, toMs: TO }),
    replayHeadMs: () => null,
    isolatedStrategyIds: () => [1208],
    pickPoint: vi.fn(async () => picks.shift() ?? null),
    cancelPick: vi.fn(),
    attachPricePrimitive: vi.fn((p: unknown) => {
      attached.push(p);
      return () => detached.push(p);
    }),
    goTo: vi.fn(),
    snapshotCanvas: () => null,
    ...over,
  };
  return port;
}

async function storedSelection(): Promise<ChartSelection> {
  const b = buildSelection(fakePort(), { fromMs: FROM, toMs: TO }, 1764090000000);
  if (!b.ok) throw new Error(b.problem);
  return withDigest(b.draft);
}

describe('ChartLabSelectionComponent (P2-A)', () => {
  let fixture: ComponentFixture<ChartLabSelectionComponent>;
  let state: ChartLabState;
  let port: ReturnType<typeof fakePort>;
  let get: ReturnType<typeof vi.fn>;
  let post: ReturnType<typeof vi.fn>;
  let params: BehaviorSubject<ParamMap>;
  const write = vi.fn(() => {
    throw new Error('only POST research-intelligence/questions is allowed');
  });

  function setup(
    grants: string[],
    opts: {
      query?: Record<string, string>;
      get?: unknown;
      /** Answer of the E7 probe; default: the old engine (`00`). */
      probe?: unknown;
      post?: unknown;
      port?: Partial<ChartLabPort>;
    } = {},
  ) {
    params = new BehaviorSubject(convertToParamMap(opts.query ?? {}));
    get = vi.fn((path: string) => {
      if (path === PROBE_PATH)
        return of(
          opts.probe ?? { status: true, responseCode: '00', data: { pager: {}, data: [] } },
        );
      if (!path.startsWith('/research-intelligence/questions'))
        throw new Error('unexpected GET ' + path);
      const r =
        typeof opts.get === 'function' ? (opts.get as (p: string) => unknown)(path) : opts.get;
      return (r as { subscribe?: unknown })?.subscribe ? r : of(r);
    });
    post = vi.fn((path: string) => {
      if (path !== '/research-intelligence/questions') throw new Error('unexpected POST ' + path);
      const r = opts.post ?? {
        status: true,
        responseCode: '00',
        message: 'Question recorded.',
        data: 501,
      };
      return (r as { subscribe?: unknown })?.subscribe ? r : of(r);
    });
    TestBed.configureTestingModule({
      imports: [ChartLabSelectionComponent],
      providers: [
        ChartLabState,
        provideAuthWithPermissions(...grants),
        { provide: ApiService, useValue: { get, post, put: write, patch: write, delete: write } },
        { provide: ActivatedRoute, useValue: { queryParamMap: params } },
      ],
    });
    state = TestBed.inject(ChartLabState);
    port = fakePort(opts.port);
    fixture = TestBed.createComponent(ChartLabSelectionComponent);
    fixture.componentRef.setInput('port', port);
    fixture.detectChanges();
  }

  const q = (id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(
      `[data-testid="${id}"]`,
    ) as HTMLElement | null;
  const click = (id: string) => {
    (q(id) as HTMLButtonElement).click();
    fixture.detectChanges();
  };
  const type = (id: string, v: string) => {
    const el = q(id) as HTMLInputElement;
    el.value = v;
    el.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const settle = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, 0));
      fixture.detectChanges();
    }
  };
  const band = () =>
    port.attached.find((p) => p instanceof SelectionBandPrimitive) as SelectionBandPrimitive;
  const veil = () => port.attached.find((p) => p instanceof CutVeilPrimitive) as CutVeilPrimitive;

  afterEach(() => fixture?.destroy());

  it('chart-lab: captures the visible range, labels it development data and draws the band (A-2)', async () => {
    setup(['intel.read', 'intel.review']);
    expect(port.attached.length).toBe(2);
    click('chart-lab-selection-visible');
    await settle();
    const sel = state.selection()!;
    expect(sel).toMatchObject({
      symbol: 'EURUSD',
      timeframe: 'H1',
      fromMs: FROM,
      toMs: TO,
      strategyIds: [1208],
    });
    expect(sel.digest).toMatch(/^[0-9a-f]{16}$/);
    expect(q('chart-lab-selection-dev')!.textContent).toContain(
      'Development data — this window has been seen; it can never be a confirmation window',
    );
    expect(q('chart-lab-selection-window')!.textContent).toBe(
      '2025-11-24 16:00 UTC → 2025-11-25 16:00 UTC',
    );
    expect(q('chart-lab-selection-strategies')!.textContent!.trim()).toBe('1208');
    expect(q('chart-lab-selection-cut')!.textContent).toContain('UTC');
    expect(band().current()).toEqual(sel);
    expect(veil().current()).toBeNull();
    fixture.destroy();
    expect(port.detached.length).toBe(2);
  });

  it('chart-lab: captures by pick, with a price band (A-2)', async () => {
    setup(['intel.read']);
    port.picks.push({ timeMs: TO, price: null }, { timeMs: FROM, price: null });
    click('chart-lab-selection-pick');
    await settle();
    expect(port.pickPoint).toHaveBeenCalledWith('time');
    expect(state.selection()).toMatchObject({ fromMs: FROM, toMs: TO, priceLow: null });
    port.picks.push({ timeMs: FROM, price: 1.09 }, { timeMs: TO, price: 1.08 });
    click('chart-lab-selection-band');
    await settle();
    expect(port.pickPoint).toHaveBeenLastCalledWith('price');
    expect(state.selection()).toMatchObject({ priceLow: 1.08, priceHigh: 1.09 });
    expect(band().current()?.priceLow).toBe(1.08);
  });

  it('chart-lab: words a resolution without a laboratory timeframe', async () => {
    setup(['intel.read'], { port: { timeframe: () => '' } });
    click('chart-lab-selection-visible');
    await settle();
    expect(q('chart-lab-selection-problem')!.textContent).toContain(
      'This resolution has no laboratory timeframe',
    );
    expect(state.selection()).toBeNull();
  });

  it('chart-lab: old engine, records the question only after confirming, text-line body (A-3)', async () => {
    setup(['intel.read', 'intel.review']);
    click('chart-lab-selection-visible');
    await settle();
    click('chart-lab-selection-record-open');
    type('chart-lab-selection-q-decision', 'Keep the breakout?');
    const sel = state.selection()!;
    expect(q('chart-lab-selection-q-preview')!.textContent).toBe(
      `Keep the breakout?\n\n${selectionLine(sel)}`,
    );
    click('chart-lab-selection-record');
    expect(post).not.toHaveBeenCalled();
    click('chart-lab-selection-record-confirm');
    await settle();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).toEqual({
      title: 'EURUSD H1: what happened 2025-11-24 16:00 UTC → 2025-11-25 16:00 UTC?',
      decision: `Keep the breakout?\n\n${selectionLine(sel)}`,
      competingExplanations: null,
      stopRule: null,
      priority: 0,
      identityKeys: ['symbol:EURUSD'],
    });
    expect(state.questionId()).toBe(501);
    expect(q('chart-lab-selection-q-outcome')!.textContent).toContain(
      'Recorded as research question #501.',
    );
    expect(q('chart-lab-selection-q-stored-text')).not.toBeNull();
    expect(write).not.toHaveBeenCalled();
  });

  const NEW_ENGINE = {
    status: false,
    responseCode: '-11',
    message: 'selectionDigest is 16 lower-case hexadecimal characters.',
    data: null,
  };

  for (const matches of [true, false]) {
    it(`chart-lab: new engine, sends chartSelection and ${matches ? 'confirms' : 'flags'} the stored selection (A-3)`, async () => {
      setup(['intel.read', 'intel.review'], {
        probe: NEW_ENGINE,
        get: () => {
          const sel = state.selection()!;
          const wire = toWire(sel);
          return {
            status: true,
            responseCode: '00',
            data: {
              id: 501,
              decision: 'Keep the breakout?',
              chartSelection: matches ? wire : { ...wire, digest: '0000000000000000' },
            },
          };
        },
      });
      click('chart-lab-selection-visible');
      await settle();
      click('chart-lab-selection-record-open');
      expect(q('chart-lab-selection-q-path')!.textContent).toContain(
        'Selection saved as a structured field.',
      );
      expect(q('chart-lab-selection-q-history')!.textContent).toContain(
        'records the window as development history you have seen',
      );
      type('chart-lab-selection-q-decision', 'Keep the breakout?');
      expect(q('chart-lab-selection-q-preview')!.textContent).toBe('Keep the breakout?');
      click('chart-lab-selection-record');
      click('chart-lab-selection-record-confirm');
      await settle();
      const sel = state.selection()!;
      const body = post.mock.calls[0][1] as Record<string, unknown>;
      expect(body['decision']).toBe('Keep the breakout?');
      expect(body['identityKeys']).toEqual(['symbol:EURUSD']);
      expect(body['chartSelection']).toEqual(toWire(sel));
      expect(get).toHaveBeenCalledWith('/research-intelligence/questions/501', { silent: true });
      if (matches) expect(q('chart-lab-selection-q-stored')).not.toBeNull();
      else
        expect(q('chart-lab-selection-q-not-stored')!.textContent).toContain(
          'The engine did not store the selection.',
        );
      expect(post).toHaveBeenCalledTimes(1);
    });
  }

  for (const [code, words] of [
    ['-11', 'The engine refused the question as invalid; nothing was recorded: Title too long'],
    ['-403', 'Refused: Title too long'],
    ['-202-approval', 'Sent for approval'],
  ] as const) {
    it(`chart-lab: words ${code} on record (A-3)`, async () => {
      setup(['intel.read', 'intel.review'], {
        post: { status: false, responseCode: code, message: 'Title too long', data: null },
      });
      click('chart-lab-selection-visible');
      await settle();
      click('chart-lab-selection-record-open');
      type('chart-lab-selection-q-decision', 'D');
      click('chart-lab-selection-record');
      click('chart-lab-selection-record-confirm');
      await settle();
      expect(q('chart-lab-selection-q-outcome')!.textContent).toContain(words);
      expect(state.questionId()).toBeNull();
    });
  }

  it('chart-lab: says recording needs intel.review when the key is missing (A-3)', async () => {
    setup(['intel.read']);
    click('chart-lab-selection-visible');
    await settle();
    expect(q('chart-lab-selection-needs-review')!.textContent).toContain('needs intel.review');
    expect(q('chart-lab-selection-record-open')).toBeNull();
  });

  it('chart-lab: uses an existing question', async () => {
    setup(['intel.read'], {
      get: {
        status: true,
        responseCode: '00',
        data: { pager: {}, data: [{ id: 33, title: 'London breakout', identityKeys: '' }] },
      },
    });
    click('chart-lab-selection-visible');
    await settle();
    type('chart-lab-selection-q-search', 'london');
    click('chart-lab-selection-q-find');
    expect(get.mock.calls[0][0]).toContain('/research-intelligence/questions/list?search=london');
    click('chart-lab-selection-q-use-33');
    expect(state.questionId()).toBe(33);
  });

  it('chart-lab: reopens ?labQuestion read-only with the veil at the clock (A-4)', async () => {
    const stored = await storedSelection();
    setup(['intel.read', 'intel.review'], {
      query: { labQuestion: '42' },
      get: {
        status: true,
        responseCode: '00',
        data: { id: 42, decision: `Why?\n\n${selectionLine(stored)}` },
      },
    });
    await settle();
    expect(get.mock.calls[0][0]).toBe('/research-intelligence/questions/42');
    expect(state.selection()).toEqual(stored);
    expect(state.selectionReadOnly()).toBe(true);
    expect(state.questionId()).toBe(42);
    expect(state.tab()).toBe('selection');
    expect(port.goTo).toHaveBeenCalledWith(
      expect.objectContaining({ symbol: 'EURUSD', timeframe: 'H1', fromMs: FROM, toMs: TO }),
    );
    expect(veil().current()).toBe(stored.clockCutoffMs);
    expect(band().current()).toEqual(stored);
    expect(q('chart-lab-selection-readonly')!.textContent).toContain(
      "Kept in the question's text (an older engine's fallback)",
    );
    expect(q('chart-lab-selection-visible')).toBeNull();
    expect(q('chart-lab-selection-record-open')).toBeNull();
    click('chart-lab-selection-close');
    expect(state.selection()).toBeNull();
    expect(veil().current()).toBeNull();
  });

  it('chart-lab: refuses a tampered line on reopen (A-4)', async () => {
    const stored = await storedSelection();
    const tampered = selectionLine(stored).replace(String(TO), String(TO - 3_600_000));
    setup(['intel.read'], {
      query: { labQuestion: '42' },
      get: { status: true, responseCode: '00', data: { id: 42, decision: tampered } },
    });
    await settle();
    expect(q('chart-lab-selection-reopen-none')!.textContent).toContain(
      'This question carries no chart selection',
    );
    expect(state.selection()).toBeNull();
    expect(state.selectionReadOnly()).toBe(false);
    expect(port.goTo).not.toHaveBeenCalled();
  });

  it('chart-lab: words a hidden question and a missing intel.read on reopen', async () => {
    setup(['intel.read'], {
      query: { labQuestion: '7' },
      get: { status: false, responseCode: '-14', message: 'Question not found.', data: null },
    });
    await settle();
    expect(q('chart-lab-selection-reopen-failed')!.textContent).toContain(
      'hidden from you or does not exist',
    );
    fixture.destroy();
    TestBed.resetTestingModule();
    setup([], { query: { labQuestion: '7' }, get: throwError(() => new Error('no read')) });
    await settle();
    expect(q('chart-lab-selection-reopen-failed')!.textContent).toContain('needs intel.read');
    expect(get).not.toHaveBeenCalled();
  });
});
