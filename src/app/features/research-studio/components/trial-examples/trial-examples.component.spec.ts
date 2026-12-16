import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { TrialExamplesComponent } from './trial-examples.component';
import type { ResearchStudyTrial } from '../../research-studio.types';

const TRIAL = {
  id: 501,
  key: 'candidate/trees',
  metrics: {
    folds: [
      {
        window: {
          index: 0,
          fitStartUtc: '2017-01-01T00:00:00Z',
          calibrationStartUtc: '2019-07-01T00:00:00Z',
          testStartUtc: '2020-01-01T00:00:00Z',
          testEndUtc: '2020-07-01T00:00:00Z',
        },
        fitRows: 100,
        calibrationRows: 40,
        testRows: 4,
        exclusions: {
          fitPurged: 24,
          calibrationPurged: 0,
          calibrationEmbargoed: 0,
          testEmbargoed: 24,
          unlabelled: 0,
        },
        trainingEventRate: 0.36,
      },
    ],
  },
} as unknown as ResearchStudyTrial;

describe('TrialExamplesComponent (a model’s training examples)', () => {
  function setup(trial: ResearchStudyTrial, canImport: boolean) {
    TestBed.configureTestingModule({ imports: [TrialExamplesComponent] });
    const fixture = TestBed.createComponent(TrialExamplesComponent);
    fixture.componentRef.setInput('trial', trial);
    fixture.componentRef.setInput('canImport', canImport);
    const emitted: number[] = [];
    fixture.componentInstance.openTrainingData.subscribe(() => emitted.push(1));
    fixture.detectChanges();
    return { el: fixture.nativeElement as HTMLElement, emitted };
  }

  it('lists each fold’s windows, rows and exclusions, and links to the fit rows with studio.import', () => {
    const { el, emitted } = setup(TRIAL, true);
    const row = el.querySelector('tbody tr')!.textContent!;
    expect(row).toContain('100');
    expect(row).toContain('fit purged 24 · test embargo 24');
    expect(row).toContain('36.0%');
    el.querySelector<HTMLButtonElement>('[data-testid="rs-examples-rows"]')!.click();
    expect(emitted).toHaveLength(1);
  });

  it('says the rows need studio.import without it, and when a trial stores no folds', () => {
    const { el } = setup({ ...TRIAL, metrics: null } as unknown as ResearchStudyTrial, false);
    expect(el.querySelector('[data-testid="rs-examples-rows"]')).toBeNull();
    expect(el.textContent).toContain('studio.import');
    expect(el.textContent).toContain('stores no fold results');
  });
});
