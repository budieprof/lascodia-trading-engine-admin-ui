import { TestBed } from '@angular/core/testing';
import { expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { FeatureMetadataComponent } from './feature-metadata.component';

// The boxes read "float (default)", "engine default" and the first set over a document that said otherwise.
it('shows the type, the violation rule and the ablation base of the document', async () => {
  await resolveJitResources();
  TestBed.configureTestingModule({ imports: [FeatureMetadataComponent] });
  const fixture = TestBed.createComponent(FeatureMetadataComponent);
  fixture.componentRef.setInput('readOnly', false);
  fixture.componentRef.setInput('featureOutputs', ['m']);
  fixture.componentRef.setInput(
    'studyJson',
    JSON.stringify({
      features: {
        sets: { control: ['m'], wide: ['m', 'n'] },
        metadata: { m: { type: 'int', onViolation: 'exclude' } },
        ablation: { base: 'wide' },
      },
      learners: [],
    }),
  );
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const having = (option: string) =>
    [...host.querySelectorAll('select')].find((s) =>
      [...s.options].some((o) => o.textContent?.includes(option)),
    )!;
  expect(having('float (default)').value).toBe('int');
  expect(having('engine default').value).toBe('exclude');
  expect(having('wide (2)').value).toBe('wide');
});
