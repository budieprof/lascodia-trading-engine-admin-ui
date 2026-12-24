import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { VisualEditorComponent, type VisualEdit } from './visual-editor.component';
import { buildStudyModel } from '../../model/study-model';
import type { AdapterCapability } from '../../types/models.types';

const DOC = `{
  // hand-written: this comment must survive every visual edit
  "schemaVersion": 1,
  "name": "Compression",
  "dataset": { "symbol": "EURUSD", "timeframe": "H1", "fromUtc": "2017-01-01T00:00:00Z", "toExclusiveUtc": "2025-01-01T00:00:00Z" },
  "features": { "sets": { "control": ["m"], "candidate": ["m", "c"] } },
  "target": { "type": "longBarrierFirst", "horizonBars": 24 },
  "learners": [
    { "id": "trees", "type": "Gbm", "search": { "mode": "grid", "budget": 4, "space": { "rounds": [100, 200] } } },
    { "id": "ridge", "type": "Ridge" }
  ]
}`;

function adapter(architecture: string, taskTypes: string[], available = true): AdapterCapability {
  return {
    architecture,
    origin: 'studio',
    estimatorName: architecture,
    version: '3',
    description: architecture,
    taskTypes,
    inputShape: 'tabular',
    maxWidth: 64,
    requiresSequence: false,
    maxLookback: null,
    parameters: [],
    resources: {
      device: 'cpu',
      timeComplexity: '-',
      memoryComplexity: '-',
      recommendedMaxFitRows: 1,
      deterministic: true,
    },
    seedSupport: true,
    serialization: 'json',
    liveScoring: true,
    available,
    unavailableReason: available ? null : 'Needs the platform outer split.',
  };
}

const ADAPTERS = [
  adapter('Gbm', ['binary']),
  adapter('BaggedLogistic', ['binary']),
  adapter('Logistic', ['binary'], false),
  adapter('Ridge', ['regression']),
];

describe('VisualEditorComponent (one document, byte-preserving edits; W5 task-filtered learners)', () => {
  beforeAll(async () => {
    await resolveJitResources({
      'visual-editor.component.html': readFileSync(
        resolve(
          process.cwd(),
          'src/app/features/research-studio/components/visual-editor/visual-editor.component.html',
        ),
        'utf8',
      ),
    });
  });

  let fixture: ComponentFixture<VisualEditorComponent>;
  let el: HTMLElement;
  let edits: VisualEdit[];
  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  function setup(
    opts: { text?: string; readOnly?: boolean; adapters?: AdapterCapability[] | null } = {},
  ): void {
    TestBed.configureTestingModule({ imports: [VisualEditorComponent] });
    fixture = TestBed.createComponent(VisualEditorComponent);
    fixture.componentRef.setInput('model', buildStudyModel(opts.text ?? DOC));
    fixture.componentRef.setInput('readOnly', opts.readOnly ?? false);
    fixture.componentRef.setInput(
      'adapters',
      opts.adapters === undefined ? ADAPTERS : opts.adapters,
    );
    fixture.componentRef.setInput('featureOutputs', ['m', 'c']);
    edits = [];
    fixture.componentInstance.edit.subscribe((e) => edits.push(e));
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  /** The control a `<label for>` with this exact text points at. */
  function byLabel(text: string): HTMLInputElement | HTMLSelectElement {
    const label = [...el.querySelectorAll('label')].find((l) => l.textContent?.trim() === text);
    expect(label, `label ${text}`).toBeTruthy();
    return el.ownerDocument.getElementById(label!.htmlFor) as HTMLInputElement;
  }

  const buttonNamed = (name: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === name) as
      HTMLButtonElement | undefined;

  it('renders the sections from the model with the document’s values', () => {
    setup();
    expect(el.textContent).toContain('Dataset');
    expect(el.textContent).toContain('Target');
    expect(el.textContent).toContain('Validation');
    expect((byLabel('Symbol') as HTMLInputElement).value).toBe('EURUSD');
    const ids = [...el.querySelectorAll('input')].map((i) => i.value);
    expect(ids).toContain('trees');
    expect(ids).toContain('ridge');
  });

  it('Build › Target (2026-12-23): the Target section is a read-only summary that links to the Target tab', () => {
    setup();
    const summary = q('rs-ve-target-summary')!;
    expect(q('rs-ve-target-horizonBars')!.textContent).toContain('Horizon (bars)');
    expect(q('rs-ve-target-horizonBars')!.textContent).toContain('24');
    expect(q('rs-ve-target-horizonBars')!.textContent).toContain('explicit');
    expect(q('rs-ve-target-atrPeriod')!.textContent).toContain('14');
    expect(q('rs-ve-target-atrPeriod')!.textContent).toContain('inherited');
    // No target control is editable here any more.
    expect(summary.querySelector('input, select, textarea')).toBeNull();
    expect(
      [...el.querySelectorAll('label')].some((l) => l.textContent?.trim() === 'Horizon (bars)'),
    ).toBe(false);
    let opened = 0;
    fixture.componentInstance.openTarget.subscribe(() => opened++);
    (q('rs-ve-target-edit') as HTMLButtonElement).click();
    expect(opened).toBe(1);
    expect(edits).toHaveLength(0);
  });

  it('a field edit emits ONE byte-preserving edit: only the value changes, the comment stays', () => {
    setup();
    const symbol = byLabel('Symbol') as HTMLInputElement;
    symbol.value = 'GBPUSD';
    symbol.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(edits).toHaveLength(1);
    expect(edits[0].text).toBe(DOC.replace('"symbol": "EURUSD"', '"symbol": "GBPUSD"'));
  });

  it('refuses a value outside the engine’s range without emitting an edit', () => {
    setup();
    const purge = byLabel('Purge (bars)') as HTMLInputElement;
    purge.value = '-1';
    purge.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(edits).toHaveLength(0);
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('offers only learner types that are available and serve the study’s task', () => {
    setup();
    expect(q('rs-ve-task-filter')!.textContent).toContain('types that serve binary targets');
    const options = [...(q('rs-ve-new-learner-type') as HTMLSelectElement).options].map(
      (o) => o.value,
    );
    expect(options).toEqual(expect.arrayContaining(['Gbm', 'BaggedLogistic']));
    expect(options).not.toContain('Logistic'); // unavailable
    expect(options).not.toContain('Ridge'); // regression only
  });

  it('keeps a document learner whose type does not serve the task, with a warning — never changed', () => {
    setup();
    const warning = q('rs-ve-task-warning-ridge')!;
    expect(warning.textContent).toContain('Ridge does not serve binary targets');
    expect(q('rs-ve-task-warning-trees')).toBeNull();
    expect(edits).toHaveLength(0);
  });

  it('offers every type without an adapter catalogue', () => {
    setup({ adapters: null });
    expect(q('rs-ve-task-filter')!.textContent).toContain('every type: no adapter catalogue');
    const options = [...(q('rs-ve-new-learner-type') as HTMLSelectElement).options].map(
      (o) => o.value,
    );
    expect(options).toContain('Ridge');
    expect(q('rs-ve-task-warning-ridge')).toBeNull();
  });

  it('adds a learner of the chosen offered type, keeping the comment', () => {
    setup();
    const type = q('rs-ve-new-learner-type') as HTMLSelectElement;
    type.value = 'BaggedLogistic';
    type.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    buttonNamed('Add learner')!.click();
    fixture.detectChanges();
    expect(edits).toHaveLength(1);
    expect(edits[0].label).toContain('(BaggedLogistic)');
    expect(edits[0].text).toMatch(/"type":\s*"BaggedLogistic"/);
    expect(edits[0].text).toContain('// hand-written: this comment must survive every visual edit');
    expect(edits[0].text).toContain('{ "id": "ridge", "type": "Ridge" }');
  });

  it('switching a search to halving writes the adaptive mode; grid keeps adaptive keys out', () => {
    setup();
    const mode = [...el.querySelectorAll('select')].find((s) =>
      s.querySelector('option[value="halving"]'),
    ) as HTMLSelectElement;
    expect(mode.value).toBe('grid');
    expect(q('rs-search-innerfolds')).toBeNull();
    mode.value = 'halving';
    mode.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(edits).toHaveLength(1);
    expect(edits[0].text).toMatch(/"mode":\s*"halving"/);
    expect(edits[0].text).toContain('// hand-written: this comment must survive every visual edit');

    // Back to grid from an adaptive search: the adaptive-only keys are dropped (the engine refuses them on grid).
    fixture.componentRef.setInput(
      'model',
      buildStudyModel(
        DOC.replace(
          '"search": { "mode": "grid", "budget": 4, "space": { "rounds": [100, 200] } }',
          '"search": { "mode": "halving", "budget": 8, "innerFolds": 3, "eta": 3, "space": { "rounds": [100, 200] } }',
        ),
      ),
    );
    fixture.detectChanges();
    expect(q('rs-search-innerfolds')).not.toBeNull();
    const mode2 = [...el.querySelectorAll('select')].find((s) =>
      s.querySelector('option[value="halving"]'),
    ) as HTMLSelectElement;
    expect(mode2.value).toBe('halving');
    mode2.value = 'grid';
    mode2.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const back = edits[edits.length - 1].text;
    expect(back).toMatch(/"mode":\s*"grid"/);
    expect(back).not.toContain('innerFolds');
    expect(back).not.toContain('"eta"');
  });

  it('is read-only: fields read-only, no add controls, nothing emitted', () => {
    setup({ readOnly: true });
    expect((byLabel('Symbol') as HTMLInputElement).readOnly).toBe(true);
    expect(buttonNamed('Add learner')).toBeUndefined();
    expect(q('rs-ve-new-learner-type')).toBeNull();
    const ids = [...el.querySelectorAll('input')].filter((i) => i.value === 'trees');
    expect(ids.every((i) => i.readOnly)).toBe(true);
  });
});
