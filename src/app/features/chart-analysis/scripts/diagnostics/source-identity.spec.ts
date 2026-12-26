import { describe, expect, it } from 'vitest';

import { run } from './diagnostics.fixtures';
import {
  DIGEST_NOTE,
  DIGEST_PENDING,
  DIGEST_STORED,
  effectiveInputs,
  revisionText,
  sourceDigest,
  sourceIdentity,
  type IdentityFacts,
} from './source-identity';

const FACTS: IdentityFacts = {
  name: 'Squeeze',
  origin: 'mine',
  source: '//@version=6\nindicator("x")',
  revision: 'abcdef0123456789',
  versionNumber: 7,
  matchesSaved: true,
  values: { Length: 20 },
  resolution: '60',
};

describe('effectiveInputs', () => {
  it('shows the override else the default, with the source line', () => {
    const r = run();
    const { inputs, ignored } = effectiveInputs(r.inputs, { Length: 20, Gone: 1 });
    expect(inputs[0]).toMatchObject({
      id: 'Length',
      value: '20',
      isDefault: false,
      at: { line: 3, column: 10 },
    });
    expect(inputs[1]).toMatchObject({ id: 'Source', value: 'close', isDefault: true, at: null });
    expect(ignored).toEqual(['Gone']);
  });

  it('shows an option by its text and a missing default in words', () => {
    const { inputs } = effectiveInputs(
      [
        {
          id: 'M',
          kind: 'string',
          title: 'Mode',
          defaultValue: 'a',
          options: ['a', 'b'],
          optionTexts: ['Alpha', 'Beta'],
        },
        { id: 'N', kind: 'float', title: 'N', defaultValue: null },
      ],
      { M: 'b' },
    );
    expect(inputs[0].value).toBe('Beta');
    expect(inputs[1].value).toBe('na (no default)');
  });
});

describe('revisionText', () => {
  it('names the version and revision of a saved script', () => {
    expect(revisionText(FACTS)).toBe('v7 · rev abcdef012345');
  });
  it('says when the chart runs unsaved edits', () => {
    expect(revisionText({ ...FACTS, matchesSaved: false })).toContain('edited since');
  });
  it('words every case without a revision', () => {
    expect(revisionText({ ...FACTS, origin: 'editor' })).toContain('Not saved');
    expect(revisionText({ ...FACTS, origin: 'example' })).toContain('example');
    expect(revisionText({ ...FACTS, revision: null, versionNumber: null })).toContain('unknown');
  });
});

describe('sourceIdentity', () => {
  it('reads the calculation timeframe, the run window and the inputs', () => {
    const id = sourceIdentity(FACTS, run(), 'sha256:000000000000');
    expect(id.timeframe).toBe('1h');
    expect(id.timeframeNote).toBeNull();
    expect(id.digest).toBe('sha256:000000000000');
    expect(id.digestNote).toBe(DIGEST_NOTE);
    expect(id.run).toMatchObject({ bars: 5, elapsedMs: 12 });
    expect(id.requestCount).toBe(1);
    expect(id.basis).toBe('Standard bars');
  });

  it('says when the script declares its own timeframe', () => {
    const id = sourceIdentity(FACTS, run({ declarationTimeframe: '240' }));
    expect(id.timeframe).toBe('4h');
    expect(id.timeframeNote).toContain('timeframe = “240”');
  });

  it('says when the run timeframe differs from the chart', () => {
    const id = sourceIdentity({ ...FACTS, resolution: '15' }, run());
    expect(id.timeframeNote).toContain('Calculated on 1h');
  });

  it('has no digest for an engine-stored strategy script, and says why', () => {
    const id = sourceIdentity({ ...FACTS, origin: 'strategy', source: null }, run(), 'sha256:x');
    expect(id.digest).toBeNull();
    expect(id.digestNote).toBe(DIGEST_STORED);
  });

  it('says the digest is pending or unavailable', () => {
    expect(sourceIdentity(FACTS, run()).digestNote).toBe(DIGEST_PENDING);
    expect(sourceIdentity(FACTS, run(), null).digestNote).toContain('Web Crypto');
  });

  it('marks Heikin-Ashi and Bar Replay runs', () => {
    const id = sourceIdentity({ ...FACTS, chartType: 'heikinashi', until: 1 }, run());
    expect(id.basis).toBe('Heikin-Ashi bars · to the Bar Replay head');
  });
});

describe('sourceDigest', () => {
  it('is the SHA-256 of the exact text', async () => {
    // sha256("abc") = ba7816bf8f01cfea…
    expect(await sourceDigest('abc')).toBe('sha256:ba7816bf8f01');
    expect(await sourceDigest('abc\r\n')).not.toBe(await sourceDigest('abc\n'));
  });
});
