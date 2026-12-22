/**
 * W8 governance decisions the console makes before asking the engine (engine `Governance/*.cs`). The engine stays the
 * authority — every handler re-checks the caller against the study — so these only decide what to OFFER and how to
 * word it: who counts as the owner, which share rights the organisation's data-use policy forbids, how a policy change
 * narrows, what a proposal or schedule may do next, which export parts were withheld and why. Pure: specs drive it.
 */
import type { ResearchStudyDetail, ResearchStudyRun } from '../research-studio.types';
import type {
  EffectiveDataUsePolicy,
  ExportPart,
  ResearchDatasetRight,
  ResearchProposal,
  ResearchQuarantine,
  ResearchRunExport,
  ResearchSchedule,
  ResearchStudyShare,
  SetDataPolicyRequest,
  SetDatasetRightRequest,
  ShareCandidates,
  ShareRight,
  ProposalAcceptance,
  ExperimentLimits,
} from '../types/governance.types';
import type { DiffLine } from './text-diff';
import { engineUtcMs } from './studio-format';
import { utcStamp } from '@shared/components/research-kit/rk-format';
import type { RkState } from '@shared/components/research-kit/rk-states';

// ── Who am I to this study ──────────────────────────────────────────────────

export type StudyRole = 'owner' | 'manager' | 'editor' | 'recipient' | 'reader';

/** The signed-in admin user id from the per-person storage key (`u<id>`); null when unknown. */
export function personIdFromUserKey(userKey: string | null | undefined): number | null {
  const m = /^u(\d+)$/.exec(userKey ?? '');
  return m ? Number(m[1]) : null;
}

/**
 * The caller's role, from the engine's `access` (level Full / Manage / Shared) and the owner id. A Full level on a
 * PRIVATE study is only ever its owner (engine `StudyAccess`), so the owner is known even when the person id is not.
 */
export function studyRole(study: ResearchStudyDetail | null, me: number | null): StudyRole {
  if (!study) return 'reader';
  const level = study.access?.level ?? null;
  const owner = study.ownerAdminUserId != null && me != null && study.ownerAdminUserId === me;
  if (owner) return 'owner';
  if (level === 'Full' && study.visibility === 'Private') return 'owner';
  if (level === 'Manage') return 'manager';
  if (level === 'Shared') return 'recipient';
  if (level === 'Full') return 'editor';
  // An older engine without `access`: an organisation-visible study is editable by studio.edit holders.
  return 'editor';
}

export const ROLE_TEXT: Record<StudyRole, string> = {
  owner: 'You own this study.',
  manager:
    'You see this study as a research manager (read everything, cancel runs, revoke shares, review quarantine — never an editor).',
  editor:
    'This study is visible to the whole organisation; you can work on it with your permissions.',
  recipient: 'This study is shared with you read-only.',
  reader: 'You can read this study.',
};

export function visibilityText(v: string | null | undefined): string {
  return v === 'Private'
    ? 'Private: its owner, the people and teams it is shared with (read-only) and research managers.'
    : 'Organisation: every member holding studio.read in this organisation.';
}

/** What a visibility change does (shown in its confirmation). */
export function visibilityChangeText(to: 'Organisation' | 'Private', liveShares: number): string {
  if (to === 'Organisation')
    return (
      'Every member holding studio.read will see this study, its revisions, runs and results.' +
      (liveShares > 0
        ? ` The ${liveShares} live share${liveShares === 1 ? '' : 's'} will be revoked (everyone can read it now).`
        : '')
    );
  return 'Only you, research managers and the people you share it with will see it. Members who could read it until now lose access at once.';
}

// ── Shares ──────────────────────────────────────────────────────────────────

export type ShareState = 'live' | 'revoked' | 'expired';

export function shareState(s: ResearchStudyShare, nowMs = Date.now()): ShareState {
  if (s.revokedAtUtc) return 'revoked';
  if (s.expiresAtUtc && (engineUtcMs(s.expiresAtUtc) ?? NaN) <= nowMs) return 'expired';
  return 'live';
}

export const RIGHT_TEXT: Record<ShareRight, string> = {
  Source: 'Source — the study document and the Pine feature program.',
  Predictions: 'Predictions — row-level dated out-of-sample predictions.',
  Weights: 'Weights — fitted model weights.',
  LicensedInputs: 'Licensed inputs — the input rows the study read.',
};

/**
 * Why the organisation's policy forbids a right (null = the policy allows it). Dataset rules can still refuse one for a
 * particular study; the engine says so when the share is sent.
 */
export function rightRefusal(
  policy: EffectiveDataUsePolicy | null,
  right: ShareRight,
): string | null {
  if (!policy) return null;
  if (!policy.allowResearchUse)
    return 'Research data-use consent is withdrawn for this organisation.';
  switch (right) {
    case 'Predictions':
      return policy.allowRowLevelExport
        ? null
        : 'The organisation’s data-use policy forbids row-level export.';
    case 'Weights':
      return policy.allowWeightsExport
        ? null
        : 'The organisation’s data-use policy forbids exporting model weights.';
    case 'LicensedInputs':
      return policy.allowInputExport
        ? null
        : 'The organisation’s data-use policy forbids exporting input rows.';
    default:
      return null;
  }
}

/** Why the study cannot be shared at all now (null = it can). */
export function shareRefusal(
  study: ResearchStudyDetail | null,
  role: StudyRole,
  policy: EffectiveDataUsePolicy | null,
): string | null {
  if (!study) return 'The study is not loaded.';
  if (role !== 'owner')
    return 'Only the study’s owner can share it. Recipients and research managers cannot grant access.';
  if (study.visibility !== 'Private')
    return 'This study is visible to the whole organisation already; make it private before sharing it with named people.';
  if (study.quarantineId)
    return 'The study is quarantined: nothing can be shared until a research manager clears it.';
  if (policy && (!policy.allowResearchUse || !policy.allowSharing))
    return 'The organisation’s data-use policy does not allow sharing research.';
  return null;
}

/** Problems with a share form before it is sent (none = send it). */
export function shareFormProblems(
  f: {
    principalId: number | null;
    scope: string;
    subjectId: number | null;
    expiresAtUtc: string | null;
    note: string;
  },
  nowMs = Date.now(),
): string[] {
  const p: string[] = [];
  if (!f.principalId || f.principalId <= 0) p.push('Choose the member or team to share with.');
  if (f.scope !== 'Study' && !f.subjectId) p.push(`Choose the ${f.scope.toLowerCase()} to share.`);
  if (f.expiresAtUtc) {
    const t = engineUtcMs(f.expiresAtUtc) ?? NaN;
    if (!Number.isFinite(t)) p.push('The expiry is not a date.');
    else if (t <= nowMs) p.push('The expiry must be in the future.');
    else if (t >= nowMs + 366 * 86_400_000) p.push('A share expires within a year.');
  }
  if (f.note.length > 1000) p.push('The note is at most 1000 characters.');
  return p;
}

// ── Data-use policy ─────────────────────────────────────────────────────────

export type PolicyFlag = Exclude<keyof SetDataPolicyRequest, 'expectedVersion' | 'reason'>;

export const POLICY_FLAGS: readonly { key: PolicyFlag; label: string; help: string }[] = [
  {
    key: 'allowResearchUse',
    label: 'Research data-use consent',
    help: 'The organisation’s own research on its data. Withdrawing it quarantines ALL research and stops notebooks.',
  },
  {
    key: 'allowSharing',
    label: 'Sharing',
    help: 'Owners may share private studies read-only inside the organisation.',
  },
  {
    key: 'allowRowLevelExport',
    label: 'Row-level export',
    help: 'Dated predictions may leave in exports and shares.',
  },
  {
    key: 'allowWeightsExport',
    label: 'Weights export',
    help: 'Fitted model weights may leave in exports and shares.',
  },
  {
    key: 'allowInputExport',
    label: 'Input export',
    help: 'Input rows (bars, features) may leave in exports and shares.',
  },
  {
    key: 'allowAssistantProposals',
    label: 'Assistant proposals',
    help: 'The assistant may offer experiments as approval cards.',
  },
  {
    key: 'allowScheduledExperiments',
    label: 'Scheduled experiments',
    help: 'Owners may schedule generated revisions under budgets.',
  },
  {
    key: 'allowNotebooks',
    label: 'Notebooks',
    help: 'Managed notebook kernels may be requested and claimed.',
  },
];

export function policyRequest(p: EffectiveDataUsePolicy): Omit<SetDataPolicyRequest, 'reason'> {
  return {
    allowResearchUse: p.allowResearchUse,
    allowSharing: p.allowSharing,
    allowRowLevelExport: p.allowRowLevelExport,
    allowWeightsExport: p.allowWeightsExport,
    allowInputExport: p.allowInputExport,
    allowAssistantProposals: p.allowAssistantProposals,
    allowScheduledExperiments: p.allowScheduledExperiments,
    allowNotebooks: p.allowNotebooks,
    expectedVersion: p.version,
  };
}

export interface PolicyChange {
  narrowed: PolicyFlag[];
  widened: PolicyFlag[];
  /** Consent withdrawn: every study of the organisation is quarantined and notebooks stop. */
  withdrawsConsent: boolean;
}

export function policyChange(
  before: EffectiveDataUsePolicy,
  after: Omit<SetDataPolicyRequest, 'reason' | 'expectedVersion'>,
): PolicyChange {
  const narrowed: PolicyFlag[] = [];
  const widened: PolicyFlag[] = [];
  for (const { key } of POLICY_FLAGS) {
    if (before[key] && !after[key]) narrowed.push(key);
    if (!before[key] && after[key]) widened.push(key);
  }
  return {
    narrowed,
    widened,
    withdrawsConsent: before.allowResearchUse && !after.allowResearchUse,
  };
}

/** The word a person must type to withdraw research consent (typed confirmation). */
export const CONSENT_WITHDRAWAL_WORD = 'WITHDRAW';

// ── Dataset rules ───────────────────────────────────────────────────────────

export const DATASET_TIMEFRAMES = ['*', 'M1', 'M5', 'M15', 'H1', 'H4', 'D1'] as const;

export function datasetRuleProblems(r: SetDatasetRightRequest): string[] {
  const p: string[] = [];
  const sym = r.symbol.trim();
  if (!sym) p.push('Give a symbol, or * for every symbol.');
  else if (sym !== '*' && !/^[A-Za-z0-9._-]{1,32}$/.test(sym))
    p.push('The symbol is letters, digits, “.”, “_” or “-” (or *).');
  if (!(DATASET_TIMEFRAMES as readonly string[]).includes(r.timeframe))
    p.push('Choose a timeframe (or *).');
  if ((r.licenseRef ?? '').length > 200) p.push('The licence reference is at most 200 characters.');
  if ((r.note ?? '').length > 1000) p.push('The note is at most 1000 characters.');
  return p;
}

/** How specific a rule is (the engine applies the most specific: exact symbol+timeframe > symbol > timeframe > `*`). */
export function ruleSpecificity(r: Pick<ResearchDatasetRight, 'symbol' | 'timeframe'>): number {
  return (r.symbol !== '*' ? 2 : 0) + (r.timeframe !== '*' ? 1 : 0);
}

/** The rule the engine would apply to a symbol × timeframe (null = no rule: the defaults allow research). */
export function effectiveRule(
  rules: readonly ResearchDatasetRight[],
  symbol: string,
  timeframe: string,
): ResearchDatasetRight | null {
  const matching = rules.filter(
    (r) =>
      (r.symbol === '*' || r.symbol.toUpperCase() === symbol.toUpperCase()) &&
      (r.timeframe === '*' || r.timeframe === timeframe),
  );
  return matching.sort((a, b) => ruleSpecificity(b) - ruleSpecificity(a))[0] ?? null;
}

/** What saving a rule does (for its confirmation). */
export function datasetRuleConsequence(
  before: ResearchDatasetRight | null,
  after: SetDatasetRightRequest,
): string | null {
  const optsOut = !after.allowResearch && (before ? before.allowResearch : true);
  if (optsOut)
    return `Opting ${after.symbol} ${after.timeframe} out of research quarantines every study that reads it (draft or any revision); a research manager reviews each.`;
  if (after.licensed && !before?.licensed)
    return 'Licensed: the input rows never leave the organisation (exports and shares withhold them).';
  return null;
}

// ── Quarantine ──────────────────────────────────────────────────────────────

export function quarantineSubjectText(q: ResearchQuarantine): string {
  const kind =
    q.subjectType === 'DatasetSnapshot'
      ? 'Dataset snapshot'
      : q.subjectType === 'NotebookSession'
        ? 'Notebook session'
        : q.subjectType === 'ModelImport'
          ? 'Model import'
          : q.subjectType;
  return `${kind} #${q.subjectId}`;
}

export const QUARANTINE_CAUSE_TEXT: Record<string, string> = {
  ConsentWithdrawn: 'research consent withdrawn',
  DatasetRightsRevoked: 'a dataset was opted out',
  Manual: 'quarantined by a research manager',
  BadData: 'bad data',
  Leakage: 'leakage',
  ContaminatedHoldout: 'contaminated holdout',
};

export function quarantineCauseText(cause: string): string {
  return QUARANTINE_CAUSE_TEXT[cause] ?? cause;
}

export function canReviewQuarantine(q: ResearchQuarantine, isManager: boolean): boolean {
  return isManager && q.state === 'Open';
}

// ── Proposals (approval cards) ──────────────────────────────────────────────

export interface ProposalSection {
  label: string;
  unchanged: boolean;
  tooLarge: boolean;
  lines: DiffLine[];
}

/**
 * Parses the engine's proposal diff (`SourceDiff.Of`: `--- label (base)` / `+++ label (proposed)` headers, then
 * `@@ +n +text` and `@@ -n -text` lines; `--- label (unchanged)`; or a too-large note with both SHA-256s).
 */
export function parseProposalDiff(diff: string): ProposalSection[] {
  const out: ProposalSection[] = [];
  let cur: ProposalSection | null = null;
  for (const raw of (diff ?? '').replace(/\r\n/g, '\n').split('\n')) {
    if (raw.startsWith('--- ')) {
      const m =
        /^--- (.+?) \((base|unchanged)\)$/.exec(raw) ?? /^--- (.+?) before sha256:/.exec(raw);
      cur = {
        label: m ? m[1] : raw.slice(4),
        unchanged: !!m && m[2] === 'unchanged',
        tooLarge: raw.includes('sha256:'),
        lines: [],
      };
      out.push(cur);
      continue;
    }
    if (!cur || raw.startsWith('+++ ')) continue;
    const m = /^@@ ([+-])(\d+) [+-](.*)$/.exec(raw);
    if (!m) continue;
    const line = Number(m[2]);
    cur.lines.push(
      m[1] === '+'
        ? { op: 'insert', text: m[3], oldLine: null, newLine: line }
        : { op: 'delete', text: m[3], oldLine: line, newLine: null },
    );
  }
  return out;
}

export type ProposalPhase = 'open' | 'expired' | 'decided';

export function proposalPhase(p: ResearchProposal, nowMs = Date.now()): ProposalPhase {
  if (p.status !== 'Proposed') return 'decided';
  return (engineUtcMs(p.expiresAtUtc) ?? NaN) <= nowMs ? 'expired' : 'open';
}

export interface ProposalBudget {
  trialsShare: number | null;
  computeShare: number | null;
  overTrials: boolean;
  overCompute: boolean;
}

/** Planned trials and the estimate against the proposal's own budgets. */
export function proposalBudget(p: ResearchProposal): ProposalBudget {
  const trialsShare = p.trialBudget > 0 ? p.plannedTrials / p.trialBudget : null;
  const computeShare =
    p.estimatedSeconds != null && p.computeBudgetSeconds > 0
      ? p.estimatedSeconds / p.computeBudgetSeconds
      : null;
  return {
    trialsShare,
    computeShare,
    overTrials: trialsShare != null && trialsShare > 1,
    overCompute: computeShare != null && computeShare > 1,
  };
}

export interface AcceptOffer {
  /** Whether Accept is offered at all. */
  can: boolean;
  /** Whether the run is queued with it (needs studio.run). */
  queueRun: boolean;
  /** Why it cannot be accepted, or how it will be accepted. */
  note: string;
}

/** Accept needs studio.edit and a writable study; queueing the run also needs studio.run (else freeze only). */
export function acceptOffer(
  p: ResearchProposal,
  opts: { canEdit: boolean; canRun: boolean; writable: boolean; nowMs?: number },
): AcceptOffer {
  const phase = proposalPhase(p, opts.nowMs);
  if (phase === 'decided')
    return { can: false, queueRun: false, note: `This proposal is ${p.status}.` };
  if (phase === 'expired')
    return { can: false, queueRun: false, note: 'This proposal expired undecided.' };
  if (!opts.writable)
    return {
      can: false,
      queueRun: false,
      note: 'You cannot change this study (read-only or quarantined).',
    };
  if (!opts.canEdit)
    return { can: false, queueRun: false, note: 'Accepting a proposal needs studio.edit.' };
  if (p.queueRun && !opts.canRun)
    return {
      can: true,
      queueRun: false,
      note: 'You do not hold studio.run: accepting freezes the revision only, and someone who holds it queues the run.',
    };
  return {
    can: true,
    queueRun: p.queueRun,
    note: p.queueRun
      ? `Accepting freezes the proposed revision and queues its run under a ${p.computeBudgetSeconds} s compute budget.`
      : 'Accepting freezes the proposed revision; no run is queued.',
  };
}

export function proposalProblems(f: {
  reason: string;
  generatorName: string;
  generatorVersion: string;
  trialBudget: number | null;
  computeBudgetSeconds: number | null;
}): string[] {
  const p: string[] = [];
  if (!f.reason.trim()) p.push('Say why this experiment is worth running.');
  if (f.reason.length > 2000) p.push('The reason is at most 2000 characters.');
  if (!f.generatorName.trim() || f.generatorName.length > 100)
    p.push('Name the generator (1–100 characters).');
  if (!f.generatorVersion.trim() || f.generatorVersion.length > 60)
    p.push('Give the generator version (1–60 characters).');
  if (!f.trialBudget || f.trialBudget < 1) p.push('The trial budget is at least 1.');
  if (!f.computeBudgetSeconds || f.computeBudgetSeconds < 60)
    p.push('The compute budget is at least 60 seconds.');
  return p;
}

// ── Schedules ───────────────────────────────────────────────────────────────

export type ScheduleAction = 'pause' | 'resume' | 'cancel';

/** Actions the engine accepts now: the owner pauses/resumes/cancels; a research manager pauses or cancels. */
export function scheduleActions(
  s: ResearchSchedule,
  opts: { isOwner: boolean; isManager: boolean; canRun: boolean },
): ScheduleAction[] {
  if (!opts.canRun || (!opts.isOwner && !opts.isManager)) return [];
  const out: ScheduleAction[] = [];
  if (s.status === 'Active') out.push('pause');
  if (s.status === 'Paused' && opts.isOwner) out.push('resume');
  if (s.status !== 'Cancelled' && s.status !== 'Exhausted' && s.status !== 'Expired')
    out.push('cancel');
  return out;
}

export interface ScheduleUsage {
  trials: number;
  compute: number;
  firings: number;
}

/** Fractions (0–1, capped) of each budget used. */
export function scheduleUsage(s: ResearchSchedule): ScheduleUsage {
  const f = (used: number, total: number) =>
    total > 0 ? Math.min(1, Math.max(0, used / total)) : 0;
  return {
    trials: f(s.trialsUsed, s.totalTrialBudget),
    compute: f(s.computeSecondsUsed, s.computeBudgetSeconds),
    firings: f(s.firings, s.maxFirings),
  };
}

export interface ScheduleForm {
  baseRevisionId: number | null;
  generator: 'rollForward' | 'rerun';
  reason: string;
  cadenceHours: number | null;
  trialBudgetPerFiring: number | null;
  totalTrialBudget: number | null;
  computeBudgetSeconds: number | null;
  maxFirings: number | null;
  expiresAtUtc: string;
}

export function scheduleProblems(
  f: ScheduleForm,
  opts: { holdoutRevision: boolean; nowMs?: number },
): string[] {
  const now = opts.nowMs ?? Date.now();
  const p: string[] = [];
  if (!f.baseRevisionId) p.push('Choose the base revision.');
  if (f.generator === 'rollForward' && opts.holdoutRevision)
    p.push(
      'Roll-forward is refused for a revision with a reserved holdout: moving the dataset end would read the holdout.',
    );
  if (!f.reason.trim()) p.push('Say why the schedule exists.');
  if (!f.cadenceHours || f.cadenceHours < 1 || f.cadenceHours > 24 * 90)
    p.push('The cadence is 1 hour to 90 days.');
  if (!f.trialBudgetPerFiring || f.trialBudgetPerFiring < 1)
    p.push('Each firing may run at least 1 trial.');
  if (
    !f.totalTrialBudget ||
    (f.trialBudgetPerFiring && f.totalTrialBudget < f.trialBudgetPerFiring)
  )
    p.push('The total trial budget covers at least one firing.');
  if (!f.computeBudgetSeconds || f.computeBudgetSeconds < 60)
    p.push('The compute budget is at least 60 seconds.');
  if (!f.maxFirings || f.maxFirings < 1) p.push('Allow at least one firing.');
  const exp = engineUtcMs(f.expiresAtUtc) ?? NaN;
  if (!Number.isFinite(exp)) p.push('Choose when the schedule ends.');
  else if (exp <= now || exp >= now + 366 * 86_400_000)
    p.push('A schedule ends in the future and within a year.');
  return p;
}

/** Whether a revision's document reserves a holdout (roll-forward would read it). */
export function documentHasHoldout(studyJson: string | null | undefined): boolean {
  if (!studyJson) return false;
  return /"holdoutFromUtc"\s*:\s*"[^"]+"/.test(studyJson);
}

// ── Export and report ───────────────────────────────────────────────────────

export const PART_TEXT: Record<ExportPart, string> = {
  Source: 'Source — the frozen study document and feature program',
  Predictions: 'Predictions — dated out-of-sample rows',
  Weights: 'Weights — fitted models',
  Inputs: 'Inputs — the bars the run read',
};

/** Export (JSON bundle) only for a completed run; a report for any finished run (completed, failed or cancelled). */
export function exportEligibility(run: Pick<ResearchStudyRun, 'status'>): {
  exportable: boolean;
  reportable: boolean;
  note: string | null;
} {
  const finished =
    run.status === 'Completed' || run.status === 'Failed' || run.status === 'Cancelled';
  if (run.status === 'Completed') return { exportable: true, reportable: true, note: null };
  if (finished)
    return {
      exportable: false,
      reportable: true,
      note: `The run ${run.status.toLowerCase()}: a report covers it (with its partial results named as an evidence gap); only a completed run can be exported.`,
    };
  return {
    exportable: false,
    reportable: false,
    note: 'The run has not finished: export and report become available once it does.',
  };
}

export interface ExportOutcome {
  included: string[];
  withheld: { part: string; reason: string }[];
  /** Requested parts the engine neither included nor named as withheld (should not happen; shown if it does). */
  unaccounted: string[];
}

export function exportOutcome(
  requested: readonly ExportPart[],
  ex: Pick<ResearchRunExport, 'includedParts' | 'withheld'>,
): ExportOutcome {
  const norm = (s: string) => s.toLowerCase();
  const included = ex.includedParts ?? [];
  const withheld = ex.withheld ?? [];
  const accounted = new Set([...included, ...withheld.map((w) => w.part)].map(norm));
  return {
    included,
    withheld,
    unaccounted: requested.filter((p) => !accounted.has(norm(p))),
  };
}

export function exportFileName(studyId: number, runId: number): string {
  return `research-study-${studyId}-run-${runId}.json`;
}

// ── Research manager: every study, paged (POST studies/list) ─────────────────

export const STUDY_PAGE_SIZES = [25, 50, 100] as const;

export interface StudiesQuery {
  page: number;
  pageSize: number;
  /** `ResearchStudyFilter.Search`: name or description, case-insensitive. */
  search: string;
  includeArchived: boolean;
}

/**
 * The list request for one page. Criteria go in the NESTED `filter` (`ResearchStudyFilter`: search, includeArchived —
 * a flat filter field is refused `-12`), and the sort is explicit (newest update first), never the ascending default.
 */
export function studiesRequest(q: StudiesQuery): {
  currentPage: number;
  itemCountPerPage: number;
  filter: { includeArchived: boolean; search?: string };
  sortBy: string;
  sortDirection: 'desc';
} {
  const search = q.search.trim();
  return {
    currentPage: Math.max(1, Math.floor(q.page)),
    itemCountPerPage: q.pageSize,
    filter: { includeArchived: q.includeArchived, ...(search ? { search } : {}) },
    sortBy: 'UpdatedAtUtc',
    sortDirection: 'desc',
  };
}

export interface PageWindow {
  page: number;
  pages: number;
  /** 1-based index of the first and last row shown (0 when nothing). */
  from: number;
  to: number;
  total: number;
  hasPrev: boolean;
  hasNext: boolean;
}

/** Where a page sits in the whole list (page clamped into 1…pages). */
export function pageWindow(
  total: number,
  page: number,
  pageSize: number,
  rowsOnPage: number,
): PageWindow {
  const t = Math.max(0, Math.floor(total));
  const pages = Math.max(1, Math.ceil(t / Math.max(1, pageSize)));
  const p = Math.min(Math.max(1, Math.floor(page)), pages);
  const from = t === 0 || rowsOnPage === 0 ? 0 : (p - 1) * pageSize + 1;
  const to = from === 0 ? 0 : from + rowsOnPage - 1;
  return { page: p, pages, from, to, total: t, hasPrev: p > 1, hasNext: p < pages };
}

export function pageWindowText(w: PageWindow): string {
  if (w.total === 0) return 'No studies';
  return `Studies ${w.from}–${w.to} of ${w.total} · page ${w.page} of ${w.pages}`;
}

// ── W11c: quarantine status on the studies list ───────────────────────────────

export interface QuarantineBadge {
  /** Short label for a badge or a grid cell. */
  text: string;
  /** `bad` for the study itself, `warn` for part of it (a run or release). */
  tone: 'bad' | 'warn';
  /** The full sentence (title / tooltip / screen readers). */
  title: string;
}

/**
 * The list row's quarantine as the engine reports it (`quarantineStatus` + `openQuarantineCount` + the study's own reason):
 * `Quarantined` = the study itself is held; `PartiallyQuarantined` = only descendants (runs, releases) are; `Clear` = none.
 */
export function quarantineBadge(s: {
  quarantineStatus?: string | null;
  openQuarantineCount?: number | null;
  quarantineId?: number | null;
  quarantineReason?: string | null;
}): QuarantineBadge | null {
  const n = s.openQuarantineCount ?? 0;
  const rows = `${n} open quarantine row${n === 1 ? '' : 's'}`;
  if (s.quarantineStatus === 'Quarantined')
    return {
      text: 'Quarantined',
      tone: 'bad',
      title: `Quarantined${s.quarantineId ? ` (#${s.quarantineId})` : ''}: ${s.quarantineReason ?? 'awaiting a research manager’s review'} — ${rows}.`,
    };
  if (s.quarantineStatus === 'PartiallyQuarantined')
    return {
      text: `Partly quarantined (${n})`,
      tone: 'warn',
      title: `Part of this study (a run or a release) is quarantined — ${rows}. The study itself is not.`,
    };
  return null;
}

// ── W11c: share candidates ────────────────────────────────────────────────────

/**
 * Why a right cannot be granted, from the engine's share-candidates answer first (`withheldRights` — policy AND dataset
 * rules, the engine's own decision), then the policy wording for a clearer sentence. Null = grantable.
 */
export function candidateRightRefusal(
  policy: EffectiveDataUsePolicy | null,
  candidates: Pick<ShareCandidates, 'grantableRights' | 'withheldRights'> | null,
  right: ShareRight,
): string | null {
  const byPolicy = rightRefusal(policy, right);
  if (!candidates) return byPolicy;
  if (candidates.grantableRights.includes(right)) return null;
  if (candidates.withheldRights.includes(right))
    return byPolicy ?? 'Withheld by the organisation’s data policy or a dataset rule.';
  return byPolicy ?? 'The engine does not offer this right for this study.';
}

// ── W11c: proposal acceptance ─────────────────────────────────────────────────

export interface AcceptanceReading {
  /** `ok` = run queued or freeze-only as requested; `warn` = frozen but the run was refused. */
  tone: 'ok' | 'warn';
  text: string;
  /** The run to open, when one was queued. */
  runId: number | null;
}

/** One sentence per engine outcome of `POST proposals/{id}/accept` (`ProposalAcceptanceDto`). */
export function acceptanceReading(a: ProposalAcceptance): AcceptanceReading {
  const rev = `revision ${a.revisionNumber}${a.revisionExisted ? ' (identical to an existing revision, reused)' : ''}`;
  switch (a.outcome) {
    case 'RunQueued':
      return {
        tone: 'ok',
        text: `Proposal #${a.proposalId} accepted: ${rev} frozen and run #${a.runId} queued.`,
        runId: a.runId,
      };
    case 'RunNotQueued':
      return {
        tone: 'warn',
        text: `Proposal #${a.proposalId} accepted: ${rev} frozen, but the run was not queued — ${a.runRefusal ?? 'the submission was refused'}${a.runRefusalCode ? ` (${a.runRefusalCode})` : ''}.`,
        runId: null,
      };
    default:
      return {
        tone: 'ok',
        text: `Proposal #${a.proposalId} accepted: ${rev} frozen; no run was requested.`,
        runId: null,
      };
  }
}

// ── W11c: experiment limits (GET capabilities → experimentLimits) ─────────────

/** Problems of a proposal's budgets against the engine's limits (null limits = only the fixed bounds apply). */
export function proposalLimitProblems(
  v: { trialBudget: number | null; computeBudgetSeconds: number | null },
  l: ExperimentLimits | null,
  openProposals = 0,
): string[] {
  const out: string[] = [];
  if (!l) return out;
  if (!l.experimentsEnabled) out.push('Automated experiments are switched off on this engine.');
  if (
    v.trialBudget != null &&
    (v.trialBudget < l.minTrialBudget || v.trialBudget > l.maxTrialBudget)
  )
    out.push(`The trial budget must be ${l.minTrialBudget}–${l.maxTrialBudget}.`);
  if (
    v.computeBudgetSeconds != null &&
    (v.computeBudgetSeconds < l.minComputeBudgetSeconds ||
      v.computeBudgetSeconds > l.maxComputeBudgetSeconds)
  )
    out.push(
      `The compute budget must be ${l.minComputeBudgetSeconds}–${l.maxComputeBudgetSeconds} s.`,
    );
  if (openProposals >= l.maxOpenProposalsPerStudy)
    out.push(
      `This study already has ${openProposals} open proposals (at most ${l.maxOpenProposalsPerStudy}).`,
    );
  return out;
}

/** Problems of a schedule against the engine's limits. */
export function scheduleLimitProblems(
  v: {
    generator: string;
    cadenceHours: number | null;
    maxFirings: number | null;
    totalTrialBudget: number | null;
    trialBudgetPerFiring: number | null;
    computeBudgetSeconds: number | null;
    expiresAtUtc: string | null;
  },
  l: ExperimentLimits | null,
  nowMs = Date.now(),
): string[] {
  const out: string[] = [];
  if (!l) return out;
  if (!l.experimentsEnabled) out.push('Automated experiments are switched off on this engine.');
  if (l.scheduleGenerators.length && !l.scheduleGenerators.includes(v.generator))
    out.push(`The generator must be one of: ${l.scheduleGenerators.join(', ')}.`);
  if (
    v.cadenceHours != null &&
    (v.cadenceHours < l.minScheduleCadenceHours || v.cadenceHours > l.maxScheduleCadenceHours)
  )
    out.push(
      `The cadence must be ${l.minScheduleCadenceHours}–${l.maxScheduleCadenceHours} hours.`,
    );
  if (
    v.maxFirings != null &&
    (v.maxFirings < l.minScheduleFirings || v.maxFirings > l.maxScheduleFirings)
  )
    out.push(`Firings must be ${l.minScheduleFirings}–${l.maxScheduleFirings}.`);
  if (v.totalTrialBudget != null && v.totalTrialBudget > l.maxScheduleTotalTrialBudget)
    out.push(`The total trial budget is at most ${l.maxScheduleTotalTrialBudget}.`);
  if (
    v.trialBudgetPerFiring != null &&
    (v.trialBudgetPerFiring < l.minTrialBudget || v.trialBudgetPerFiring > l.maxTrialBudget)
  )
    out.push(`Trials per firing must be ${l.minTrialBudget}–${l.maxTrialBudget}.`);
  if (
    v.computeBudgetSeconds != null &&
    (v.computeBudgetSeconds < l.minComputeBudgetSeconds ||
      v.computeBudgetSeconds > l.maxComputeBudgetSeconds)
  )
    out.push(
      `The compute budget must be ${l.minComputeBudgetSeconds}–${l.maxComputeBudgetSeconds} s.`,
    );
  if (v.expiresAtUtc) {
    const t = engineUtcMs(v.expiresAtUtc) ?? NaN;
    if (Number.isFinite(t) && t - nowMs > l.maxScheduleLifetimeDays * 86_400_000)
      out.push(`A schedule lives at most ${l.maxScheduleLifetimeDays} days.`);
  }
  return out;
}

/** One line describing the limits (shown beside the forms). */
export function limitsText(l: ExperimentLimits): string {
  return (
    `Trials ${l.minTrialBudget}–${l.maxTrialBudget} · compute ${l.minComputeBudgetSeconds}–${l.maxComputeBudgetSeconds} s · ` +
    `≤ ${l.maxOpenProposalsPerStudy} open proposals per study, expiring after ${l.proposalExpiryHours} h · schedules every ` +
    `${l.minScheduleCadenceHours}–${l.maxScheduleCadenceHours} h, ${l.minScheduleFirings}–${l.maxScheduleFirings} firings, ≤ ` +
    `${l.maxScheduleTotalTrialBudget} trials, ≤ ${l.maxScheduleLifetimeDays} days`
  );
}

// ── Governance page (research kit redesign, 2026-12-22) ──────────────────────

/** "15 Dec 2026, 10:00 UTC" for an engine instant (a value without a zone suffix is UTC); "—" when missing. */
export function govUtc(value: string | null | undefined, withTime = true): string {
  const ms = engineUtcMs(value);
  return ms === null ? '—' : utcStamp(new Date(ms).toISOString(), withTime);
}

/**
 * The policy's version line. Version 0 = never set (the defaults apply). Missing parts are left out — never rendered as
 * empty separators ("Version 2 · · —" was the old glitch).
 */
export function policyVersionText(p: EffectiveDataUsePolicy): string {
  if (p.version === 0) return 'Never set — the defaults apply (everything allowed)';
  const parts = [`Version ${p.version}`];
  if (p.updatedBy) parts.push(`by ${p.updatedBy}`);
  if (p.updatedAtUtc) parts.push(govUtc(p.updatedAtUtc));
  return parts.join(' · ');
}

/** The three export switches (what may leave the organisation in exports and shares). */
export const EXPORT_FLAGS: readonly PolicyFlag[] = [
  'allowRowLevelExport',
  'allowWeightsExport',
  'allowInputExport',
];
/** The four research-feature switches (besides consent and the exports). */
export const FEATURE_FLAGS: readonly PolicyFlag[] = [
  'allowSharing',
  'allowAssistantProposals',
  'allowScheduledExperiments',
  'allowNotebooks',
];

export function policyFlagLabel(k: PolicyFlag): string {
  return POLICY_FLAGS.find((f) => f.key === k)?.label ?? k;
}

/** How many of `keys` are on, and the labels of those that are off. */
export function flagsOn(
  p: Pick<EffectiveDataUsePolicy, PolicyFlag>,
  keys: readonly PolicyFlag[],
): { on: number; total: number; off: string[] } {
  const off = keys.filter((k) => !p[k]).map(policyFlagLabel);
  return { on: keys.length - off.length, total: keys.length, off };
}

/** "2 changes — narrows Notebooks, Row-level export · widens Sharing" (the unsaved-changes bar). */
export function policyChangeSummary(c: PolicyChange): string {
  const n = c.narrowed.length + c.widened.length;
  if (!n) return 'No changes';
  const parts: string[] = [];
  if (c.narrowed.length) parts.push(`narrows ${c.narrowed.map(policyFlagLabel).join(', ')}`);
  if (c.widened.length) parts.push(`widens ${c.widened.map(policyFlagLabel).join(', ')}`);
  return `${n} change${n === 1 ? '' : 's'} — ${parts.join(' · ')}`;
}

/** The word a research manager types to confirm a quarantine (kept out of use for good — irreversible). */
export const QUARANTINE_CONFIRM_WORD = 'CONFIRM';

/** A quarantine's state as a kit chip: Open needs a look (warn), Confirmed is held for good (bad), Cleared is ok. */
export function quarantineStateChip(state: string): RkState {
  switch (state) {
    case 'Open':
      return { tone: 'warn', label: 'Open', hint: 'Awaiting a research manager’s review.' };
    case 'Confirmed':
      return { tone: 'bad', label: 'Confirmed', hint: 'Kept out of use for good.' };
    case 'Cleared':
      return { tone: 'ok', label: 'Cleared', hint: 'Released for use again.' };
    default:
      return { tone: 'neutral', label: state };
  }
}

export interface SubjectLink {
  commands: (string | number)[];
  queryParams: Record<string, string | number> | null;
}

/**
 * Where a quarantine's subject can be opened, from the ids the row carries: a study opens its editor; a run, release,
 * proposal / schedule or notebook session / model import opens the tab of its study that lists it (`?tab=` — the run
 * also preselects itself with `?run=`). Without a study id, or for a dataset snapshot (no page of its own), there is no
 * link: null, and the subject stays text.
 */
export function quarantineSubjectLink(q: ResearchQuarantine): SubjectLink | null {
  if (q.subjectType === 'Study')
    return { commands: ['/research-studio', q.subjectId], queryParams: null };
  if (!q.studyId) return null;
  const base = ['/research-studio', q.studyId];
  switch (q.subjectType) {
    case 'Run':
      return { commands: base, queryParams: { tab: 'results', run: q.subjectId } };
    case 'Release':
      return { commands: base, queryParams: { tab: 'releases', release: q.subjectId } };
    case 'Proposal':
    case 'Schedule':
      return { commands: base, queryParams: { tab: 'sharing' } };
    case 'NotebookSession':
    case 'ModelImport':
      return { commands: base, queryParams: { tab: 'notebooks' } };
    default:
      return null;
  }
}

export interface RuleRemoval {
  /** The rule that applies to this data once the rule is removed (null = none: the defaults allow research). */
  after: ResearchDatasetRight | null;
  /** Removing it opts the data out of research (a broader rule that opts out takes over). */
  narrows: boolean;
  text: string;
}

/** What removing a dataset rule does: the next most specific rule (or the defaults) applies from then on. */
export function ruleRemoval(
  rules: readonly ResearchDatasetRight[],
  rule: ResearchDatasetRight,
): RuleRemoval {
  // A rule covers this one when its symbol and timeframe are equal or `*` (rules are unique per symbol × timeframe).
  const candidates = rules.filter(
    (r) =>
      r.id !== rule.id &&
      (r.symbol === '*' || r.symbol.toUpperCase() === rule.symbol.toUpperCase()) &&
      (r.timeframe === '*' || r.timeframe === rule.timeframe),
  );
  const after = candidates.sort((a, b) => ruleSpecificity(b) - ruleSpecificity(a))[0] ?? null;
  const researchAfter = after ? after.allowResearch : true;
  const narrows = rule.allowResearch && !researchAfter;
  const target = `${rule.symbol} ${rule.timeframe}`;
  const text = after
    ? `From now on the broader rule ${after.symbol} ${after.timeframe} applies to ${target}: research ${after.allowResearch ? 'allowed' : 'opted out'}.` +
      (narrows ? ' Removing it opts this data out of research.' : '')
    : `No broader rule matches ${target}, so the defaults apply: research allowed.`;
  return { after, narrows, text };
}
