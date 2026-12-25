import { HttpErrorResponse } from '@angular/common/http';
import { convertToParamMap } from '@angular/router';
import { describe, expect, it } from 'vitest';

import { labCalibration, labSettingsOff, labSettingsOn, labTrials } from '../testing/lab-fixtures';
import { coalitionsTable, recoveryOption, recoveryTable, sharesTable } from './lab-charts';
import { calibrationOf, settingsOf, trialOf } from './lab-wire';
import {
  LAB_VIEWS,
  activityKey,
  concerns,
  isLabKind,
  labViewsOf,
  NOT_SERVED_MESSAGE,
  OUTCOME_RULES,
  budgetState,
  budgetText,
  priorText,
  cancelBlock,
  computeText,
  draftOf,
  efficiencyState,
  filterOf,
  filterQuery,
  labEnvelope,
  labFailure,
  labReasonProblem,
  ledgerState,
  maskPlayers,
  moduleState,
  nullPointState,
  outcomeState,
  pct,
  rText,
  routeNotServed,
  settingsChange,
  settingsDiff,
  sharesByLoss,
  statusState,
  switchSource,
  writeOutcome,
} from './lab.logic';
import type { LabInvestigationSummary } from '../types/lab.types';

const ready = <T>(data: T) => ({ status: 'ready' as const, data, message: null });

describe('lab.logic — read states', () => {
  it('a plain 404 (no envelope) is "not available yet", distinct from -14', () => {
    const plain = new HttpErrorResponse({ status: 404, error: null });
    const enveloped = new HttpErrorResponse({
      status: 404,
      error: { status: false, responseCode: '-14', message: 'Not found' },
    });
    expect(routeNotServed(plain)).toBe(true);
    expect(routeNotServed(enveloped)).toBe(false);
    expect(labFailure(plain, 'investigation', 'x')).toEqual({
      status: 'unavailable',
      data: null,
      message: NOT_SERVED_MESSAGE,
    });
    const hidden = labFailure(enveloped, 'investigation', 'x');
    expect(hidden.status).toBe('notFound');
    expect(hidden.message).toBe('This investigation is hidden from you or does not exist.');
  });

  it('the envelope decides, not the transport: -14 hidden, -503 disabled, empty only after success', () => {
    expect(
      labEnvelope(
        { status: false, data: null, message: 'x', responseCode: '-14' },
        'attribution',
        'f',
      ).message,
    ).toBe('This attribution is hidden from you or does not exist.');
    expect(
      labEnvelope({ status: false, data: null, message: 'off', responseCode: '-503' }, 'a', 'f')
        .status,
    ).toBe('disabled');
    expect(
      labEnvelope({ status: true, data: [], message: null, responseCode: '00' }, 'a', 'f').status,
    ).toBe('empty');
    expect(new HttpErrorResponse({ status: 503 }).status).toBe(503);
    expect(
      labFailure(
        new HttpErrorResponse({ status: 503, error: { status: false, responseCode: '-503' } }),
        'a',
        'f',
      ).status,
    ).toBe('disabled');
  });
});

describe('lab.logic — module state and switches', () => {
  it('unavailable, off (the shipped state), paused, on with capabilities off', () => {
    expect(moduleState({ status: 'unavailable', data: null, message: 'm' }).kind).toBe(
      'unavailable',
    );
    expect(moduleState(ready(settingsOf(labSettingsOff()))).kind).toBe('off');
    expect(moduleState(ready(settingsOf(labSettingsOn({ organisationPaused: true })))).kind).toBe(
      'paused',
    );
    const on = moduleState(
      ready(settingsOf(labSettingsOn({ effective: { enabled: true, calibrationEnabled: false } }))),
    );
    expect(on.kind).toBe('on');
    expect(on.capabilitiesOff).toContain('calibrationEnabled');
    expect(on.capabilitiesOff).not.toContain('autoAttributeOnNoSurvivor');
    expect(moduleState({ status: 'forbidden', data: null, message: 'no' }).kind).toBe('unknown');
  });

  it('says where an effective value comes from', () => {
    const off = settingsOf(labSettingsOff());
    expect(switchSource(off, 'enabled')).toBe('off on the platform (master)');
    const org = settingsOf(
      labSettingsOn({
        attributionEnabled: false,
        effective: { enabled: true, attributionEnabled: false },
      }),
    );
    expect(switchSource(org, 'attributionEnabled')).toBe('off for this organisation');
    expect(switchSource(org, 'enabled')).toBe('on');
  });

  it('PUT settings sends ONLY the changed switches, the reason and the version read', () => {
    const s = settingsOf(labSettingsOn());
    const d = draftOf(s);
    expect(settingsChange(s, d, 'nothing')).toBeNull();
    d.switches.calibrationEnabled = false;
    d.paused = true;
    expect(settingsChange(s, d, '  incident 42  ')).toEqual({
      calibrationEnabled: false,
      paused: true,
      reason: 'incident 42',
      expectedVersion: 3,
    });
    expect(settingsDiff(s, d)).toEqual([
      'Calibration runs: on → off',
      'Pause the laboratory for this organisation: no investigation starts and no new evaluation begins',
    ]);
  });

  it('reasons are 5–500 characters (the engine\'s limit)', () => {
    expect(labReasonProblem('abc')).toContain('at least 5');
    expect(labReasonProblem('a valid reason')).toBeNull();
    expect(labReasonProblem('x'.repeat(501))).toContain('at most 500');
  });

  it('a write: -202-approval is pending, -409 a conflict, -503 off — none a failure', () => {
    expect(writeOutcome({ status: true, data: true, message: null, responseCode: '00' }).kind).toBe(
      'done',
    );
    expect(
      writeOutcome({ status: false, data: null, message: null, responseCode: '-202-approval' })
        .kind,
    ).toBe('pending');
    expect(
      writeOutcome({ status: false, data: null, message: null, responseCode: '-409' }).kind,
    ).toBe('conflict');
    expect(
      writeOutcome({ status: false, data: null, message: 'off', responseCode: '-503' }),
    ).toEqual({
      kind: 'off',
      text: 'off',
    });
    expect(
      writeOutcome({ status: true, data: false, message: 'Already ended', responseCode: '00' }),
    ).toEqual({
      kind: 'refused',
      text: 'Already ended',
    });
  });
});

describe('lab.logic — investigations', () => {
  it('outcomes are results with their own words; unresolved needs a look; none yet is neutral', () => {
    expect(outcomeState('WorthStrategyExperiment').tone).toBe('ok');
    expect(outcomeState('NoUsefulEffect').tone).toBe('info');
    expect(outcomeState('Unresolved').tone).toBe('warn');
    expect(outcomeState(null).label).toBe('No outcome yet');
    expect(outcomeState(null, 'Future').label).toBe('Future');
    expect(Object.keys(OUTCOME_RULES)).toHaveLength(4);
    expect(statusState('Interrupted').hint).toContain('not a scientific result');
  });

  it('cancel: live work only, lab.investigate only, never while the engine does not serve the lab', () => {
    expect(cancelBlock('Running', true, 'on')).toBeNull();
    expect(cancelBlock('Queued', true, 'off')).toBeNull();
    expect(cancelBlock('Completed', true, 'on')).toContain('nothing left to stop');
    expect(cancelBlock('Running', false, 'on')).toContain('lab.investigate');
    expect(cancelBlock('Running', true, 'unavailable')).toContain('does not serve');
  });

  it('budget and compute: the engine figures, hidden, or not sent — never 0 by default', () => {
    const base = {
      budgetState: 'Available',
      remainingTrials: 136,
      remainingComputeSeconds: 7200,
    } as LabInvestigationSummary;
    expect(budgetText(base)).toBe('136 trials · 2 h 00 min');
    expect(budgetText({ ...base, budgetState: 'Exhausted', remainingTrials: 0 })).toBe(
      'exhausted · 0 trials · 2 h 00 min left',
    );
    expect(budgetText({ ...base, budgetState: 'MandateInactive' })).toContain('mandate inactive');
    expect(budgetText({ ...base, budgetState: 'Unknown' })).toContain('cannot be read');
    expect(budgetText({ ...base, budgetState: null })).toBe('not sent');
    expect(budgetState({ ...base, budgetState: 'Exhausted' }).tone).toBe('warn');
    const prior = (
      state: LabInvestigationSummary['closestPrior']['state'],
      summary: string | null = null,
    ) => priorText({ findingId: null, summary, state });
    expect(prior('Fresh')).toBe('Fresh question — no precedent decides it');
    expect(prior('Duplicate', 'same window')).toBe('Duplicate — same window');
    expect(prior('None')).toBe('no check recorded');
    expect(prior(null)).toBe('not sent');
    expect(computeText(null)).toBe('not recorded');
    expect(computeText(42)).toBe('42 s');
    expect(computeText(200)).toBe('3 min 20 s');
  });

  it('filters round-trip through the URL', () => {
    const f = filterOf(convertToParamMap({ kind: 'Calibration', page: '3' }));
    expect(f).toEqual({ kind: 'Calibration', outcome: '', status: '', page: 3 });
    expect(filterQuery(f)).toEqual({ kind: 'Calibration', outcome: null, status: null, page: '3' });
    expect(filterOf(convertToParamMap({ page: '-2' })).page).toBe(1);
  });

  it('ledger: captured or awaiting backfill (a refusal records nothing and is never a row)', () => {
    const [a, b] = labTrials().map(trialOf);
    expect(ledgerState(a).label).toBe('Awaiting backfill');
    expect(ledgerState(b).label).toBe('Captured');
    expect(ledgerState({ ...a, ledgerState: null }).label).toBe('not sent');
  });
});

describe('lab.logic + lab-charts — attribution and calibration', () => {
  it('R values: a true minus, an explicit sign on changes, not recorded for null', () => {
    expect(rText(-0.178, true)).toBe('−0.178 R');
    expect(rText(0.019, true)).toBe('+0.019 R');
    expect(rText(null)).toBe('not recorded');
  });

  it('shares: largest loss first; masks map to the sorted players', () => {
    const s = sharesByLoss([
      { player: 'exit', value: -0.002 },
      { player: 'spread', value: -0.178 },
      { player: 'stop', value: 0.004 },
    ]);
    expect(s.map((x) => x.player)).toEqual(['spread', 'exit', 'stop']);
    expect(
      maskPlayers(0b10001, ['stop', 'spread', 'commission', 'entry', 'exit', 'slippage']),
    ).toEqual(['commission', 'spread']);
    expect(
      sharesTable([
        { player: 'spread', value: -0.1, minMarginal: -0.2, maxMarginal: 0, singleStep: null },
      ]).rows[0],
    ).toEqual(['spread', '−0.10 R', '−0.20 R', '0.00 R', 'not recorded']);
    expect(
      coalitionsTable([
        {
          mask: 0,
          present: [],
          designId: 1,
          value: 0.2,
          trades: null,
          trialId: 9,
          replayed: false,
        },
      ]).rows[0][1],
    ).toBe('none (idealised)');
  });

  it('efficiency: within tolerance, above it, or not recorded', () => {
    expect(efficiencyState(4e-13, 1e-9, null).tone).toBe('ok');
    expect(efficiencyState(2e-9, 1e-9, null).tone).toBe('bad');
    expect(efficiencyState(null, null, null).label).toBe('not recorded');
    expect(efficiencyState(2e-9, 1e-9, true).tone).toBe('ok');
  });

  it('null points: within the 5% bar, above it, too few nulls, not measured', () => {
    const c = calibrationOf(labCalibration());
    const bad = c.protocols[0].nulls.find((n) => n.point === 'null-e40-k50')!;
    const good = c.protocols[0].nulls.find((n) => n.point === 'null-e100-k1')!;
    expect(nullPointState(bad, 0.05).tone).toBe('bad');
    expect(nullPointState(bad, 0.05).label).toBe('3 of 20 admitted · above 5 %');
    expect(nullPointState(good, 0.05).tone).toBe('ok');
    expect(nullPointState({ ...good, admitted: { ...good.admitted, n: 12 } }, 0.05).tone).toBe(
      'warn',
    );
    expect(
      nullPointState(
        { ...good, admitted: { positive: null, n: 0, rate: null, low: null, high: null } },
        0.05,
      ).label,
    ).toBe('not measured');
    expect(pct(null)).toBe('—');
  });

  it('recovery chart: one line per episodes count for one k, values in %, gaps as null', () => {
    const c = calibrationOf(labCalibration());
    const p = c.protocols[1];
    const opt = recoveryOption(p, 10, c.strengths, c.episodes, false) as {
      series: { type: string; data: unknown[] }[];
    };
    const lines = opt.series.filter((s) => s.type === 'line');
    expect(lines).toHaveLength(3);
    expect(lines[0].data).toHaveLength(4);
    const missing = recoveryOption({ ...p, cells: [] }, 10, c.strengths, c.episodes, false) as {
      series: { type: string; data: unknown[] }[];
    };
    expect(missing.series.filter((s) => s.type === 'line')[0].data).toEqual([
      null,
      null,
      null,
      null,
    ]);
    expect(recoveryTable(p, 10).rows).toHaveLength(12);
  });
});

describe('lab.logic — realtime tickles (alphaLabActivity)', () => {
  it('lab.* kinds only; each kind maps to the views that re-read', () => {
    expect(isLabKind('lab.investigation.opened')).toBe(true);
    expect(isLabKind('sd.campaign.started')).toBe(false);
    expect(isLabKind(undefined)).toBe(false);
    expect(labViewsOf('lab.investigation.running')).toEqual([
      'investigations',
      'investigation',
      'trials',
    ]);
    expect(labViewsOf('lab.calibration.progress')).toEqual(['calibration']);
    expect(labViewsOf('lab.calibration.completed')).toContain('investigation');
    expect(labViewsOf('lab.attribution.completed')).toContain('attribution');
    expect(labViewsOf('lab.settings.changed')).toEqual(['settings', 'investigations']);
    expect(labViewsOf('lab.something.new')).toEqual(LAB_VIEWS);
  });

  it('redeliveries share the dedupeKey (else the event id); without either nothing is dropped', () => {
    expect(activityKey({ dedupeKey: 'k1', eventId: 9 })).toBe('d:k1');
    expect(activityKey({ eventId: 9 })).toBe('e:9');
    expect(activityKey({ kind: 'lab.x' })).toBeNull();
  });

  it('a push about another record of the same type is not ours; other types, polls and reconnects are', () => {
    const push = (subjectType: string, subjectId: number | null) => ({
      cause: 'push' as const,
      subjectType,
      subjectId,
      views: LAB_VIEWS,
    });
    expect(concerns(push('lab-investigation', 21), 'lab-investigation', 21)).toBe(true);
    expect(concerns(push('lab-investigation', 22), 'lab-investigation', 21)).toBe(false);
    expect(concerns(push('lab-attribution', 7), 'lab-investigation', 21)).toBe(true);
    expect(concerns(push('lab-investigation', null), 'lab-investigation', 21)).toBe(true);
    expect(concerns({ cause: 'poll', views: LAB_VIEWS }, 'lab-investigation', 21)).toBe(true);
  });
});
