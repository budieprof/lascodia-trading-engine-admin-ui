import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { errorJump } from './bar-jump';
import { H, T0, run } from './diagnostics.fixtures';
import { outputSources } from './plot-sources';
import { sourceIdentity, type IdentityFacts } from './source-identity';
import { SourceIdentityPanelComponent } from './source-identity-panel.component';

const FACTS: IdentityFacts = {
  name: 'Squeeze',
  origin: 'mine',
  source: 'src',
  revision: 'abcdef0123456789',
  versionNumber: 7,
  values: { Length: 20 },
  resolution: '60',
};

// An explicit `undefined` digest means "not computed yet"; leave the argument out for the default digest.
function setup(result = run(), ...given: [digest?: string | null | undefined]) {
  const digest = given.length ? given[0] : 'sha256:0123456789ab';
  TestBed.configureTestingModule({ imports: [SourceIdentityPanelComponent] });
  const fixture = TestBed.createComponent(SourceIdentityPanelComponent);
  fixture.componentRef.setInput('identity', sourceIdentity(FACTS, result, digest));
  fixture.componentRef.setInput('outputs', outputSources(result.run));
  fixture.componentRef.setInput('error', errorJump(result));
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const text = () => root.textContent?.replace(/\s+/g, ' ') ?? '';
  const button = (label: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(label))!;
  return { fixture, root, text, button, cmp: fixture.componentInstance };
}

afterEach(() => TestBed.resetTestingModule());

describe('SourceIdentityPanelComponent', () => {
  it('shows the digest, revision, calculation timeframe and inputs', () => {
    const { text } = setup();
    expect(text()).toContain('sha256:0123456789ab');
    expect(text()).toContain('v7 · rev abcdef012345');
    expect(text()).toContain('1h · Standard bars');
    expect(text()).toContain('Length');
    expect(text()).toContain('set on the chart');
    expect(text()).toContain('5 bars');
  });

  it('jumps to an input or an output source line, and to a series', () => {
    const { cmp, button, root } = setup();
    const lines: unknown[] = [];
    const series: string[] = [];
    cmp.lineJump.subscribe((l) => lines.push(l));
    cmp.seriesFocus.subscribe((k) => series.push(k));
    button('Line 3').click();
    button('Line 5').click();
    root.querySelectorAll<HTMLButtonElement>('button')[1].click();
    expect(lines).toEqual([
      { line: 3, column: 10 },
      { line: 5, column: 1 },
    ]);
    expect(series.length).toBe(1);
  });

  it('jumps from a runtime error to its line and bar', () => {
    const { cmp, button, text } = setup(
      run({ runtimeError: { code: 'R', message: 'Boom', line: 9, column: 2, barIndex: 2 } }),
    );
    const bars: number[] = [];
    const lines: unknown[] = [];
    cmp.barJump.subscribe((t) => bars.push(t));
    cmp.lineJump.subscribe((l) => lines.push(l));
    expect(text()).toContain('Runtime error');
    button('Go to bar 2').click();
    button('Open line 9').click();
    expect(bars).toEqual([T0 + 2 * H]);
    expect(lines).toEqual([{ line: 9, column: 2 }]);
  });

  it('words a compile error without a bar and an output without a source', () => {
    const { text } = setup(
      run({
        callSites: null,
        diagnostics: [{ code: 'E', severity: 'error', message: 'Bad', line: 4, column: 1 }],
      }),
    );
    expect(text()).toContain('there is no bar to show');
    expect(text()).toContain('did not send where each output is');
  });

  it('words a missing digest and an empty panel', () => {
    expect(setup(run(), undefined).text()).toContain('no digest');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ imports: [SourceIdentityPanelComponent] });
    const f = TestBed.createComponent(SourceIdentityPanelComponent);
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).textContent).toContain(
      'No script run on the chart yet',
    );
  });

  it('offers no write: every button is a jump', () => {
    const { root } = setup(
      run({ runtimeError: { code: 'R', message: 'Boom', line: 9, column: 2, barIndex: 2 } }),
    );
    const labels = [...root.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '');
    expect(labels.every((l) => /^(Line \d+|Show series|Open line \d+|Go to bar \d+)/.test(l))).toBe(
      true,
    );
  });
});
