import { beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { InputsEditorComponent } from './inputs-editor.component';
import type { VisualEdit } from '../visual-editor/visual-editor.component';
import { REVISION_REFUSAL } from '../../model/data-edits';

const DOC = (dataset = '') => `{
  // inputs are edited here; this comment must survive
  "schemaVersion": 1,
  "name": "s",
  "dataset": {
    "symbol": "EURUSD",
    "timeframe": "H1",
    "fromUtc": "2017-01-01T00:00:00Z",
    "toExclusiveUtc": "2025-01-01T00:00:00Z"${dataset}
  }
}`;

const WITH_INPUTS = DOC(`,
    "source": { "priceBasis": "bid" },
    "contextSeries": [ { "id": "dxy_m15", "symbol": "USDX", "timeframe": "M15", "maxAgeMinutes": 60 } ],
    "sideInputs": [ { "id": "cpi", "kind": "economic", "country": "US", "field": "CPI", "value": "actual", "maxAgeMinutes": 1440 } ]`);

describe('InputsEditorComponent (W3 source, context series, side inputs)', () => {
  beforeAll(() => resolveJitResources());

  let fixture: ComponentFixture<InputsEditorComponent>;
  let el: HTMLElement;
  let edits: VisualEdit[];
  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  function setup(studyJson: string, readOnly = false): void {
    TestBed.configureTestingModule({ imports: [InputsEditorComponent] });
    fixture = TestBed.createComponent(InputsEditorComponent);
    fixture.componentRef.setInput('studyJson', studyJson);
    fixture.componentRef.setInput('readOnly', readOnly);
    fixture.componentRef.setInput('sideInputFields', {
      economic: ['CPI', 'NFP'],
      orderBook: ['imbalance'],
      tickFlow: ['delta'],
      cryptoDerivatives: ['funding'],
    });
    fixture.componentRef.setInput('countries', ['US', 'EU']);
    edits = [];
    fixture.componentInstance.edit.subscribe((e) => edits.push(e));
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const revisionSelect = () =>
    [...el.querySelectorAll('select')].find((s) =>
      s.querySelector('option[value="latest"]'),
    ) as HTMLSelectElement;

  it('renders the asserted source, the context series and the side inputs of the document', () => {
    setup(WITH_INPUTS);
    expect(q('rs-inputs-editor')).not.toBeNull();
    expect(el.textContent).toContain('Context series (1/');
    const values = [...el.querySelectorAll('input')].map((i) => i.value);
    expect(values).toContain('dxy_m15');
    expect(values).toContain('USDX');
    expect(values).toContain('cpi');
    const basis = [...el.querySelectorAll('select')].find((s) =>
      s.querySelector('option[value="bid"]'),
    ) as HTMLSelectElement;
    expect(basis.value).toBe('bid');
  });

  it('refuses a context timeframe below the study timeframe', () => {
    setup(WITH_INPUTS);
    expect(el.textContent).toContain('M15 is below the study timeframe H1');
  });

  it('refuses revision `latest` with the engine’s sentence and never writes it', () => {
    setup(WITH_INPUTS);
    const sel = revisionSelect();
    sel.value = 'latest';
    sel.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(edits).toHaveLength(0);
    expect(el.textContent).toContain(REVISION_REFUSAL);
    expect(revisionSelect().value).toBe('');
  });

  it('writes an accepted revision as a span edit', () => {
    setup(WITH_INPUTS);
    const sel = revisionSelect();
    sel.value = 'asReleased';
    sel.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(edits).toHaveLength(1);
    expect(edits[0].text).toContain('"revision": "asReleased"');
    expect(edits[0].text).toContain('// inputs are edited here; this comment must survive');
  });

  it('adds a side input of the chosen kind, keeping the comment', () => {
    setup(DOC());
    expect(el.textContent).toContain('Context series (0/');
    q('rs-in-add-side')!.click();
    fixture.detectChanges();
    expect(edits).toHaveLength(1);
    expect(edits[0].label).toBe('Add a side input');
    expect(edits[0].text).toMatch(/"sideInputs":\s*\[/);
    expect(edits[0].text).toContain('// inputs are edited here; this comment must survive');
  });

  it('adds a context series at the study timeframe', () => {
    setup(DOC());
    q('rs-in-add-context')!.click();
    fixture.detectChanges();
    expect(edits).toHaveLength(1);
    expect(edits[0].text).toMatch(/"contextSeries":\s*\[[\s\S]*"timeframe":\s*"H1"/);
  });

  it('is read-only: no add buttons, controls locked, nothing emitted', () => {
    setup(WITH_INPUTS, true);
    expect(q('rs-in-add-side')).toBeNull();
    expect(q('rs-in-add-context')).toBeNull();
    expect(revisionSelect().disabled).toBe(true);
    expect([...el.querySelectorAll('input')].every((i) => i.readOnly || i.disabled)).toBe(true);
  });

  it('locks itself on a document that does not parse', () => {
    setup('{ "dataset": ');
    expect(el.textContent).toContain('The study document has a syntax error');
    expect(q('rs-in-add-side')).toBeNull();
  });
});
