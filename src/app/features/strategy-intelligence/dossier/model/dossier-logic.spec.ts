import { describe, expect, it } from 'vitest';

import {
  sdAdmission,
  sdAwaitingRetirement,
  sdBackfilledAdmission,
  sdRefusedRehabilitation,
  sdRehabilitation,
  sdDiscovery,
  sdRetirement,
} from '../testing/dossier-fixtures';
import {
  discoveryLinks,
  evidenceTradesOf,
  lineageTrialsOf,
  strategyLabel,
  unitFigure,
  countText,
  admissionVersions,
  hiddenMessage,
  rehabilitationFilterProblem,
  withHidden,
  canProposeFrom,
  checkFigures,
  checkOutcomeState,
  claimCounts,
  configDiff,
  kvRows,
  mandatoryState,
  monthsToJudge,
  readableTitle,
  rehabState,
  situationState,
  subjectLink,
  timelineRoute,
  checksOf,
  claimsOf,
  dossierViewsOf,
  eligibilityOf,
  emptyRehabilitation,
  envelopeOf,
  idsOf,
  isAwaiting,
  isStrategyKind,
  proposalOutcome,
  rehabilitationBody,
  rehabilitationProblems,
  regimeGateProblems,
  sessionFilterProblems,
  gateOverride,
  reopenOf,
  situationText,
  stringsOf,
  words,
} from './dossier-logic';

describe('SX-4 dossier model', () => {
  it('situations: the five plus insufficient evidence, worded; an undiagnosed review says so', () => {
    expect(situationText('MechanismFailed')).toBe('Mechanism failed');
    expect(situationText('InsufficientEvidence')).toBe('Insufficient evidence');
    expect(situationText(null)).toBe('not diagnosed yet');
    expect(words('AwaitingMandatoryResponse')).toBe('awaiting mandatory response');
    expect(isAwaiting(sdAwaitingRetirement())).toBe(true);
    expect(isAwaiting(sdRetirement())).toBe(false);
  });

  it('checks keep the contract order; numbers without a value read unknown', () => {
    const c = checksOf(sdRetirement().checks);
    expect(c.map((x) => x.id)).toEqual(['data', 'sample', 'range', 'execution', 'repeatedly']);
    // A number without a value reads unknown; the SX-5 divergence the check read is named beside it (UX gaps 2026-12-23).
    expect(c[3].numbers).toEqual([
      { key: 'excessRatio', value: 'unknown' },
      { key: 'divergenceId', value: '640' },
    ]);
    expect(checksOf(null)).toEqual([]);
  });

  it('claims, reopen triggers with their RI-10 stop, research stop ids', () => {
    expect(claimsOf(sdRetirement().claims).map((x) => x.status)).toEqual(['Failed', 'Survived']);
    const r = reopenOf(sdRetirement().reopenConditions);
    expect(r[0]).toMatchObject({
      kind: 'NewRegistration',
      stopRecordId: 7,
      subjects: ['question:41'],
    });
    expect(r[0].trigger.find((t) => t.key === 'schema')?.value).toBe('ri-reopen/1');
    expect(r[1].stopRecordId).toBeNull();
    expect(idsOf(sdRetirement().researchStopIds)).toEqual([7]);
    expect(idsOf('garbled')).toEqual([]);
  });

  it('the envelope basis arrives as a name (CG-X7); a None basis is not usable', () => {
    const e = envelopeOf({ ...sdAdmission(), envelopeBasis: '' })!;
    expect(e.basis).toBe('RegisteredPrediction'); // the document's own name
    expect(e.usable).toBe(true);
    expect(envelopeOf(sdAdmission())!.basis).toBe('RegisteredPrediction'); // the record's own name wins
    expect(envelopeOf(sdBackfilledAdmission())!.usable).toBe(false);
    expect(envelopeOf({ envelope: null, envelopeBasis: 'None' })).toBeNull();
    expect(stringsOf(sdAdmission().evidenceGaps)).toHaveLength(1);
  });

  it('a count the record does not carry is unknown with its reason, never 0', () => {
    expect(countText(240, 'evidence trades')).toBe('240 evidence trades');
    expect(countText(0, 'evidence trades')).toBe('0 evidence trades');
    expect(countText(null, 'evidence trades')).toBe('evidence trades unknown — not recorded');
    expect(countText(undefined, 'inherited trials', 'the trial count is not recorded')).toBe(
      'inherited trials unknown — the trial count is not recorded',
    );
  });

  it('admission versions newest first', () => {
    expect(
      admissionVersions([sdBackfilledAdmission(), sdAdmission()]).map((a) => a.version),
    ).toEqual([2, 1]);
  });

  it('eligibility and which reviews a rehabilitation can answer', () => {
    expect(eligibilityOf(sdRefusedRehabilitation().eligibility).map((x) => x.passed)).toEqual([
      true,
      false,
    ]);
    expect(eligibilityOf(sdRehabilitation().eligibility)).toHaveLength(4);
    expect(canProposeFrom(sdRetirement())).toBe(true);
    expect(canProposeFrom(sdAwaitingRetirement())).toBe(false);
    expect(canProposeFrom(sdRetirement({ situation: 'InsufficientEvidence' }))).toBe(false);
    expect(canProposeFrom(sdRetirement({ situation: 'WithinRegisteredRange' }))).toBe(false);
  });

  it('realtime: strategy.* kinds and the views they concern', () => {
    expect(isStrategyKind('strategy.retirementDiagnosed')).toBe(true);
    expect(isStrategyKind('execution.routed')).toBe(false);
    expect(dossierViewsOf('strategy.admissionRecorded')).toEqual([
      'status',
      'dossier',
      'admissions',
    ]);
    expect(dossierViewsOf('strategy.rehabilitationProgressed')).toContain('rehabilitations');
    expect(dossierViewsOf('strategy.somethingNew')).toHaveLength(5);
  });

  it('the proposal mirrors the validator; the body carries only what was given', () => {
    const d = emptyRehabilitation();
    expect(rehabilitationProblems(d)).toEqual([
      'Name the diagnosed retirement review (a positive id).',
      'State the new premise in at least 30 characters.',
      'Name what the premise changes (Mechanism, Scope, CorrectedData, ExecutionAssumptions, AccountContext).',
    ]);
    d.retirementRecordId = '501';
    d.premise = 'Gate the compression entry on the London session only.';
    d.changes = ['Scope'];
    d.timeframe = 'H2';
    d.parametersJson = '{bad';
    d.tradingAccountId = 'x';
    const p = rehabilitationProblems(d);
    expect(p).toContain('Timeframe must be M1, M5, M15, H1, H4 or D1.');
    expect(p).toContain('Parameters must be valid JSON (or empty: inherited).');
    expect(p).toContain('Trading account id is a positive whole number.');
    d.timeframe = 'h1';
    d.parametersJson = '';
    d.tradingAccountId = '';
    expect(rehabilitationProblems(d)).toEqual([]);
    expect(rehabilitationBody(d)).toEqual({
      retirementRecordId: 501,
      premise: 'Gate the compression entry on the London session only.',
      premiseChanges: ['Scope'],
      candidate: {
        symbol: null,
        timeframe: 'H1',
        parametersJson: null,
        scriptSource: null,
        scriptInputsJson: null,
        regimeGateJson: null,
        sessionFilterJson: null,
      },
      reconstructionBacktestRunId: null,
      prospectiveBacktestRunId: null,
      tradingAccountId: null,
      idempotencyKey: null,
    });
    d.timeframe = '';
    expect(rehabilitationBody(d).candidate).toBeNull();
    d.changes = ['Scope', 'Reactivate'];
    expect(rehabilitationProblems(d)).toContain('Unknown premise change.');
  });

  it('script, regime and session overrides mirror the engine gate rules; null inherits, {} removes, "" is never sent', () => {
    const d = emptyRehabilitation('501');
    d.premise = 'Gate the compression entry on the London session only.';
    d.changes = ['Scope'];
    expect(rehabilitationBody(d).candidate).toBeNull();

    d.scriptMode = 'replace';
    expect(rehabilitationProblems(d)).toContain(
      'Give the new script source, or keep the script inherited.',
    );
    d.scriptSource = '//@version=6\nstrategy("x")';
    d.scriptInputsJson = '[1]';
    expect(rehabilitationProblems(d)).toContain(
      'Script inputs must be a JSON object ({ "inputId": value }) — or empty: inherited.',
    );
    d.scriptInputsJson = '{"len": 14}';
    expect(rehabilitationProblems(d)).toEqual([]);

    d.regimeMode = 'replace';
    d.regimeGateJson = '';
    expect(rehabilitationProblems(d)).toContain(
      'Give the regime gate to send, or choose Inherited / Remove.',
    );
    d.regimeGateJson = '{"allowedRegime": ["Trending"]}';
    expect(rehabilitationProblems(d)[0]).toContain(
      'has none of the keys it reads (allowedRegimes)',
    );
    d.regimeGateJson = '{"allowedRegimes": ["trending", "Sideways"]}';
    expect(rehabilitationProblems(d)).toEqual([
      "allowedRegimes entry 'Sideways' is not one of Trending, Ranging, HighVolatility, LowVolatility, Crisis, Breakout.",
    ]);
    d.regimeGateJson =
      '{"allowedRegimes": ["Trending", "Breakout",]} // trailing comma and comment are read';
    expect(regimeGateProblems(d.regimeGateJson)).toEqual([]);

    d.sessionMode = 'replace';
    d.sessionFilterJson = '{"sessionStartUtc": "08:00"}';
    expect(sessionFilterProblems(d.sessionFilterJson)).toEqual([
      'A session window needs both sessionStartUtc and sessionEndUtc.',
    ]);
    expect(sessionFilterProblems('{"sessionStartUtc": "8", "sessionEndUtc": "08:00"}')).toEqual([
      "sessionStartUtc '8' is not a UTC time of day (HH:mm).",
    ]);
    expect(
      sessionFilterProblems('{"sessionStartUtc": "08:00", "sessionEndUtc": "08:00"}')[0],
    ).toContain('the window is empty');
    expect(sessionFilterProblems('{"newsEmbargoMinutesBefore": -5}')).toEqual([
      'newsEmbargoMinutesBefore -5 is negative.',
    ]);
    expect(sessionFilterProblems('[]')).toEqual([
      'The session filter must be a JSON object ({ … }).',
    ]);
    d.sessionFilterJson =
      '{"sessionStartUtc": "07:00", "sessionEndUtc": "16:00", "tradeWeekends": false}';
    expect(rehabilitationProblems(d)).toEqual([]);

    const c = rehabilitationBody(d).candidate!;
    expect(c.scriptSource).toBe('//@version=6\nstrategy("x")');
    expect(c.scriptInputsJson).toBe('{"len": 14}');
    expect(c.regimeGateJson).toBe(d.regimeGateJson.trim());
    expect(c.sessionFilterJson).toBe(d.sessionFilterJson);

    d.regimeMode = 'remove';
    d.sessionMode = 'inherit';
    d.scriptMode = 'inherit';
    const c2 = rehabilitationBody(d).candidate!;
    expect(c2.regimeGateJson).toBe('{}');
    expect(c2.sessionFilterJson).toBeNull();
    expect(c2.scriptSource).toBeNull();
    expect(gateOverride('replace', '   ')).toBeNull();
    expect(gateOverride('inherit', '{"allowedRegimes":["Crisis"]}')).toBeNull();
  });

  it('the answer: a new paused draft; a -11 refusal WITH its stored checks; -14 / pending', () => {
    const created = proposalOutcome({
      status: true,
      responseCode: '00',
      message: 'Candidate strategy #77 created (Draft, Paused): the full gate stack decides.',
      data: sdRehabilitation(),
    });
    expect(created.tone).toBe('ok');
    expect(created.row?.candidateStrategyId).toBe(77);
    const refused = proposalOutcome({
      status: false,
      responseCode: '-11',
      message: 'An identical configuration is a reactivation.',
      data: sdRefusedRehabilitation(),
    });
    // A refusal is a RESULT (kit: info, never red), with its stored checks.
    expect(refused.tone).toBe('info');
    expect(refused.kind).toBe('refused');
    expect(refused.row?.state).toBe('Refused');
    expect(
      proposalOutcome({
        status: false,
        responseCode: '-14',
        message: 'Retirement review not found',
        data: null,
      }).row,
    ).toBeNull();
    expect(proposalOutcome({ status: false, responseCode: '-14', message: 'x' })).toMatchObject({
      kind: 'hidden',
      tone: 'hidden',
    });
    expect(proposalOutcome({ status: false, responseCode: '-500', message: 'boom' }).tone).toBe(
      'bad',
    );
    expect(
      proposalOutcome({
        status: false,
        responseCode: '-202-approval',
        message: 'Sent for approval',
      }).tone,
    ).toBe('warn');
  });

  it('withheld records (CG-X6): -14 reads hidden from you or does not exist; other states unchanged', () => {
    expect(
      withHidden(
        { status: 'notFound', data: null, message: 'Rehabilitation not found' },
        'rehabilitation',
      ).message,
    ).toBe(hiddenMessage('rehabilitation'));
    expect(hiddenMessage('review')).toBe('This review is hidden from you or does not exist.');
    const forbidden = { status: 'forbidden' as const, data: null, message: 'no' };
    expect(withHidden(forbidden, 'review')).toBe(forbidden);
  });

  it('rehabilitation filters (CG-X8): retired strategy, retirement review and candidate ids are positive whole numbers', () => {
    expect(
      rehabilitationFilterProblem({ strategy: '', retirement: '501', candidate: '77' }),
    ).toBeNull();
    expect(rehabilitationFilterProblem({ strategy: '', retirement: 'x', candidate: '' })).toContain(
      'retirement review id',
    );
    expect(rehabilitationFilterProblem({ strategy: '', retirement: '', candidate: '0' })).toContain(
      'candidate strategy id',
    );
  });

  it('research kit v2: kit tones only — refusal info, insufficient evidence warn, abandoned neutral', () => {
    expect(situationState('MechanismFailed').tone).toBe('bad');
    expect(situationState('InsufficientEvidence').tone).toBe('warn');
    expect(situationState(null).label).toBe('Not diagnosed yet');
    expect(rehabState('Refused').tone).toBe('info');
    expect(rehabState('Abandoned').tone).toBe('neutral');
    expect(mandatoryState('Pending').tone).toBe('warn');
    expect(mandatoryState('NotRequired').tone).toBe('neutral');
    expect(checkOutcomeState('failed')).toMatchObject({ tone: 'bad', label: 'Failed' });
    expect(checkOutcomeState('not-applicable').tone).toBe('neutral');
  });

  it('check figures carry units and denominators; whole counts have no decimals; null is unknown', () => {
    const [data, sample, range, execution] = checksOf(sdRetirement().checks);
    expect(data.figures).toEqual([{ label: 'Feed corrections', value: '0 corrections' }]);
    expect(sample.figures).toEqual([
      { label: 'Trades', value: '80 of a minimum 60 trades' },
      { label: 'Independent days', value: '14 days' },
    ]);
    expect(range.figures[0].value).toBe('−0.04 R/trade vs registered 0.02 … 0.1 R/trade');
    expect(execution.figures).toEqual([
      { label: 'Excess cost ratio', value: 'unknown' },
      { label: 'Divergence id', value: '#640' },
    ]);
    expect(checkFigures({ widgetCount: 3 })).toEqual([{ label: 'Widget count', value: '3' }]);
  });

  it('envelope: months to judge is derived (minTradesToJudge ÷ tradesPerMonth); unknown stays unknown', () => {
    const e = envelopeOf(sdAdmission())!;
    expect(e.evidenceTrades).toBe(240);
    expect(monthsToJudge(e)).toBe(5);
    const none = envelopeOf(sdBackfilledAdmission())!;
    expect(none.evidenceTrades).toBeNull(); // never 0
    expect(monthsToJudge(none)).toBeNull();
  });

  it('stored documents become labelled rows with record links; reopen subjects link', () => {
    const rows = kvRows(sdAdmission().evidence);
    expect(rows[0]).toMatchObject({ label: 'Backtest run id', text: '88' });
    expect(rows[0].links).toEqual([{ label: 'Backtest run #88', route: ['/backtests', 88] }]);
    const funding = kvRows(sdAdmission().funding);
    expect(funding.find((r) => r.label === 'Accounts')!.links[0].route).toEqual([
      '/trading-accounts',
      7,
    ]);
    expect(kvRows(sdRetirement().mandatoryResponseDetail)[1].text).toContain('UTC');
    expect(subjectLink('question:41').route).toEqual([
      '/research-studio/intelligence/questions',
      41,
    ]);
    expect(subjectLink('strategy:42').route).toEqual([
      '/strategy-intelligence/dossier/strategies',
      42,
    ]);
    expect(subjectLink('garbled').route).toBeNull();
  });

  it('timeline entries link to their record; raw enum names in titles read as words', () => {
    expect(timelineRoute({ kind: 'diagnosis', id: 501 })).toEqual([
      '/strategy-intelligence/dossier',
      'retirements',
      501,
    ]);
    expect(timelineRoute({ kind: 'other', id: 1 })).toBeNull();
    expect(readableTitle('MechanismFailed → FollowRetirementRules: x')).toBe(
      'Mechanism failed → Follow retirement rules: x',
    );
  });

  it('claims counted from what was sent; config diff field by field', () => {
    expect(claimCounts(sdRetirement().claims)).toMatchObject({
      failed: 1,
      survived: 1,
      untested: 0,
      total: 2,
    });
    expect(claimCounts(null).total).toBe(0);
    const d = configDiff(sdRehabilitation().candidateConfig, sdRehabilitation().inheritedHistory);
    expect(d.find((x) => x.field === 'Session filter')).toMatchObject({
      inherited: 'not recorded',
    });
    expect(d.find((x) => x.field === 'Trials')).toMatchObject({
      candidate: 'inherited',
      inherited: '40',
    });
  });

  it('UX gaps 2026-12-23: the engine names strategies; "#id (not found)" only when it says so', () => {
    expect(strategyLabel(42, 'EURUSD H1 compression', 'EURUSD', 'named')).toBe(
      'EURUSD H1 compression (EURUSD)',
    );
    expect(strategyLabel(42, null, null, 'notFound')).toBe('#42 (not found)');
    expect(strategyLabel(42, null, null, undefined)).toBe('strategy #42');
    expect(strategyLabel(null, 'x', null)).toBe('—');
  });

  it('UX gaps 2026-12-23: unknown counts carry the engine reason, not the console text', () => {
    expect(evidenceTradesOf(sdAdmission())).toEqual({ value: 240, reason: null });
    const b = evidenceTradesOf(sdBackfilledAdmission());
    expect(b.value).toBeNull();
    expect(b.reason).toContain('no evidence trial');
    expect(lineageTrialsOf(sdBackfilledAdmission()).reason).toContain('lineage could not be read');
    // A payload from before the field: the envelope's own count, no invented reason.
    const old = sdAdmission({ evidenceTrades: undefined, evidenceTradesReason: undefined });
    expect(evidenceTradesOf(old)).toEqual({ value: 240, reason: null });
  });

  it('UX gaps 2026-12-23: engine units format check numbers; ratio as %, id as #n', () => {
    expect(unitFigure(0.4, 'ratio')).toBe('40 %');
    expect(unitFigure(7, 'id')).toBe('#7');
    expect(unitFigure(3, 'count')).toBe('3');
    expect(unitFigure(-0.04, 'R')).toBe('−0.04 R');
    expect(checkFigures({ breaches: 2 }, { breaches: 'count' })).toEqual([
      { label: 'Independent breaches', value: '2' },
    ]);
  });

  it('UX gaps 2026-12-23: the discovery link becomes admission, outcome, investigation, question and handoff links', () => {
    const links = discoveryLinks(sdDiscovery());
    expect(links.map((l) => l.kind)).toEqual([
      'Discovery admission',
      'Discovery outcome',
      'RI investigation',
      'RI question',
      'Research handoff',
    ]);
    expect(links[0].route).toEqual(['/strategy-intelligence/discovery', 'admissions', 905]);
    expect(links[1].queryParams).toEqual({ investigationId: 802 });
    expect(discoveryLinks(null)).toEqual([]);
    expect(
      discoveryLinks(sdDiscovery({ admissionId: null, questionId: null, handoffId: null })).map(
        (l) => l.kind,
      ),
    ).toEqual(['Discovery outcome', 'RI investigation']);
  });
});
