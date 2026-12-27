import { describe, expect, it } from 'vitest';

import type { FreshnessReport } from '@features/research-studio/intelligence/types/ri.types';

import { sdViewsOf } from '../services/sd-activity.service';
import {
  SD_INSUFFICIENT_REASON,
  sdAllowance,
  sdCampaign,
  sdCatalogue,
  sdDesign,
  sdDesignDto,
  sdForecast,
  sdFreshness,
  sdSettings,
  sdSettingsOff,
  sdSettingsOn,
} from '../testing/sd-fixtures';
import { CAMPAIGN_OUTCOMES, REPORT_ACTIONS, type CampaignForecast } from '../types/sd.types';
import {
  insufficientEvidenceOf,
  spacedAction,
  SWITCHES,
  allowanceView,
  attemptState,
  campaignActions,
  capabilityOn,
  combinations,
  commissionProblems,
  confirmationNeedsCapture,
  copyBundle,
  designDifference,
  familyTree,
  findDef,
  forecastVerdict,
  historyBudget,
  isRejected,
  lockOf,
  moduleState,
  notFullySearched,
  outcomeState,
  parseSideBySide,
  rangeSize,
  remaining,
  replayable,
  spaceDocument,
  stageIndex,
  stopReason,
  whyUnavailable,
  exactWindow,
  windowFromDates,
  windowQuery,
  withBlock,
  withLock,
  type CommissionForm,
} from './sd-logic';

describe('module state — off is the primary state', () => {
  it('everything off (the shipped default) is "off" and lists all nine switches', () => {
    const m = moduleState(sdSettingsOff());
    expect(m.kind).toBe('off');
    if (m.kind === 'off') expect(m.off.length).toBe(SWITCHES.length);
  });
  it('a 503 without settings reads off, any other failure unknown — never on', () => {
    expect(moduleState(null, 'disabled').kind).toBe('off');
    expect(moduleState(null, 'error').kind).toBe('unknown');
  });
  it("on, paused, and a capability is the engine's EFFECTIVE value (platform AND organisation)", () => {
    expect(moduleState(sdSettingsOn()).kind).toBe('on');
    expect(moduleState(sdSettingsOn({ paused: true })).kind).toBe('paused');
    // The organisation's own value on is not enough while the platform has it off.
    expect(
      capabilityOn(
        sdSettings({ org: { enabled: true, campaignsEnabled: true } }),
        'campaignsEnabled',
      ),
    ).toBe(false);
    expect(capabilityOn(sdSettingsOn(), 'campaignsEnabled')).toBe(true);
    expect(capabilityOn(sdSettingsOn(), 'aiAssistedEnabled')).toBe(false); // organisation default off
  });
  it('off says whether the platform or the organisation is off', () => {
    const platformOff = moduleState(sdSettingsOff());
    expect(platformOff.kind === 'off' && platformOff.reason).toContain('platform');
    const orgOff = moduleState(sdSettingsOn({ org: { enabled: false } }));
    expect(orgOff.kind === 'off' && orgOff.reason).toContain('organisation');
  });
  it('confirmation needs exposure capture: off → true, on → false', () => {
    expect(confirmationNeedsCapture(sdSettingsOn())).toBe(true);
    expect(confirmationNeedsCapture(sdSettingsOn({ exposureCaptureEnabled: true }))).toBe(false);
    expect(confirmationNeedsCapture(null)).toBeNull();
  });
});

describe('states', () => {
  it('a rejection is information (info), a refusal for timing is bad, Interrupted is never a result', () => {
    expect(attemptState('RejectedScreening').tone).toBe('info');
    expect(attemptState('RefusedTiming').tone).toBe('bad');
    expect(outcomeState('ReturnedNoSurvivor').tone).toBe('info');
    expect(outcomeState('Interrupted').hint).toContain('Not fully searched');
    expect(outcomeState('Interrupted').hint).toContain('not a scientific result');
    expect(isRejected('CompileFailed')).toBe(true);
    expect(isRejected('Shortlisted')).toBe(false);
  });
  it('stage index walks the main path; Closed is off it', () => {
    expect(stageIndex('Commissioned')).toBe(0);
    expect(stageIndex('Observing')).toBe(7);
    expect(stageIndex('Closed')).toBe(-1);
  });
  it('stop reason: the RI-10 stop first, then a stopping outcome with its reason', () => {
    expect(stopReason(sdCampaign())).toBeNull();
    expect(
      stopReason(
        sdCampaign({
          stop: { situation: 'AlreadyAnswered', reason: 'finding #9', stoppedAtUtc: 'x' },
        }),
      )?.reason,
    ).toBe('finding #9');
    expect(
      stopReason(sdCampaign({ outcome: 'DeniedRevisit', outcomeReason: 'no new data' }))?.reason,
    ).toBe('no new data');
  });
});

describe('campaign actions', () => {
  it('without sd.campaign nothing is allowed and says why', () => {
    const a = campaignActions(sdCampaign(), false, sdSettingsOn());
    expect(a.pause.allowed).toBe(false);
    expect(a.pause.why).toContain('sd.campaign');
  });
  it('active: pause and cancel; paused: resume; cancelled: nothing but fork/replay', () => {
    const on = sdSettingsOn();
    const active = campaignActions(sdCampaign(), true, on);
    expect([active.pause.allowed, active.resume.allowed, active.cancel.allowed]).toEqual([
      true,
      false,
      true,
    ]);
    const paused = campaignActions(sdCampaign({ status: 'Paused' }), true, on);
    expect(paused.resume.allowed).toBe(true);
    const done = campaignActions(sdCampaign({ status: 'Cancelled' }), true, on);
    expect(done.cancel.allowed).toBe(false);
    expect(done.fork.allowed).toBe(true);
  });
  it('interrupted: can be resumed or cancelled until the campaign has ended, although the status stays the same', () => {
    const on = sdSettingsOn();
    const waiting = sdCampaign({ status: 'Interrupted' });
    expect(campaignActions(waiting, true, on).resume.allowed).toBe(true);
    expect(campaignActions(waiting, true, on).cancel.allowed).toBe(true);
    expect(notFullySearched(waiting)).toBeNull();
    const ended = sdCampaign({ status: 'Interrupted', outcome: 'Interrupted' });
    expect(campaignActions(ended, true, on).resume).toEqual({
      allowed: false,
      why: 'The campaign has ended and cannot be resumed.',
    });
    expect(campaignActions(ended, true, on).cancel).toEqual({
      allowed: false,
      why: 'The campaign has ended and cannot be cancelled.',
    });
    expect(notFullySearched(ended)!.text).toContain('no right to a second search');
  });
  it('stopping stays allowed while campaigns are switched off; resuming does not', () => {
    const a = campaignActions(sdCampaign({ status: 'Active' }), true, sdSettingsOff());
    expect(a.pause.allowed).toBe(true);
    const p = campaignActions(sdCampaign({ status: 'Paused' }), true, sdSettingsOff());
    expect(p.resume.allowed).toBe(false);
  });
  it("replay: only a campaign that ran and ended (the engine's rule)", () => {
    expect(campaignActions(sdCampaign(), true, sdSettingsOn()).replay.allowed).toBe(false);
    expect(replayable({ status: 'Completed', outcome: 'HandedOff' })).toBe(true);
    expect(replayable({ status: 'Stopped', outcome: 'StoppedBudget' })).toBe(true);
    expect(replayable({ status: 'Stopped', outcome: 'StoppedDuplicate' })).toBe(false);
    expect(replayable({ status: 'Stopped', outcome: 'DeniedRevisit' })).toBe(false);
    expect(replayable({ status: 'Cancelled', outcome: 'None' })).toBe(false);
  });
  it('a fork sends the sd-space/1 document, not the parsed record', () => {
    const doc = spaceDocument(sdCampaign().space.space);
    expect(doc).toMatchObject({
      template: 'range-breakout@1',
      parentDesignId: 30,
      locks: [{ blockId: 'entry.trigger', kind: 'Dependency' }],
      seedSchedule: { algorithm: 'splitmix64', root: 'sha256(designSpaceHash)' },
    });
    expect(doc).not.toHaveProperty('templateKey');
    expect(doc).not.toHaveProperty('seedAlgorithm');
  });
});

describe('remaining under the caps', () => {
  it('time is unknown without a start; compute and attempts are derived', () => {
    const r = remaining(sdCampaign({ createdAtUtc: '' }), Date.parse('2026-12-22T12:00:00Z'));
    expect(r.hoursLeft).toBeNull();
    expect(r.computeLeftSeconds).toBe(14400 - 3600);
    expect(r.attemptsLeft).toBe(180);
  });
  it('the nearest limit is the smallest share left', () => {
    const r = remaining(sdCampaign(), Date.parse('2026-12-22T17:00:00Z')); // 11 h of 12 elapsed
    expect(r.hoursLeft).toBeCloseTo(1, 5);
    expect(r.binding).toBe('time');
  });
});

describe('commission preflight — an ambiguous request stops before it is sent', () => {
  const base: CommissionForm = {
    startingPoint: 'Improve',
    questionId: '41',
    designRecordId: '12',
    mandateId: '5',
    parentStrategyId: '',
    designSpaceJson: JSON.stringify({
      schema: 'sd-space/1',
      symbol: 'EURUSD',
      chartTimeframe: 'H1',
      locks: [],
      allowed: {},
      methods: ['BaselineSimpleRule', 'Evolutionary'],
      caps: {
        maxAttempts: 240,
        maxPerFamily: 60,
        maxFamilies: 4,
        maxChallenges: 8,
        maxFinalists: 1,
        maxComputeSeconds: 14400,
        maxElapsedHours: 12,
        controlShare: 0.15,
        unrelatedShare: 0.1,
      },
      folds: { scheme: 'time-ordered', count: 5, embargoPct: 10 },
      seedSchedule: { algorithm: 'splitmix64', root: 'sha256(designSpaceHash)' },
    }),
    selectionRuleJson: JSON.stringify({ schema: 'sd-select/1' }),
  };
  it('Improve without the strategy to improve is refused with the reason', () => {
    expect(commissionProblems(base).join(' ')).toContain('strategy to improve');
    expect(commissionProblems({ ...base, parentStrategyId: '1209' })).toEqual([]);
  });
  it('bad JSON, missing schema and no market are each named', () => {
    const p = commissionProblems({
      ...base,
      parentStrategyId: '1',
      designSpaceJson: '{',
      selectionRuleJson: '{"schema":"x"}',
    });
    expect(p.join(' ')).toContain('not valid JSON');
    expect(p.join(' ')).toContain('sd-select/1');
  });
  it("the parser's required members are named (caps numbers, folds, seed schedule)", () => {
    const p = commissionProblems({
      ...base,
      parentStrategyId: '1',
      designSpaceJson: JSON.stringify({
        schema: 'sd-space/1',
        symbol: 'EURUSD',
        chartTimeframe: 'H1',
        allowed: {},
        methods: ['Evolutionary'],
        caps: { maxAttempts: null },
        folds: { scheme: 'time-ordered', count: null, embargoPct: null },
      }),
    }).join(' ');
    expect(p).toContain('maxAttempts');
    expect(p).toContain('"count"');
    expect(p).toContain('seedSchedule');
  });
  it('development windows mirror the engine: both dates, end after start, at most 3,660 days', () => {
    expect(windowFromDates('', '')).toEqual({ problem: expect.stringContaining('both dates') });
    expect(windowFromDates('2025-01-02', '2025-01-01')).toEqual({
      problem: expect.stringContaining('end after'),
    });
    expect(windowFromDates('2010-01-01', '2025-01-01')).toEqual({
      problem: expect.stringContaining('3,660'),
    });
    expect(windowFromDates('2024-01-01', '2025-01-01')).toEqual({
      fromUtc: '2024-01-01T00:00:00.000Z',
      toUtc: '2025-01-01T00:00:00.000Z',
    });
  });
  it('a link carries days for whole days and exact times otherwise, and reads them back', () => {
    const days = { fromUtc: '2024-01-01T00:00:00Z', toUtc: '2025-01-01T00:00:00Z' };
    const hours = { fromUtc: '2024-01-01T07:00:00Z', toUtc: '2025-01-01T22:00:00Z' };
    expect(windowQuery(days)).toEqual({ from: '2024-01-01', to: '2025-01-01' });
    expect(windowQuery(hours)).toEqual({ from: hours.fromUtc, to: hours.toUtc });
    expect(windowQuery(null)).toEqual({});
    expect(exactWindow('2024-01-01', '2025-01-01')).toBeNull();
    expect(exactWindow(null, 'soon')).toBeNull();
    expect(exactWindow(hours.toUtc, hours.fromUtc)).toBeNull();
    expect(exactWindow(hours.fromUtc, hours.toUtc)).toEqual({
      fromUtc: '2024-01-01T07:00:00.000Z',
      toUtc: '2025-01-01T22:00:00.000Z',
    });
  });
});

describe('builder', () => {
  it('lock choices: a new design, parameter-level locks kept', () => {
    const d = sdDesign();
    expect(lockOf(d, 'entry.trigger')).toBe('Dependency');
    const pinned = withLock(d, 'exit.target', 'Semantic');
    expect(lockOf(pinned, 'exit.target')).toBe('Semantic');
    expect(lockOf(d, 'exit.target')).toBe('none');
    expect(lockOf(withLock(pinned, 'exit.target', 'none'), 'exit.target')).toBe('none');
  });
  it('a block swap resets parameters to the catalogue defaults (no number chosen)', () => {
    const def = findDef(sdCatalogue(), 'exit.time@1')!;
    const d = withBlock(sdDesign(), 'exit.target', def);
    const b = d.blocks.find((x) => x.id === 'exit.target')!;
    expect(b.catalogueKey).toBe('exit.time@1');
    expect(b.parameters).toEqual([
      expect.objectContaining({ id: 'exit.target.bars', value: null }),
    ]);
  });
  it('why unavailable: the engine answer wins; else the catalogue incompatibility with its reason', () => {
    const cat = sdCatalogue();
    const trailing = findDef(cat, 'exit.trailing@1')!;
    const slot = sdDesign().blocks.find((b) => b.id === 'exit.target')!;
    const derived = whyUnavailable(sdDesignDto(), sdDesign(), slot, trailing, cat);
    expect(derived.source).toBe('catalogue');
    expect(derived.reasons[0]).toContain('bar-count time limit');
    const engine = whyUnavailable(
      sdDesignDto({
        unavailable: [{ slotId: 'exit.target', key: 'exit.time@1', reasons: ['engine says no'] }],
      }),
      sdDesign(),
      slot,
      findDef(cat, 'exit.time@1')!,
      cat,
    );
    expect(engine).toEqual({ reasons: ['engine says no'], source: 'engine' });
  });
  it('combinations: product of unlocked searchable ranges; locking removes factors', () => {
    expect(rangeSize({ min: 10, max: 40, step: 5, default: 20 })).toBe(7);
    const c = combinations(sdDesign());
    // setup 7 × stop 6 × target 5 × time 6 (trigger locked, sizing fixed)
    expect(c.total).toBe(7 * 6 * 5 * 6);
    expect(combinations(withLock(sdDesign(), 'setup.range', 'Dependency')).total).toBe(6 * 5 * 6);
  });
  it('rule difference names replaced blocks, parameter changes and lock changes', () => {
    const a = sdDesign();
    const b = withLock(
      withBlock(a, 'exit.target', findDef(sdCatalogue(), 'exit.time@1')!),
      'setup.range',
      'Semantic',
    );
    const diff = designDifference(a, b);
    expect(diff.map((x) => x.change).sort()).toEqual(['lock', 'replaced']);
  });
  it('side-by-side JSON: an array or {rows}; anything else is unavailable (null), never guessed', () => {
    expect(parseSideBySide('[{"left":null,"right":null}]')).toHaveLength(1);
    expect(parseSideBySide('{"rows":[]}')).toEqual([]);
    expect(parseSideBySide('{"x":1}')).toBeNull();
    expect(parseSideBySide('nope')).toBeNull();
  });
  it('copy bundle carries the exact source with its hashes and the manifest digest once downloaded', () => {
    const t = copyBundle(sdDesignDto(), 'abc');
    expect(t).toContain('//@version=6');
    expect(t).toContain('manifest sha256 abc');
    expect(copyBundle(sdDesignDto(), null)).toContain('X-Manifest-SHA256');
  });
});

describe('budgets', () => {
  it('history budget from the freshness months: unspent, spend rate per 30 days and runway', () => {
    const h = historyBudget(
      sdFreshness() as unknown as FreshnessReport,
      Date.parse('2026-12-22T12:00:00Z'),
    );
    expect(h).toMatchObject({
      months: 6,
      untouched: 3,
      developmentUsed: 2,
      spent: 1,
      unspent: 5,
      spentLast90Days: 1,
    });
    expect(h.ratePer30Days).toBeCloseTo(1 / 3, 5);
    expect(h.runwayDays).toBe(450);
  });
  it('no recent spend → runway not limited (null), never 0', () => {
    const h = historyBudget(
      sdFreshness() as unknown as FreshnessReport,
      Date.parse('2027-12-22T12:00:00Z'),
    );
    expect(h.runwayDays).toBeNull();
  });
  it('allowance shares and a zero limit reads unknown', () => {
    const v = allowanceView(sdAllowance());
    expect(v.todayUsedPct).toBeCloseTo(37.5, 5);
    expect(v.tone).toBe('ok');
    expect(allowanceView(sdAllowance({ dailyLimitSeconds: 0 })).todayUsedPct).toBeNull();
    expect(allowanceView(sdAllowance({ usedMonthSeconds: 144000 })).tone).toBe('bad');
  });
});

describe('forecast', () => {
  it('matured: inside the range, and against leaving things alone', () => {
    const v = forecastVerdict(sdForecast() as CampaignForecast, Date.parse('2026-12-22T12:00:00Z'));
    expect(v.withinRange).toBe(true);
    expect(v.versusUnchanged).toBeCloseTo(0.2, 5);
    expect(v.sentence).toContain('did better than leaving things alone');
  });
  it('before the horizon nothing is judged; indeterminate is its own state', () => {
    const f: CampaignForecast = {
      ...(sdForecast() as CampaignForecast),
      status: 'Pending',
      actual: null,
      horizonUtc: '2027-01-01T00:00:00Z',
    };
    expect(forecastVerdict(f, Date.parse('2026-12-22T00:00:00Z')).state.label).toBe(
      'Before the horizon',
    );
    expect(forecastVerdict({ ...f, status: 'Indeterminate' }, 0).state.label).toBe('Indeterminate');
  });
});

describe('families and realtime', () => {
  it('the tree puts children under parents; unknown parents are roots; a cycle does not hang', () => {
    const t = familyTree([
      { id: 3, parentFamilyIds: [1] },
      { id: 1, parentFamilyIds: [] },
      { id: 2, parentFamilyIds: [1] },
      { id: 9, parentFamilyIds: [77] },
      { id: 5, parentFamilyIds: [6] },
      { id: 6, parentFamilyIds: [5] },
    ]);
    expect(t.map((n) => [n.family.id, n.depth])).toEqual([
      [1, 0],
      [2, 1],
      [3, 1],
      [9, 0],
      [5, 0],
      [6, 1],
    ]);
  });
  it('event kinds map to the views they concern; an unknown sd. kind re-reads everything', () => {
    expect(sdViewsOf('sd.attempts.progress')).toEqual(['campaign', 'search']);
    expect(sdViewsOf('sd.settings.changed')).toContain('settings');
    expect(sdViewsOf('sd.handoff.created')).toContain('result');
    expect(sdViewsOf('sd.new.thing').length).toBe(7);
  });
});

describe('sd-evidence/1 — InsufficientEvidence (engine K8)', () => {
  it('a neutral "Insufficient evidence", never success-toned; the Defer action has its headline', () => {
    const st = outcomeState('InsufficientEvidence');
    expect(st.label).toBe('Insufficient evidence');
    expect(st.tone).toBe('neutral');
    expect(st.hint).toContain('never a pass');
    expect(CAMPAIGN_OUTCOMES).toContain('InsufficientEvidence');
    expect(REPORT_ACTIONS).toContain('Defer');
    expect(spacedAction('Defer')).toBe('Defer: the evidence was too thin to judge');
  });

  it("reads the missing evidence and the search's own end from the engine record", () => {
    expect(insufficientEvidenceOf('InsufficientEvidence', SD_INSUFFICIENT_REASON)).toEqual({
      missing: [
        'PI-2 comparison #12 alternative 2: 4 independent episode(s) against Keep (at least 10 needed for a verdict) — next observation: 6 more episodes',
        'attempt 31: the account path cannot be reconstructed',
      ],
      searchEnd: 'ReturnedNoSurvivor: no candidate survived the registered rule',
    });
    expect(insufficientEvidenceOf('InsufficientEvidence', 'no recognisable form')).toEqual({
      missing: [],
      searchEnd: null,
    });
    expect(insufficientEvidenceOf('InsufficientEvidence', null)).toEqual({
      missing: [],
      searchEnd: null,
    });
    expect(insufficientEvidenceOf('ReturnedNoSurvivor', SD_INSUFFICIENT_REASON)).toBeNull();
  });
});
