import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';

import type { ChartSelection } from '../chart-lab.contracts';
import { buildSelection, selectionLine, withDigest } from './selection';
import {
  createBody,
  decisionText,
  formProblems,
  initialForm,
  recordFailure,
  recordOutcome,
} from './selection-question';

async function sel(): Promise<ChartSelection> {
  const b = buildSelection(
    {
      symbol: () => 'EURUSD',
      timeframe: () => 'H1',
      replayHeadMs: () => null,
      isolatedStrategyIds: () => [1208],
    },
    { fromMs: 1764000000000, toMs: 1764086400000 },
    1764090000000,
  );
  if (!b.ok) throw new Error(b.problem);
  return withDigest(b.draft);
}

describe('chart-lab selection question (A-3)', () => {
  it('text path: the exact body with the line appended and no client chart-selection key', async () => {
    const s = await sel();
    const f = {
      ...initialForm(s),
      decision: '  Keep the London breakout?  ',
      explanations: 'News spike\n\n  Liquidity gap  ',
      stopRule: '',
    };
    expect(f.title).toBe('EURUSD H1: what happened 2025-11-24 16:00 UTC → 2025-11-25 16:00 UTC?');
    expect(formProblems(f, s, 'text')).toEqual([]);
    expect(createBody(f, s, 'text')).toEqual({
      title: 'EURUSD H1: what happened 2025-11-24 16:00 UTC → 2025-11-25 16:00 UTC?',
      decision: `Keep the London breakout?\n\n${selectionLine(s)}`,
      competingExplanations: ['News spike', 'Liquidity gap'],
      stopRule: null,
      priority: 0,
      identityKeys: ['symbol:EURUSD'],
    });
    expect(decisionText(f, s, 'text')).toBe(createBody(f, s, 'text').decision);
  });

  it('structured path: chartSelection, the plain decision, no machine line, no chart-selection key', async () => {
    const s = await sel();
    const f = { ...initialForm(s), decision: 'Keep the London breakout?' };
    const body = createBody(f, s, 'structured') as unknown as Record<string, unknown>;
    expect(body['decision']).toBe('Keep the London breakout?');
    expect(body['identityKeys']).toEqual(['symbol:EURUSD']);
    expect(body['chartSelection']).toMatchObject({ digest: '2908d8b66e47c255', symbol: 'EURUSD' });
    expect(JSON.stringify(body)).not.toContain('chart-selection:');
    expect(decisionText(f, s, 'structured')).toBe('Keep the London breakout?');
    const long = { ...s, note: 'n'.repeat(4100) };
    expect(formProblems(f, long, 'structured')).toContain(
      "The selection is larger than the engine's 4 KB: shorten its note.",
    );
  });

  it('words the form problems', async () => {
    const s = await sel();
    const f = { title: '', decision: '', explanations: '', stopRule: 'x'.repeat(2001) };
    expect(formProblems(f, s, 'text')).toEqual([
      'Give the question a title.',
      'Say what decision this question informs.',
      'The stop rule is at most 2000 characters.',
    ]);
    expect(
      formProblems({ ...f, title: 't', decision: 'x'.repeat(4000), stopRule: '' }, s, 'text')[0],
    ).toMatch(/^The decision with its selection line is \d+ characters; at most 4000\.$/);
  });

  it('words selection.digest-mismatch and -14', () => {
    expect(
      recordOutcome({
        status: false,
        responseCode: '-11',
        message: 'selection.digest-mismatch: expected 2908d8b66e47c255',
        data: null,
      }).text,
    ).toContain(
      'The engine computed a different digest for this selection, so nothing was recorded.',
    );
    expect(
      recordOutcome({
        status: false,
        responseCode: '-14',
        message: 'Strategy 9 not found.',
        data: null,
      }),
    ).toEqual({
      kind: 'refused',
      text: 'A strategy in this selection is hidden from you or does not exist; nothing was recorded. (Strategy 9 not found.)',
    });
  });

  it('words recorded, -11 with field errors, -403, -202-approval and -503', () => {
    expect(
      recordOutcome({ status: true, responseCode: '00', message: 'Question recorded.', data: 77 }),
    ).toEqual({
      kind: 'recorded',
      id: 77,
      text: 'Recorded as research question #77.',
    });
    expect(
      recordOutcome({
        status: false,
        responseCode: '-11',
        message: 'Validation failed',
        data: { Title: ['Title is required.'] } as never,
      }),
    ).toEqual({
      kind: 'invalid',
      text: 'The engine refused the question as invalid; nothing was recorded: Validation failed',
      fields: ['Title: Title is required.'],
    });
    expect(
      recordOutcome({
        status: false,
        responseCode: '-403',
        message: 'Not in this organisation.',
        data: null,
      }),
    ).toEqual({
      kind: 'refused',
      text: 'Refused: Not in this organisation.',
    });
    expect(
      recordOutcome({ status: false, responseCode: '-202-approval', message: 'parked', data: null })
        .kind,
    ).toBe('pending');
    expect(
      recordOutcome({ status: false, responseCode: '-503', message: 'RI paused', data: null }),
    ).toEqual({
      kind: 'off',
      text: 'Research Intelligence is switched off: RI paused',
    });
  });

  it('words transport failures: not on engine, switched off, approval, unknown', () => {
    expect(recordFailure(new HttpErrorResponse({ status: 404, error: '' })).kind).toBe(
      'not-on-engine',
    );
    expect(
      recordFailure(
        new HttpErrorResponse({ status: 503, error: { responseCode: '-503', message: 'off' } }),
      ),
    ).toEqual({ kind: 'off', text: 'Research Intelligence is switched off: off' });
    expect(
      recordFailure(
        new HttpErrorResponse({
          status: 202,
          error: { status: false, responseCode: '-202-approval', message: 'x' },
        }),
      ).kind,
    ).toBe('pending');
    const unknown = recordFailure(new HttpErrorResponse({ status: 0, error: null }));
    expect(unknown.kind).toBe('unknown');
    expect(unknown.text).toContain('Outcome unknown until re-read');
  });
});
