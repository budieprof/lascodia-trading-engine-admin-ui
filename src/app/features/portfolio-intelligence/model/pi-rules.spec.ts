import { describe, expect, it } from 'vitest';

import type { AccountRuleSetView } from '../types/pi.types';
import {
  draftOf,
  isClockTime,
  isKnownZone,
  knownZones,
  linesOf,
  rulesBody,
  rulesDiff,
  rulesProblems,
} from './pi-rules';

const view = (over: Partial<AccountRuleSetView> = {}): AccountRuleSetView => ({
  id: 4,
  tradingAccountId: 7,
  version: 2,
  rules: {
    trailingLoss: null,
    dailyReset: { localTime: '17:00', zoneId: 'America/New_York' },
    maxDailyLossPct: 5,
    maxDailyLossAmount: null,
    dailyLossReference: 'StartOfDayBalance',
    maxTotalLossPct: 10,
    tradingWindows: [],
    weekendHoldingAllowed: null,
    undeclaredRules: ['news trading'],
    notes: [],
  },
  clockZoneId: 'America/New_York',
  source: 'Person',
  sourceRef: null,
  documentHash: 'h',
  effectiveFromUtc: '2026-12-20T00:00:00Z',
  supersededAtUtc: null,
  persisted: true,
  ...over,
});

describe('account rules editor model (mirrors AccountObjectiveService.ValidateRules)', () => {
  it('clock times are hh:mm or h:mm within a day', () => {
    for (const t of ['00:00', '9:30', '23:59']) expect(isClockTime(t), t).toBe(true);
    for (const t of ['24:00', '12:60', '1230', '', null, '7:5'])
      expect(isClockTime(t as string), String(t)).toBe(false);
  });

  it('zones: UTC in any case or a known zone id', () => {
    expect(isKnownZone('utc')).toBe(true);
    expect(isKnownZone('Europe/London')).toBe(true);
    expect(isKnownZone('Mars/Olympus')).toBe(false);
    expect(isKnownZone('  ')).toBe(false);
  });

  it('a valid draft has no problems; each engine rule is reported in place', () => {
    const d = draftOf(view());
    expect(rulesProblems(d)).toEqual([]);
    expect(rulesProblems(null)).toEqual([]);
    const bad = draftOf(view());
    bad.clockZoneId = 'Nowhere/Land';
    bad.rules.dailyReset = { localTime: '25:00', zoneId: '' };
    bad.rules.maxDailyLossPct = 101;
    bad.rules.maxTotalLossPct = -1;
    bad.rules.trailingLoss = { pct: 0, basis: 'Equity', mode: 'Trailing' };
    bad.rules.tradingWindows = [{ day: 'Monday', fromLocal: '8', toLocal: '17:00' }];
    const p = rulesProblems(bad);
    expect(p.some((x) => x.includes("Clock zone 'Nowhere/Land'"))).toBe(true);
    expect(p).toContain('Daily reset time must be HH:mm.');
    expect(p.some((x) => x.startsWith('Daily reset zone'))).toBe(true);
    expect(p).toContain('Max daily loss % must be in [0, 100].');
    expect(p).toContain('Max total loss % must be in [0, 100].');
    expect(p.some((x) => x.startsWith('Trailing loss needs'))).toBe(true);
    expect(p).toContain('Trading window 1: from and to must be HH:mm.');
  });

  it('bounds are inclusive like the engine: 0 and 100 pass, a trailing 100 passes', () => {
    const d = draftOf(view());
    d.rules.maxDailyLossPct = 0;
    d.rules.maxTotalLossPct = 100;
    d.rules.trailingLoss = { pct: 100, basis: 'Balance', mode: 'Static' };
    expect(rulesProblems(d)).toEqual([]);
    d.rules.trailingLoss = { pct: 10, basis: 'Margin', mode: 'Static' };
    expect(rulesProblems(d)).toHaveLength(1);
  });

  it('the diff lists only changed fields; undeclaring a rule says "not declared"', () => {
    const base = view();
    const d = draftOf(base);
    expect(rulesDiff(base, d)).toEqual([]);
    d.rules.maxDailyLossPct = null;
    d.rules.tradingWindows = [{ day: null, fromLocal: '08:00', toLocal: '17:00' }];
    const diff = rulesDiff(base, d);
    expect(diff).toEqual([
      { path: 'maxDailyLossPct', before: '5', after: 'not declared' },
      { path: 'tradingWindows', before: 'none', after: 'every day 08:00–17:00' },
    ]);
  });

  it('the body carries the version read, 0 when only the derived rule set exists, trimmed values and the reason', () => {
    const d = draftOf(view());
    d.clockZoneId = ' UTC ';
    expect(rulesBody(view(), d, ' Prop firm update ')).toMatchObject({
      clockZoneId: 'UTC',
      reason: 'Prop firm update',
      expectedVersion: 2,
    });
    expect(rulesBody(view({ persisted: false, version: 1 }), d, 'x').expectedVersion).toBe(0);
  });

  it('textarea lines', () => {
    expect(linesOf(' a \n\n b ')).toEqual(['a', 'b']);
  });

  it('the zone picker offers UTC first, then the browser zones sorted, each one accepted', () => {
    const z = knownZones();
    expect(z[0]).toBe('UTC');
    expect(z.filter((x) => x === 'UTC')).toHaveLength(1);
    const rest = z.slice(1);
    expect([...rest].sort()).toEqual(rest);
    for (const id of z.slice(0, 5)) expect(isKnownZone(id)).toBe(true);
  });
});
