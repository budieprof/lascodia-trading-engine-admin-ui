import { describe, expect, it } from 'vitest';

import { LASCODIA_ML_CONFIDENCE_DEFINITION, PINE_NAMESPACE_DOCS } from './pine-lexicon';
import { PINE_SNIPPETS } from './pine-snippets';

describe('lascodia.ml help (Research Studio W6)', () => {
  it('documents the namespace with the engine confidence definition and the alias forms', () => {
    const doc = PINE_NAMESPACE_DOCS['lascodia.ml'];
    expect(doc).toContain(LASCODIA_ML_CONFIDENCE_DEFINITION);
    expect(LASCODIA_ML_CONFIDENCE_DEFINITION).toMatch(
      /^Predicted-class probability: max\(p, 1 − p\)/,
    );
    for (const form of [
      '"binding:<alias>"',
      '"trial:<id>"',
      '"study:<id>/<featureSet>/<learnerId>"',
    ])
      expect(doc).toContain(form);
    expect(PINE_NAMESPACE_DOCS['lascodia']).toMatch(/engine extensions/);
  });

  it('offers binding snippets: a required read and a confidence gate', () => {
    const read = PINE_SNIPPETS.find((s) => s.label === 'lascodia.ml binding')!;
    expect(read.template).toContain('lascodia.ml.predict("binding:${alias}", true)');
    const gate = PINE_SNIPPETS.find((s) => s.label === 'lascodia.ml confidence gate')!;
    expect(gate.template).toContain('lascodia.ml.confidence("binding:${alias}") >= minConfidence');
    expect(gate.lineStart).toBe(true);
  });
});
