/**
 * Prepared-request files and engine rows for the specs. Every number, name, commit and period is made up.
 */
import { AUTHORSHIP, VERSION_NAMES, type JsonObject } from '../model/sd-prepared';

/** 1 January 2040: the specs' "now" lies before it. */
export const FUTURE = '2040-01-01T00:00:00Z';
const COMMIT = 'ab'.repeat(20);

type Edit = (body: any) => void;
const edited = (body: JsonObject, edit?: Edit): JsonObject => {
  const copy = structuredClone(body);
  edit?.(copy);
  return copy;
};

const item = { available: true, note: 'made-up note' };

export const designBody = (edit?: Edit) =>
  edited(
    {
      questionId: 71,
      design: {
        title: `Made-up test. ${AUTHORSHIP}`,
        mechanism: 'Made-up idea',
        decision: { action: 'Keep the made-up rule', currentDefault: 'No rule' },
        precedent: { noPrecedentReason: 'Nobody made this up before' },
        rivals: [
          { explanation: 'Made-up luck', predictionIfMechanismAbsent: 'Nothing would be seen' },
        ],
        discriminating: {
          observation: 'Made-up result',
          falsifier: 'The result is zero',
          mechanismPrediction: 'The result is above zero',
          cheapestControl: 'A random rule',
        },
        feasibility: {
          pointInTime: { ...item },
          data: { ...item },
          controls: { ...item },
          executionModel: { ...item },
          effectiveSample: { ...item },
          independentUnits: 9,
          requires: ['made-up tool'],
          eligibleData: 'made-up bars',
        },
        cost: { computeSeconds: 7200, llmTokens: 0, exposureBuckets: 3, cheaperFirst: 'None' },
        rule: {
          primaryComparison: 'Rule against random',
          usefulEffect: 'One made-up unit',
          uncertaintyMethod: 'Made-up method',
          searchAllowance: 'at most 40 attempts',
          stoppingRule: 'After 40 attempts',
          outcomes: [
            { if: 'above zero', action: 'keep it' },
            { if: 'zero or less', action: 'drop it' },
          ],
        },
        scope: {
          symbol: 'AAABBB',
          timeframe: 'H1',
          fromUtc: '2001-01-01T00:00:00Z',
          toUtc: '2003-01-01T00:00:00Z',
        },
      },
    },
    edit,
  );

export const grantBody = (edit?: Edit) =>
  edited(
    {
      mandateId: 5,
      expiresAtUtc: FUTURE,
      evidenceCommit: COMMIT,
      engineCommit: COMMIT,
      versions: Object.fromEntries(
        VERSION_NAMES.map((n) => [n, n === 'fillPath' ? 'h1-only' : `${n}/0`]),
      ),
      evidence: {
        nullSets: {
          reference: 'made-up run A',
          campaigns: 11,
          judged: 300,
          admitted: 2,
          maxAdmitted: 6,
        },
        recall: { reference: 'made-up run B', planted: 21, found: 19, floor: 17 },
        cases: {
          reference: 'made-up run C',
          mustPass: 4,
          passed: 4,
          mustFail: 8,
          failed: 8,
        },
      },
    },
    edit,
  );

export const commissionBody = (edit?: Edit) =>
  edited(
    {
      startingPoint: 'Discover',
      questionId: 71,
      designRecordId: 81,
      mandateId: 5,
      confirmationGrantId: 12,
      fillPath: 'h1-only',
      designSpace: {
        schema: 'sd-space/1',
        symbol: 'AAABBB',
        chartTimeframe: 'H1',
        extraTimeframes: ['H4'],
        side: 'Both',
        template: null,
        parentStrategyId: null,
        parentDesignId: null,
        locks: [{ blockId: 'b1', kind: 'Semantic', parameterIds: ['p1'], reason: 'made up' }],
        allowed: { Exit: ['made.up@1'], timelimit: ['made.up@2'] },
        methods: ['RandomStructure', 'BaselineSimpleRule'],
        caps: {
          maxAttempts: 40,
          maxPerFamily: 10,
          maxFamilies: 4,
          maxChallenges: 3,
          maxFinalists: 1,
          maxComputeSeconds: 5400,
          maxElapsedHours: 6,
          controlShare: 0.15,
          unrelatedShare: 0.1,
        },
        folds: { scheme: 'time-ordered', count: 5, embargoPct: 10 },
        seedSchedule: { algorithm: 'made-up', root: 'made-up' },
      },
      selectionRule: {
        schema: 'sd-select/1',
        constraints: [
          { key: 'minTrades', op: '>=', value: 33 },
          { key: 'costMarginPass', op: '==', value: true },
          { key: 'somethingNew', op: '>', value: 2 },
        ],
        objectives: ['netReturnAfterCosts:max', 'drawdown:min'],
        shortlist: { method: 'pareto', maxEntries: 7 },
        finalist: { order: ['netReturnAfterCosts'], tieBreak: 'attemptKey' },
      },
    },
    edit,
  );

export const grantRow = (p: Record<string, unknown> = {}) => ({
  grantId: 12,
  mandateId: 5,
  status: 'Issued',
  expiresAtUtc: FUTURE,
  issuedAtUtc: '2030-01-01T00:00:00Z',
  forCampaignId: null as number | null,
  heldCampaignId: null as number | null,
  campaignWithheld: false,
  ...p,
});

export const designRow = (p: Record<string, unknown> = {}) => ({
  id: 81,
  questionId: 71,
  title: 'Made-up older design',
  status: 'Frozen',
  createdAtUtc: '2030-01-01T00:00:00Z',
  ...p,
});

export const designFacts = (p: Record<string, unknown> = {}) => ({
  summary: designRow(),
  symbol: 'AAABBB',
  timeframe: 'H1',
  windowFromUtc: '2001-01-01T00:00:00Z' as string | null,
  windowToUtc: '2003-01-01T00:00:00Z' as string | null,
  ...p,
});

export const questionRow = { title: 'Made-up question', status: 'Open' };
export const mandateRow = { title: 'Made-up mandate', status: 'Active', expiresAtUtc: FUTURE };

export const policyBody = (edit?: Edit) =>
  edited({ enabled: true, expectedVersion: 5, reason: 'Made-up reason' }, edit);

/** The engine's research settings, with made-up values; `effective` is merged on its own. */
export const policyRow = (p: Record<string, unknown> = {}, effective: object = {}) => ({
  enabled: false,
  paused: false,
  pausedReason: null as string | null,
  maxLevel: 'L4',
  mandateMaxTrials: 77,
  allowedInstruments: ['AAABBB', 'CCCDDD'],
  liveEvalEffective: false,
  policyVersion: 3,
  updatedBy: 'made-up person',
  updatedAtUtc: '2030-01-01T00:00:00Z',
  version: 5,
  ...p,
  effective: {
    platformEnabled: true,
    tenantEnabled: false,
    maxLevel: 'L0',
    mandateMaxTrials: 66,
    policyVersion: 3,
    ...effective,
  },
});

/** The same settings after the switch: only what the switch itself changes is different. */
export const policySwitched = (p: Record<string, unknown> = {}, effective: object = {}) =>
  policyRow(
    {
      enabled: true,
      liveEvalEffective: true,
      policyVersion: 4,
      updatedBy: 'made-up owner',
      updatedAtUtc: '2030-02-01T00:00:00Z',
      version: 6,
      ...p,
    },
    { tenantEnabled: true, policyVersion: 4, ...effective },
  );
