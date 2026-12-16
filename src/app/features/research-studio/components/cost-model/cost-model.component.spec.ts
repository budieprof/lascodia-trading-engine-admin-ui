import { beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { CostModelComponent } from './cost-model.component';
import type { VisualEdit } from '../visual-editor/visual-editor.component';

const DOC = (costs: string, extra = '') => `{
  // costs are edited here; this comment must survive
  "schemaVersion": 1,
  "name": "s",
  "dataset": { "symbol": "EURUSD", "timeframe": "H1", "fromUtc": "2017-01-01T00:00:00Z", "toExclusiveUtc": "2025-01-01T00:00:00Z" },
  "evaluation": { "decisionThreshold": 0.6, "costs": ${costs}${extra} }
}`;

describe('CostModelComponent (W3 cost model and scenarios)', () => {
  beforeAll(() => resolveJitResources());

  let fixture: ComponentFixture<CostModelComponent>;
  let el: HTMLElement;
  let edits: VisualEdit[];
  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  function setup(studyJson: string, readOnly = false): void {
    TestBed.configureTestingModule({ imports: [CostModelComponent] });
    fixture = TestBed.createComponent(CostModelComponent);
    fixture.componentRef.setInput('studyJson', studyJson);
    fixture.componentRef.setInput('readOnly', readOnly);
    edits = [];
    fixture.componentInstance.edit.subscribe((e) => edits.push(e));
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  /** Feeds the last emitted text back in, as the page does. */
  function adopt(): void {
    fixture.componentRef.setInput('studyJson', edits[edits.length - 1].text);
    fixture.detectChanges();
  }

  function change(input: HTMLInputElement | HTMLSelectElement, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  it('renders the document’s costs, with no commission, financing or scenario', () => {
    setup(DOC('{ "spreadPips": 1.2, "slippagePips": 0.3 }'));
    expect((q('rs-cm-spread') as HTMLInputElement).value).toBe('1.2');
    expect((q('rs-cm-slippage') as HTMLInputElement).value).toBe('0.3');
    expect((q('rs-cm-commission-on') as HTMLInputElement).checked).toBe(false);
    expect((q('rs-cm-financing-on') as HTMLInputElement).checked).toBe(false);
    expect(el.textContent).toContain('No cost scenario declared.');
  });

  it('edits a scalar as one span edit that keeps the comment', () => {
    setup(DOC('{ "spreadPips": 1.2 }'));
    change(q('rs-cm-slippage') as HTMLInputElement, '0.5');
    expect(edits).toHaveLength(1);
    expect(edits[0].label).toBe('Set the slippage');
    expect(edits[0].text).toContain('"slippagePips": 0.5');
    expect(edits[0].text).toContain('// costs are edited here; this comment must survive');
    expect(edits[0].text).toContain('"spreadPips": 1.2');
  });

  it('shows per-night fields only for explicit financing, and asks for both legs', () => {
    setup(DOC('{ "spreadPips": 1 }'));
    (q('rs-cm-financing-on') as HTMLInputElement).click();
    fixture.detectChanges();
    expect(edits[0].text).toContain('"mode": "engineSwap"');
    adopt();
    expect(el.textContent).not.toContain('Long (pips / night)');
    const mode = [...el.querySelectorAll('select')].find((s) =>
      s.querySelector('option[value="explicit"]'),
    ) as HTMLSelectElement;
    change(mode, 'explicit');
    expect(edits[edits.length - 1].text).toMatch(/"longPipsPerNight":\s*0/);
    adopt();
    expect(el.textContent).toContain('Long (pips / night)');
    expect(el.textContent).toContain('Short (pips / night)');
  });

  it('refuses explicit financing that misses a leg (hand-written document)', () => {
    setup(DOC('{ "spreadPips": 1, "financing": { "mode": "explicit", "longPipsPerNight": 0.2 } }'));
    expect(el.textContent).toContain(
      'explicit financing needs longPipsPerNight and shortPipsPerNight.',
    );
    // The mode select shows the document's mode on the FIRST render (its options come from a loop).
    const mode = [...el.querySelectorAll('select')].find((x) =>
      x.querySelector('option[value="explicit"]'),
    ) as HTMLSelectElement;
    expect(mode.value).toBe('explicit');
  });

  it('refuses invalid values with the engine’s rule (commission currency, scenario without a cost)', () => {
    setup(
      DOC(
        '{ "spreadPips": 1, "commission": { "perLotRoundTrip": 7, "currency": "usdx" } }',
        ', "costScenarios": [ { "id": "wide" } ]',
      ),
    );
    expect(el.textContent).toContain('commission.currency is a three-letter currency code.');
    expect(el.textContent).toContain('A scenario changes at least one cost.');
  });

  it('adds a cost scenario as an edit of the document', () => {
    setup(DOC('{ "spreadPips": 1 }'));
    q('rs-cm-add-scenario')!.click();
    fixture.detectChanges();
    expect(edits).toHaveLength(1);
    expect(edits[0].label).toBe('Add a cost scenario');
    expect(edits[0].text).toMatch(/"costScenarios":\s*\[/);
    expect(edits[0].text).toContain('"spreadPips": 2');
    expect(edits[0].text).toContain('// costs are edited here');
    adopt();
    expect(el.querySelectorAll('tbody tr').length).toBeGreaterThanOrEqual(1);
  });

  it('is read-only: no add button, inputs read-only, no edit emitted', () => {
    setup(DOC('{ "spreadPips": 1 }'), true);
    expect(q('rs-cm-add-scenario')).toBeNull();
    expect((q('rs-cm-spread') as HTMLInputElement).readOnly).toBe(true);
    expect((q('rs-cm-financing-on') as HTMLInputElement).disabled).toBe(true);
    change(q('rs-cm-spread') as HTMLInputElement, '9');
    expect(edits).toHaveLength(0);
  });

  it('locks itself when the document does not parse, and says so', () => {
    setup('{ "schemaVersion": 1, ');
    expect(el.textContent).toContain('The study document has a syntax error');
    expect(q('rs-cm-add-scenario')).toBeNull();
  });
});
