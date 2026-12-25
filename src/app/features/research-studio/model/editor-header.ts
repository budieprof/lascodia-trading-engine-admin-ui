/**
 * The study editor's header and runs list, read from the DTOs the page already holds (console UX redesign 2026-12-22,
 * docs/design/research-ui-kit.md §3): what the study is (market, window), where it stands (revisions, runs, best
 * result, holdout, releases) and one row per run from `run.listSummary` (W11c — never one `GET runs/{id}` per row).
 * Pure: the page and its spec read it. Nothing here derives a figure the engine did not send; unknown reads "—".
 */
import {
  NOT_SENT,
  count,
  duration,
  num,
  progressState,
  utcStamp,
  type RkKpi,
  type RkState,
  type RkTone,
} from '@shared/components/research-kit';

import type {
  ResearchHoldout,
  ResearchRelease,
  ResearchStudyDetail,
  ResearchStudyRun,
} from '../research-studio.types';

/** The study's market as its document declares it (the draft's `dataset`). */
export interface StudyMarket {
  symbol: string | null;
  timeframe: string | null;
  fromUtc: string | null;
  toUtc: string | null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/** Reads `dataset.symbol / timeframe / fromUtc / toExclusiveUtc` from the normalized draft (null when it does not parse). */
export function studyMarket(doc: Record<string, unknown> | null | undefined): StudyMarket {
  const ds = (doc?.['dataset'] ?? null) as Record<string, unknown> | null;
  return {
    symbol: str(ds?.['symbol']),
    timeframe: str(ds?.['timeframe']),
    fromUtc: str(ds?.['fromUtc']),
    toUtc: str(ds?.['toExclusiveUtc']),
  };
}

/** "EURUSD H1 · 1 Jan 2017 → 1 Jan 2025" (the window end is exclusive, as the document says). */
export function marketText(m: StudyMarket): string {
  const market = [m.symbol, m.timeframe].filter(Boolean).join(' ') || 'market not declared';
  if (!m.fromUtc && !m.toUtc) return market;
  return `${market} · ${m.fromUtc ? utcStamp(m.fromUtc, false) : 'start not set'} → ${
    m.toUtc ? utcStamp(m.toUtc, false) : 'end not set'
  }`;
}

/** The eyebrow: kind + id + the facts that identify the study. */
export function studyEyebrow(id: number, m: StudyMarket): string {
  return `Study #${id} · ${marketText(m)}`;
}

/** The completed run whose best candidate has the highest Brier skill (from the list summaries the engine sent). */
export function bestRun(runs: readonly ResearchStudyRun[]): ResearchStudyRun | null {
  let best: ResearchStudyRun | null = null;
  for (const r of runs) {
    const s = r.listSummary?.bestBrierSkill;
    if (r.status !== 'Completed' || s == null || !Number.isFinite(s)) continue;
    if (!best || s > (best.listSummary!.bestBrierSkill as number)) best = r;
  }
  return best;
}

/** A Brier skill (a fraction of the baseline's error removed) as a signed percentage: "+4.2 %". */
export function skillPct(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return NOT_SENT;
  const p = v * 100;
  const sign = p > 0 ? '+' : p < 0 ? '−' : '±';
  return `${sign}${num(Math.abs(p), digits)} %`;
}

/** A rate (0–1) as a percentage, "—" when not sent. */
export function ratePct(v: number | null | undefined, digits = 1): string {
  return v == null || !Number.isFinite(v) ? NOT_SENT : `${num(v * 100, digits)} %`;
}

const RELEASE_ORDER = ['Building', 'Validated', 'Shadow', 'Paper', 'Released'] as const;

/** The furthest lifecycle state any live release of this study has reached (Withdrawn / Rejected / rolled back are not live). */
export function highestRelease(releases: readonly ResearchRelease[]): string | null {
  let at = -1;
  for (const r of releases) at = Math.max(at, RELEASE_ORDER.indexOf(r.status as never));
  return at < 0 ? null : RELEASE_ORDER[at];
}

/** One state chip per release status: the same tone on the list, the detail and the header. */
export function releaseState(status: string | null | undefined): RkState {
  switch (status) {
    case 'Released':
      return { tone: 'ok', label: 'Released' };
    case 'Paper':
    case 'Shadow':
      return { tone: 'info', label: status };
    case 'Building':
      return { tone: 'info', label: 'Building' };
    case 'Validated':
      return { tone: 'warn', label: 'Validated' };
    case 'Rejected':
      return { tone: 'bad', label: 'Rejected' };
    case 'Withdrawn':
    case 'Superseded':
      return { tone: 'neutral', label: status };
    case 'RolledBack':
      return { tone: 'neutral', label: 'Rolled back' };
    default:
      return { tone: 'neutral', label: status || 'Unknown' };
  }
}

/** A holdout reservation's state (Reserved / Running = in progress, Completed / Failed = spent). */
export function holdoutState(status: string | null | undefined): RkState {
  switch (status) {
    case 'Completed':
      return { tone: 'neutral', label: 'Spent · completed' };
    case 'Failed':
      return { tone: 'bad', label: 'Spent · failed' };
    case 'Reserved':
    case 'Running':
      return { tone: 'info', label: `In progress · ${status.toLowerCase()}` };
    default:
      return { tone: 'neutral', label: status || 'Unknown' };
  }
}

/** The study's visibility as a fact chip: Private is the normal state (neutral), never the error tone. */
export function visibilityState(v: string | null | undefined): RkState {
  if (v === 'Organisation') return { tone: 'info', label: 'Visible to the organisation' };
  if (v === 'Private') return { tone: 'neutral', label: 'Private' };
  return { tone: 'neutral', label: v ? v : 'Visibility not sent' };
}

export interface HeaderInputs {
  study: ResearchStudyDetail;
  runs: readonly ResearchStudyRun[];
  runsKnown: boolean;
  holdouts: readonly ResearchHoldout[];
  holdoutsKnown: boolean;
  releases: readonly ResearchRelease[];
  releasesKnown: boolean;
}

/**
 * The KPI strip under the title: revisions, runs, best result, holdout and releases. A list that has not been read (or
 * failed) reads "—" with "not read" — never 0.
 */
export function headerKpis(i: HeaderInputs): RkKpi[] {
  const s = i.study;
  const latest = s.revisions?.[0] ?? null;
  const out: RkKpi[] = [
    {
      label: 'Revisions',
      value: s.latestRevisionNumber ? `R${s.latestRevisionNumber}` : 'none',
      caption: latest
        ? `latest frozen ${utcStamp(latest.createdAtUtc, false)} · draft v${s.draftVersion}`
        : `nothing frozen yet · draft v${s.draftVersion}`,
      testId: 'rs-kpi-revisions',
    },
  ];
  if (!i.runsKnown) {
    out.push({ label: 'Runs', value: NOT_SENT, caption: 'not read yet', testId: 'rs-kpi-runs' });
  } else {
    const last = i.runs[0] ?? null;
    out.push({
      label: 'Runs',
      value: i.runs.length,
      unit: i.runs.length === 1 ? 'run' : 'runs',
      caption: last
        ? `last #${last.id} ${progressState(last.status).label.toLowerCase()} · ${utcStamp(
            last.completedAtUtc ?? last.queuedAtUtc,
            false,
          )}`
        : 'Freeze & run creates the first',
      tone: last && last.status === 'Failed' ? 'warn' : undefined,
      testId: 'rs-kpi-runs',
    });
  }
  const best = i.runsKnown ? bestRun(i.runs) : null;
  out.push({
    label: 'Best Brier skill',
    value: best ? skillPct(best.listSummary?.bestBrierSkill) : NOT_SENT,
    caption: best
      ? `${best.listSummary?.bestTrialKey ?? 'best candidate'} · run #${best.id} · vs the training-only baseline`
      : i.runsKnown
        ? 'no completed run yet'
        : 'not read yet',
    testId: 'rs-kpi-best',
  });
  const own = i.holdouts.filter((h) => h.isThisStudy ?? h.researchStudyId === s.id);
  const spent = own.find((h) => h.status === 'Completed' || h.status === 'Failed');
  const running = own.find((h) => h.status === 'Reserved' || h.status === 'Running');
  out.push({
    label: 'Holdout',
    value: !i.holdoutsKnown ? NOT_SENT : spent ? 'Spent' : running ? 'In progress' : 'Unspent',
    caption: !i.holdoutsKnown
      ? 'reservations not read'
      : spent
        ? `on R${spent.revisionNumber} · ${utcStamp(spent.completedAtUtc ?? spent.reservedAtUtc, false)}`
        : running
          ? `R${running.revisionNumber} · evaluating`
          : `${count(i.holdouts.length, 'reservation')} in the family`,
    tone: running ? 'info' : undefined,
    testId: 'rs-kpi-holdout',
  });
  const top = highestRelease(i.releases);
  out.push({
    label: 'Releases',
    value: i.releasesKnown ? i.releases.length : NOT_SENT,
    unit: i.releasesKnown ? (i.releases.length === 1 ? 'release' : 'releases') : undefined,
    caption: !i.releasesKnown
      ? 'not read yet'
      : top
        ? `furthest: ${top}`
        : i.releases.length
          ? 'none live'
          : 'none built',
    testId: 'rs-kpi-releases',
  });
  out.push({
    label: 'Trials',
    value: s.trialCount,
    unit: s.trialCount === 1 ? 'trial' : 'trials',
    caption: 'every candidate ever run (the ledger)',
    testId: 'rs-kpi-trials',
  });
  return out;
}

/** One row of the runs table, from the run and its W11c list summary (nothing fetched per row). */
export interface RunRow {
  id: number;
  kind: string;
  revisionNumber: number;
  state: RkState;
  queued: string;
  queuedBy: string;
  ended: string | null;
  bestKey: string | null;
  bestTrialId: number | null;
  skill: string;
  skillTone: RkTone | null;
  eventRate: string;
  trials: string;
  warnings: number | null;
  wall: string;
  memory: string;
  attempts: string | null;
}

export function runRow(r: ResearchStudyRun): RunRow {
  const s = r.listSummary ?? null;
  const skill = s?.bestBrierSkill ?? null;
  const lost = s?.attemptsLost ?? null;
  return {
    id: r.id,
    kind: r.kind,
    revisionNumber: r.revisionNumber,
    state:
      r.cancelRequestedAtUtc && (r.status === 'Running' || r.status === 'Queued')
        ? { tone: 'warn', label: 'Cancelling' }
        : progressState(r.status),
    queued: utcStamp(r.queuedAtUtc),
    queuedBy: r.queuedBy,
    ended: r.completedAtUtc ? utcStamp(r.completedAtUtc) : null,
    bestKey: s?.bestTrialKey ?? null,
    bestTrialId: s?.bestTrialId ?? null,
    skill: skillPct(skill),
    skillTone: skill == null ? null : skill > 0 ? 'ok' : 'warn',
    eventRate: ratePct(s?.eventRate),
    trials: s ? String(s.trials) : NOT_SENT,
    warnings: s ? s.warnings : null,
    wall: duration(s?.wallSeconds ?? null),
    memory:
      s?.peakWorkingSetMb != null
        ? `${num(s.peakWorkingSetMb, 0)} MB`
        : s?.estimatedMemoryMb != null
          ? `≈ ${num(s.estimatedMemoryMb, 0)} MB est.`
          : NOT_SENT,
    attempts:
      r.attempt > 1 || (lost ?? 0) > 0
        ? `attempt ${r.attempt}${lost ? ` · ${lost} lost` : ''}`
        : null,
  };
}
