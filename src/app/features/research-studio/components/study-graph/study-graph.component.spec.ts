import { expectTableFocus } from '../../testing/table-focus';
import { describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { StudyGraphComponent } from './study-graph.component';
import type { VisualEdit } from '../visual-editor/visual-editor.component';
import { buildStudyModel } from '../../model/study-model';
import type { GraphOpen } from '../../model/study-graph';

const DOC = `{
  // hand-written: this comment must survive every graph edit
  "schemaVersion": 1,
  "name": "Compression",
  "dataset": { "symbol": "EURUSD", "timeframe": "H1", "fromUtc": "2017-01-01T00:00:00Z", "toExclusiveUtc": "2025-01-01T00:00:00Z" },
  "features": { "sets": { "control": ["m"], "candidate": ["m", "c"] } },
  "target": { "type": "longBarrierFirst", "horizonBars": 24 },
  "learners": [ { "id": "linear", "type": "BaggedLogistic" }, { "id": "trees", "type": "Gbm" } ],
  "experimentalCalendar": { "session": "london" }
}`;

describe('StudyGraphComponent (editable pipeline graph over the one document)', () => {
  let fixture: ComponentFixture<StudyGraphComponent>;
  let el: HTMLElement;
  let edits: VisualEdit[];
  let opened: GraphOpen[];
  const q = <T extends HTMLElement = HTMLElement>(id: string) =>
    el.querySelector<T>(`[data-testid="${id}"]`);

  function setup(opts: { text?: string; readOnly?: boolean } = {}): void {
    TestBed.configureTestingModule({ imports: [StudyGraphComponent] });
    fixture = TestBed.createComponent(StudyGraphComponent);
    fixture.componentRef.setInput('model', buildStudyModel(opts.text ?? DOC));
    fixture.componentRef.setInput('readOnly', opts.readOnly ?? false);
    fixture.componentRef.setInput('featureOutputs', ['m', 'c']);
    edits = [];
    opened = [];
    fixture.componentInstance.edit.subscribe((e) => edits.push(e));
    fixture.componentInstance.openNode.subscribe((o) => opened.push(o));
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const key = (node: HTMLElement, k: string) => {
    node.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    fixture.detectChanges();
  };

  it('lets the keyboard reach the graph in table form', () => {
    setup();
    expectTableFocus(el.querySelector('details.sg__table table'), 'Study graph nodes');
  });

  it('renders every stage as an accessible node with one tab stop, and the same graph as a table', () => {
    setup();
    const nodes = [...el.querySelectorAll<HTMLButtonElement>('[data-graph-node]')];
    const labels = nodes.map((n) => n.querySelector('.sg__label')!.textContent!.trim());
    expect(labels).toEqual(
      expect.arrayContaining([
        'Dataset EURUSD H1',
        'Feature set control',
        'Feature set candidate',
        'Target longBarrierFirst',
        'Learner linear',
        'Learner trees',
        'Validation rolling',
        'Evaluation',
      ]),
    );
    expect(nodes.filter((n) => n.tabIndex === 0)).toHaveLength(1);
    expect(nodes.every((n) => (n.getAttribute('aria-label') ?? '').length > 10)).toBe(true);
    expect(q('rs-graph-table')!.textContent).toContain('candidate candidate/trees');
    expect(el.textContent).toContain('4 candidate fits per fold');
  });

  it('moves with the arrow keys and opens a learner’s form with Enter', async () => {
    setup();
    const trees = q('rs-graph-node-learner-linear')!;
    trees.focus();
    key(trees, 'ArrowDown');
    await Promise.resolve();
    expect(document.activeElement?.getAttribute('data-testid')).toBe('rs-graph-node-learner-trees');
    const treesNode = q('rs-graph-node-learner-trees')!;
    expect(treesNode.tabIndex).toBe(0);
    key(treesNode, 'Enter');
    expect(opened).toHaveLength(1);
    expect(opened[0].kind).toBe('form');
    expect(q('rs-graph-selected')!.textContent).toContain('Learner trees');
  });

  it('opens a source-only node at its source line, drawn dashed', () => {
    setup();
    const so = [...el.querySelectorAll<HTMLElement>('[data-kind="sourceOnly"]')][0];
    expect(so.classList.contains('sg__node--so')).toBe(true);
    key(so, 'Enter');
    const line = DOC.split('\n').findIndex((l) => l.includes('experimentalCalendar')) + 1;
    expect(opened).toEqual([{ kind: 'source', line }]);
  });

  it('adds a learner as one byte-preserving edit that keeps the comment', () => {
    setup();
    q<HTMLButtonElement>('rs-graph-add-learner')!.click();
    expect(edits).toHaveLength(1);
    expect(edits[0].text).toContain('// hand-written: this comment must survive every graph edit');
    expect(edits[0].text).toContain('"experimentalCalendar": { "session": "london" }');
    expect(buildStudyModel(edits[0].text).learners).toHaveLength(3);
  });

  it('builds an ensemble from learners marked with Space, then edits its members', () => {
    setup();
    key(q('rs-graph-node-learner-linear')!, ' ');
    key(q('rs-graph-node-learner-trees')!, ' ');
    expect(el.textContent).toContain('Marked learners: linear, trees');
    q<HTMLButtonElement>('rs-graph-add-ensemble')!.click();
    expect(edits).toHaveLength(1);
    const m = buildStudyModel(edits[0].text);
    expect(m.ensembles[0]).toMatchObject({ featureSet: 'control', members: ['linear', 'trees'] });
    expect(edits[0].text).toContain('// hand-written');
    // Next document: the ensemble exists; un-ticking a member below two is refused in place.
    fixture.componentRef.setInput('model', m);
    fixture.detectChanges();
    q<HTMLButtonElement>('rs-graph-node-ensemble-blend')!.click();
    fixture.detectChanges();
    const box = q<HTMLInputElement>('rs-graph-ens-member-trees')!;
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(edits).toHaveLength(1);
    expect(el.textContent).toContain('An ensemble keeps at least two members');
  });

  it('blocks removing a learner an ensemble names, with the reason', () => {
    setup({
      text: DOC.replace(
        '"experimentalCalendar"',
        '"ensembles": [{ "id": "blend", "featureSet": "control", "members": ["linear", "trees"] }],\n  "experimentalCalendar"',
      ),
    });
    q<HTMLButtonElement>('rs-graph-node-learner-trees')!.click();
    fixture.detectChanges();
    expect(q<HTMLButtonElement>('rs-graph-remove-learner')!.disabled).toBe(true);
    expect(q('rs-graph-selected')!.textContent).toContain('Ensemble blend names it');
  });

  it('is read-only for people who cannot edit: nodes open, nothing is offered to change', () => {
    setup({ readOnly: true });
    expect(q('rs-graph-add-learner')).toBeNull();
    q<HTMLButtonElement>('rs-graph-node-learner-trees')!.click();
    fixture.detectChanges();
    expect(q('rs-graph-remove-learner')).toBeNull();
    expect(q('rs-graph-open')).not.toBeNull();
  });

  it('says so when the document does not parse', () => {
    setup({ text: '{ "name": ' });
    expect(q('rs-graph-unavailable')).not.toBeNull();
  });
});
