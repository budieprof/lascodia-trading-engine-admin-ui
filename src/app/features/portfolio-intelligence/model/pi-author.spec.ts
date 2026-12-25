import { describe, expect, it } from 'vitest';

import {
  applySplices,
  alternativeBinding,
  capacityView,
  clearDraft,
  defaultScenarios,
  diagnoseFirst,
  eventText,
  exposureText,
  groupViews,
  hunkLines,
  keyProblem,
  newPolicySource,
  offsetOf,
  parseDiagnosis,
  parseFieldInput,
  positionOf,
  proveRoundTrip,
  readDraft,
  ofText,
  reExecutionNote,
  saveDraft,
  saveOutcome,
  scenarioBinding,
  sortDiagnostics,
  sourceOnlyIn,
  stressProblems,
  undoSplices,
  unsafeRule,
  type KeyValueStore,
  stressMatrix,
  stressSummary,
  policyStatusState,
  principalText,
  revisionAuthorText,
} from './pi-author';
import { viewsOf } from './pi-logic';
import {
  POLICY_SOURCE,
  fixtureApplyVisual,
  fixtureVisual,
  piAuthorComparison,
  piCapacity,
  piFreshCapacity,
  piFreshGroups,
  piLegacyCapacity,
  piLegacyStressRun,
  piGroups,
  piPolicyDiff,
  piRefusedStressRun,
  piSaveResult,
  piStressRun,
} from '../testing/pi-author-fixtures';
import { piComparison } from '../testing/pi-fixtures';
import { decisionOf } from './pi-compare';
import type { PolicyVisualNode, StressReportPayload } from '../types/pi-author.types';

function memStore(): KeyValueStore & { m: Map<string, string> } {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

describe('splices: the visual ⇄ source round trip', () => {
  it('applies and undoes splices in order', () => {
    const edits = [
      { offset: 0, removed: 'ab', inserted: 'XYZ' },
      { offset: 4, removed: 'd', inserted: '' },
    ];
    expect(applySplices('abcd', edits)).toBe('XYZc');
    expect(undoSplices('XYZc', edits)).toBe('abcd');
  });

  it('refuses a splice that does not match the text', () => {
    expect(applySplices('abcd', [{ offset: 1, removed: 'zz', inserted: 'q' }])).toBeNull();
    expect(applySplices('abcd', [{ offset: 9, removed: '', inserted: 'q' }])).toBeNull();
  });

  it('proves a visual set as ONE splice that leaves comments, trailing commas and annotations byte for byte', () => {
    const r = fixtureApplyVisual(
      POLICY_SOURCE,
      [{ op: 'set', nodeId: 'caps', field: 'maxConcurrentPositions', value: 4 }],
      null,
    );
    const proof = proveRoundTrip(POLICY_SOURCE, r);
    expect(proof.ok).toBe(true);
    if (!proof.ok) return;
    expect(r.edits).toEqual([{ offset: expect.any(Number), removed: '5', inserted: '4' }]);
    expect(proof.text).toBe(
      POLICY_SOURCE.replace('"maxConcurrentPositions": 5', '"maxConcurrentPositions": 4'),
    );
    expect(proof.text).toContain('// annotation: kept byte for byte');
    expect(proof.text).toContain('"$layout": { "x": 10 }');
    expect(proof.text).toContain('"maxOpenRiskPct": 3, },');
  });

  it('refuses to adopt an answer whose splices do not give the engine’s text', () => {
    const r = fixtureApplyVisual(
      POLICY_SOURCE,
      [{ op: 'set', nodeId: 'caps', field: 'maxConcurrentPositions', value: 4 }],
      null,
    );
    const tampered = { ...r, source: r.source + ' ' };
    const proof = proveRoundTrip(POLICY_SOURCE, tampered);
    expect(proof.ok).toBe(false);
    expect(proveRoundTrip('something else', r).ok).toBe(false);
    expect(proveRoundTrip(POLICY_SOURCE, { ...r, sourceOnlyPreserved: false }).ok).toBe(false);
  });

  it('a refused edit (a source-only node) is never adopted', () => {
    const r = fixtureApplyVisual(
      POLICY_SOURCE,
      [{ op: 'set', nodeId: 'source:$.$layout', field: 'x', value: 1 }],
      null,
    );
    expect(r.applied).toBe(false);
    const proof = proveRoundTrip(POLICY_SOURCE, r);
    expect(proof.ok).toBe(false);
    if (!proof.ok) expect(proof.problem).toContain('source-only');
  });

  it('a renamed identifier-keyed entry keeps its stable id when the registry is sent back', () => {
    const before = fixtureVisual(POLICY_SOURCE);
    const reserve = before.nodes.find((n) => n.kind === 'reserve')!;
    const r = fixtureApplyVisual(
      POLICY_SOURCE,
      [{ op: 'rename', nodeId: reserve.id, newKey: 'cushion' }],
      before.registry,
    );
    expect(r.applied).toBe(true);
    const after = r.model.nodes.find((n) => n.kind === 'reserve')!;
    expect(after.key).toBe('cushion');
    expect(after.id).toBe(reserve.id);
  });
});

describe('positions', () => {
  it('line / column (1-based) ⇄ offset', () => {
    const t = 'ab\ncde\nf';
    expect(offsetOf(t, 2, 2)).toBe(4);
    expect(positionOf(t, 4)).toEqual({ line: 2, column: 2 });
    expect(offsetOf(t, 2, 99)).toBe(6); // clamped to the end of the line
    expect(offsetOf(t, 1, 1)).toBe(0);
  });
});

describe('diagnostics and unsafe rules', () => {
  it('sorts errors first, then by position', () => {
    const s = sortDiagnostics([
      { severity: 'Info', code: 'i', message: '', path: '$' },
      { severity: 'Error', code: 'b', message: '', path: '$', line: 9 },
      { severity: 'Error', code: 'a', message: '', path: '$', line: 2 },
    ]);
    expect(s.map((d) => d.code)).toEqual(['a', 'b', 'i']);
  });

  it('names every unsafe-rule code the engine refuses', () => {
    for (const c of [
      'policy.forbidden.orderPlacement',
      'policy.forbidden.credentials',
      'policy.forbidden.network',
      'policy.forbidden.riskLimit',
      'policy.input.unavailable',
      'policy.input.undeclared',
      'policy.window.future',
      'policy.bounds.replays',
    ])
      expect(unsafeRule(c), c).not.toBeNull();
    expect(unsafeRule('policy.required')).toBeNull();
  });
});

describe('visual model helpers', () => {
  it('lists source-only nodes inside their parent (annotations at the root)', () => {
    const m = fixtureVisual(POLICY_SOURCE);
    const root = m.nodes.find((n) => n.kind === 'document')!;
    expect(sourceOnlyIn(m, root).map((s) => s.enginePath)).toEqual(['$.$layout']);
  });

  it('checks entry keys like the schema (identifier vs member key, duplicates)', () => {
    const coll = {
      entryKind: 'reserve',
      keyDescription: 'an identifier',
      maxEntries: 16,
    } as PolicyVisualNode;
    const members = {
      entryKind: 'member',
      keyDescription: 's{strategyId}',
      maxEntries: 32,
    } as PolicyVisualNode;
    expect(keyProblem(coll, 'buffer', ['buffer'])).toContain('already');
    expect(keyProblem(coll, '9bad', [])).toContain('not');
    expect(keyProblem(coll, '$note', [])).toContain('annotation');
    expect(keyProblem(coll, 'ok_key', [])).toBeNull();
    expect(keyProblem(members, 's1300', [])).toBeNull();
    expect(keyProblem(members, 'alpha', [])).toContain('not');
  });

  it('parses form inputs by type and bounds without coercing garbage', () => {
    const int = { name: 'slots', type: 'Integer', allowed: null, min: 1, max: 200 };
    expect(parseFieldInput(int, '4')).toEqual({ ok: true, value: 4 });
    expect(parseFieldInput(int, '4.5').ok).toBe(false);
    expect(parseFieldInput(int, '0').ok).toBe(false);
    expect(parseFieldInput(int, 'abc').ok).toBe(false);
    const en = {
      name: 'mode',
      type: 'Enum',
      allowed: ['ranked', 'streamOrder'],
      min: null,
      max: null,
    };
    expect(parseFieldInput(en, 'ranked')).toEqual({ ok: true, value: 'ranked' });
    expect(parseFieldInput(en, 'nope').ok).toBe(false);
    const dt = { name: 'expiresAtUtc', type: 'DateTime', allowed: null, min: null, max: null };
    expect(parseFieldInput(dt, '2027-01-01T00:00:00Z').ok).toBe(true);
    expect(parseFieldInput(dt, '2027-01-01').ok).toBe(false);
    const list = {
      name: 'costMultipliers',
      type: 'DecimalList',
      allowed: null,
      min: null,
      max: null,
    };
    expect(parseFieldInput(list, '1.5, 2')).toEqual({ ok: true, value: [1.5, 2] });
    expect(parseFieldInput(list, '1.5, x').ok).toBe(false);
  });

  it('the starter source is in the Studio document format', () => {
    const s = newPolicySource(7);
    expect(s).toContain('"tradingAccountId": 7');
    expect(s).toContain('//');
    expect(s).toContain('"$notes"');
    expect(s).toMatch(/,\n\}/); // a trailing comma
  });
});

describe('saving', () => {
  it('classifies saved / conflict / invalid / approval / not found / refused', () => {
    expect(
      saveOutcome({ status: true, data: piSaveResult(), message: 'Saved v3.', responseCode: '00' })
        .kind,
    ).toBe('saved');
    expect(
      saveOutcome({ status: false, data: null as never, message: 'changed', responseCode: '-409' })
        .kind,
    ).toBe('conflict');
    const invalid = saveOutcome({
      status: false,
      data: piSaveResult({
        diagnostics: [
          {
            severity: 'Error',
            code: 'policy.forbidden.orderPlacement',
            message: 'm',
            path: '$.orderTicket',
            line: 3,
            column: 3,
          },
        ],
      }),
      message: 'The policy is not valid',
      responseCode: '-11',
    });
    expect(invalid.kind).toBe('invalid');
    expect(
      saveOutcome({
        status: false,
        data: null as never,
        message: 'p',
        responseCode: '-202-approval',
      }).kind,
    ).toBe('approval');
    expect(
      saveOutcome({ status: false, data: null as never, message: 'gone', responseCode: '-14' })
        .kind,
    ).toBe('notFound');
    expect(
      saveOutcome({
        status: false,
        data: null as never,
        message: 'A Frozen policy is immutable',
        responseCode: '-11',
      }),
    ).toEqual({
      kind: 'refused',
      message: 'A Frozen policy is immutable',
    });
  });

  it('keeps an unsaved edit in local recovery, per policy', () => {
    const store = memStore();
    saveDraft(store, 41, { baseVersion: 2, source: 'x', savedAtUtc: '2026-12-22T00:00:00Z' });
    expect(readDraft(store, 41)).toMatchObject({ baseVersion: 2, source: 'x' });
    expect(readDraft(store, 42)).toBeNull();
    expect([...store.m.keys()][0]).toBe('lascodia.portfolioIntelligence.policyDraft.41');
    clearDraft(store, 41);
    expect(readDraft(store, 41)).toBeNull();
    store.setItem('lascodia.portfolioIntelligence.policyDraft.41', '{bad');
    expect(readDraft(store, 41)).toBeNull();
  });

  it('reads the engine’s diff hunks with line numbers on each side', () => {
    const lines = hunkLines(piPolicyDiff().diff.hunks[0]);
    expect(lines[0]).toMatchObject({ op: 'delete', fromLine: 6, toLine: null });
    expect(lines[1]).toMatchObject({ op: 'insert', fromLine: null, toLine: 6 });
    expect(lines[2]).toMatchObject({ op: 'insert', toLine: 7 });
  });
});

describe('stress laboratory', () => {
  it('defaults to all seven scenarios, valid as the engine validates them', () => {
    const s = defaultScenarios();
    expect(s.map((x) => x.kind)).toEqual([
      'CorrelatedLosses',
      'SpreadWidening',
      'DelayedFills',
      'MissingPrices',
      'ReducedCapacity',
      'AccountRuleChange',
      'SimultaneousSignals',
    ]);
    expect(stressProblems(s)).toEqual([]);
  });

  it('mirrors StressLaboratory.Validate', () => {
    expect(stressProblems([])).toEqual(['Name at least one scenario.']);
    expect(stressProblems([{ kind: 'AccountRuleChange' }])).toEqual([
      'Scenario 1: an account-rule change names at least one rule.',
    ]);
    expect(stressProblems([{ kind: 'ReducedCapacity', capacityFactor: 1.5 }])[0]).toContain(
      'capacityFactor is in (0, 1]',
    );
    expect(stressProblems([{ kind: 'SpreadWidening', spreadMultiplier: 0.5 }])[0]).toContain(
      'spreadMultiplier is 1–50',
    );
    expect(
      stressProblems([
        { kind: 'MissingPrices', fromUtc: '2026-02-02T00:00:00Z', toUtc: '2026-02-01T00:00:00Z' },
      ])[0],
    ).toContain('fromUtc must be before toUtc');
    expect(
      stressProblems(Array.from({ length: 13 }, () => ({ kind: 'SpreadWidening' as const }))),
    ).toContain('At most 12 scenarios per run.');
  });

  it('reads the ENGINE’s binding constraint per scenario and alternative (never computed here)', () => {
    const run = piStressRun();
    const rep = run.result as StressReportPayload;
    const sb = scenarioBinding(run, 0, rep.scenarios![0])!;
    expect(sb.constraintKey).toBe('Capacity:MaxConcurrentPositions');
    expect(sb.why).toContain('15 of 24');
    const ab = alternativeBinding(sb, 2)!;
    expect(ab.refusals).toBe(7);
    expect(ab.offered).toBe(12);
    expect(ab.runnerUp).toContain('MaxOpenRisk');
    expect(ofText(ab.refusals, ab.offered, ab.share)).toBe('7 of 12 (58 %)');
    expect(eventText(ab.firstEvent)).toContain('slots 1 of 1');
    expect(eventText(ab.firstEvent)).toContain('held by s1208');
  });

  it('falls back only to the result’s own binding; an older run has none (no guess)', () => {
    const legacy = piLegacyStressRun();
    const rep = legacy.result as StressReportPayload;
    expect(scenarioBinding(legacy, 0, rep.scenarios![0])).toBeNull();
    const own = { ...rep.scenarios![0], binding: piStressRun().bindingConstraints![0].binding };
    expect(scenarioBinding(legacy, 0, own)?.refusals).toBe(15);
    expect(alternativeBinding(null, 1)).toBeNull();
    expect(eventText(null)).toBeNull();
  });

  it('the run carries its own freshness, exposure and instruments; an older run carries none', () => {
    const r = piStressRun();
    expect(r.freshness!.looks[0].buckets).toHaveLength(2);
    expect(r.exposure!.entries[0].ledgerState).toBe('Recorded');
    expect(r.exposureKeys).toEqual(['portfolio-stress:61:EURUSD:H1']);
    const old = piLegacyStressRun();
    expect([
      old.freshness,
      old.exposure,
      old.instruments,
      old.exposureKeys,
      old.bindingConstraints,
    ]).toEqual([null, null, null, null, null]);
    expect(piRefusedStressRun().exposureKeys).toBeNull();
  });

  it('the re-execution note is the engine’s own words', () => {
    expect(reExecutionNote(piStressRun().result as StressReportPayload)).toContain('re-executed');
    expect(reExecutionNote({ notes: ['nothing'] })).toBeNull();
  });
});

describe('dependencies', () => {
  it('reads stored groups: split condition, thresholds, provisional sample, episodes with their exposure', () => {
    const v = groupViews(piGroups());
    expect(v.map((g) => g.kind)).toEqual([
      'RenamedDuplicate',
      'SharedEconomicRisk',
      'SharedOperational',
    ]);
    const econ = v[1];
    expect(econ.provisional).toBe(true);
    expect(econ.episodeCount).toBe(3);
    expect(econ.splitCondition).toContain('Split when');
    expect(econ.thresholds['sufficientEpisodes']).toBe(20);
    expect(econ.episodes).toHaveLength(2);
    expect(exposureText(econ.episodes[0].commonExposure)).toBe('long EUR, short USD');
    expect(v[0].sampleRows).toHaveLength(1);
  });

  it('reads a fresh report the same way', () => {
    const v = groupViews(piFreshGroups());
    expect(v).toHaveLength(1);
    expect(v[0].kind).toBe('SharedLineage');
    expect(v[0].splitCondition).toContain('merged');
  });

  it('an unreadable payload is dropped, never invented', () => {
    const g = piGroups();
    g.groups[0].members = 'oops';
    g.groups[0].evidence = null;
    g.groups[0].splitCondition = 7;
    const v = groupViews(g)[0];
    expect(v.members).toEqual([]);
    expect(v.evidence).toEqual([]);
    expect(v.splitCondition).toBeNull();
  });
});

describe('capacity', () => {
  it('every one of the five reasons is shown; evidence, revisit and expiry kept; nothing scored', () => {
    const v = capacityView(piCapacity())!;
    expect(v.byReason.map((b) => b.reason)).toEqual([
      'DeliberateReserve',
      'InsufficientEvidence',
      'Liquidity',
      'ConflictingObjectives',
      'OperationalFailure',
    ]);
    const conflicting = v.byReason.find((b) => b.reason === 'ConflictingObjectives')!.reserves[0];
    expect(conflicting).toMatchObject({ opportunities: 12, denominator: 100 });
    expect(conflicting.byReasonKey['capacity.max_open']).toBe(9);
    expect(v.byReason.find((b) => b.reason === 'DeliberateReserve')!.reserves[0].expired).toBe(
      true,
    );
    expect(v.unclassifiedRecorded).toBe(true);
    expect(v.unclassifiedTotal).toBe(3);
    expect(v.unclassified.map((u) => u.opportunityId)).toEqual([
      'sig:41:acct:7',
      'sig:42:acct:7',
      'sig:43:acct:7',
    ]);
    expect(v.unclassified[2].why).toContain('no reason key');
    expect(v.unclassifiedByKey[0]).toEqual({ key: 'ea.unknown_code_77', count: 2 });
    expect(v.classificationVersion).toBe('pi-capacity-classification/1');
    expect(v.notAScore).toContain('never scored');
    expect(Object.keys(v)).not.toContain('score');
  });

  it('a fresh report lists the unclassifiable refusals with why', () => {
    const v = capacityView(piFreshCapacity(), new Date('2026-12-22T00:00:00Z'))!;
    expect(v.unclassifiedRecorded).toBe(true);
    expect(v.unclassified).toHaveLength(2);
    expect(v.unclassifiedByKey).toEqual([{ key: 'ea.unknown_code_77', count: 2 }]);
    expect(v.unclassifiedTotal).toBe(2);
    expect(v.byReason.find((b) => b.reason === 'Liquidity')!.reserves).toHaveLength(1);
  });

  it('a set stored before the analysis header: not recorded, never an empty list presented as none', () => {
    const v = capacityView(piLegacyCapacity())!;
    expect(v.unclassifiedRecorded).toBe(false);
    expect(v.unclassifiedTotal).toBeNull();
  });

  it('a truncated list says so; the count stays complete', () => {
    const v = capacityView(
      piCapacity({ unclassifiedTruncated: true, unclassifiedOpportunities: 12000 }),
    )!;
    expect(v.unclassifiedTruncated).toBe(true);
    expect(v.unclassifiedTotal).toBe(12000);
  });
});

describe('comparisons', () => {
  it('finds the DiagnoseFirst verdicts and parses the diagnosis', () => {
    const c = piAuthorComparison(piComparison());
    const blocked = diagnoseFirst(decisionOf(c));
    expect(blocked).toHaveLength(1);
    expect(blocked[0].reasons![0]).toContain('diagnose before reallocating');
    const d = parseDiagnosis(c.diagnosisJson)!;
    expect(d.findings!.find((f) => f.blocksReallocation)?.supported).toBe('minimum lot rounding');
    expect(parseDiagnosis('{oops')).toBeNull();
    expect(parseDiagnosis(null)).toBeNull();
  });
});

describe('realtime: the seven PI-3 kinds', () => {
  const v = (kind: string) => viewsOf({ kind });
  it('maps each kind to the views it concerns', () => {
    expect(v('policy.saved')).toEqual(['policies']);
    expect(v('policy.statusChanged')).toEqual(['policies']);
    expect(v('comparison.invalidated')).toEqual(['comparisons', 'policies']);
    expect(v('groups.updated')).toEqual(['groups']);
    expect(v('capacity.updated')).toEqual(['capacity']);
    expect(v('stress.queued')).toEqual(['stress']);
    expect(v('stress.completed')).toEqual(['stress']);
  });
});

describe('stressMatrix / stressSummary (the stress-run answer, engine flags only)', () => {
  const report = {
    scenarios: [
      {
        scenario: 'a',
        kind: 'SpreadWidening',
        alternatives: [
          { ordinal: 1, label: 'Keep', role: 'Incumbent', stressedNet: 10 },
          {
            ordinal: 2,
            label: 'B',
            versusKeep: 5,
            beatsKeepStressed: true,
            beatsKeepUnstressed: true,
            stressedDrawdownPct: 3,
          },
        ],
      },
      {
        scenario: 'b',
        kind: 'ReducedCapacity',
        alternatives: [
          { ordinal: 1, label: 'Keep', role: 'Incumbent' },
          {
            ordinal: 2,
            label: 'B',
            versusKeep: -2,
            beatsKeepStressed: false,
            beatsKeepUnstressed: true,
            stressedDrawdownPct: 9,
          },
        ],
      },
      { scenario: 'c', kind: 'DelayedFills', alternatives: [] },
    ],
  } as never;

  it('one row per scenario with results; Keep is the reference, never a cell', () => {
    const m = stressMatrix(report);
    expect(m.map((r) => r.kind)).toEqual(['SpreadWidening', 'ReducedCapacity']);
    expect(m[0].cells.map((c) => c.label)).toEqual(['B']);
    expect(m[0].anyBeatsKeep).toBe(true);
    expect(m[1].anyBeatsKeep).toBe(false);
  });

  it('summarises beating x of assessed, the worst cell, the deepest drawdown and rank flips', () => {
    const s = stressSummary(stressMatrix(report));
    expect(s).toEqual({
      scenarios: 2,
      beating: 1,
      assessed: 2,
      worstVersusKeep: -2,
      worstDrawdownPct: 9,
      rankFlips: 1,
    });
  });

  it('nothing recorded stays unknown, never 0', () => {
    const s = stressSummary(stressMatrix(null));
    expect(s.worstVersusKeep).toBeNull();
    expect(s.assessed).toBe(0);
  });
});

describe('revisionAuthorText', () => {
  it("prefers the engine's display name, names a non-person kind, falls back to the raw author", () => {
    expect(
      revisionAuthorText({
        author: 'user:12',
        authorDisplayName: 'Ada Lovelace',
        authorKind: 'person',
      }),
    ).toBe('Ada Lovelace');
    expect(
      revisionAuthorText({
        author: 'service:pi',
        authorDisplayName: 'pi-worker',
        authorKind: 'service',
      }),
    ).toBe('pi-worker (service)');
    expect(revisionAuthorText({ author: 'user:12', authorDisplayName: null })).toBe('person #12');
    expect(revisionAuthorText({ author: 'alice' })).toBe('alice');
  });
});

describe('principalText', () => {
  it('words a principal for a reader, keeping anything unknown as sent', () => {
    expect(principalText('Person:1')).toBe('person #1');
    expect(principalText('user:12')).toBe('person #12');
    expect(principalText('service:pi-worker')).toBe('service pi-worker');
    expect(principalText('alice')).toBe('alice');
    expect(principalText(null)).toBe('unknown');
  });
});

describe('policyStatusState', () => {
  it('maps the local tones onto kit tones (muted → neutral)', () => {
    expect(policyStatusState('Draft').tone).toBe('info');
    expect(policyStatusState('Retired').tone).toBe('neutral');
  });
});
