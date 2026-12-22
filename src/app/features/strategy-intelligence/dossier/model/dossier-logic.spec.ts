import { describe, expect, it } from 'vitest';

import {
  sdAdmission,
  sdAwaitingRetirement,
  sdBackfilledAdmission,
  sdRefusedRehabilitation,
  sdRehabilitation,
  sdRetirement,
} from '../testing/dossier-fixtures';
import {
  countText,
  admissionVersions,
  hiddenMessage,
  rehabilitationFilterProblem,
  withHidden,
  canProposeFrom,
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
    expect(c[3].numbers).toEqual([{ key: 'excessRatio', value: 'unknown' }]);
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
      candidate: { symbol: null, timeframe: 'H1', parametersJson: null },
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
    expect(refused.tone).toBe('bad');
    expect(refused.row?.state).toBe('Refused');
    expect(
      proposalOutcome({
        status: false,
        responseCode: '-14',
        message: 'Retirement review not found',
        data: null,
      }).row,
    ).toBeNull();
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
});
