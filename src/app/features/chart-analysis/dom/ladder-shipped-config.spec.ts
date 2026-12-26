import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { allowedEditAccounts, allowedRealAccounts } from '../trading/live-order-edit';
import { LADDER_LIVE_EDIT_SAFETY_FLAG, ladderSafetyOn } from './ladder-live-edit.service';

/** The values a release ships (`public/config.json`): the ladder trades real accounts under them. */
describe('the shipped config', () => {
  const flags = (
    JSON.parse(readFileSync('public/config.json', 'utf8')) as {
      featureFlags: Record<string, unknown>;
    }
  ).featureFlags;

  it('has the ladder safety on, explicitly', () => {
    expect(flags[LADDER_LIVE_EDIT_SAFETY_FLAG]).toEqual({ enabled: true });
    expect(ladderSafetyOn(flags[LADDER_LIVE_EDIT_SAFETY_FLAG])).toBe(true);
  });

  it('has the trade-target guard on, and the account lists the owner decided', () => {
    expect(flags['chart-link-trade-guard']).toEqual({ enabled: true });
    const rule = flags['chart-live-order-editing'];
    expect([...allowedEditAccounts(rule)]).toEqual([17, 24, 26]);
    expect([...allowedRealAccounts(rule)]).toEqual([27]);
  });
});
