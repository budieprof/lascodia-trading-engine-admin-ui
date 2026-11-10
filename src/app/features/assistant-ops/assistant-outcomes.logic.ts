import type {
  AssistantEvidenceLink,
  AssistantOutcomeGroup,
  AssistantOutcomeRow,
  AssistantRepairStats,
} from './assistant-ops.types';

/** The recommendation kinds the engine tracks, in plain words (engine `AssistantOutcomeKind`). */
export const OUTCOME_KINDS: ReadonlyArray<{ value: string; label: string; hint: string }> = [
  {
    value: 'card',
    label: 'Approved cards',
    hint: 'Changes the operator approved; scored by the watches they armed',
  },
  {
    value: 'watch',
    label: 'Watches',
    hint: 'Monitors the assistant created: did they fire, and did a trade follow',
  },
  { value: 'oco', label: 'OCO sets', hint: 'One-cancels-other groups of watches' },
  {
    value: 'recommendation',
    label: 'Trade cards',
    hint: 'Trade ideas it recorded (Patient Trader runs included)',
  },
  {
    value: 'stand_aside',
    label: 'Stand-aside calls',
    hint: 'Trade cards it withdrew: did the plan then win or lose',
  },
  {
    value: 'invalidation',
    label: 'Invalidation calls',
    hint: 'Watches whose plan was declared dead before entry',
  },
];

export function kindLabel(kind: string): string {
  return OUTCOME_KINDS.find((k) => k.value === kind)?.label ?? kind;
}

export function kindHint(kind: string): string {
  return OUTCOME_KINDS.find((k) => k.value === kind)?.hint ?? '';
}

const RESULTS: Record<string, string> = {
  Win: 'Won',
  Loss: 'Lost',
  Breakeven: 'Breakeven',
  NoTrade: 'No trade',
  Expired: 'Expired',
  Cancelled: 'Cancelled',
  Invalidated: 'Invalidated',
  Applied: 'Applied',
  Failed: 'Failed',
  AvoidedLoss: 'Loss avoided',
  MissedWin: 'Missed a winner',
  Neutral: 'Neutral',
};

/** The row's result in plain words — "Watching" / "Waiting" while it is pending. */
export function resultLabel(
  row: Pick<AssistantOutcomeRow, 'status' | 'result' | 'watchFate'>,
): string {
  if (row.status === 'Pending') return row.watchFate === 'Active' ? 'Watching' : 'Waiting';
  if (row.status === 'Unresolvable') return 'Could not tell';
  return RESULTS[row.result ?? ''] ?? row.result ?? '—';
}

/** good = the recommendation was right, bad = wrong, muted = not scored or not settled. */
export function resultTone(
  row: Pick<AssistantOutcomeRow, 'hit' | 'status'>,
): 'good' | 'bad' | 'muted' {
  if (row.status !== 'Resolved' || row.hit === null || row.hit === undefined) return 'muted';
  return row.hit ? 'good' : 'bad';
}

/** "+1.25R" / "−0.80R" / "—". */
export function formatR(r: number | null | undefined): string {
  if (r === null || r === undefined || !Number.isFinite(r)) return '—';
  const s = Math.abs(r).toFixed(2);
  return r > 0 ? `+${s}R` : r < 0 ? `−${s}R` : `${s}R`;
}

/** "62%" / "—". */
export function formatPct(x: number | null | undefined): string {
  return x === null || x === undefined || !Number.isFinite(x) ? '—' : `${Math.round(x * 100)}%`;
}

/** good when expectancy is positive, bad when negative; muted without data. */
export function expectancyTone(
  g: Pick<AssistantOutcomeGroup, 'expectancyR'>,
): 'good' | 'bad' | 'muted' {
  if (g.expectancyR === null || g.expectancyR === undefined) return 'muted';
  return g.expectancyR > 0 ? 'good' : g.expectancyR < 0 ? 'bad' : 'muted';
}

const ROUTES: Record<string, string> = {
  main: 'Main model',
  simple: 'Simple model (routed)',
  escalated: 'Escalated to main',
  unknown: 'Not recorded',
  operator: 'Operator questions',
  headless: 'Patient Trader (engine-run)',
  lesson_active: 'A lesson was in use',
  no_lesson: 'No lesson in use',
};

export function groupLabel(key: string): string {
  return ROUTES[key] ?? key;
}

/** Groups worth a row: those with something in them, scored first. */
export function visibleGroups(
  groups: AssistantOutcomeGroup[] | null | undefined,
): AssistantOutcomeGroup[] {
  return (groups ?? [])
    .filter((g) => g.total > 0)
    .sort((a, b) => b.scored - a.scored || b.total - a.total);
}

/** Where an evidence link opens in the console, or null when it has no page. */
export function evidenceLinkTarget(
  link: AssistantEvidenceLink,
): { route: string; queryParams: Record<string, string | number>; label: string } | null {
  switch (link.kind) {
    case 'conversation':
      return {
        route: '/conversations',
        queryParams: { conversation: link.id },
        label: `conversation #${link.id}`,
      };
    case 'signal':
      return { route: `/trade-signals/${link.id}`, queryParams: {}, label: `signal #${link.id}` };
    case 'grade':
      return {
        route: '/assistant',
        queryParams: { tab: 'quality' },
        label: `judge grade #${link.id}`,
      };
    case 'outcome':
      return {
        route: '/assistant',
        queryParams: { tab: 'outcomes' },
        label: `outcome #${link.id}`,
      };
    default:
      return null;
  }
}

/** The plain-words label of a link that has no page ("turn metric #12"). */
export function evidenceLinkText(link: AssistantEvidenceLink): string {
  const kind = link.kind === 'turnMetric' ? 'question telemetry' : link.kind;
  return `${kind} #${link.id}${link.note ? ` (${link.note})` : ''}`;
}

/** One line for the Health tab: "12 of 40 objections repaired before a hold (30%)". */
export function repairSummary(r: AssistantRepairStats | null | undefined): string | null {
  if (!r || r.all.attempted === 0) return null;
  return `${r.all.repaired} of ${r.all.attempted} objection${r.all.attempted === 1 ? '' : 's'} repaired before a hold (${formatPct(r.all.repairRate)})`;
}
