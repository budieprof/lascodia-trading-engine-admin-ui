import { beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { CandidateCardComponent, boundUnit } from './candidate-card.component';
import type { ResearchCandidate } from '../../types/deploy.types';

function candidate(extra: Partial<ResearchCandidate> = {}): ResearchCandidate {
  return {
    releaseId: 88,
    trialId: 501,
    studyId: 7,
    revisionNumber: 2,
    candidateKey: 'candidate/trees',
    symbol: 'EURUSD',
    timeframe: 'H1',
    status: 'Building',
    bundleHash: null,
    digests: null,
    runtimeContract: null,
    featureContract: null,
    model: null,
    evaluationScope: null,
    costs: null,
    accountAssumptions: '',
    observedBounds: null,
    strategySources: [],
    parity: null,
    protocol: null,
    knownLimitations: [],
    unmetRequirements: [],
    ...extra,
  };
}

describe('CandidateCardComponent (W6 promotion record)', () => {
  beforeAll(() => resolveJitResources());

  let fixture: ComponentFixture<CandidateCardComponent>;
  let el: HTMLElement;
  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  function render(c: ResearchCandidate): void {
    TestBed.configureTestingModule({ imports: [CandidateCardComponent] });
    fixture = TestBed.createComponent(CandidateCardComponent);
    fixture.componentRef.setInput('candidate', c);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  it('puts the unmet requirements first, before any detail', () => {
    render(
      candidate({
        unmetRequirements: ['The holdout is unspent.', 'Parity has not run.'],
        knownLimitations: ['Single symbol only.'],
      }),
    );
    const unmet = q('rs-candidate-unmet')!;
    expect(unmet.textContent).toContain('Unmet requirements (2)');
    expect(unmet.querySelectorAll('li')).toHaveLength(2);
    expect(q('rs-candidate-met')).toBeNull();
    const card = q('rs-candidate')!;
    const order = [...card.children].map((c) => c.getAttribute('data-testid') ?? c.tagName);
    expect(order.indexOf('rs-candidate-unmet')).toBeLessThan(order.indexOf('DL'));
    expect(el.textContent).toContain('Single symbol only.');
  });

  it('says when no requirement is unmet', () => {
    render(candidate());
    expect(q('rs-candidate-met')).not.toBeNull();
    expect(q('rs-candidate-unmet')).toBeNull();
  });

  it('renders the observed bounds table sorted by feature, plus parity and protocol', () => {
    render(
      candidate({
        bundleHash: 'f'.repeat(64),
        digests: {
          featureManifest: 'a'.repeat(64),
          model: 'b'.repeat(64),
          calibrator: 'c'.repeat(64),
        },
        runtimeContract: 'bundle:v2;pine:1;learners:studio-learners/3',
        observedBounds: {
          zeta: { min: 0, max: 2, mean: 1 },
          alpha: { min: -1, max: 1, mean: 0 },
        },
        parity: {
          passed: false,
          reloadVectors: 5,
          reloadMaxAbsDiff: 0,
          windowChecks: 10,
          windowMismatches: 1,
          windowMaxAbsDiff: 0.002,
          liveWindowBars: 1500,
          problems: ['window score drift'],
        },
        protocol: {
          fitStartUtc: '2018-01-01T00:00:00Z',
          calibrationStartUtc: '2023-01-01T00:00:00Z',
          trainingCutoffUtc: '2024-01-01T00:00:00Z',
          fitRows: 1000,
          calibrationRows: 200,
          seed: 1208,
          cutoffRule: 'development cutoff (holdout unspent)',
          trialKey: 'tk1',
          revisionContentHash: 'h',
        },
      }),
    );
    const rows = q('rs-candidate-bounds')!.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('alpha');
    expect(rows[1].textContent).toContain('zeta');
    expect(el.textContent).toContain('FAILED');
    expect(el.textContent).toContain('window score drift');
    expect(el.textContent).toContain('seed 1208');
    expect(el.textContent).toContain('bundle:v2;pine:1;learners:studio-learners/3');
  });

  it('gaps round 2: each bound carries the unit the engine observed; “unknown” when it states none', () => {
    render(
      candidate({
        observedBounds: {
          zeta: { min: 0, max: 2, mean: 1 },
          alpha: { min: -1, max: 1, mean: 0 },
          rsi: { min: 5, max: 95, mean: 50 },
        },
        observedBoundUnits: { alpha: 'pips', zeta: 'unknown' },
      }),
    );
    const rows = q('rs-candidate-bounds')!.querySelectorAll('tbody tr');
    const unitOf = (i: number) =>
      rows[i].querySelector('[data-testid="rs-candidate-bound-unit"]')!.textContent!.trim();
    expect(q('rs-candidate-bounds')!.querySelector('thead')!.textContent).toContain('Unit');
    expect(unitOf(0)).toBe('pips');
    // Not in the engine's map (an older engine): unknown, never derived from the name.
    expect(unitOf(1)).toBe('unknown');
    expect(unitOf(2)).toBe('unknown');
    expect(rows[2].querySelector('[data-testid="rs-candidate-bound-unit"]')!.className).toContain(
      'muted',
    );
    expect(q('rs-candidate-bounds')!.querySelector('caption')!.textContent).toContain(
      'the study definition',
    );
    expect(q('rs-candidate-bounds')!.textContent).not.toContain("each feature's own units");
    expect(boundUnit('  ')).toBe('unknown');
    expect(boundUnit(undefined)).toBe('unknown');
    expect(boundUnit('price')).toBe('price');
  });

  it('shows each digest in full (follow-up 2026-12-23) and the bounds in a labelled scroll region', () => {
    render(
      candidate({
        digests: {
          featureManifest: 'a'.repeat(64),
          model: 'b'.repeat(64),
          calibrator: 'c'.repeat(64),
        },
        observedBounds: { momentum: { min: -0.5, max: 0.75, mean: 0.01 } },
      }),
    );
    expect(q('rs-candidate-digest-features')!.textContent!.trim()).toBe('a'.repeat(64));
    expect(q('rs-candidate-digest-model')!.textContent!.trim()).toBe('b'.repeat(64));
    expect(q('rs-candidate-digest-calibrator')!.textContent!.trim()).toBe('c'.repeat(64));
    const region = el.querySelector('[role="region"][aria-label="Observed feature bounds table"]')!;
    expect(region.getAttribute('tabindex')).toBe('0');
    expect(region.textContent).toContain('1 feature(s)');
    expect(region.querySelectorAll('td.num')).toHaveLength(3);
  });

  it('renders null sections as placeholders, with no bounds table and no parity row', () => {
    render(candidate());
    expect(q('rs-candidate-bounds')).toBeNull();
    expect(q('rs-candidate-bounds-none')).not.toBeNull();
    expect(q('rs-candidate-digests-none')!.textContent).toContain('not sent');
    expect(el.textContent).toContain('not built yet');
    expect(el.textContent).not.toContain('Parity');
    expect(el.textContent).not.toContain('Protocol');
    expect(el.textContent).toContain('No strategy reads this model yet.');
  });
});
