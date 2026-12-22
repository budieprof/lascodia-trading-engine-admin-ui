import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';

import {
  designationBody,
  designationChanges,
  forceReasonError,
  isPreflightRefusal,
  refusalText,
} from './candle-source.logic';

const PREFLIGHT =
  'Refused: LASC-EXN-1 (or its data program) has delivered no live-eligible tick within the last 60 s for 2 symbol(s): ' +
  'EURUSD, GBPUSD. Evidence: monitor. … Wait until its data EA streams the symbol(s), or repeat with force=true and a reason.';

describe('candle-source designation logic (engine 21f8fd02d)', () => {
  it("mirrors the engine's force/reason validator", () => {
    expect(forceReasonError(false, '')).toBeNull();
    expect(forceReasonError(true, 'too short')).toMatch(/at least 10/);
    expect(forceReasonError(true, '   short   ')).toMatch(/at least 10/);
    expect(forceReasonError(true, 'data EA verified streaming in MT5')).toBeNull();
    expect(forceReasonError(true, 'x'.repeat(501))).toMatch(/At most 500/);
  });

  it('sends force and reason only for a forced designation', () => {
    expect(designationBody({ symbol: 'EURUSD', instanceId: 'A' }, false, 'ignored')).toEqual({
      symbol: 'EURUSD',
      instanceId: 'A',
    });
    expect(designationBody({ instanceId: 'A' }, true, '  verified by hand  ')).toEqual({
      instanceId: 'A',
      force: true,
      reason: 'verified by hand',
    });
    // Clearing never needs the pre-flight, so never sends force.
    expect(designationBody({ symbol: 'EURUSD', instanceId: '' }, true, 'whatever reason')).toEqual({
      symbol: 'EURUSD',
      instanceId: '',
    });
  });

  it("reads the engine's refusal from every shape it arrives in", () => {
    expect(refusalText({ status: false, message: PREFLIGHT })).toBe(PREFLIGHT);
    expect(
      refusalText(
        new HttpErrorResponse({
          status: 400,
          error: { status: false, message: 'Bad', responseCode: '-11' },
        }),
      ),
    ).toBe('Bad');
    expect(
      refusalText(
        new HttpErrorResponse({
          status: 400,
          error: { errors: { Reason: ['force=true needs a reason (at least 10 characters)'] } },
        }),
      ),
    ).toMatch(/needs a reason/);
    expect(refusalText(new HttpErrorResponse({ status: 500 }), 'Save failed.')).toBe(
      'Save failed.',
    );
    expect(isPreflightRefusal(PREFLIGHT)).toBe(true);
    expect(isPreflightRefusal('Forbidden')).toBe(false);
  });

  it('turns config history rows into designation changes', () => {
    const rows = designationChanges([
      {
        key: 'MarketData:CandleStreamInstanceId:EURUSD',
        oldValue: 'LASC-A',
        newValue: 'LASC-B',
        reason:
          'Designated market-data source of EURUSD set from LASC-A to LASC-B (PUT admin/ea/candle-source); FORCED past the live-stream pre-flight (1 symbol(s) …): data EA verified',
        changedByAccountId: 1,
        changedAt: '2026-12-16T07:44:00Z',
      },
      {
        key: 'MarketData:CandleStreamInstanceId',
        oldValue: null,
        newValue: '',
        reason: null,
        changedByAccountId: 0,
        changedAt: '2026-12-16T00:45:00Z',
      },
      {
        key: 'MarketData:CandleStreamInstanceIdX',
        oldValue: null,
        newValue: 'x',
        reason: null,
        changedByAccountId: 0,
        changedAt: '2026-12-16T00:00:00Z',
      },
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ scope: 'EURUSD', from: 'LASC-A', to: 'LASC-B', forced: true });
    expect(rows[1]).toMatchObject({
      scope: 'Global default',
      from: '(none)',
      to: '(none)',
      forced: false,
    });
  });
});
