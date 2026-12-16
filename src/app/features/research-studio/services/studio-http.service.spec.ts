import { describe, expect, it } from 'vitest';

import { StudioDownloadRefusal, fileNameOf } from './studio-http.service';

describe('fileNameOf', () => {
  it('reads the plain and the RFC 5987 forms', () => {
    expect(fileNameOf('attachment; filename="research-run-4.pdf"')).toBe('research-run-4.pdf');
    expect(fileNameOf('attachment; filename=notebook-3-manifest-2.py')).toBe(
      'notebook-3-manifest-2.py',
    );
    expect(fileNameOf("attachment; filename=x.pdf; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf")).toBe(
      'résumé.pdf',
    );
  });
  it('null when absent', () => {
    expect(fileNameOf(null)).toBeNull();
    expect(fileNameOf('inline')).toBeNull();
  });
});

describe('StudioDownloadRefusal', () => {
  it('gives back the engine words of a refused download', async () => {
    const body = new Blob(
      [JSON.stringify({ status: false, message: 'Report unavailable', responseCode: '-14' })],
      {
        type: 'application/json',
      },
    );
    expect(await new StudioDownloadRefusal(body).message$()).toEqual({
      message: 'Report unavailable',
      code: '-14',
    });
    expect(await new StudioDownloadRefusal(new Blob(['not json'])).message$()).toEqual({
      message: null,
      code: null,
    });
  });
});
