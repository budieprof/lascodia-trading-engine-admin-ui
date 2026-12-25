import { HttpErrorResponse } from '@angular/common/http';
import { convertToParamMap } from '@angular/router';
import { describe, expect, it } from 'vitest';

import { labCalibration, labSettingsOff, labSettingsOn, labTrials } from '../testing/lab-fixtures';
import {
  coalitionsOption,
  coalitionsTable,
  decisionOption,
  recoveryOption,
  recoveryTable,
  sharesOption,
  sharesTable,
} from './lab-charts';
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
  minimumRecovered,
  noDecisionReason,
  nullPointState,
  nullsToBound,
  outcomeState,
  plural,
  projectedEffective,
  r3,
  refRoute,
  refText,
  spaced,
  subjectLink,
  wilsonUpper,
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

  it("projects each switch's EFFECTIVE value after the change (the platform and the master still decide)", () => {
    const off = settingsOf(labSettingsOff());
    const d = draftOf(off);
    d.switches.enabled = true;
    expect(projectedEffective(off, d, 'enabled')).toEqual({
      on: false,
      why: 'stays off: off on the platform (master)',
    });
    const on = settingsOf(labSettingsOn());
    const d2 = draftOf(on);
    expect(projectedEffective(on, d2, 'calibrationEnabled').on).toBe(true);
    d2.switches.enabled = false;
    expect(projectedEffective(on, d2, 'calibrationEnabled').why).toBe(
      'stays off: the laboratory is off',
    );
    const noPlatform = settingsOf(labSettingsOn({ platform: { calibrationEnabled: false } }));
    expect(projectedEffective(noPlatform, draftOf(noPlatform), 'calibrationEnabled').why).toBe(
      'stays off: off on the platform',
    );
  });

  it("reasons are 5–500 characters (the engine's limit)", () => {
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
    expect(outcomeState(null, 'SomeNewOutcome').label).toBe('Some new outcome');
    // A terminal investigation without an outcome never reads "yet".
    expect(outcomeState(null, null, 'Refused').label).toBe('No outcome (refused)');
    expect(outcomeState(null, null, 'Interrupted').label).toBe('No outcome (interrupted)');
    expect(noDecisionReason('Refused')).toBe('None — refused before any trial.');
    expect(noDecisionReason('Running')).toBeNull();
    expect(spaced('CostSurvival')).toBe('Cost survival');
    expect(refRoute('question:41')).toEqual(['/research-studio/intelligence/questions', 41]);
    expect(refRoute('finding:77')).toEqual(['/research-studio/intelligence/findings', 77]);
    expect(refRoute('execution')).toBeNull();
    expect(refText('question:41')).toBe('Question #41');
    expect(subjectLink('CalibrationRun', 3)).toEqual({
      label: 'Calibration run #3',
      route: ['/research-studio/lab/calibrations', 3],
    });
    expect(subjectLink('Attempt', 905)).toEqual({ label: 'Discovery attempt #905', route: null });
    expect(plural(1, 'active investigation')).toBe('1 active investigation');
    expect(plural(3, 'active investigation')).toBe('3 active investigations');
    expect(r3(-0.0405)).toBe('−0.041 R');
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
    ).toEqual(['spread', '−0.100 R', '−0.200 R to 0.000 R', 'not recorded']);
    const co = (mask: number, present: string[], value: number | null) => ({
      mask,
      present,
      designId: 1,
      value,
      trades: null,
      trialId: 9,
      replayed: false,
    });
    const t = coalitionsTable([co(0, [], 0.2), co(3, ['a', 'b'], -0.04), co(1, ['a'], 0.2061)], 2);
    expect(t.columns[0]).toBe('Realistic steps');
    expect(t.rows.map((r) => r[0])).toEqual(['idealised', 'realistic', 'a']);
    // One precision for every value.
    expect(t.rows.map((r) => r[2])).toEqual(['0.200 R', '−0.040 R', '0.206 R']);
    // The chart: sorted by value, idealised and realistic in their own series, a missing value left out.
    const opt = coalitionsOption(
      [co(0, [], 0.2), co(3, ['a', 'b'], -0.04), co(1, ['a'], null)],
      2,
      false,
    ) as {
      xAxis: { data: string[] };
      series: { name: string; data: (number | null)[] }[];
    };
    expect(opt.xAxis.data).toEqual(['realistic', 'idealised']);
    expect(opt.series.find((x) => x.name.startsWith('Idealised'))!.data).toEqual([null, 0.2]);
  });

  it("shares chart: largest loss first (the table's order), a true minus on the axis, whiskers in the bar's colour", () => {
    const opt = sharesOption(
      [
        { player: 'exit', value: -0.002, minMarginal: -0.01, maxMarginal: 0.004, singleStep: null },
        {
          player: 'spread',
          value: -0.178,
          minMarginal: -0.2,
          maxMarginal: -0.15,
          singleStep: null,
        },
        { player: 'stop', value: 0.004, minMarginal: -0.01, maxMarginal: 0.02, singleStep: null },
      ],
      false,
    ) as unknown as {
      xAxis: { data: string[] };
      yAxis: { axisLabel: { formatter: (v: number) => string } };
      legend: { data: string[] };
    };
    expect(opt.xAxis.data).toEqual(['spread', 'exit', 'stop']);
    expect(opt.yAxis.axisLabel.formatter(-0.1)).toBe('−0.1');
    expect(opt.legend.data).toEqual(['Shapley share (R)']);
  });

  it('decision chart: both intervals and a dashed line at the minimum gain', () => {
    const opt = decisionOption(
      { estimate: 0.21, low: 0.09, high: 0.33 },
      { estimate: -0.04, low: -0.15, high: 0.02 },
      0.05,
      false,
    ) as unknown as {
      xAxis: { data: string[] };
      series: { type: string; data: unknown[]; markLine?: { data: { yAxis: number }[] } }[];
    };
    expect(opt.xAxis.data).toEqual(['Idealised', 'Realistic']);
    expect(opt.series[0].markLine!.data[0].yAxis).toBe(0.05);
    expect(opt.series[1].data).toEqual([
      ['Idealised', 0.09, 0.33, null],
      ['Realistic', -0.15, 0.02, null],
    ]);
    const noGain = decisionOption(null, null, null, false) as unknown as {
      series: { markLine?: unknown }[];
    };
    expect(noGain.series[0].markLine).toBeUndefined();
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
    expect(nullPointState(bad, 0.05).label).toBe('3 of 20 admitted · ≤ 36 % at 95 % · above 5 %');
    // 0 of 20 cannot place the rate under 5 %: the Wilson upper bound is ~16 % — never a green chip.
    const zero = nullPointState(good, 0.05);
    expect(zero.tone).toBe('warn');
    expect(zero.label).toBe('0 of 20 admitted · ≤ 16 % at 95 % · too few nulls to tell');
    expect(zero.hint).toContain('point-rate check');
    // Enough nulls: even the bound is under the bar.
    const many = nullPointState(
      { ...good, admitted: { positive: 0, n: 80, rate: 0, low: null, high: null } },
      0.05,
    );
    expect(many.tone).toBe('ok');
    expect(many.label).toBe('0 of 80 admitted · ≤ 5 % at 95 % · under 5 %');
    expect(wilsonUpper(0, 20)).toBeCloseTo(0.161, 3);
    expect(nullsToBound(0.05)).toBe(73);
    // No bar sent: the numbers in a neutral tone, never a guessed bar.
    expect(nullPointState(good, null).tone).toBe('neutral');
    expect(nullPointState(good, null).hint).toContain('not sent');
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
    // A value axis in pips: each point is [strength, % recovered].
    expect((lines[0].data[0] as unknown[])[0]).toBe(2);
    const full = opt as unknown as {
      xAxis: { type: string };
      legend: { data: string[]; top?: unknown };
      series: { name: string; type: string; lineStyle?: { color: string }; renderItem?: unknown }[];
    };
    expect(full.xAxis.type).toBe('value');
    // The legend lists the lines only, on top (clear of the axis labels).
    expect(full.legend.data).toEqual(['40 episodes', '100 episodes', '250 episodes']);
    expect(full.legend.top).toBe(0);
    // Each interval's whiskers are drawn in its own line's colour.
    const intervals = full.series.filter((s) => s.type === 'custom');
    intervals.forEach((iv, i) => {
      const line = full.series.filter((s) => s.type === 'line')[i];
      const drawn = (
        iv.renderItem as (
          p: unknown,
          api: unknown,
        ) => { children: { style: { stroke?: string } }[] }
      )(null, { value: (j: number) => [2, 10, 20, null][j], coord: () => [0, 0] });
      expect(drawn.children[0].style.stroke).toBe(line.lineStyle!.color);
    });
    const missing = recoveryOption({ ...p, cells: [] }, 10, c.strengths, c.episodes, false) as {
      series: { type: string; data: unknown[] }[];
    };
    expect(missing.series.filter((s) => s.type === 'line')[0].data).toEqual([
      [2, null],
      [4, null],
      [8, null],
      [12, null],
    ]);
    expect(recoveryTable(p, 10).rows).toHaveLength(12);
    // The comparison a researcher reads it for: the smallest strength recovered ≥ 80 % per episodes × k.
    const mde = minimumRecovered(p.cells, c.episodes, c.variants, 0.8);
    expect(mde).toHaveLength(9);
    expect(mde.find((m) => m.episodes === 250 && m.variants === 1)!.strength).toBe(4);
    expect(mde.find((m) => m.episodes === 40 && m.variants === 50)!.strength).toBe(null);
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
