import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';

import {
  PROBE_PATH,
  engineKindOf,
  engineKindOfError,
  writePathOf,
  writePathText,
} from './selection-engine';

describe('chart-lab selection engine detection (E7)', () => {
  it('probes with a bad digest', () => {
    expect(PROBE_PATH).toBe(
      '/research-intelligence/questions/list?selectionDigest=zz&itemCountPerPage=1',
    );
  });

  it('a -11 answer is the new engine: structured', () => {
    const k = engineKindOf({
      status: false,
      responseCode: '-11',
      message: 'selectionDigest is 16 lower-case hexadecimal characters.',
      data: null,
    });
    expect(k).toBe('new');
    expect(writePathOf(k)).toBe('structured');
    expect(writePathText(k)).toBe('Selection saved as a structured field.');
    expect(
      engineKindOfError(
        new HttpErrorResponse({ status: 400, error: { status: false, responseCode: '-11' } }),
      ),
    ).toBe('new');
  });

  it('a 00 answer is the old engine: text fallback', () => {
    const k = engineKindOf({ status: true, responseCode: '00', message: 'ok', data: { data: [] } });
    expect(k).toBe('old');
    expect(writePathOf(k)).toBe('text');
    expect(writePathText(k)).toBe("Selection kept in the question's text (older engine).");
  });

  it('anything else is unknown: text fallback', () => {
    expect(engineKindOf({ status: false, responseCode: '-503', message: 'off', data: null })).toBe(
      'unknown',
    );
    expect(engineKindOf(null)).toBe('unknown');
    expect(engineKindOfError(new HttpErrorResponse({ status: 404, error: '' }))).toBe('unknown');
    expect(engineKindOfError(new HttpErrorResponse({ status: 0, error: null }))).toBe('unknown');
    expect(writePathOf('unknown')).toBe('text');
  });
});
