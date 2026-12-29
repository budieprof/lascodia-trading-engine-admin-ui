import { expectTableFocus } from '../../testing/table-focus';
import { beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import type { TargetPreview, TargetTrace } from '../../types/data.types';
import { TargetPreviewViewComponent } from './target-preview-view.component';

/**
 * One target-preview answer as the engine built it (W4 + W11c): rows with ATR and the resolution bar, the selected
 * decision's reason, costs, per-input availability (flagging an input available after its decision) and path, the
 * separation proof, the cost record and the §5 timing.
 */
const DECISION = '2020-03-03T07:00:00Z';

function row(extra: Partial<TargetTrace> = {}): TargetTrace {
  return {
    decisionIndex: 30,
    anchorUtc: DECISION,
    earliestEntryUtc: '2020-03-03T08:00:00Z',
    entryPrice: 1.1012,
    profitBarrier: 1.1052,
    stopBarrier: 1.0992,
    eventLevel: null,
    expiryUtc: '2020-03-04T08:00:00Z',
    path: [
      {
        openTimeUtc: '2020-03-03T08:00:00Z',
        open: 1.1012,
        high: 1.103,
        low: 1.1,
        close: 1.102,
        exitHigh: 1.103,
        exitLow: 1.1,
      },
      {
        openTimeUtc: '2020-03-03T10:00:00Z',
        open: 1.102,
        high: 1.1055,
        low: 1.101,
        close: 1.105,
        exitHigh: 1.1055,
        exitLow: 1.101,
      },
    ],
    outcome: 'Profit',
    label: 1,
    className: 'profit first',
    value: null,
    netR: 2,
    reason: 'profit barrier touched first',
    finalObservationUtc: '2020-03-03T11:00:00Z',
    costs: { entrySpread: 0.05, slippage: 0.01, commission: 0.02, financing: 0 },
    atr: 0.00213,
    resolveIndex: 33,
    resolveBarOpenUtc: '2020-03-03T10:00:00Z',
    inputs: [
      {
        input: 'momentum',
        kind: 'feature',
        feed: 'mt5:ea',
        eventTimeUtc: DECISION,
        availableAtUtc: DECISION,
        ageMinutes: 0,
        state: 'value',
        value: 0.0012,
      },
      {
        input: 'us_cpi',
        kind: 'sideInput',
        feed: 'economic',
        eventTimeUtc: '2020-03-02T13:30:00Z',
        availableAtUtc: '2020-03-02T13:31:00Z',
        ageMinutes: 1049,
        state: 'Value',
        value: 2.3,
      },
      {
        input: 'dxy_h4',
        kind: 'context',
        feed: 'store:dxy',
        eventTimeUtc: null,
        availableAtUtc: '2020-03-03T09:00:00Z',
        ageMinutes: null,
        state: 'Stale',
        value: null,
      },
    ],
    ...extra,
  } as TargetTrace;
}

function preview(extra: Partial<TargetPreview> = {}): TargetPreview {
  return {
    valid: true,
    diagnostics: [],
    symbol: 'EURUSD',
    taskType: 'binary',
    classMap: { '0': 'stop or expiry', '1': 'profit first' },
    labels: { outcomes: { Profit: 1 }, labelled: 1, eventRate: 1, meanNetR: 2 },
    rows: [
      row(),
      row({
        decisionIndex: 31,
        anchorUtc: '2020-03-03T08:00:00Z',
        outcome: 'Censored',
        resolveIndex: null,
        resolveBarOpenUtc: null,
        label: null,
        className: null,
        netR: null,
      }),
    ],
    separation: {
      targetType: 'longBarrierFirst',
      targetReads: ['open', 'high', 'low', 'close', 'atr', 'entry'],
      futureOperators: ['longBarrierFirst(horizon 24)'],
      maxFutureOffset: 24,
      featureInputs: ['momentum', 'compression'],
      intersection: [],
      enforcement: 'Features are computed before labels.',
    },
    costs: {
      symbol: 'EURUSD',
      priceBasis: 'bid',
      spreadCharge: 'entry',
      spreadPips: 1.2,
      spreadSource: 'recorded',
      recordedSpreadBars: 100,
      slippagePips: 0.3,
      slippageRule: 'market fills',
      commissionPips: 0.7,
      commissionConversion: null,
      financing: 'engineSwap',
      quoteCurrency: 'USD',
      contractSize: 100000,
      fxPairs: [],
      proxies: [],
    },
    truncated: false,
    note: 'Development data only.',
    timing: null,
    inspectionId: 5,
    draftVersion: 3,
    ...extra,
  } as TargetPreview;
}

describe('TargetPreviewViewComponent (W4 + W11c)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<TargetPreviewViewComponent>;
  let el: HTMLElement;

  function setup(p: TargetPreview): void {
    TestBed.configureTestingModule({ imports: [TargetPreviewViewComponent] });
    fixture = TestBed.createComponent(TargetPreviewViewComponent);
    fixture.componentRef.setInput('preview', p);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const rowsOf = () => Array.from(q('rs-te-rows')!.querySelectorAll('tbody tr'));

  it('gives the inputs and price path separate keyboard stops', () => {
    setup(preview());
    rowsOf()[0].querySelector('button')!.click();
    fixture.detectChanges();
    const tables = q('rs-te-row-detail')!.querySelectorAll('table');
    expectTableFocus(tables[0], 'Decision inputs');
    expectTableFocus(tables[1], 'Decision price path');
  });

  it('renders each decision with its ATR, barriers, outcome, class and the bar that resolved it', () => {
    setup(preview());
    const rows = rowsOf();
    expect(rows).toHaveLength(2);
    const first = rows[0].textContent!;
    expect(first).toContain('0.002130');
    expect(first).toContain('1.10120');
    expect(first).toContain('1.10520');
    expect(first).toContain('1.09920');
    expect(first).toContain('Profit');
    expect(first).toContain('(profit first)');
    expect(first).toContain('3 Mar 10:00');
    expect(rows[1].textContent).toContain('not resolved');
    expect(el.textContent).toContain('stored as inspection #5');
    expect(el.textContent).toContain('classes 0 = stop or expiry, 1 = profit first');
    expect(q('rs-te-row-detail')).toBeNull();
  });

  it('a selected decision shows its reason, ATR, costs, path with the resolution bar marked, and every input’s availability', () => {
    setup(preview());
    (rowsOf()[0].querySelector('button') as HTMLButtonElement).click();
    fixture.detectChanges();
    const detail = q('rs-te-row-detail')!;
    expect(detail.textContent).toContain('profit barrier touched first');
    expect(detail.textContent).toContain('ATR 0.002130');
    // The same sentence as the bar inspector and the training examples: open of the resolving bar → its close.
    expect(detail.textContent).toContain(
      'resolved at the close of the bar opening 3 Mar 10:00 → 3 Mar 11:00 UTC',
    );
    expect(detail.textContent).toContain('spread 0.0500, slippage 0.0100');
    const inputs = q('rs-te-inputs')!;
    const cells = Array.from(inputs.querySelectorAll('tbody tr')).map((r) => r.textContent!);
    expect(cells).toHaveLength(3);
    expect(cells[0]).toContain('momentum');
    expect(cells[1]).toContain('us_cpi');
    expect(cells[1]).toContain('2 Mar 13:31');
    // A context bar available after the decision is flagged, never silently used.
    expect(cells[2]).toContain('after the decision');
    expect(cells[0]).not.toContain('after the decision');
    const path = Array.from(detail.querySelectorAll('table')).find((t) =>
      t.textContent!.includes('Price path'),
    )!;
    const marked = Array.from(path.querySelectorAll('tbody tr.sel')).map((r) => r.textContent!);
    expect(marked).toHaveLength(1);
    expect(marked[0]).toContain('3 Mar 10:00');
    // Selecting it again closes the detail.
    (rowsOf()[0].querySelector('button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(q('rs-te-row-detail')).toBeNull();
  });

  it('a decision without inputs or path shows neither table', () => {
    setup(preview({ rows: [row({ inputs: [], path: [] })] }));
    (rowsOf()[0].querySelector('button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(q('rs-te-row-detail')).not.toBeNull();
    expect(q('rs-te-inputs')).toBeNull();
    expect(q('rs-te-row-detail')!.textContent).not.toContain('Price path');
  });

  it('shows the separation proof and the cost record', () => {
    setup(preview());
    const proof = el.querySelector('details')!;
    expect(proof.textContent).toContain('feature inputs it reads: none');
    expect(proof.textContent).toContain('max future offset 24');
    expect(proof.textContent).toContain('Features are computed before labels.');
    expect(el.textContent).toContain('spread 1.2 pips (recorded)');
    expect(el.textContent).toContain('commission 0.7 pips');
  });

  it('with no rows: no table, no detail, only the engine note and diagnostics', () => {
    setup(
      preview({
        rows: [],
        valid: false,
        separation: null,
        costs: null,
        diagnostics: [
          {
            severity: 'Error',
            code: 'target.expression',
            message: 'fwd_close offset 30 exceeds the horizon',
            path: '$.target.expression',
          },
        ],
      }),
    );
    expect(q('rs-te-rows')).toBeNull();
    expect(q('rs-te-row-detail')).toBeNull();
    expect(el.querySelector('ul.problems')!.textContent).toContain(
      'fwd_close offset 30 exceeds the horizon',
    );
    expect(el.textContent).toContain('Development data only.');
  });

  it('says when the engine took longer than its §5 budget, and is silent within it', () => {
    setup(
      preview({
        timing: {
          serverMilliseconds: 2400.4,
          budgetMilliseconds: 1000,
          overBudget: true,
          ifOverBudget: 'asynchronousPreview',
          traceId: 't-1',
        },
      }),
    );
    expect(q('rs-te-over-budget')!.textContent).toContain('2400 ms against a 1000 ms budget');
    expect(q('rs-te-over-budget')!.textContent).toContain('asynchronous preview');
    fixture.componentRef.setInput(
      'preview',
      preview({
        timing: {
          serverMilliseconds: 300,
          budgetMilliseconds: 1000,
          overBudget: false,
          ifOverBudget: null,
          traceId: 't-2',
        },
      }),
    );
    fixture.detectChanges();
    expect(q('rs-te-over-budget')).toBeNull();
  });
});
