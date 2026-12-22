/**
 * SX-1 discovery queue decisions, pure (specs drive them). `sharesProblem` MIRRORS the engine's
 * `DiscoveryQueueRules.SharesRefusal` (each share in [0, 1], sum = 1 within 1e-9) — keep them in step. Nothing here
 * computes a budget, headroom, classification or admission: the engine's numbers are shown as sent.
 */
import type {
  DiscoveryBasisCheck,
  DiscoveryReportContent,
  DiscoveryReportSummary,
  DiscoveryResource,
} from '../types/discovery.types';

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

export const SHARE_SUM_TOLERANCE = 1e-9;
/** Plan §13 defaults (shown beside the editor; the engine falls back to them for an invalid hand-edited split). */
export const PLAN_DEFAULT_SHARES = { explore: 0.2, challenge: 0.5, revisit: 0.3 } as const;

/** MIRRORS `DiscoveryQueueRules.SharesRefusal`. */
export function sharesProblem(explore: number, challenge: number, revisit: number): string | null {
  for (const [name, v] of [
    ['explore', explore],
    ['challenge', challenge],
    ['revisit', revisit],
  ] as const)
    if (!Number.isFinite(v) || v < 0 || v > 1) return `the ${name} share must be in [0, 1]`;
  const sum = explore + challenge + revisit;
  return Math.abs(sum - 1) > SHARE_SUM_TOLERANCE
    ? `the three discovery shares must sum to 1 (they sum to ${Number(sum.toFixed(6))})`
    : null;
}

/** Monthly totals as the engine bounds them (`UpdateResearchPolicyCommandValidator`); 0 = back to the derived default. */
export const TOTAL_BOUNDS = {
  discoveryMonthlyComputeSeconds: 100_000_000,
  discoveryMonthlyLlmTokens: 100_000_000_000,
  discoveryMonthlyTrials: 10_000_000,
  discoveryMonthlyExposureBuckets: 1_000_000,
} as const;

export function totalProblem(key: keyof typeof TOTAL_BOUNDS, v: number | null): string | null {
  if (v === null) return null;
  if (!Number.isInteger(v) || v < 0 || v > TOTAL_BOUNDS[key])
    return `${key} is a whole number in [0, ${TOTAL_BOUNDS[key]}] (0 = derived).`;
  return null;
}

export function pctText(share: number | null | undefined): string {
  return typeof share === 'number' && Number.isFinite(share)
    ? `${(share * 100).toFixed(1)} %`
    : '—';
}

export function resourceText(r: DiscoveryResource | null | undefined): string {
  if (!r) return '—';
  return `${secondsText(r.computeSeconds)} · ${r.llmTokens.toLocaleString('en-GB')} tokens · ${r.trials} trials · ${r.exposureBuckets} buckets`;
}

export function secondsText(s: number | null | undefined): string {
  if (typeof s !== 'number' || !Number.isFinite(s)) return '—';
  if (s >= 3600) return `${(s / 3600).toFixed(1)} h`;
  if (s >= 60) return `${(s / 60).toFixed(1)} min`;
  return `${s.toFixed(0)} s`;
}

/** True when any headroom resource is at or below zero (the queue is exhausted for that resource). */
export function exhausted(r: DiscoveryResource | null | undefined): boolean {
  return (
    !!r && (r.computeSeconds <= 0 || r.llmTokens <= 0 || r.trials <= 0 || r.exposureBuckets <= 0)
  );
}

export const BASIS_LABEL: Record<string, string> = {
  newData: 'New data (≥ 30 days of closed bars after the prior window, with a month not spent)',
  correctedAssumption:
    'Corrected assumption (a dependency flag or a superseded finding after the prior ended)',
  materialControl: 'Materially different control (similarity below 0.50 with every prior control)',
};

export function basesOf(v: unknown): DiscoveryBasisCheck[] {
  return Array.isArray(v)
    ? v
        .filter(isObj)
        .map((b) => ({
          basis: String(b['basis'] ?? '—'),
          verified: b['verified'] === true,
          evidence: String(b['evidence'] ?? ''),
        }))
    : [];
}

/** Negative / inconclusive results are preserved and shown as valid outcomes, never hidden as failures. */
export const OUTCOME_TONE: Record<string, 'ok' | 'warn' | 'bad' | 'info' | 'muted'> = {
  Supported: 'ok',
  ConfirmationRequested: 'ok',
  RuledOut: 'info',
  Inconclusive: 'warn',
  NoDecisionChange: 'muted',
  Unanswerable: 'muted',
  Stopped: 'bad',
  Refused: 'bad',
  Amended: 'info',
};

export function contentOf(v: unknown): DiscoveryReportContent | null {
  return isObj(v) && Array.isArray(v['queues']) ? (v as unknown as DiscoveryReportContent) : null;
}

/** `yyyy-MM` of an ISO month start. */
export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function isMonth(v: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

/** Report versions grouped by month (newest month first, newest version first). */
export function versionsByMonth(
  rows: readonly DiscoveryReportSummary[],
): { month: string; versions: DiscoveryReportSummary[] }[] {
  const m = new Map<string, DiscoveryReportSummary[]>();
  for (const r of rows) {
    const k = monthKey(r.periodStartUtc);
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return [...m.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([month, versions]) => ({
      month,
      versions: versions.sort((a, b) => b.version - a.version),
    }));
}

/** "Zero admissions" is a valid outcome — the words the report page leads with. */
export function admissionsHeadline(
  c: Pick<DiscoveryReportContent, 'admissions' | 'noAdmissions' | 'admissionsNote'>,
): string {
  if (c.noAdmissions || c.admissions === 0)
    return `No strategy was admitted this month — a valid outcome. ${c.admissionsNote}`.trim();
  return `${c.admissions} strategy handoff(s) admitted. ${c.admissionsNote}`.trim();
}

/** A datetime-local input value (local) → ISO UTC for `asOf`, or null. */
export function asOfIso(v: string | null | undefined): string | null {
  if (!v) return null;
  const t = Date.parse(v.length === 16 ? `${v}:00Z` : v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** Realtime: SX-1 history rows ride `researchIntelligenceActivity` with kinds `discovery.*` (and `policy.changed` moves the split). */
export function concernsDiscovery(kind: string | null | undefined): boolean {
  return !!kind && (kind.startsWith('discovery.') || kind === 'policy.changed');
}
