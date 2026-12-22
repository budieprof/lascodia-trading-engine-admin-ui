/**
 * Strategy discovery decisions — pure, so specs drive them directly. Everything here reads only the DTOs the engine sent
 * (engine plan §5); a derived figure says what it is derived from, and an unknown stays unknown (null), never 0.
 */
import type { RkState, RkTone } from '@shared/components/research-kit';
import { spaced } from '@shared/components/research-kit';

import type { FreshnessReport } from '@features/research-studio/intelligence/types/ri.types';

import {
  BLOCK_KINDS,
  STAGES,
  type CampaignForecast,
  type CampaignView,
  type CommissionCampaignRequest,
  type ComputeAllowance,
  type DiscoveryRuleDesignDto,
  type DiscoverySettings,
  type DiscoveryStartingPoint,
  type DiscoverySwitch,
  type ParameterRange,
  type RuleBlock,
  type RuleBlockDefinition,
  type RuleCatalogue,
  type RuleDesign,
  type RuleLockKind,
  type SideBySideRow,
} from '../types/sd.types';

// ═══════════════════════════════ switches and module state ═══════════════════════════════

export interface SwitchSpec {
  key: DiscoverySwitch;
  label: string;
  /** The engine's configuration key (plan §5.14). */
  config: string;
  gates: string;
}

/** Every switch of plan §5.14, in the plan's order. Compose ships each one `"false"`. */
export const SWITCHES: readonly SwitchSpec[] = [
  {
    key: 'enabled',
    label: 'Strategy discovery',
    config: 'StrategyDiscoveryOptions:Enabled',
    gates: 'The master switch: nothing below runs while it is off.',
  },
  {
    key: 'builderEnabled',
    label: 'Rule builder',
    config: 'StrategyDiscoveryOptions:BuilderEnabled',
    gates: 'Designs: emit, compile and isolated development evaluations.',
  },
  {
    key: 'searchEnabled',
    label: 'Search methods',
    config: 'StrategyDiscoveryOptions:SearchEnabled',
    gates: 'Random structure, evolution, crossover and numeric tuning.',
  },
  {
    key: 'campaignsEnabled',
    label: 'Campaigns',
    config: 'StrategyDiscoveryOptions:CampaignsEnabled',
    gates: 'Commissioning campaigns and the stage runner.',
  },
  {
    key: 'confirmationEnabled',
    label: 'Confirm once',
    config: 'StrategyDiscoveryOptions:ConfirmationEnabled',
    gates: 'The one-time confirmation on unspent history (also needs exposure capture).',
  },
  {
    key: 'handoffEnabled',
    label: 'Handoff',
    config: 'StrategyDiscoveryOptions:HandoffEnabled',
    gates: 'A confirmed rule becomes a Draft + Paused strategy for Phase 0.',
  },
  {
    key: 'aiAssistedEnabled',
    label: 'AI-assisted search',
    config: 'StrategyDiscoveryOptions:AiAssistedEnabled',
    gates: 'Agent block diffs (with the mandatory AI-off control arm).',
  },
  {
    key: 'learnedAllocationEnabled',
    label: 'Learned allocation',
    config: 'StrategyDiscoveryOptions:LearnedAllocationEnabled',
    gates: 'Method shares learned from earlier campaigns (RI-11).',
  },
  {
    key: 'portfolioCommissioningEnabled',
    label: 'Portfolio commissioning',
    config: 'StrategyDiscoveryOptions:PortfolioCommissioningEnabled',
    gates: 'Portfolio Intelligence can start a “Fill a portfolio need” campaign.',
  },
];

export type ModuleState =
  | { kind: 'on' }
  | { kind: 'off'; reason: string; off: SwitchSpec[] }
  | { kind: 'paused'; reason: string }
  | { kind: 'unknown'; reason: string };

/** The module's state: OFF is the primary state (everything ships off), so it is decided first. */
export function moduleState(
  s: DiscoverySettings | null,
  failure: string | null = null,
): ModuleState {
  if (!s)
    return failure === 'disabled'
      ? {
          kind: 'off',
          reason: 'The engine answered that strategy discovery is switched off.',
          off: [],
        }
      : { kind: 'unknown', reason: 'The switches could not be read.' };
  const off = SWITCHES.filter((w) => !s[w.key]);
  if (!s.enabled)
    return {
      kind: 'off',
      reason:
        'Strategy discovery is switched off for this organisation. Every switch ships off; nothing searches, evaluates or hands off until an administrator turns it on.',
      off,
    };
  if (s.organisationPaused)
    return {
      kind: 'paused',
      reason: 'Strategy discovery is paused for this organisation: no new evaluation starts.',
    };
  return { kind: 'on' };
}

/** A capability's own switch AND the master switch. */
export function capabilityOn(s: DiscoverySettings | null, key: DiscoverySwitch): boolean {
  return !!s && s.enabled && !!s[key];
}

/** Confirmation fails closed while exposure capture is off (decision (c)). null = not known. */
export function confirmationNeedsCapture(s: DiscoverySettings | null): boolean | null {
  if (!s || s.exposureCaptureEnabled === undefined || s.exposureCaptureEnabled === null)
    return null;
  return !s.exposureCaptureEnabled;
}

// ═══════════════════════════════ stages and states ═══════════════════════════════

/** The main path a campaign walks (Closed is the end, not a step). */
export const STAGE_PATH = STAGES.filter((s) => s !== 'Closed');

export function stageIndex(stage: string): number {
  return (STAGE_PATH as readonly string[]).indexOf(stage);
}

export const STAGE_LABELS: Record<string, string> = {
  Commissioned: 'Commission',
  Developing: 'Develop',
  Challenging: 'Challenge',
  Selecting: 'Select',
  Confirming: 'Confirm once',
  HandingOff: 'Hand off',
  Returned: 'Return',
  Observing: 'Observe',
  Closed: 'Closed',
};

export function campaignState(status: string): RkState {
  switch (status) {
    case 'Active':
      return {
        tone: 'info',
        label: 'Active',
        hint: 'The stage runner advances it with no human click.',
      };
    case 'Paused':
      return {
        tone: 'warn',
        label: 'Paused',
        hint: 'No new evaluation starts until it is resumed.',
      };
    case 'Interrupted':
      return {
        tone: 'bad',
        label: 'Interrupted',
        hint: 'A technical outage — never a scientific result.',
      };
    case 'Completed':
      return { tone: 'ok', label: 'Completed' };
    case 'Cancelled':
      return { tone: 'neutral', label: 'Cancelled' };
    case 'Stopped':
      return { tone: 'neutral', label: 'Stopped' };
    default:
      return { tone: 'neutral', label: status ? spaced(status) : 'Unknown' };
  }
}

const OUTCOME_WORDS: Record<string, string> = {
  None: 'No outcome yet',
  HandedOff: 'Handed off',
  ReturnedNoSurvivor: 'Returned: no survivor',
  ReturnedKeepPortfolio: 'Returned: keep the portfolio',
  Unresolved: 'Unresolved',
  NeedsNewData: 'Needs new data',
  StoppedDuplicate: 'Stopped: already answered',
  StoppedBudget: 'Stopped: budget reached',
  DeniedRevisit: 'Stopped: revisit denied',
  Interrupted: 'Interrupted',
};

export function outcomeState(outcome: string): RkState {
  const label = OUTCOME_WORDS[outcome] ?? spaced(outcome || 'Unknown');
  switch (outcome) {
    case 'HandedOff':
      return { tone: 'ok', label };
    case 'ReturnedNoSurvivor':
    case 'ReturnedKeepPortfolio':
      return {
        tone: 'info',
        label,
        hint: 'A rejection is information: the result returns to the question.',
      };
    case 'Unresolved':
    case 'NeedsNewData':
      return { tone: 'warn', label };
    case 'Interrupted':
      return { tone: 'bad', label, hint: 'A technical outage, not a scientific result.' };
    case 'None':
      return { tone: 'neutral', label };
    default:
      return { tone: 'neutral', label };
  }
}

/** Outcomes that ended an attempt before or after evaluation without it surviving. */
export const REJECTED_OUTCOMES = [
  'RefusedInvalid',
  'RefusedLock',
  'RefusedTiming',
  'CompileFailed',
  'DuplicateExact',
  'RejectedScreening',
  'RejectedChallenge',
] as const;

export function isRejected(outcome: string): boolean {
  return (REJECTED_OUTCOMES as readonly string[]).includes(outcome);
}

export function attemptState(outcome: string): RkState {
  switch (outcome) {
    case 'Evaluated':
      return { tone: 'neutral', label: 'Evaluated' };
    case 'Shortlisted':
      return { tone: 'ok', label: 'Shortlisted' };
    case 'Finalist':
      return { tone: 'accent', label: 'Finalist' };
    case 'Interrupted':
      return { tone: 'bad', label: 'Interrupted' };
    case 'CompileFailed':
      return { tone: 'bad', label: 'Compile failed' };
    case 'RefusedTiming':
      return { tone: 'bad', label: 'Refused: timing leak' };
    case 'RefusedLock':
      return { tone: 'bad', label: 'Refused: lock violated' };
    case 'RefusedInvalid':
      return { tone: 'bad', label: 'Refused: invalid' };
    case 'DuplicateExact':
      return { tone: 'neutral', label: 'Exact duplicate' };
    case 'RejectedScreening':
      return { tone: 'info', label: 'Rejected at screening' };
    case 'RejectedChallenge':
      return { tone: 'info', label: 'Rejected at challenge' };
    default:
      return { tone: 'neutral', label: outcome ? spaced(outcome) : 'Unknown' };
  }
}

export function familyState(status: string): RkState {
  switch (status) {
    case 'Open':
      return { tone: 'info', label: 'Open' };
    case 'Shortlisted':
      return { tone: 'ok', label: 'Shortlisted' };
    case 'Finalist':
      return { tone: 'accent', label: 'Finalist' };
    case 'Pruned':
      return { tone: 'neutral', label: 'Pruned' };
    case 'Rejected':
      return { tone: 'info', label: 'Rejected', hint: 'A failed branch — kept and searchable.' };
    default:
      return { tone: 'neutral', label: status ? spaced(status) : 'Unknown' };
  }
}

export function confirmationState(status: string): RkState {
  switch (status) {
    case 'Confirmed':
      return { tone: 'ok', label: 'Confirmed' };
    case 'Failed':
      return { tone: 'info', label: 'Failed', hint: 'The claim ends and the window is spent.' };
    case 'Refused':
      return { tone: 'bad', label: 'Refused' };
    case 'Aborted':
      return { tone: 'neutral', label: 'Aborted' };
    case 'Reserved':
    case 'Running':
      return { tone: 'info', label: spaced(status) };
    default:
      return { tone: 'neutral', label: status ? spaced(status) : 'Unknown' };
  }
}

export const METHOD_LABELS: Record<string, string> = {
  BaselineParent: 'Baseline: parent',
  BaselineSimpleRule: 'Baseline: simple rule',
  BaselineMatchedRandom: 'Baseline: matched random',
  BaselineModelOrLlmRoute: 'Baseline: model / LLM route',
  RandomStructure: 'Random structure',
  Evolutionary: 'Evolutionary',
  Crossover: 'Crossover',
  AiAssisted: 'AI-assisted',
  NumericTuning: 'Numeric tuning',
};

const ACTION_WORDS: Record<string, string> = {
  HandOff: 'Hand off to the autonomous lifecycle',
  Keep: 'Keep the portfolio as it is',
  Reduce: 'Reduce the existing exposure',
  ReduceAndFund: 'Reduce and fund the candidate',
  Substitute: 'Substitute the candidate',
  Defer: 'Defer',
  Return: 'Return to the question: nothing survived',
  NeedsNewData: 'Wait for genuinely new data',
  Stop: 'Stop',
};

/** The report's recommended action in words (an unknown action is spaced, never dropped). */
export function spacedAction(a: string): string {
  return ACTION_WORDS[a] ?? (a ? spaced(a) : 'No recommendation');
}

export function methodLabel(m: string): string {
  return METHOD_LABELS[m] ?? spaced(m);
}

export const STARTING_POINT_LABELS: Record<string, string> = {
  Discover: 'Discover',
  Template: 'Build from a template',
  Improve: 'Improve an existing strategy',
  PortfolioNeed: 'Fill a portfolio need',
};

// ═══════════════════════════════ campaign actions and time ═══════════════════════════════

export interface ActionAvailability {
  allowed: boolean;
  /** Why not (shown beside the disabled control). */
  why: string | null;
}

export interface CampaignActions {
  pause: ActionAvailability;
  resume: ActionAvailability;
  cancel: ActionAvailability;
  fork: ActionAvailability;
  replay: ActionAvailability;
}

const TERMINAL = ['Cancelled', 'Completed', 'Stopped'];

/** What a person holding (or not) `sd.campaign` may do to a campaign in its state. */
export function campaignActions(
  c: CampaignView,
  canCampaign: boolean,
  settings: DiscoverySettings | null,
): CampaignActions {
  const noKey: ActionAvailability = { allowed: false, why: 'Needs the permission sd.campaign.' };
  if (!canCampaign)
    return { pause: noKey, resume: noKey, cancel: noKey, fork: noKey, replay: noKey };
  const offWhy = !capabilityOn(settings, 'campaignsEnabled')
    ? 'Campaigns are switched off (StrategyDiscoveryOptions:CampaignsEnabled).'
    : null;
  const s = c.status;
  const terminal = TERMINAL.includes(s);
  return {
    // Stopping is always allowed (plan §5.16: pause / cancel are allowed for every role).
    pause:
      s === 'Active'
        ? { allowed: true, why: null }
        : {
            allowed: false,
            why: `Only an active campaign can be paused (this one is ${s.toLowerCase()}).`,
          },
    resume:
      s === 'Paused' || s === 'Interrupted'
        ? offWhy
          ? { allowed: false, why: offWhy }
          : { allowed: true, why: null }
        : { allowed: false, why: 'Only a paused or interrupted campaign can be resumed.' },
    cancel: terminal
      ? { allowed: false, why: `The campaign is already ${s.toLowerCase()}.` }
      : { allowed: true, why: null },
    fork: offWhy ? { allowed: false, why: offWhy } : { allowed: true, why: null },
    replay: offWhy
      ? { allowed: false, why: offWhy }
      : c.progress.attempts > 0
        ? { allowed: true, why: null }
        : { allowed: false, why: 'Nothing has been attempted yet: there is nothing to replay.' },
  };
}

export interface Remaining {
  /** null = unknown (no start time sent). */
  hoursLeft: number | null;
  hoursCap: number;
  computeLeftSeconds: number;
  computeCapSeconds: number;
  attemptsLeft: number;
  attemptsCap: number;
  /** The cap that ends the search first, if one is known. */
  binding: 'time' | 'compute' | 'attempts' | null;
}

/** What remains under the campaign's own caps (sd-space/1) — derived from the view and the clock. */
export function remaining(c: CampaignView, nowMs: number): Remaining {
  const caps = c.space.space.caps;
  const started = c.createdAtUtc ? Date.parse(c.createdAtUtc) : NaN;
  const hoursLeft = Number.isFinite(started)
    ? Math.max(0, caps.maxElapsedHours - (nowMs - started) / 3_600_000)
    : null;
  const computeLeft = Math.max(0, caps.maxComputeSeconds - c.progress.computeSeconds);
  const attemptsLeft = Math.max(0, caps.maxAttempts - c.progress.attempts);
  const shares: [Remaining['binding'], number][] = [
    ['compute', caps.maxComputeSeconds > 0 ? computeLeft / caps.maxComputeSeconds : 1],
    ['attempts', caps.maxAttempts > 0 ? attemptsLeft / caps.maxAttempts : 1],
  ];
  if (hoursLeft !== null)
    shares.push(['time', caps.maxElapsedHours > 0 ? hoursLeft / caps.maxElapsedHours : 1]);
  shares.sort((a, b) => a[1] - b[1]);
  return {
    hoursLeft,
    hoursCap: caps.maxElapsedHours,
    computeLeftSeconds: computeLeft,
    computeCapSeconds: caps.maxComputeSeconds,
    attemptsLeft,
    attemptsCap: caps.maxAttempts,
    binding: shares.length ? shares[0][0] : null,
  };
}

/** Why the campaign stopped or was refused, in the engine's words; null while it runs. */
export function stopReason(c: CampaignView): { title: string; reason: string } | null {
  if (c.stop) return { title: spaced(c.stop.situation), reason: c.stop.reason };
  if (['StoppedDuplicate', 'StoppedBudget', 'DeniedRevisit', 'NeedsNewData'].includes(c.outcome))
    return {
      title: OUTCOME_WORDS[c.outcome] ?? spaced(c.outcome),
      reason: c.outcomeReason ?? 'The engine sent no reason.',
    };
  return null;
}

// ═══════════════════════════════ commission preflight ═══════════════════════════════

export interface CommissionForm {
  startingPoint: DiscoveryStartingPoint;
  questionId: string;
  designRecordId: string;
  mandateId: string;
  parentStrategyId: string;
  portfolioCommissionId: string;
  designSpaceJson: string;
  selectionRuleJson: string;
}

function positiveId(v: string): number | null {
  const t = v.trim();
  return /^[1-9]\d{0,15}$/.test(t) ? Number(t) : null;
}

/**
 * An ambiguous request stops BEFORE it is sent, with its reasons (vision §3 "open the brief"). The engine re-checks
 * everything (duplicate, mandate, design record, caps, revisit) and its refusal is shown in its own words.
 */
export function commissionProblems(f: CommissionForm): string[] {
  const p: string[] = [];
  if (positiveId(f.questionId) === null)
    p.push('Name the research question it answers (a question id).');
  if (positiveId(f.designRecordId) === null)
    p.push('Name the frozen design record (ri-design/1) — Execute tools require it.');
  if (positiveId(f.mandateId) === null)
    p.push('Name the mandate whose budget it spends — a campaign runs only inside one.');
  if (f.startingPoint === 'Improve' && positiveId(f.parentStrategyId) === null)
    p.push('“Improve an existing strategy” needs the saved strategy to improve (a strategy id).');
  if (f.startingPoint === 'PortfolioNeed' && positiveId(f.portfolioCommissionId) === null)
    p.push(
      '“Fill a portfolio need” needs the Portfolio Intelligence commission that measured the shortfall.',
    );
  const space = parseObject(f.designSpaceJson);
  if (!space) p.push('The design space is not valid JSON.');
  else {
    if (space['schema'] !== 'sd-space/1')
      p.push('The design space must declare "schema": "sd-space/1".');
    if (typeof space['symbol'] !== 'string' || !space['symbol'])
      p.push('The design space names no market (symbol).');
    if (typeof space['chartTimeframe'] !== 'string' || !space['chartTimeframe'])
      p.push('The design space names no chart timeframe.');
    if (f.startingPoint === 'Template' && !space['template'])
      p.push('“Build from a template” needs "template" in the design space.');
  }
  const rule = parseObject(f.selectionRuleJson);
  if (!rule) p.push('The selection rule is not valid JSON.');
  else if (rule['schema'] !== 'sd-select/1')
    p.push('The selection rule must declare "schema": "sd-select/1".');
  return p;
}

export function commissionBody(f: CommissionForm): CommissionCampaignRequest {
  return {
    startingPoint: f.startingPoint,
    questionId: positiveId(f.questionId) ?? 0,
    designRecordId: positiveId(f.designRecordId) ?? 0,
    mandateId: positiveId(f.mandateId) ?? 0,
    designSpaceJson: f.designSpaceJson,
    selectionRuleJson: f.selectionRuleJson,
    parentStrategyId: f.startingPoint === 'Improve' ? positiveId(f.parentStrategyId) : null,
    portfolioCommissionId:
      f.startingPoint === 'PortfolioNeed' ? positiveId(f.portfolioCommissionId) : null,
  };
}

function parseObject(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// ═══════════════════════════════ builder ═══════════════════════════════

/** The seven slots the vision names, then feature/model and sizing (catalogue order). */
export const SLOT_KINDS = BLOCK_KINDS;

export const KIND_LABELS: Record<string, string> = {
  Context: 'Context',
  Setup: 'Setup',
  Trigger: 'Trigger',
  Order: 'Order',
  Invalidation: 'Invalidation',
  Exit: 'Exit',
  TimeLimit: 'Time limit',
  FeatureOrModel: 'Feature or model',
  Sizing: 'Sizing',
};

export type LockChoice = 'none' | RuleLockKind;

export function lockOf(design: RuleDesign, blockId: string): LockChoice {
  const l = design.locks.locks.find((x) => x.blockId === blockId && !x.parameterIds?.length);
  return l ? (l.kind === 'Semantic' ? 'Semantic' : 'Dependency') : 'none';
}

/** A new design with the block's whole-block lock set to `choice` (parameter-level locks kept). */
export function withLock(design: RuleDesign, blockId: string, choice: LockChoice): RuleDesign {
  const others = design.locks.locks.filter(
    (x) => !(x.blockId === blockId && !x.parameterIds?.length),
  );
  const locks = choice === 'none' ? others : [...others, { blockId, kind: choice }];
  return { ...design, locks: { locks } };
}

/** A new design with `blockId` swapped for `def` — parameters reset to the catalogue's defaults (no number is chosen). */
export function withBlock(
  design: RuleDesign,
  blockId: string,
  def: RuleBlockDefinition,
): RuleDesign {
  return {
    ...design,
    blocks: design.blocks.map((b) =>
      b.id !== blockId
        ? b
        : {
            ...b,
            catalogueKey: `${def.key}`,
            availability: def.availability,
            execution: def.defaultExecution ?? b.execution,
            parameters: def.parameters.map((p) => ({
              id: `${b.id}.${p.name}`,
              kind: p.kind,
              unit: p.unit,
              range: p.range,
              value: null,
              searchable: p.searchable,
            })),
          },
    ),
  };
}

/** Catalogue entries are keyed "trigger.range-break" with a version; designs say "trigger.range-break@1". */
export function defKey(def: RuleBlockDefinition): string {
  return def.key.includes('@') ? def.key : `${def.key}@${def.version}`;
}

export function findDef(cat: RuleCatalogue | null, key: string): RuleBlockDefinition | null {
  if (!cat) return null;
  return cat.blocks.find((d) => defKey(d) === key || d.key === key) ?? null;
}

/**
 * Why a catalogue block cannot go into a slot. The engine's own answer (`WhyUnavailable`, sent as `unavailable`) wins;
 * without it the console reads the catalogue's declared incompatibilities against the design's other blocks (labelled
 * "from the catalogue"). An empty list = available.
 */
export function whyUnavailable(
  dto: DiscoveryRuleDesignDto,
  design: RuleDesign,
  slot: RuleBlock,
  candidate: RuleBlockDefinition,
  cat: RuleCatalogue | null,
): { reasons: string[]; source: 'engine' | 'catalogue' } {
  const key = defKey(candidate);
  if (dto.unavailable)
    return {
      reasons: dto.unavailable
        .filter((u) => u.slotId === slot.id && u.key === key)
        .flatMap((u) => u.reasons),
      source: 'engine',
    };
  const reasons: string[] = [];
  for (const other of design.blocks) {
    if (other.id === slot.id) continue;
    const otherDef = findDef(cat, other.catalogueKey);
    if (
      candidate.incompatibleWith.includes(other.catalogueKey) ||
      candidate.incompatibleWith.includes(otherDef?.key ?? '')
    ) {
      reasons.push(
        candidate.incompatibilityReasons[other.catalogueKey] ??
          candidate.incompatibilityReasons[otherDef?.key ?? ''] ??
          `Incompatible with ${other.catalogueKey} (${other.id}).`,
      );
    }
    if (
      otherDef &&
      (otherDef.incompatibleWith.includes(key) || otherDef.incompatibleWith.includes(candidate.key))
    ) {
      reasons.push(
        otherDef.incompatibilityReasons[key] ??
          otherDef.incompatibilityReasons[candidate.key] ??
          `${other.catalogueKey} (${other.id}) declares it incompatible.`,
      );
    }
  }
  const hole = design.holes.find((h) => h.id === slot.id);
  if (hole && !hole.allowedCatalogueKeys.includes(key))
    reasons.push(
      `The template allows only ${hole.allowedCatalogueKeys.join(', ') || 'no block'} here.`,
    );
  return { reasons: [...new Set(reasons)], source: 'catalogue' };
}

/** How many values a parameter's range holds (choices, or min..max by step). */
export function rangeSize(r: ParameterRange): number {
  if (r.choices?.length) return r.choices.length;
  if (!(r.step > 0) || r.max < r.min) return 1;
  return Math.floor((r.max - r.min) / r.step + 1e-9) + 1;
}

export interface CombinationFactor {
  label: string;
  values: number;
}

/**
 * The combinations a search over this design would face, estimated from the catalogue ranges: every searchable parameter
 * of a block that is NOT locked multiplies by its range size; a template hole multiplies by its allowed blocks. The
 * engine's own `estimatedCombinations` wins when it is sent.
 */
export function combinations(
  design: RuleDesign,
  engineEstimate?: number | null,
): {
  total: number;
  source: 'engine' | 'derived';
  factors: CombinationFactor[];
} {
  const factors: CombinationFactor[] = [];
  for (const b of design.blocks) {
    if (lockOf(design, b.id) !== 'none') continue;
    const lockedParams = new Set(
      design.locks.locks.filter((l) => l.blockId === b.id).flatMap((l) => l.parameterIds ?? []),
    );
    for (const p of b.parameters) {
      if (!p.searchable || lockedParams.has(p.id)) continue;
      const n = rangeSize(p.range);
      if (n > 1) factors.push({ label: p.id, values: n });
    }
  }
  for (const h of design.holes)
    if (h.allowedCatalogueKeys.length > 1)
      factors.push({ label: `hole ${h.id}`, values: h.allowedCatalogueKeys.length });
  const derived = factors.reduce((t, f) => t * f.values, 1);
  if (engineEstimate !== null && engineEstimate !== undefined)
    return { total: engineEstimate, source: 'engine', factors };
  return { total: derived, source: 'derived', factors };
}

export interface BlockDifference {
  blockId: string;
  kind: string;
  change: 'added' | 'removed' | 'replaced' | 'parameters' | 'lock';
  before: string | null;
  after: string | null;
}

/** The rule difference between two designs, block by block (structure, parameter values, locks). */
export function designDifference(a: RuleDesign, b: RuleDesign): BlockDifference[] {
  const out: BlockDifference[] = [];
  const byId = new Map(a.blocks.map((x) => [x.id, x]));
  const seen = new Set<string>();
  for (const nb of b.blocks) {
    seen.add(nb.id);
    const ob = byId.get(nb.id);
    if (!ob) {
      out.push({
        blockId: nb.id,
        kind: nb.kind,
        change: 'added',
        before: null,
        after: nb.catalogueKey,
      });
      continue;
    }
    if (ob.catalogueKey !== nb.catalogueKey) {
      out.push({
        blockId: nb.id,
        kind: nb.kind,
        change: 'replaced',
        before: ob.catalogueKey,
        after: nb.catalogueKey,
      });
      continue;
    }
    const pv = (blk: RuleBlock) =>
      blk.parameters
        .map((p) => `${p.id.split('.').pop()}=${p.value ?? p.range.default}`)
        .join(', ');
    if (pv(ob) !== pv(nb))
      out.push({
        blockId: nb.id,
        kind: nb.kind,
        change: 'parameters',
        before: pv(ob),
        after: pv(nb),
      });
    if (lockOf(a, nb.id) !== lockOf(b, nb.id))
      out.push({
        blockId: nb.id,
        kind: nb.kind,
        change: 'lock',
        before: lockOf(a, nb.id),
        after: lockOf(b, nb.id),
      });
  }
  for (const ob of a.blocks)
    if (!seen.has(ob.id))
      out.push({
        blockId: ob.id,
        kind: ob.kind,
        change: 'removed',
        before: ob.catalogueKey,
        after: null,
      });
  return out;
}

/** `TradeComparison.SideBySideJson` → rows; null when it is not the expected shape (shown as unavailable, never guessed). */
export function parseSideBySide(json: string | null | undefined): SideBySideRow[] | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as unknown;
    const rows = Array.isArray(v) ? v : (v as { rows?: unknown })?.rows;
    if (!Array.isArray(rows)) return null;
    return rows.filter((r) => r && typeof r === 'object') as SideBySideRow[];
  } catch {
    return null;
  }
}

/** A metrics JSON string → numbers only (development folds); unparsable = null. */
export function parseMetrics(json: string | null | undefined): Record<string, number> | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, x] of Object.entries(v ?? {}))
      if (typeof x === 'number' && Number.isFinite(x)) out[k] = x;
    return out;
  } catch {
    return null;
  }
}

/** The text the Copy button puts on the clipboard: the exact stored source, then the replay manifest. */
export function copyBundle(
  dto: DiscoveryRuleDesignDto,
  manifest: { manifestDigest: string; manifestJson: string } | null,
): string {
  const head = [
    `// Strategy discovery design #${dto.designId} — exact stored source`,
    `// source sha256 ${dto.sourceHash ?? 'not sent'} · design ${dto.designHash} · ${dto.emitterVersion} · ${dto.catalogueVersion}`,
  ].join('\n');
  const manifestPart = manifest
    ? `\n\n/* sd-replay/1 manifest — digest ${manifest.manifestDigest}\n${manifest.manifestJson}\n*/\n`
    : '\n\n/* The replay manifest could not be read; download the package for it. */\n';
  return `${head}\n${dto.emittedSource ?? '// no source: the design was refused before emission'}${manifestPart}`;
}

// ═══════════════════════════════ budgets ═══════════════════════════════

/** The freshness window read for a history budget: the last 36 calendar months (UTC). */
export const HISTORY_MONTHS = 36;

export interface HistoryBudget {
  symbol: string;
  timeframe: string | null;
  months: number;
  untouched: number;
  developmentUsed: number;
  spent: number;
  /** Not yet spent on a confirmation (untouched + development used). */
  unspent: number;
  spentLast90Days: number;
  /** Months spent per 30 days over the last 90 (derived). */
  ratePer30Days: number;
  /** null = no recent spend, the runway is not limited by it. */
  runwayDays: number | null;
  confirmationAllowed: boolean;
  refusal: string | null;
}

/** From the RI freshness report (calendar months): what history remains unspent and how fast it is being spent. */
export function historyBudget(r: FreshnessReport, nowMs: number): HistoryBudget {
  const b = r.buckets;
  const spentRows = b.filter((x) => x.state === 'Spent' || x.confirmationSpent);
  const since = nowMs - 90 * 86_400_000;
  const recent = spentRows.filter((x) => x.spentAtUtc && Date.parse(x.spentAtUtc) >= since).length;
  const untouched = b.filter((x) => x.state === 'Untouched' && !x.confirmationSpent).length;
  const dev = b.filter((x) => x.state === 'DevelopmentUsed' && !x.confirmationSpent).length;
  const unspent = untouched + dev;
  const rate = recent / 3;
  return {
    symbol: r.symbol,
    timeframe: r.timeframe,
    months: b.length,
    untouched,
    developmentUsed: dev,
    spent: spentRows.length,
    unspent,
    spentLast90Days: recent,
    ratePer30Days: rate,
    runwayDays: rate > 0 ? Math.floor((unspent / rate) * 30) : null,
    confirmationAllowed: r.confirmationAllowed,
    refusal: r.refusal,
  };
}

export interface AllowanceView {
  todayUsedPct: number | null;
  monthUsedPct: number | null;
  todayLeftSeconds: number;
  monthLeftSeconds: number;
  tone: RkTone;
}

export function allowanceView(a: ComputeAllowance): AllowanceView {
  const pct = (u: number, l: number) => (l > 0 ? (u / l) * 100 : null);
  const t = pct(a.usedTodaySeconds, a.dailyLimitSeconds);
  const m = pct(a.usedMonthSeconds, a.monthlyLimitSeconds);
  const worst = Math.max(t ?? 0, m ?? 0);
  return {
    todayUsedPct: t,
    monthUsedPct: m,
    todayLeftSeconds: Math.max(0, a.dailyLimitSeconds - a.usedTodaySeconds),
    monthLeftSeconds: Math.max(0, a.monthlyLimitSeconds - a.usedMonthSeconds),
    tone: worst >= 100 ? 'bad' : worst >= 80 ? 'warn' : 'ok',
  };
}

// ═══════════════════════════════ forecast ═══════════════════════════════

export interface ForecastVerdict {
  state: RkState;
  /** Within the forecast's range? null = no actual yet or no range. */
  withinRange: boolean | null;
  /** actual(selected) − actual(unchanged); null when either is unknown. */
  versusUnchanged: number | null;
  sentence: string;
}

/** What happened at the horizon against what was expected — and against leaving things alone. */
export function forecastVerdict(f: CampaignForecast, nowMs: number): ForecastVerdict {
  const a = f.actual?.value ?? null;
  const u = f.unchangedAlternative.actual?.value ?? null;
  const vs = a !== null && u !== null ? a - u : null;
  const lo = f.expected.low;
  const hi = f.expected.high;
  const within = a !== null && lo !== null && hi !== null ? a >= lo && a <= hi : null;
  if (f.status === 'Indeterminate')
    return {
      state: { tone: 'warn', label: 'Indeterminate' },
      withinRange: null,
      versusUnchanged: vs,
      sentence: 'Events are missing, so the outcome cannot be judged.',
    };
  if (f.status !== 'Matured' || a === null) {
    const before = Date.parse(f.horizonUtc) > nowMs;
    return {
      state: { tone: 'info', label: before ? 'Before the horizon' : 'Awaiting the outcome' },
      withinRange: null,
      versusUnchanged: vs,
      sentence: before
        ? 'The horizon has not been reached; nothing is judged yet.'
        : 'The horizon has passed; the outcome is not recorded yet.',
    };
  }
  const better = vs === null ? null : vs > 0;
  return {
    state:
      within === false
        ? { tone: 'warn', label: 'Outside the forecast' }
        : { tone: 'ok', label: within ? 'Within the forecast' : 'Matured' },
    withinRange: within,
    versusUnchanged: vs,
    sentence:
      better === null
        ? 'The unchanged alternative’s outcome is not recorded, so leaving things alone cannot be compared.'
        : better
          ? 'The selected strategy did better than leaving things alone.'
          : 'Leaving things alone did as well or better than the selected strategy.',
  };
}

// ═══════════════════════════════ families ═══════════════════════════════

export interface FamilyNode<T extends { id: number; parentFamilyIds?: number[] | null }> {
  family: T;
  depth: number;
  /** The parent shown above it (the first known one); others are listed in the detail. */
  parentId: number | null;
}

/**
 * The family tree in reading order: roots first (by id), each followed by its descendants. A family whose parents are
 * not in the list is a root. Cycles cannot hang it (each family is placed once). Without edges it is the flat list.
 */
export function familyTree<T extends { id: number; parentFamilyIds?: number[] | null }>(
  families: readonly T[],
): FamilyNode<T>[] {
  const byId = new Map(families.map((f) => [f.id, f]));
  const children = new Map<number, T[]>();
  const roots: T[] = [];
  for (const f of families) {
    const parent = (f.parentFamilyIds ?? []).find((p) => p !== f.id && byId.has(p));
    if (parent === undefined) roots.push(f);
    else children.set(parent, [...(children.get(parent) ?? []), f]);
  }
  const out: FamilyNode<T>[] = [];
  const placed = new Set<number>();
  const walk = (f: T, depth: number, parentId: number | null) => {
    if (placed.has(f.id)) return;
    placed.add(f.id);
    out.push({ family: f, depth, parentId });
    for (const c of [...(children.get(f.id) ?? [])].sort((a, b) => a.id - b.id))
      walk(c, depth + 1, f.id);
  };
  for (const r of [...roots].sort((a, b) => a.id - b.id)) walk(r, 0, null);
  for (const f of families) walk(f, 0, null); // anything left by a cycle
  return out;
}
