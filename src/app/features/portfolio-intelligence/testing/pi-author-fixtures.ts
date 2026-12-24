/**
 * Portfolio Intelligence PI-3 fixtures — EXACT engine shapes (feat/ri 112c19860) for the component specs and the
 * Playwright E2E. No Angular imports: the E2E loads this file in Node.
 *
 * `fixtureVisual` / `fixtureApplyVisual` / `fixtureValidate` are a small, deterministic stand-in for the engine's
 * `PolicyVisual.Build` / `PolicyVisual.Apply` / `PortfolioPolicyParser` over the sample policy's sections: they answer
 * with the same SHAPES (nodes, source-only nodes, registry, one splice per edit, diagnostics with line / column) so the
 * console's round-trip proof runs against real splices. They are not a JSON parser — only the sample's flat sections.
 */
import type { PortfolioComparisonDto } from '../types/pi-compare.types';
import type {
  AccountCapacityDto,
  AccountGroupsDto,
  ComparisonReproductionResult,
  PolicyAppliedEdit,
  PolicyDiagnostic,
  PolicyDiffDto,
  PolicyIdRegistry,
  PolicySaveResult,
  PolicySourceOnlyNode,
  PolicyValidationDto,
  PolicyVisualApplyResult,
  PolicyVisualEdit,
  PolicyVisualField,
  PolicyVisualModel,
  PolicyVisualNode,
  PortfolioPolicyDto,
  PortfolioPolicyRevisionDto,
  PortfolioStressRunDto,
  StressExposureRecord,
  StressFreshnessRecord,
  StressScenarioBinding,
} from '../types/pi-author.types';

export const POLICY_SOURCE = [
  '// Fund the EURUSD candidate from the incumbents (schema v1)',
  '{',
  '  "schemaVersion": 1,',
  '  "name": "Fund the candidate",',
  '  "scope": { "tradingAccountId": 7 },',
  '  "$layout": { "x": 10 }, // annotation: kept byte for byte',
  '  "caps": { "maxConcurrentPositions": 5, "maxOpenRiskPct": 3, },',
  '  "priority": { "mode": "existingFirst" },',
  '  "reserves": {',
  '    "buffer": { "weight": 0.5, "reason": "deliberateReserve", "revisitEvidence": "20 closed trades of s1300", "expiresAtUtc": "2027-03-01T00:00:00Z" },',
  '  },',
  '}',
  '',
].join('\n');

type FieldSpec = Omit<
  PolicyVisualField,
  'present' | 'value' | 'effective' | 'representable' | 'problem'
> & {
  default?: unknown;
};

const f = (
  name: string,
  type: string,
  description: string,
  o: Partial<FieldSpec> = {},
): FieldSpec => ({
  name,
  type,
  description,
  required: false,
  allowed: null,
  min: null,
  max: null,
  ...o,
});

const SECTIONS: {
  name: string;
  kind: 'section' | 'collection';
  entryKind?: string;
  keyDescription?: string;
  fields: FieldSpec[];
  entry?: FieldSpec[];
}[] = [
  {
    name: 'scope',
    kind: 'section',
    fields: [
      f('tradingAccountId', 'Long', 'The account the policy is for'),
      f('portfolioBacktestRunId', 'Long', 'A portfolio backtest instead'),
    ],
  },
  {
    name: 'objective',
    kind: 'section',
    fields: [f('version', 'Integer', 'The objective version', { min: 1 })],
  },
  {
    name: 'members',
    kind: 'collection',
    entryKind: 'member',
    keyDescription: 's{strategyId} (or m{index})',
    fields: [],
    entry: [
      f('strategyId', 'Long', 'Strategy'),
      f('name', 'String', 'Display name'),
      f('weight', 'Decimal', 'Weight', { required: true, min: 0, max: 10 }),
      f('role', 'Enum', 'Role', { allowed: ['incumbent', 'candidate'] }),
    ],
  },
  {
    name: 'sizing',
    kind: 'section',
    fields: [
      f('riskPerTradePct', 'Decimal', 'Risk per trade at weight 1', { min: 0, max: 5, default: 1 }),
      f('basis', 'Enum', 'What risk is a percent of', {
        allowed: ['initialBalance', 'currentEquity'],
        default: 'initialBalance',
      }),
    ],
  },
  {
    name: 'caps',
    kind: 'section',
    fields: [
      f('maxConcurrentPositions', 'Integer', 'Position slots of the account', { min: 1, max: 200 }),
      f('maxPositionsPerSymbol', 'Integer', 'Positions per symbol', { min: 1, max: 50 }),
      f('maxOpenRiskPct', 'Decimal', 'Open risk as a percent of equity', { min: 0, max: 100 }),
      f('maxMarginUsePct', 'Decimal', 'Margin used as a percent of equity', { min: 0, max: 100 }),
      f('leverage', 'Decimal', 'Leverage for the margin check', { min: 0, max: 1000 }),
    ],
  },
  {
    name: 'priority',
    kind: 'section',
    fields: [
      f('mode', 'Enum', 'How simultaneous entries are ordered', {
        required: true,
        allowed: ['streamOrder', 'existingFirst', 'candidateFirst', 'ranked', 'scoreDescending'],
      }),
      f('ranking', 'StringList', 'Member keys, highest priority first'),
      f('score', 'String', 'A declared input to rank by'),
    ],
  },
  {
    name: 'reserves',
    kind: 'collection',
    entryKind: 'reserve',
    keyDescription: 'an identifier (letters, digits, _ and -, starting with a letter or _)',
    fields: [],
    entry: [
      f('weight', 'Decimal', 'Weight held back', { required: true, min: 0, max: 10 }),
      f('reason', 'Enum', 'Why it is held back', {
        required: true,
        allowed: [
          'deliberateReserve',
          'insufficientEvidence',
          'liquidity',
          'conflictingObjectives',
          'operationalFailure',
        ],
      }),
      f('revisitEvidence', 'String', 'The evidence that would revisit it', { required: true }),
      f('expiresAtUtc', 'DateTime', 'When its assumptions lapse', { required: true }),
    ],
  },
];

const ROOT_FIELDS: FieldSpec[] = [
  f('schemaVersion', 'Integer', 'Schema version (1)', { required: true, min: 1, max: 1 }),
  f('name', 'String', 'Name', { required: true }),
  f('description', 'String', 'Description'),
  f('report', 'EnumList', 'What the report shows', {
    allowed: [
      'accountNetChange',
      'drawdown',
      'displacedEntries',
      'costSensitivity',
      'jointLossEpisodes',
      'unusedCapacity',
    ],
  }),
];

function lineOf(text: string, offset: number): number {
  return text.slice(0, offset).split('\n').length;
}
function columnOf(text: string, offset: number): number {
  const nl = text.lastIndexOf('\n', offset - 1);
  return offset - nl;
}

/** The `{ … }` span of `"name": {` at the given depth (the sample's sections are flat or one level deep). */
function objectSpan(
  text: string,
  name: string,
  from = 0,
  to = text.length,
): { start: number; end: number } | null {
  const re = new RegExp(`"${name}"\\s*:\\s*\\{`, 'g');
  re.lastIndex = from;
  const m = re.exec(text);
  if (!m || m.index >= to) return null;
  let depth = 0;
  const start = m.index + m[0].length - 1;
  for (let i = start; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') {
      depth--;
      if (depth === 0) return { start, end: i + 1 };
    }
  }
  return null;
}

/** The written JSON value of `"field": value` inside [from, to). */
function memberValue(
  text: string,
  field: string,
  from: number,
  to: number,
): { raw: string; start: number; keyStart: number } | null {
  const re = new RegExp(
    `"${field}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*"|\\[[^\\]]*\\]|-?\\d+(?:\\.\\d+)?|true|false|null)`,
    'g',
  );
  re.lastIndex = from;
  const m = re.exec(text);
  if (!m || m.index >= to) return null;
  return { raw: m[1], start: m.index + m[0].length - m[1].length, keyStart: m.index };
}

function decode(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function fieldsOf(
  text: string,
  specs: FieldSpec[],
  span: { start: number; end: number } | null,
): PolicyVisualField[] {
  return specs.map((s) => {
    const v = span ? memberValue(text, s.name, span.start, span.end) : null;
    const value = v ? decode(v.raw) : null;
    const typeOk =
      v === null ||
      ((s.type === 'Integer' || s.type === 'Long' || s.type === 'Decimal') &&
        typeof value === 'number') ||
      ((s.type === 'String' || s.type === 'Enum' || s.type === 'DateTime') &&
        typeof value === 'string') ||
      ((s.type === 'StringList' || s.type === 'EnumList') && Array.isArray(value)) ||
      (s.type === 'Boolean' && typeof value === 'boolean');
    const { default: def, ...rest } = s;
    return {
      ...rest,
      present: v !== null,
      value: typeOk ? value : null,
      effective: typeOk && v !== null ? value : (def ?? null),
      representable: typeOk,
      problem: typeOk ? null : `expected ${s.type}`,
    };
  });
}

function entryKeys(
  text: string,
  span: { start: number; end: number },
): { key: string; at: number }[] {
  const out: { key: string; at: number }[] = [];
  const re = /"([A-Za-z_$][A-Za-z0-9_\-:]*)"\s*:\s*\{/g;
  re.lastIndex = span.start + 1;
  let m: RegExpExecArray | null;
  let depth = 0;
  let last = span.start + 1;
  while ((m = re.exec(text)) && m.index < span.end) {
    for (let i = last; i < m.index; i++) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}') depth--;
    }
    last = m.index;
    if (depth === 0) out.push({ key: m[1], at: m.index });
  }
  return out;
}

export const EMPTY_REGISTRY: PolicyIdRegistry = { counter: 0, collections: {} };

/** A stand-in for `PolicyVisual.Build(source, registry)` over the sample sections. */
export function fixtureVisual(
  text: string,
  registry: PolicyIdRegistry | null = null,
): PolicyVisualModel {
  const reg: PolicyIdRegistry = registry ?? EMPTY_REGISTRY;
  const nodes: PolicyVisualNode[] = [];
  const sourceOnly: PolicySourceOnlyNode[] = [];
  const rootStart = text.indexOf('{');
  if (rootStart < 0 || (text.match(/\{/g) ?? []).length !== (text.match(/\}/g) ?? []).length)
    return {
      sourceHash: 'h-' + text.length,
      syntaxError: {
        message: 'Unbalanced braces.',
        offset: Math.max(0, text.length - 1),
        line: lineOf(text, text.length),
        column: 1,
      },
      nodes: [],
      sourceOnly: [],
      registry: reg,
      diagnostics: [],
      normalizedHash: null,
      normalized: null,
    };
  const root = { start: rootStart, end: text.lastIndexOf('}') + 1 };
  nodes.push({
    id: 'document',
    kind: 'document',
    key: null,
    parentId: null,
    path: [],
    enginePath: '$',
    present: true,
    line: lineOf(text, root.start),
    fields: fieldsOf(text, ROOT_FIELDS, root),
  });
  // Annotations / unknown keys at the root: source-only (`"$layout": {...}`, `"orderTicket": ...`).
  const topRe = /"(\$[A-Za-z]+|orderTicket)"\s*:\s*(\{[^}]*\}|"[^"]*"|-?\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = topRe.exec(text))) {
    const unknown = !m[1].startsWith('$');
    sourceOnly.push({
      id: `source:$.${m[1]}`,
      path: [m[1]],
      enginePath: `$.${m[1]}`,
      reason: unknown
        ? 'forbidden capability: orderPlacement'
        : 'annotation (not part of the policy)',
      text: m[0],
      offset: m.index,
      length: m[0].length,
      line: lineOf(text, m.index),
    });
  }
  let next: PolicyIdRegistry = reg;
  for (const s of SECTIONS) {
    const span = objectSpan(text, s.name, root.start + 1, root.end);
    if (s.kind === 'section') {
      nodes.push({
        id: s.name,
        kind: 'section',
        key: null,
        parentId: 'document',
        path: [s.name],
        enginePath: `$.${s.name}`,
        present: !!span,
        line: span ? lineOf(text, span.start) : null,
        fields: fieldsOf(text, s.fields, span),
      });
      // A wrong-typed value is a source-only node too.
      for (const fl of nodes[nodes.length - 1].fields.filter((x) => !x.representable)) {
        const v = memberValue(text, fl.name, span!.start, span!.end)!;
        sourceOnly.push({
          id: `source:$.${s.name}.${fl.name}`,
          path: [s.name, fl.name],
          enginePath: `$.${s.name}.${fl.name}`,
          reason: `value cannot be edited as a form: ${fl.problem}`,
          text: text.slice(v.keyStart, v.start + v.raw.length),
          offset: v.keyStart,
          length: v.start + v.raw.length - v.keyStart,
          line: lineOf(text, v.keyStart),
        });
      }
      continue;
    }
    nodes.push({
      id: s.name,
      kind: 'collection',
      key: null,
      parentId: 'document',
      path: [s.name],
      enginePath: `$.${s.name}`,
      present: !!span,
      line: span ? lineOf(text, span.start) : null,
      fields: [],
      entryKind: s.entryKind,
      keyDescription: s.keyDescription,
      maxEntries: 16,
    });
    if (!span) continue;
    const keys = entryKeys(text, span);
    const prev = next.collections[s.name] ?? [];
    const used = new Set<string>();
    let counter = next.counter;
    const entries = keys.map((k, i) => {
      if (s.entryKind === 'member')
        return { uid: `${s.name}/member:${k.key}`, key: k.key, index: i };
      const hit =
        prev.find((e) => e.key === k.key && !used.has(e.uid)) ??
        prev.find((e) => e.index === i && !used.has(e.uid) && !keys.some((x) => x.key === e.key));
      const uid = hit ? hit.uid : `${s.name}/${s.entryKind}-${++counter}`;
      used.add(uid);
      return { uid, key: k.key, index: i };
    });
    if (s.entryKind !== 'member')
      next = { counter, collections: { ...next.collections, [s.name]: entries } };
    for (const e of entries) {
      const espan = objectSpan(text, e.key, span.start + 1, span.end);
      nodes.push({
        id: e.uid,
        kind: s.entryKind!,
        key: e.key,
        parentId: s.name,
        path: [s.name, e.key],
        enginePath: `$.${s.name}.${e.key}`,
        present: true,
        line: espan ? lineOf(text, espan.start) : null,
        fields: fieldsOf(text, s.entry ?? [], espan),
      });
    }
  }
  return {
    sourceHash: 'h-' + text.length,
    syntaxError: null,
    nodes,
    sourceOnly,
    registry: next,
    diagnostics: [],
    normalizedHash: 'n-' + text.length,
    normalized: null,
  };
}

function splice(
  text: string,
  offset: number,
  removed: string,
  inserted: string,
): { text: string; edit: PolicyAppliedEdit } {
  return {
    text: text.slice(0, offset) + inserted + text.slice(offset + removed.length),
    edit: { offset, removed, inserted },
  };
}

/** A stand-in for `PolicyVisual.Apply`: one text-preserving splice per edit, or the engine's refusal. */
export function fixtureApplyVisual(
  source: string,
  edits: PolicyVisualEdit[],
  registry: PolicyIdRegistry | null,
): PolicyVisualApplyResult {
  let text = source;
  let model = fixtureVisual(text, registry);
  const applied: PolicyAppliedEdit[] = [];
  const problems: string[] = [];
  for (const e of edits) {
    if (e.nodeId.startsWith('source:')) {
      problems.push(
        `${e.op} ${e.nodeId}: a source-only node is edited in source, never by the visual editor`,
      );
      continue;
    }
    const node = model.nodes.find((n) => n.id === e.nodeId);
    if (!node) {
      problems.push(`${e.op} ${e.nodeId}: no node '${e.nodeId}'`);
      continue;
    }
    const span =
      node.kind === 'document'
        ? { start: text.indexOf('{'), end: text.lastIndexOf('}') + 1 }
        : node.path.length === 1
          ? objectSpan(text, node.path[0])
          : (() => {
              const parent = objectSpan(text, node.path[0]);
              return parent ? objectSpan(text, node.path[1], parent.start + 1, parent.end) : null;
            })();
    let r: { text: string; edit: PolicyAppliedEdit } | null = null;
    if (e.op === 'set' && span) {
      const field = node.fields.find((x) => x.name === e.field);
      if (!field) {
        problems.push(`set ${e.nodeId}.${e.field}: '${node.kind}' has no field '${e.field}'`);
        continue;
      }
      if (field.max !== null && typeof e.value === 'number' && e.value > field.max) {
        problems.push(`set ${e.nodeId}.${e.field}: '${e.field}' is at most ${field.max}`);
        continue;
      }
      const json = JSON.stringify(e.value).replace(/,/g, ', ');
      const v = memberValue(text, e.field!, span.start, span.end);
      r = v
        ? splice(text, v.start, v.raw, json)
        : splice(text, span.start + 1, '', ` "${e.field}": ${json},`);
    } else if (e.op === 'unset' && span) {
      const v = memberValue(text, e.field!, span.start, span.end);
      if (v) {
        let end = v.start + v.raw.length;
        const tail = /^\s*,\s?/.exec(text.slice(end));
        if (tail) end += tail[0].length;
        r = splice(text, v.keyStart, text.slice(v.keyStart, end), '');
      }
    } else if (e.op === 'add' && span) {
      const name = node.kind === 'collection' ? e.key! : e.field!;
      r = splice(text, span.start + 1, '', `\n    "${name}": ${JSON.stringify(e.value ?? {})},`);
    } else if (e.op === 'rename' && node.key) {
      const at = text.indexOf(`"${node.key}"`, objectSpan(text, node.path[0])?.start ?? 0);
      r = splice(text, at, `"${node.key}"`, `"${e.newKey}"`);
    } else if (e.op === 'remove' && span) {
      const keyRe = new RegExp(`"${node.path[node.path.length - 1]}"\\s*:\\s*`, 'g');
      keyRe.lastIndex = Math.max(0, span.start - 200);
      let km: RegExpExecArray | null;
      let keyStart = -1;
      while ((km = keyRe.exec(text)) && km.index < span.start) keyStart = km.index;
      let end = span.end;
      const tail = /^\s*,/.exec(text.slice(end));
      if (tail) end += tail[0].length;
      if (keyStart >= 0) r = splice(text, keyStart, text.slice(keyStart, end), '');
    }
    if (!r) {
      problems.push(`${e.op} ${e.nodeId}: cannot be applied`);
      continue;
    }
    text = r.text;
    applied.push(r.edit);
    model = fixtureVisual(text, model.registry);
  }
  return {
    applied: problems.length === 0,
    source: text,
    edits: applied,
    model,
    sourceOnlyPreserved: true,
    problems,
  };
}

/** A stand-in for the validator's diagnostics: the forbidden order-placement key and a cap looser than the account. */
export function fixtureDiagnostics(text: string): PolicyDiagnostic[] {
  const d: PolicyDiagnostic[] = [];
  const order = text.indexOf('"orderTicket"');
  if (order >= 0)
    d.push({
      severity: 'Error',
      code: 'policy.forbidden.orderPlacement',
      message: "'orderTicket' asks for order placement: a policy never places an order",
      path: '$.orderTicket',
      line: lineOf(text, order),
      column: columnOf(text, order),
    });
  const cap = /"maxConcurrentPositions"\s*:\s*(\d+)/.exec(text);
  if (cap && Number(cap[1]) > 10)
    d.push({
      severity: 'Error',
      code: 'policy.forbidden.riskLimit',
      message: `caps.maxConcurrentPositions ${cap[1]} is looser than the account objective's hard limit 10`,
      path: '$.caps.maxConcurrentPositions',
      line: lineOf(text, cap.index),
      column: columnOf(text, cap.index),
    });
  if (fixtureVisual(text).syntaxError)
    d.push({
      severity: 'Error',
      code: 'policy.json',
      message: 'Unbalanced braces.',
      path: '$',
      line: lineOf(text, text.length),
      column: 1,
    });
  if (!d.length && !/"window"/.test(text))
    d.push({
      severity: 'Info',
      code: 'policy.window.default',
      message: 'no window: the comparison uses the last 90 days',
      path: '$.window',
      line: null,
      column: null,
    });
  return d;
}

export function fixtureValidate(
  text: string,
  registry: PolicyIdRegistry | null,
  against: number | null,
): PolicyValidationDto {
  const diagnostics = fixtureDiagnostics(text);
  const valid = !diagnostics.some((x) => x.severity === 'Error');
  const visual = fixtureVisual(text, registry);
  return {
    valid,
    hash: valid ? `c0ffee${String(text.length).padStart(6, '0')}abcdef` : null,
    canonical: valid ? '{}' : null,
    stageHashes: valid ? { caps: 'a', scope: 'b' } : null,
    estimate: {
      alternatives: 1,
      costReruns: 2,
      replays: 3,
      maxReplays: 64,
      members: 3,
      windowDays: 90,
    },
    diagnostics,
    visual: { ...visual, diagnostics },
    invalidationAgainstCurrent:
      against && text !== POLICY_SOURCE
        ? {
            changedStages: ['caps'],
            recompute: ['capacity refusals, sizing and the risk-ceiling checks'],
            invalidatesComparisons: true,
            invalidatesCapacity: false,
          }
        : null,
  };
}

const T0 = '2026-12-20T10:00:00Z';

export function piPolicy(p: Partial<PortfolioPolicyDto> = {}): PortfolioPolicyDto {
  const source = p.sourceText ?? POLICY_SOURCE;
  return {
    id: 41,
    name: 'Fund the candidate',
    status: 'Draft',
    tradingAccountId: 7,
    portfolioBacktestRunId: null,
    accountObjectiveId: 12,
    objectiveVersion: 2,
    version: 2,
    hash: 'aa11bb22cc33dd44ee55',
    forkOfPolicyId: null,
    forkOfVersion: null,
    createdBy: 'Person:1',
    createdAtUtc: '2026-12-18T09:00:00Z',
    updatedAtUtc: T0,
    frozenAtUtc: null,
    retiredAtUtc: null,
    concurrencyStamp: 2,
    sourceText: source,
    documentJson: '{}',
    stageHashes: { caps: 'a', scope: 'b' },
    diagnostics: [],
    estimate: {
      alternatives: 1,
      costReruns: 2,
      replays: 3,
      maxReplays: 64,
      members: 3,
      windowDays: 90,
    },
    visual: fixtureVisual(source),
    savedComparisons: 1,
    staleComparisons: 0,
    ...p,
  };
}

export function piPolicyListRow(p: Partial<PortfolioPolicyDto> = {}): PortfolioPolicyDto {
  return {
    ...piPolicy(p),
    sourceText: null,
    documentJson: null,
    stageHashes: null,
    diagnostics: null,
    estimate: null,
    visual: null,
    ...p,
  };
}

export function piRevisions(): PortfolioPolicyRevisionDto[] {
  return [
    {
      id: 502,
      policyId: 41,
      version: 2,
      parentVersion: 1,
      hash: 'aa11bb22cc33dd44ee55',
      changedStages: ['caps'],
      invalidated: [
        {
          comparisonId: 90,
          savedFromVersion: 1,
          stages: ['caps'],
          reason:
            'policy 41 v2 changed caps since v1: the saved result no longer describes the policy',
        },
      ],
      statusAtSave: 'Draft',
      reason: 'Tighter slots',
      author: 'Person:1',
      // gap closure (contract §11): the member's display name; v1 below has none (an older engine) → the raw author.
      authorDisplayName: 'Ada Lovelace',
      authorKind: 'person',
      createdAtUtc: T0,
      sourceText: null,
    },
    {
      id: 501,
      policyId: 41,
      version: 1,
      parentVersion: null,
      hash: '9988776655443322',
      changedStages: ['scope', 'caps', 'priority', 'reserves', 'presentation'],
      invalidated: null,
      statusAtSave: 'Draft',
      reason: 'First draft',
      author: 'Person:1',
      createdAtUtc: '2026-12-18T09:00:00Z',
      sourceText: null,
    },
  ];
}

export function piPolicyDiff(): PolicyDiffDto {
  return {
    policyId: 41,
    from: 1,
    to: 2,
    fromHash: '9988776655443322',
    toHash: 'aa11bb22cc33dd44ee55',
    diff: {
      nodes: [
        {
          id: 'caps',
          kind: 'section',
          enginePath: '$.caps',
          change: 'changed',
          fields: [{ field: 'maxConcurrentPositions', from: 6, to: 5 }],
        },
      ],
      sourceOnly: [
        {
          id: 'source:$.$layout',
          enginePath: '$.$layout',
          change: 'added',
          fromText: null,
          toText: '"$layout": { "x": 10 }',
        },
      ],
      hunks: [
        {
          fromLine: 6,
          fromCount: 1,
          toLine: 6,
          toCount: 2,
          lines: [
            '-  "caps": { "maxConcurrentPositions": 6, "maxOpenRiskPct": 3, },',
            '+  "$layout": { "x": 10 }, // annotation: kept byte for byte',
            '+  "caps": { "maxConcurrentPositions": 5, "maxOpenRiskPct": 3, },',
          ],
        },
      ],
      invalidation: {
        changedStages: ['caps'],
        recompute: ['capacity refusals, sizing and the risk-ceiling checks'],
        invalidatesComparisons: true,
        invalidatesCapacity: false,
      },
      sameDocument: false,
    },
    invalidated: [
      {
        comparisonId: 90,
        savedFromVersion: 1,
        stages: ['caps'],
        reason: 'policy 41 v2 changed caps since v1',
      },
    ],
    affectedSavedComparisons: [90],
  };
}

export function piSaveResult(p: Partial<PolicySaveResult> = {}): PolicySaveResult {
  return {
    policyId: 41,
    version: 3,
    hash: 'ff00ff00ff00ff00',
    status: 'Draft',
    diagnostics: [],
    invalidation: {
      changedStages: ['caps'],
      recompute: ['capacity refusals, sizing and the risk-ceiling checks'],
      invalidatesComparisons: true,
      invalidatesCapacity: false,
    },
    invalidatedComparisons: [
      {
        comparisonId: 91,
        savedFromVersion: 2,
        stages: ['caps'],
        reason: 'policy 41 v3 changed caps since v2',
      },
    ],
    revisionWritten: true,
    ...p,
  };
}

// ── Dependencies / capacity ──

export function piGroups(p: Partial<AccountGroupsDto> = {}): AccountGroupsDto {
  return {
    tradingAccountId: 7,
    stored: true,
    computedAtUtc: T0,
    groups: [
      {
        id: 1,
        groupKey: 'RenamedDuplicate:s1208+s1300',
        kind: 'RenamedDuplicate',
        label: 'One strategy under 2 names: EURUSD momentum, EURUSD momentum (copy)',
        members: ['s1208', 's1300'],
        evidence: [
          {
            kind: 'lineage',
            members: ['s1208', 's1300'],
            detail: 'shared lineage: identical script source; s1300 descends from s1208',
          },
          {
            kind: 'overlappingDecisions',
            members: ['s1208', 's1300'],
            detail:
              '25 of 25 decisions of the smaller member match (same symbol and direction within 60 min)',
            value: 1,
            numerator: 25,
            denominator: 25,
            threshold: 0.6,
          },
        ],
        splitCondition: {
          condition:
            "Split when the lineage differs (script, parameters, parent or descriptor) or decision overlap falls below 60% of the smaller member's decisions over at least 5 decisions each.",
          thresholds: { decisionOverlap: 0.6, minDecisions: 5, toleranceMinutes: 60 },
        },
        sample: {
          note: '25 matched decisions',
          sample: [
            {
              a: 's1208',
              b: 's1300',
              aOpportunity: 'sig:1:acct:7',
              bOpportunity: 'sig:2:acct:7',
              atUtc: T0,
            },
          ],
        },
        provisional: false,
        episodeCount: 25,
        windowFromUtc: '2026-01-01T00:00:00Z',
        windowToUtc: T0,
        computedAtUtc: T0,
        engineVersion: 'pi-dependencies/1',
      },
      {
        id: 2,
        groupKey: 'SharedEconomicRisk:s1208+s1400+s1500',
        kind: 'SharedEconomicRisk',
        label: 'Lose together: EURUSD momentum, GBPUSD carry, EURGBP mean',
        members: ['s1208', 's1400', 's1500'],
        evidence: [
          {
            kind: 'jointLossEpisodes',
            members: ['s1208', 's1400', 's1500'],
            detail: "3 economic joint-loss episode(s) carry 72% of the group's loss",
            value: 0.72,
            numerator: 3,
            threshold: 0.5,
          },
          {
            kind: 'commonExposure',
            members: ['s1208', 's1400', 's1500'],
            detail: 'common currency exposure before the losses: EUR (3 of 3 episodes)',
          },
        ],
        splitCondition: {
          condition:
            'Split when fewer than 2 economic joint-loss episodes remain, or the joint share of their losing days falls below 50% over at least 20 independent episodes.',
          thresholds: { minJointEpisodes: 2, jointShare: 0.5, sufficientEpisodes: 20 },
        },
        sample: {
          note: 'provisional: 3 episode(s) (fewer than 20); every episode is shown',
          sample: [
            {
              fromDay: '2026-11-05',
              toDay: '2026-11-05',
              members: ['s1208', 's1400', 's1500'],
              loss: -1200,
              cause: 'economic',
              causeDetail: 'ECB release',
              commonExposure: { EUR: 1, USD: -1 },
            },
            {
              fromDay: '2026-11-19',
              toDay: '2026-11-19',
              members: ['s1208', 's1400'],
              loss: -800,
              cause: 'economic',
              causeDetail: 'CPI',
              commonExposure: { EUR: 1 },
            },
          ],
        },
        provisional: true,
        episodeCount: 3,
        windowFromUtc: '2026-01-01T00:00:00Z',
        windowToUtc: T0,
        computedAtUtc: T0,
        engineVersion: 'pi-dependencies/1',
      },
      {
        id: 3,
        groupKey: 'SharedOperational:s1600+s1700',
        kind: 'SharedOperational',
        label: 'Fail together operationally: USDJPY scalper, USDJPY breakout',
        members: ['s1600', 's1700'],
        evidence: [
          {
            kind: 'operationalEpisodes',
            members: ['s1600', 's1700'],
            detail:
              '2 joint-loss episode(s), all with an operational cause (2 feedOutage): a feed or execution dependency, not shared economic risk',
            numerator: 2,
          },
        ],
        splitCondition: {
          condition:
            'Split when their joint losses stop coinciding with feed outages or execution delays (fewer than 2 operational episodes).',
          thresholds: { minJointEpisodes: 2, delayMs: 2000, delaySlippagePips: 2 },
        },
        sample: {
          note: 'provisional: 2 episode(s); every episode is shown',
          sample: [
            {
              fromDay: '2026-12-02',
              toDay: '2026-12-02',
              members: ['s1600', 's1700'],
              loss: -300,
              cause: 'feedOutage',
              causeDetail: 'USDJPY feed unavailable 09:00–10:30 UTC',
              commonExposure: {},
            },
          ],
        },
        provisional: true,
        episodeCount: 2,
        windowFromUtc: '2026-01-01T00:00:00Z',
        windowToUtc: T0,
        computedAtUtc: T0,
        engineVersion: 'pi-dependencies/1',
      },
    ],
    report: null,
    ...p,
  };
}

export function piFreshGroups(): AccountGroupsDto {
  return {
    tradingAccountId: 7,
    stored: false,
    computedAtUtc: null,
    groups: [],
    report: {
      engineVersion: 'pi-dependencies/1',
      windowFromUtc: '2026-01-01T00:00:00Z',
      windowToUtc: T0,
      groups: [
        {
          groupKey: 'SharedLineage:s1208+s1800',
          kind: 'SharedLineage',
          label: 'Shared ancestry, separate experiments: EURUSD momentum, EURUSD momentum v2',
          members: ['s1208', 's1800'],
          evidence: [
            {
              kind: 'differentExperiment',
              members: ['s1208', 's1800'],
              detail: 'genuinely different experiments: intervention differs',
              value: 0.2,
              numerator: 4,
              denominator: 20,
              threshold: 0.6,
            },
          ],
          splitCondition:
            'They would be merged as one strategy only if their decisions overlapped (60% or more) and no descriptor disagreed.',
          splitThresholds: { decisionOverlap: 0.6 },
          provisional: false,
          episodeCount: 4,
          sampleNote: 'lineage is structural (no sample needed)',
          sample: [],
        },
      ],
      pairs: [
        {
          a: 's1208',
          b: 's1800',
          lineage: ['common parent 900'],
          descriptorsDiffer: true,
          descriptorDifference: 'intervention',
          decisionsA: 30,
          decisionsB: 20,
          matchedDecisions: 4,
          decisionOverlap: 0.2,
          sharedCurrencies: ['EUR', 'USD'],
          sessionSimilarity: 0.8,
          sameVenue: true,
          sameFeed: true,
          losingDaysA: 10,
          losingDaysB: 8,
          jointLossDays: 2,
          jointShare: 0.125,
          dailyCorrelation: 0.21,
        },
      ],
      episodes: [],
      averageCorrelation: 0.21,
      notes: ['No day on which two or more members lost: no joint-loss evidence in the window.'],
    },
  };
}

export function piCapacity(p: Partial<AccountCapacityDto> = {}): AccountCapacityDto {
  const NOT =
    'Unused capacity is reported with its reason, never scored: no policy is rewarded for allocating everything.';
  return {
    tradingAccountId: 7,
    stored: true,
    computedAtUtc: T0,
    reserves: [
      {
        id: 71,
        reason: 'ConflictingObjectives',
        source: 'Analysis',
        amount: 0.12,
        units: 'shareOfRiskDemand',
        strategyId: null,
        policyId: null,
        policyVersion: null,
        evidence: {
          detail: 'entries refused by slots and the open-risk budget',
          opportunities: 12,
          denominator: 100,
          byReasonKey: { 'capacity.max_open': 9, 'risk.open_risk': 3 },
          sample: ['sig:11:acct:7', 'sig:12:acct:7'],
        },
        revisitEvidence: 'the objective horizon ends (84 days) or the slot cap changes',
        expiresAtUtc: '2027-03-01T00:00:00Z',
        expired: false,
        computedAtUtc: T0,
      },
      {
        id: 72,
        reason: 'DeliberateReserve',
        source: 'Policy',
        amount: 0.05,
        units: 'shareOfRiskDemand',
        strategyId: null,
        policyId: 41,
        policyVersion: 2,
        evidence: {
          detail: 'declared reserve "buffer" of policy 41 v2',
          opportunities: 0,
          denominator: 100,
          byReasonKey: {},
          sample: [],
        },
        revisitEvidence: '20 closed trades of s1300',
        expiresAtUtc: '2026-12-01T00:00:00Z',
        expired: true,
        computedAtUtc: T0,
      },
    ],
    report: null,
    notAScore: NOT,
    analysis: {
      id: 9,
      computationKey: 'cap-key-1',
      classificationVersion: 'pi-capacity-classification/1',
      opportunities: 100,
      demand: 100,
      used: 83,
      unusedShare: 0.17,
      units: 'shareOfRiskDemand',
      unclassifiedOpportunities: 3,
      unclassifiedByReasonKey: { 'ea.unknown_code_77': 2, '(none)': 1 },
      unclassifiedTruncated: false,
      unresolvedOpportunities: 1,
      notes: [NOT],
      windowFromUtc: '2026-09-21T00:00:00Z',
      windowToUtc: T0,
      computedAtUtc: T0,
    },
    unclassified: [
      {
        opportunityId: 'sig:41:acct:7',
        strategyId: 1300,
        stage: 'Rejected',
        reasonKey: 'ea.unknown_code_77',
        normalisedKey: 'ea.unknown_code_77',
        decisionAtUtc: '2026-12-10T09:00:00Z',
        why: "key 'ea.unknown_code_77' (prefix 'ea.') is in none of the pi-capacity-classification/1 lists",
      },
      {
        opportunityId: 'sig:42:acct:7',
        strategyId: 1300,
        stage: 'Rejected',
        reasonKey: 'ea.unknown_code_77',
        normalisedKey: 'ea.unknown_code_77',
        decisionAtUtc: '2026-12-11T09:00:00Z',
        why: "key 'ea.unknown_code_77' (prefix 'ea.') is in none of the pi-capacity-classification/1 lists",
      },
      {
        opportunityId: 'sig:43:acct:7',
        strategyId: null,
        stage: 'Blocked',
        reasonKey: null,
        normalisedKey: null,
        decisionAtUtc: '2026-12-12T09:00:00Z',
        why: 'the refusal carries no reason key',
      },
    ],
    unclassifiedOpportunities: 3,
    unclassifiedTruncated: false,
    ...p,
  };
}

/** A set stored before the engine kept the analysis header (5727b9b3d): unclassified refusals are not recorded. */
export function piLegacyCapacity(): AccountCapacityDto {
  return piCapacity({
    analysis: null,
    unclassified: [],
    unclassifiedOpportunities: 0,
    unclassifiedTruncated: false,
  });
}

export function piFreshCapacity(): AccountCapacityDto {
  const NOT =
    'Unused capacity is reported with its reason, never scored: no policy is rewarded for allocating everything.';
  return {
    tradingAccountId: 7,
    stored: false,
    computedAtUtc: null,
    reserves: [],
    report: {
      tradingAccountId: 7,
      windowFromUtc: '2026-09-21T00:00:00Z',
      windowToUtc: T0,
      opportunities: 100,
      demand: 100,
      used: 70,
      unusedShare: 0.3,
      reserves: [
        {
          reason: 'Liquidity',
          source: 'Analysis',
          amount: 0.04,
          strategyId: 1300,
          policyId: null,
          policyVersion: null,
          detail: 'below the minimum lot after allocation',
          opportunities: 4,
          denominator: 100,
          byReasonKey: { 'sizing.min_lot': 4 },
          sample: ['sig:31:acct:7'],
          revisitEvidence: 'the member weight rises or the broker lot step changes',
          expiresAtUtc: '2027-01-20T00:00:00Z',
        },
      ],
      unclassifiedOpportunities: 2,
      unclassifiedByReasonKey: { 'ea.unknown_code_77': 2 },
      classificationVersion: 'pi-capacity-classification/1',
      unclassified: [
        {
          opportunityId: 'sig:51:acct:7',
          strategyId: 1300,
          stage: 'Rejected',
          reasonKey: 'ea.unknown_code_77',
          normalisedKey: 'ea.unknown_code_77',
          decisionAtUtc: '2026-12-15T09:00:00Z',
          why: "key 'ea.unknown_code_77' (prefix 'ea.') is in none of the pi-capacity-classification/1 lists",
        },
        {
          opportunityId: 'sig:52:acct:7',
          strategyId: 1300,
          stage: 'Rejected',
          reasonKey: 'ea.unknown_code_77',
          normalisedKey: 'ea.unknown_code_77',
          decisionAtUtc: '2026-12-16T09:00:00Z',
          why: "key 'ea.unknown_code_77' (prefix 'ea.') is in none of the pi-capacity-classification/1 lists",
        },
      ],
      unresolvedOpportunities: 1,
      units: 'shareOfRiskDemand',
      notAScore: NOT,
      notes: [
        NOT,
        '2 refusal(s) have no classifiable reason key: listed as unclassified, never assigned a reason.',
      ],
    },
    notAScore: NOT,
    unclassified: null,
    unclassifiedOpportunities: 2,
    unclassifiedTruncated: false,
  };
}

// ── Stress laboratory ──

const STRESS_INSTRUMENT = {
  symbol: 'EURUSD',
  timeframe: 'H1',
  outcomeFamily: 'strategy-backtest:H1',
  opportunities: 12,
};

const STRESS_FRESHNESS: StressFreshnessRecord = {
  version: 'pi-stress-freshness/1',
  purpose: 'Development',
  policyMode: 'Enforce',
  enforced: true,
  allowed: true,
  verdict: 'DevelopmentUsed',
  plannedTrials: 1,
  judgedAtUtc: '2026-12-20T10:00:30Z',
  looks: [
    {
      symbol: 'EURUSD',
      timeframe: 'H1',
      outcomeFamily: 'strategy-backtest:H1',
      fromUtc: '2026-09-01T00:00:00Z',
      toUtc: '2026-12-01T00:00:00Z',
      purpose: 'Development',
      plannedTrials: 1,
      allowed: true,
      verdict: 'DevelopmentUsed',
      policyMode: 'Enforce',
      enforced: true,
      wouldRefuse: false,
      refusalCode: null,
      reason: null,
      inheritedTrialCount: 4,
      newlyTouchedBuckets: 0,
      buckets: [
        {
          periodStartUtc: '2026-09-01T00:00:00Z',
          outcomeFamily: 'strategy-backtest:H1',
          state: 'DevelopmentUsed',
          trialCount: 4,
        },
        {
          periodStartUtc: '2026-10-01T00:00:00Z',
          outcomeFamily: 'strategy-backtest:H1',
          state: 'Untouched',
          trialCount: 0,
        },
      ],
    },
  ],
  reused: [],
  refusedBy: null,
};

const STRESS_EXPOSURE: StressExposureRecord = {
  version: 'pi-stress-exposure/1',
  producerKind: 'PortfolioBacktest',
  keys: ['portfolio-stress:61:EURUSD:H1'],
  trialCount: 1,
  trialRule: 'scenarios × alternatives besides Keep',
  scenarios: 1,
  alternatives: 1,
  instruments: [STRESS_INSTRUMENT],
  staged: true,
  stagedCount: 1,
  outboxIds: [8801],
  entries: [
    {
      producerKey: 'portfolio-stress:61:EURUSD:H1',
      producerKind: 'PortfolioBacktest',
      actorKind: 'Person',
      actorId: 'Person:1',
      symbol: 'EURUSD',
      timeframe: 'H1',
      fromUtc: '2026-09-01T00:00:00Z',
      toUtc: '2026-12-01T00:00:00Z',
      outcomeFamily: 'strategy-backtest:H1',
      trialCount: 1,
      outcomesVisible: true,
      purpose: 'Development',
      occurredAtUtc: '2026-12-20T10:01:00Z',
      sourceRef: 'PortfolioStressRun:61',
      ledgerExposureId: 7001,
      ledgerRecordedAtUtc: '2026-12-20T10:01:05Z',
      ledgerState: 'Recorded',
    },
  ],
  dropped: [],
  note: null,
};

const FIRST_EVENT = {
  seq: 14,
  atUtc: '2026-10-03T08:00:00Z',
  opportunityId: 'sig:77:acct:7',
  memberKey: 's1300',
  symbol: 'EURUSD',
  detail: 'Open position count 1 reached the limit 1',
  holders: ['s1208'],
  openPositions: 1,
  maxPositions: 1,
  openRisk: null,
  openRiskLimit: null,
  marginUsed: null,
  marginLimit: null,
  equity: 10000,
  triggeringRule: null,
};

const SLOT_COUNT = (stressed: number, unstressed: number, offered: number) => ({
  constraint: 'MaxConcurrentPositions',
  constraintKey: 'Capacity:MaxConcurrentPositions',
  family: 'Capacity',
  precedence: 5,
  stressed,
  unstressed,
  change: stressed - unstressed,
  offered,
  unstressedOffered: offered,
  share: stressed / offered,
  unstressedShare: unstressed / offered,
  firstEvent: FIRST_EVENT,
});

const STRESS_BINDING: StressScenarioBinding = {
  ruleVersion: 'pi-stress-binding/1',
  rule: 'the constraint that refused the most entries in the stressed path; ties → larger increase → check order → key',
  constraint: 'MaxConcurrentPositions',
  constraintKey: 'Capacity:MaxConcurrentPositions',
  family: 'Capacity',
  binds: true,
  refusals: 15,
  unstressedRefusals: 2,
  offered: 24,
  share: 0.625,
  boundAlternatives: [1, 2],
  firstEvent: FIRST_EVENT,
  firstEventAlternative: 2,
  tieBreak: null,
  counts: [SLOT_COUNT(15, 2, 24)],
  alternatives: [
    {
      ordinal: 1,
      label: 'Keep',
      constraint: 'MaxConcurrentPositions',
      constraintKey: 'Capacity:MaxConcurrentPositions',
      family: 'Capacity',
      binds: true,
      introducedByStress: true,
      refusals: 8,
      unstressedRefusals: 0,
      offered: 12,
      unstressedOffered: 12,
      share: 0.667,
      taken: 4,
      firstEvent: FIRST_EVENT,
      firstUnstressedEvent: null,
      runnerUp: null,
      tieBreak: null,
      counts: [SLOT_COUNT(8, 0, 12)],
      why: 'Capacity:MaxConcurrentPositions refused 8 of 12 offered entries under capacity × 0.5 (0 without the stress): slots 1 of 1 held by s1208 at the first refusal.',
    },
    {
      ordinal: 2,
      label: "Policy 'Fund the candidate'",
      constraint: 'MaxConcurrentPositions',
      constraintKey: 'Capacity:MaxConcurrentPositions',
      family: 'Capacity',
      binds: true,
      introducedByStress: false,
      refusals: 7,
      unstressedRefusals: 2,
      offered: 12,
      unstressedOffered: 12,
      share: 0.583,
      taken: 3,
      firstEvent: FIRST_EVENT,
      firstUnstressedEvent: FIRST_EVENT,
      runnerUp: 'Capacity:MaxOpenRisk (2)',
      tieBreak: null,
      counts: [SLOT_COUNT(7, 2, 12)],
      why: 'Capacity:MaxConcurrentPositions refused 7 of 12 offered entries under capacity × 0.5 (2 without the stress); runner-up Capacity:MaxOpenRisk with 2.',
    },
  ],
  why: 'Capacity:MaxConcurrentPositions binds: it refused 15 of 24 offered entries across the alternatives under capacity × 0.5 (2 without the stress).',
};

const STRESS_RESULT = {
  version: 'pi-stress/1',
  startStateDigest: 'abc123def4567890',
  simulator: 'ReExecution',
  scenarios: [
    {
      scenario: 'capacity × 0.5',
      kind: 'ReducedCapacity',
      notes: ['slots 3 → 1'],
      affectedOpportunities: 12,
      dropped: [],
      alternatives: [
        {
          ordinal: 1,
          label: 'Keep',
          role: 'Incumbent',
          baselineNet: 12000,
          stressedNet: 4000,
          netChange: -8000,
          baselineDrawdownPct: 4,
          stressedDrawdownPct: 6,
          taken: 4,
          refused: 8,
          refusalsByConstraint: { 'Capacity:MaxConcurrentPositions': 8 },
          compliance: 'Compliant',
          informationViolations: 0,
          unknownOutcomes: 0,
          provenance: {
            name: 'account net result under stress: Keep',
            population: "one account path under 'capacity × 0.5', frozen start abc123def456",
            populationKind: 'AccountPath',
            denominator: 'account (not per trade, not per strategy)',
            units: 'account currency, net of simulated costs',
            currency: 'USD',
            clock: 'NewYork1700',
            missingTreatment: 'ZeroFilled',
            windowFromUtc: '2026-09-01T00:00:00Z',
            windowToUtc: '2026-12-01T00:00:00Z',
          },
        },
        {
          ordinal: 2,
          label: "Policy 'Fund the candidate'",
          role: 'Proposal',
          baselineNet: 12500,
          stressedNet: 3500,
          netChange: -9000,
          baselineDrawdownPct: 3.5,
          stressedDrawdownPct: 7,
          taken: 3,
          refused: 9,
          refusalsByConstraint: { 'Capacity:MaxConcurrentPositions': 7, 'Capacity:MaxOpenRisk': 2 },
          compliance: 'Compliant',
          informationViolations: 0,
          unknownOutcomes: 0,
          versusKeep: -500,
          beatsKeepUnstressed: true,
          beatsKeepStressed: false,
          provenance: {
            name: "account net result under stress: Policy 'Fund the candidate'",
            population: "one account path under 'capacity × 0.5', frozen start abc123def456",
            populationKind: 'AccountPath',
            denominator: 'account (not per trade, not per strategy)',
            units: 'account currency, net of simulated costs',
            currency: 'USD',
            clock: 'NewYork1700',
            missingTreatment: 'ZeroFilled',
            windowFromUtc: '2026-09-01T00:00:00Z',
            windowToUtc: '2026-12-01T00:00:00Z',
          },
        },
      ],
      rankFlips: ["'Policy 'Fund the candidate'' beats Keep unstressed but not under this stress"],
    },
  ],
  notes: [
    "every scenario starts from the comparison's frozen start abc123def456 (verified unchanged) and replays the stored predictions",
    "the comparison ran on ReExecution: the stress replays the same stored opportunity stream, so re-executed members' signals are not re-simulated under stress (stated limitation)",
  ],
};

export function piStressRun(p: Partial<PortfolioStressRunDto> = {}): PortfolioStressRunDto {
  return {
    id: 61,
    comparisonId: 91,
    tradingAccountId: 7,
    portfolioBacktestRunId: null,
    policyId: 41,
    policyVersion: 2,
    status: 'Completed',
    scenarios: { scenarios: [{ kind: 'ReducedCapacity' }] },
    startStateDigest: 'abc123def4567890',
    result: STRESS_RESULT,
    provenance: [],
    trialCount: 1,
    requestedByKind: 'Person',
    queuedAtUtc: T0,
    startedAtUtc: T0,
    completedAtUtc: '2026-12-20T10:01:00Z',
    failureReason: null,
    attempts: 1,
    elapsedMs: 900,
    engineVersion: 'pi-stress/1',
    instruments: [STRESS_INSTRUMENT],
    exposureKeys: ['portfolio-stress:61:EURUSD:H1'],
    freshness: STRESS_FRESHNESS,
    exposure: STRESS_EXPOSURE,
    bindingConstraints: [
      { ordinal: 1, scenario: 'capacity × 0.5', kind: 'ReducedCapacity', binding: STRESS_BINDING },
    ],
    ...p,
  };
}

/** A run stored before engine 5727b9b3d: no instruments, keys, freshness, exposure or binding records. */
export function piLegacyStressRun(): PortfolioStressRunDto {
  return piStressRun({
    id: 64,
    instruments: null,
    exposureKeys: null,
    freshness: null,
    exposure: null,
    bindingConstraints: null,
  });
}

export function piRefusedStressRun(): PortfolioStressRunDto {
  return piStressRun({
    id: 62,
    status: 'Refused',
    result: null,
    provenance: null,
    startStateDigest: null,
    trialCount: 0,
    exposureKeys: null,
    exposure: null,
    bindingConstraints: null,
    freshness: null,
    failureReason:
      'the frozen start cannot be reproduced (comparison abc123def456, now 999888777666): a stress runs only from the SAME frozen start',
  });
}

/** Refused by the RI freshness gate: every look stored, the refused one named, with its policy mode. */
export function piFreshnessRefusedStressRun(): PortfolioStressRunDto {
  return piStressRun({
    id: 65,
    status: 'Refused',
    result: null,
    provenance: null,
    trialCount: 0,
    exposureKeys: null,
    exposure: null,
    bindingConstraints: null,
    freshness: {
      ...STRESS_FRESHNESS,
      allowed: false,
      verdict: 'Spent',
      refusedBy: 'EURUSD H1',
      looks: [
        {
          ...STRESS_FRESHNESS.looks[0],
          allowed: false,
          verdict: 'Spent',
          wouldRefuse: true,
          refusalCode: 'holdout.spent',
          reason: 'the window overlaps a spent holdout',
          buckets: [
            {
              periodStartUtc: '2026-11-01T00:00:00Z',
              outcomeFamily: 'strategy-backtest:H1',
              state: 'Spent',
              trialCount: 12,
            },
          ],
        },
      ],
    },
    failureReason:
      'freshness: holdout.spent — the window overlaps a spent holdout (EURUSD H1; policy mode Enforce)',
  });
}

// ── Comparison (PI-3 fields) / reproduction ──

export function piAuthorComparison(base: PortfolioComparisonDto): PortfolioComparisonDto {
  return {
    ...base,
    policyId: 41,
    policyVersion: 2,
    policyHash: 'aa11bb22cc33dd44ee55',
    resultDigest: 'd1g3st0000111122223333',
    invalidatedAtUtc: null,
    invalidatedByPolicyVersion: null,
    invalidationReason: null,
    decisionJson: JSON.stringify({
      disposition: 'Keep',
      summary: 'Keep the incumbent: the playbook found a cause a reallocation does not remedy.',
      alternatives: [
        { ordinal: 1, label: 'Keep', kind: 'Keep', role: 'Incumbent', verdict: 'Keep' },
        {
          ordinal: 2,
          label: "Policy 'Fund the candidate'",
          kind: 'AddSubstitute',
          role: 'Proposal',
          verdict: 'DiagnoseFirst',
          reasons: [
            'diagnose before reallocating: A model receives little capital → minimum lot rounding (Walk from proposed allocation through permitted size to accepted and filled quantity.)',
          ],
        },
      ],
    }),
    diagnosisJson: JSON.stringify({
      version: 'pi-diagnosis/1',
      ranBeforeProposals: true,
      summary: '1 of 5 observations seen; 1 blocks a reallocation.',
      findings: [
        {
          id: 'little-capital',
          observation: 'A model receives little capital',
          rivalExplanations: [
            'weak evidence',
            'low capacity',
            'minimum lot rounding',
            'repeated priority conflicts',
          ],
          firstCheck:
            'Walk from proposed allocation through permitted size to accepted and filled quantity.',
          observed: true,
          subject: 's1300',
          supported: 'minimum lot rounding',
          evidence: '6 of 9 proposed entries rounded below the minimum lot',
          numbers: { belowMinLot: 6, proposed: 9 },
          blocksReallocation: true,
          concerns: ["Policy 'Fund the candidate'"],
        },
        {
          id: 'contribution-fell',
          observation: 'A previously useful strategy contributes less',
          rivalExplanations: [
            'signal weakened',
            'execution costs changed',
            'the account now blocks its best entries',
          ],
          firstCheck:
            'Reconcile decisions, eligible orders, fills and the frozen baseline over the same period.',
          observed: false,
          evidence: 'eligible R per half unchanged',
          numbers: {},
          blocksReallocation: false,
          concerns: [],
        },
      ],
    }),
  };
}

export function piReproduction(
  p: Partial<ComparisonReproductionResult> = {},
): ComparisonReproductionResult {
  return {
    comparisonId: 91,
    reproduced: true,
    storedResultDigest: 'd1g3st0000111122223333',
    recomputedResultDigest: 'd1g3st0000111122223333',
    storedStartStateDigest: 'abc123def4567890',
    recomputedStartStateDigest: 'abc123def4567890',
    differences: [],
    policyHash: 'aa11bb22cc33dd44ee55',
    stale: false,
    staleReason: null,
    note: 'reproduced: the same frozen start and the same result digest',
    ...p,
  };
}
