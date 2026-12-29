import { expectTableFocus } from '../../testing/table-focus';
import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { MetricPopulationComponent, metricUnit } from './metric-population.component';
import type { MetricPopulation } from '../../model/metric-population';

function population(extra: Partial<MetricPopulation>): MetricPopulation {
  return {
    title: 'Brier skill',
    definition: 'One minus the ratio of Brier to the baseline Brier.',
    value: 0.0312,
    numerator: null,
    denominator: null,
    population: '300 test rows.',
    exclusions: [],
    perFold: [{ fold: 0, n: 100, value: 0.025 }],
    check: null,
    notes: [],
    ...extra,
  };
}

function render(m: MetricPopulation): HTMLElement {
  TestBed.configureTestingModule({ imports: [MetricPopulationComponent] });
  const f = TestBed.createComponent(MetricPopulationComponent);
  f.componentRef.setInput('metric', m);
  f.detectChanges();
  return f.nativeElement as HTMLElement;
}

describe('MetricPopulationComponent', () => {
  it('gives exclusions and per-fold metrics separate keyboard stops', () => {
    const el = render(
      population({ exclusions: [{ reason: 'Missing', partition: 'Test', count: 2 }] }),
    );
    const tables = el.querySelectorAll('table');
    expectTableFocus(tables[0], 'Excluded rows');
    expectTableFocus(tables[1], 'Metric per fold');
  });

  it('reads skill and rates as %, Brier on its 0–1 scale, R with its unit', () => {
    expect(metricUnit('Brier skill').percent).toBe(true);
    expect(metricUnit('Win rate').percent).toBe(true);
    expect(metricUnit('Brier score').note).toContain('lower is better');
    expect(metricUnit('Net R').suffix).toBe(' R');
    expect(metricUnit('Test rows').digits).toBe(0);
  });

  it('shows the value with its unit instead of six bare decimals', () => {
    const el = render(population({}));
    const value = el.querySelector('[data-testid="rs-metric-value"]')!.textContent!;
    expect(value).toContain('3.12 %');
    expect(value).toContain('vs the baseline');
    expect(value).not.toContain('0.031200');
    // Per-fold values carry the same unit, and the header says so.
    expect(el.textContent).toContain('2.50 %');
    expect(el.textContent).toContain('Brier skill (%)');
  });

  it('names a count fraction as "part of total"', () => {
    const el = render(
      population({
        title: 'Win rate',
        value: 0.3,
        numerator: { label: 'Winning trades', value: 27 },
        denominator: { label: 'Trades', value: 90 },
        perFold: [],
      }),
    );
    expect(el.querySelector('[data-testid="rs-metric-fraction"]')!.textContent).toContain(
      '27 of 90',
    );
    expect(el.querySelector('[data-testid="rs-metric-value"]')!.textContent).toContain('30.00 %');
  });
});
