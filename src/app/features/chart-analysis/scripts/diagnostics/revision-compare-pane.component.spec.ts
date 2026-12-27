import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { run } from './diagnostics.fixtures';
import type { RevisionReader, RevisionSide, ScriptRevision } from './revision-compare';
import { RevisionComparePaneComponent } from './revision-compare-pane.component';

const REVS: ScriptRevision[] = [
  {
    versionId: 12,
    versionNumber: 2,
    revision: 'r2',
    name: 'Squeeze',
    at: '2026-12-20T10:00:00Z',
    by: 'ola',
    note: null,
    action: 'Saved',
    isCurrent: true,
    inputs: { Length: 2 },
  },
  {
    versionId: 11,
    versionNumber: 1,
    revision: 'r1',
    name: 'Squeeze',
    at: '2026-12-19T10:00:00Z',
    by: 'ola',
    note: null,
    action: 'Created',
    isCurrent: false,
    inputs: { Length: 1 },
  },
];

function reader(over: Partial<RevisionReader> = {}): RevisionReader {
  return {
    label: 'Saved versions',
    list: () => of(REVS),
    side: (r) =>
      of({
        label: `v${r.versionNumber}`,
        name: r.name,
        source: `line\nv${r.versionNumber}`,
        inputs: r.inputs,
        revision: r.revision,
      }),
    ...over,
  };
}

const CURRENT: RevisionSide = {
  label: 'On the chart now',
  name: 'Squeeze',
  source: 'line\nnow',
  inputs: { Length: 3 },
  revision: null,
  result: run(),
};

function setup(r: RevisionReader | null, current: RevisionSide | null = CURRENT) {
  TestBed.configureTestingModule({ imports: [RevisionComparePaneComponent] });
  const fixture = TestBed.createComponent(RevisionComparePaneComponent);
  fixture.componentRef.setInput('reader', r);
  fixture.componentRef.setInput('current', current);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const text = () => {
    fixture.detectChanges();
    return root.textContent?.replace(/\s+/g, ' ') ?? '';
  };
  return { fixture, root, text };
}

afterEach(() => TestBed.resetTestingModule());

describe('RevisionComparePaneComponent', () => {
  it('compares the newest stored version that is not current with the chart now', () => {
    const { text, root } = setup(reader());
    expect(text()).toContain('2 stored versions');
    expect(text()).toContain('Source −1 +1 lines');
    expect(root.querySelector('app-script-diff')).not.toBeNull();
    // The engine stores no runs: the older revision has none to compare.
    expect(text()).toContain('the engine keeps no run results');
  });

  it('compares the outputs when the page holds a run of the stored version', () => {
    const { fixture, text } = setup(reader());
    fixture.componentRef.setInput(
      'revisionRuns',
      new Map([[11, run({ values: [9, 9, 9, 9, 9] })]]),
    );
    expect(text()).toContain('Compared on the 5 bars both runs hold');
    expect(text()).toContain('differs on 5 of 5 bars');
  });

  it('drops pending list and detail reads on a scope change or permission loss', () => {
    const list = new Subject<ScriptRevision[]>();
    const detail = new Subject<RevisionSide>();
    const { fixture, text } = setup(reader({ list: () => list }));
    expect(list.observed).toBe(true);
    fixture.componentRef.setInput('reader', reader({ side: () => detail }));
    expect(text()).toContain('Loading the version');
    expect(list.observed).toBe(false);
    expect(detail.observed).toBe(true);
    fixture.componentRef.setInput('reader', null);
    expect(text()).toContain('has no stored history');
    expect(detail.observed).toBe(false);
    detail.next({ ...CURRENT, source: 'stale source' });
    expect(text()).not.toContain('stale source');
  });

  it('never asks the new reader for a version from the previous list before render', () => {
    const list = new Subject<ScriptRevision[]>();
    const { fixture, text } = setup(reader({ list: () => list }));
    const side = vi.fn(reader().side);
    const other = { ...REVS[1], name: 'Another script', revision: 'other' };
    fixture.componentRef.setInput('reader', reader({ list: () => of([other]), side }));
    list.next(REVS);
    expect(side).not.toHaveBeenCalled();
    expect(fixture.componentInstance['options']().map((o) => o.id)).toEqual(['current']);
    expect(text()).toContain('1 stored version');
    expect(side).toHaveBeenCalledExactlyOnceWith(other);
  });

  it('ignores a refused list between reader input and render', () => {
    const list = new Subject<ScriptRevision[]>();
    const { fixture, text } = setup(reader({ list: () => list }));
    fixture.componentRef.setInput('reader', reader());
    list.error(new Error('old list refusal'));
    expect(fixture.componentInstance['listNote']()).toContain('Loading the history');
    expect(text()).toContain('2 stored versions');
  });

  it.each(['cached', 'reply', 'refusal'])(
    'isolates a %s detail before render, even for a reused id',
    (mode) => {
      const detail = new Subject<RevisionSide>();
      const { fixture, text } = setup(reader({ side: () => detail }));
      const pane = fixture.componentInstance;
      const old = { ...CURRENT, source: 'previous script' };
      if (mode === 'cached') {
        detail.next(old);
        expect(pane['pair']()?.before.source).toBe(old.source);
      }
      fixture.componentRef.setInput('reader', reader());
      fixture.componentRef.setInput('current', { ...CURRENT, source: 'new source' });
      if (mode === 'reply') detail.next(old);
      if (mode === 'refusal') detail.error(new Error('previous script'));
      expect(pane['sideNote']()?.text).not.toContain('previous script');
      expect(pane['pair']()?.before.source).not.toBe(old.source);
      expect(pane['options']().map((o) => o.id)).toEqual(['current']);
      expect(text()).not.toContain('previous script');
      expect(pane['pair']()?.before.source).toBe('line\nv1');
      expect(pane['pair']()?.after.source).toBe('new source');
    },
  );

  it('switches sides from the pickers', () => {
    const { root, text } = setup(reader());
    const after = root.querySelectorAll('select')[1] as HTMLSelectElement;
    after.value = '12';
    after.dispatchEvent(new Event('change'));
    expect(text()).toContain('1 input override differs');
  });

  it('words a script with no history, a failed list and a failed version', () => {
    expect(setup(null).text()).toContain('has no stored history');
    TestBed.resetTestingModule();
    expect(setup(reader({ list: () => throwError(() => new Error('down')) })).text()).toContain(
      'History not loaded: down',
    );
    TestBed.resetTestingModule();
    expect(setup(reader({ side: () => throwError(() => new Error('gone')) })).text()).toContain(
      'Version not loaded: gone',
    );
  });

  it('says it is loading while the history is read', () => {
    const pending = new Subject<ScriptRevision[]>();
    const { text } = setup(reader({ list: () => pending }));
    expect(text()).toContain('Loading the history');
    pending.next(REVS);
    expect(text()).toContain('2 stored versions');
  });

  it('has no button that writes: no restore, no run', () => {
    const { root } = setup(reader());
    const labels = [...root.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '');
    expect(labels.some((l) => /restore|run|save/i.test(l))).toBe(false);
  });
});
