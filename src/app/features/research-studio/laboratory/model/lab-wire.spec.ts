import { describe, expect, it } from 'vitest';

import {
  labAttribution,
  labCalibration,
  labCoalitionsDto,
  labInvestigation,
  labExhaustedSummary,
  labRunningSummary,
  labSettingsOff,
  labSettingsOn,
  labSummary,
  labSyntheticSetSummaries,
  labSyntheticSets,
  labTrials,
} from '../testing/lab-fixtures';
import {
  coalitionListOf,
  docFactsOf,
  attributionOf,
  calibrationOf,
  counterEvidenceOf,
  duplicateCheckOf,
  investigationOf,
  investigationSummaryOf,
  jsonOf,
  linksOf,
  numOf,
  pick,
  settingsOf,
  syntheticSetOf,
  trialOf,
} from './lab-wire';

describe('lab-wire — defensive reading of the provisional contract', () => {
  it('JSON columns: objects pass, JSON text parses, junk is null (never a guess)', () => {
    expect(jsonOf({ a: 1 })).toEqual({ a: 1 });
    expect(jsonOf('{"a":1}')).toEqual({ a: 1 });
    expect(jsonOf('not json')).toBeNull();
    expect(jsonOf('')).toBeNull();
    expect(jsonOf(42)).toBeNull();
  });

  it('members are read case-insensitively; decimals from numbers or strings', () => {
    expect(pick({ Shares: 1 }, 'shares')).toBe(1);
    expect(pick({ shares: 2 }, 'Shares')).toBe(2);
    expect(numOf('0.210000000000')).toBeCloseTo(0.21);
    expect(numOf('abc')).toBeNull();
    expect(numOf(Number.NaN)).toBeNull();
    expect(numOf(null)).toBeNull();
  });

  it('settings: organisation, platform and effective per switch; pause and the active bound', () => {
    expect(settingsOf(labSettingsOn()).maxActiveInvestigations).toBe(1);
    const s = settingsOf(labSettingsOn({ organisationPaused: true }));
    expect(s.effective.enabled).toBe(true);
    expect(s.platform.autoAttributeOnNoSurvivor).toBe(true);
    expect(s.organisation.autoAttributeOnNoSurvivor).toBe(false);
    expect(s.paused).toBe(true);
    expect(s.version).toBe(3);
    const off = settingsOf({ tenantId: 1 });
    expect(off.effective.enabled).toBeNull();
    expect(off.platformEnabled).toBeNull();
    expect(settingsOf(labSettingsOff()).effective.calibrationEnabled).toBe(false);
  });

  it('summary: the engine budget and prior states (an exhausted mandate is never "available"); unknown names are not guessed', () => {
    const r = investigationSummaryOf(labRunningSummary());
    expect(r.outcome).toBeNull();
    expect(r.outcomeRaw).toBeNull();
    expect(r.budgetState).toBe('Available');
    expect(r.closestPrior).toEqual({
      findingId: 77,
      summary: 'sd-eval/1 recovered 8-pip effects at 250 episodes',
      state: 'Fresh',
    });
    expect(investigationSummaryOf(labExhaustedSummary()).budgetState).toBe('Exhausted');
    expect(
      investigationSummaryOf({ ...labSummary(), closestPriorState: 'Duplicate' }).closestPrior
        .state,
    ).toBe('Duplicate');
    expect(investigationSummaryOf(labSummary()).budgetState).toBe('Available');
    expect(investigationSummaryOf(labSummary()).closestPrior.state).toBe('Fresh');
    expect(
      investigationSummaryOf({ ...labSummary(), budgetState: 'mandateinactive' }).budgetState,
    ).toBe('MandateInactive');
    expect(
      investigationSummaryOf({ ...labSummary(), budgetState: 'linked' }).budgetState,
    ).toBeNull();
    expect(
      investigationSummaryOf({ ...labRunningSummary(), outcome: 'SomethingNew' }).outcomeRaw,
    ).toBe('SomethingNew');
    const bare = investigationSummaryOf({ investigationId: 1, kind: 'X', status: 'Queued' });
    expect(bare.trialCount).toBeNull();
    expect(bare.budgetState).toBeNull();
    expect(bare.closestPrior.state).toBeNull();
  });

  it('detail: the stored documents as LW-F writes them; links fall back to none without an id', () => {
    const i = investigationOf(labInvestigation());
    expect(i.counterEvidence).toEqual({
      claim: 'Predictive but uneconomic: costs eat the effect.',
      against: 'With spread at half the model the realistic value would clear the minimum gain.',
      details: ['Spread share is 71% of the total change', 'Only 46 independent episodes'],
    });
    expect(i.duplicateCheck).toMatchObject({ fresh: true, duplicateOf: null });
    expect(i.duplicateCheck?.considered[0]).toEqual({
      key: 'finding:77',
      source: 'memory',
      duplicate: false,
      verdict: 'a different session window',
    });
    // lab-outcome/1 nests the facts under `facts`; the rule and rule-set version sit beside them.
    expect(i.outcomeFacts?.idealised).toEqual({ estimate: 0.21, low: 0.09, high: 0.33 });
    expect(i.outcomeFacts?.minimumUsefulGain).toBe(0.05);
    expect(i.outcomeFacts).toMatchObject({
      independentEpisodes: 46,
      minimumEpisodes: 30,
      operational: null,
      largestCostStep: 'spread',
      lossStage: 'CostSurvival',
      missing: [],
      rule: 'idealised interval above the minimum gain, realistic below it',
      rules: 'lab-outcome-rules/1',
    });
    expect(i.stop).toEqual({ id: 301, state: 'linked' });
    expect(i.attributionIds).toEqual([7]);
    const bare = investigationOf({ investigationId: 2, kind: 'Calibration', status: 'Queued' });
    expect(bare.stop.state).toBe('none');
    expect(bare.counterEvidence).toBeNull();
    expect(
      investigationOf({ ...labInvestigation(), findingState: 'withheld', findingId: null }).finding
        .state,
    ).toBe('withheld');
  });

  it('counter-evidence { claim, against, details } and the duplicate check { fresh, duplicateOf }', () => {
    expect(counterEvidenceOf({ claim: 'c', against: 'a', details: ['d'] })).toEqual({
      claim: 'c',
      against: 'a',
      details: ['d'],
    });
    expect(counterEvidenceOf({ schema: 'lab-counter-evidence/1' })).toBeNull();
    expect(
      duplicateCheckOf({ fresh: false, duplicateOf: 'finding:3', reason: 'same test' }),
    ).toEqual({
      fresh: false,
      duplicateOf: 'finding:3',
      reason: 'same test',
      considered: [],
    });
  });

  it('trials: keyed by id; variants read as text; a failed evaluation is still a trial (a refusal is never listed)', () => {
    const all = labTrials().map(trialOf);
    expect(all).toHaveLength(64);
    const [a, b, failed] = all;
    expect(a.trialId).toBe(5001);
    expect(a.variant).toContain('mask 0');
    expect(a.variant).not.toContain('schema');
    expect(b.variant).toBe('mask 1');
    expect(all[63].variant).toBe('mask 63');
    expect(failed.trialId).toBe(5003);
    expect(failed.failure).toBe('The replay timed out after 600 s.');
    expect(failed.variant).toBe('mask 2');
    expect(failed.market).toBe('Real');
  });

  it('attribution: shares, residual, first loss, and a hidden section is hidden — never empty', () => {
    const a = attributionOf(labAttribution());
    expect(a.players.map((p) => p.id)).toContain('spread');
    expect(a.entryDelayBars).toBe(1);
    expect(a.shares).toHaveLength(6);
    expect(a.shares[0]).toEqual({
      player: 'spread',
      value: -0.178,
      minMarginal: -0.2,
      maxMarginal: -0.15,
      singleStep: -0.19,
    });
    expect(a.interactionResidual).toBe(0.019);
    expect(a.withinTolerance).toBe(true);
    expect(a.idealisedValue).toBeCloseTo(0.21);
    expect(a.firstLoss?.stage).toBe('CostSurvival');
    expect(a.firstLoss?.chain[0]).toEqual({
      label: 'Next entry blocked',
      atUtc: '2024-01-03T05:00:00Z',
      detail: 'position still open · net effect −0.05 R · opportunity sig-119',
    });
    expect(a.links.portfolioDivergence).toEqual({ state: 'hidden' });
    expect(a.links.executionChains).toEqual({ state: 'none' });
    expect(a.links.sdComparison.state).toBe('visible');
  });

  it('links: hidden can also come inside the links document', () => {
    const l = linksOf({
      ExecutionChains: { Chains: 2, ChainIds: [4, 5] },
      Hidden: ['crossInvestigation'],
    });
    expect(l.executionChains).toEqual({
      state: 'visible',
      value: expect.objectContaining({ chains: 2, chainIds: [4, 5] }),
    });
    expect(l.crossInvestigation).toEqual({ state: 'hidden' });
  });

  it('synthetic sets: answer-like fields never reach a page, even if sent', () => {
    const s = syntheticSetOf(labSyntheticSets()[0]);
    expect(s.syntheticSetId).toBe(3);
    expect(s.caseCount).toBe(2);
    expect(s.platform).toBe(true);
    // lab-synthetic-set/1: { schema, cases }; digests keyed by case id.
    expect(s.specs).toHaveLength(2);
    expect(s.specs[0].caseId).toBe('LC-0001');
    expect(s.specs[1].digest).toBe('d2d2d2d2d2d2');
    const keys = s.specs[0].fields.map(([k]) => k);
    expect(keys).toEqual(['symbol', 'timeframe', 'startUtc', 'bars', 'candles']);
    expect(keys).not.toContain('strengthPips');
    // an older array form is still read
    expect(
      syntheticSetOf({ id: 1, name: 'x', specs: [{ symbol: 'A' }], specDigests: ['d'] }).specs[0],
    ).toMatchObject({
      digest: 'd',
      fields: [['symbol', 'A']],
    });
  });

  it('calibration: the curve document per protocol with its grid and the 5% bar', () => {
    const c = calibrationOf(labCalibration());
    expect(c.protocols.map((p) => p.protocol)).toEqual(['sd-eval/1', 'sd-eval/2']);
    expect(c.protocols[0].cells).toHaveLength(36);
    expect(c.protocols[0].nulls).toHaveLength(9);
    expect(c.strengths).toEqual([2, 4, 8, 12]);
    expect(c.nullAdmissionBar).toBe(0.05);
    expect(c.protocols[0].nulls.find((n) => n.point === 'null-e40-k50')?.withinBar).toBe(false);
    expect(c.protocols[0].cells[0].strengthPips).toBe(2); // cellStrengthPips
    // before completion the run's grid is { schema, grid }
    const pending = calibrationOf({
      id: 9,
      status: 'Running',
      curve: null,
      grid: {
        schema: 'lab-calibration-grid/1',
        grid: { strengthsPips: [2, 4], episodes: [40], variants: [1, 10] },
      },
    });
    expect(pending.strengths).toEqual([2, 4]);
    expect(pending.variants).toEqual([1, 10]);
    expect(calibrationOf({ id: 9 }).protocols).toEqual([]);
    expect(calibrationOf({ id: 9 }).nullAdmissionBar).toBeNull();
  });

  it('LW-F shapes: id keys, the reopen document, sections with hidden flags, the coalitions envelope, evidence', () => {
    const inv = investigationOf(labInvestigation());
    expect(inv.investigationId).toBe(21);
    // ri-reopen/1 has no text field: labelled facts, schema apart, empty values dropped.
    expect(inv.reopen?.schema).toBe('ri-reopen/1');
    expect(inv.reopen?.facts).toEqual([
      ['Kind', 'FailedAdoption'],
      ['Touches', 'question:41'],
      ['Material dimensions', 'execution'],
      ['Assumption that could change the bound', 'the engine spread model'],
      ['Needs a valid mandate', 'yes'],
    ]);
    expect(
      docFactsOf({ schema: 'lab-recommendation/1', recommend: 'bounded campaign', mandateId: 5 })
        ?.facts,
    ).toEqual([
      ['Recommends', 'bounded campaign'],
      ['Mandate', '5'],
    ]);
    expect(docFactsOf(null)).toBeNull();
    const a = attributionOf(labAttribution());
    expect(a.links.portfolioDivergence).toEqual({ state: 'hidden' });
    expect(a.links.sdComparison.state).toBe('visible');
    expect(a.links.executionChains).toEqual({ state: 'none' });
    expect(
      linksOf({
        crossInvestigation: { hidden: false, content: { investigationId: 4, cause: 'Regime' } },
        executionChains: { hidden: true, hiddenReason: 'needs smx.read', content: null },
      }),
    ).toMatchObject({
      crossInvestigation: { state: 'visible', value: { investigationId: 4, cause: 'Regime' } },
      executionChains: { state: 'hidden' },
    });
    expect(coalitionListOf(labCoalitionsDto())).toHaveLength(64);
    expect(coalitionListOf([{ Mask: 3, Present: ['a'], Value: '0.1' }])[0]).toMatchObject({
      mask: 3,
      present: ['a'],
      value: 0.1,
    });
    const sum = syntheticSetOf(labSyntheticSetSummaries()[0]);
    expect(sum.specs).toEqual([]);
    expect(sum.caseCount).toBe(2);
    expect(sum.platform).toBe(true);
    const c = calibrationOf({
      ...labCalibration(),
      curveJson: null,
      evidenceLinks: { files: ['x.json'] },
    });
    expect(c.evaluations).toBe(9920);
    expect(c.setName).toBe('lab-calibration-grid-v1');
    expect(c.evidenceLinks).toEqual(['x.json']);
    expect(settingsOf({ paused: true }).paused).toBe(true);
  });
});
