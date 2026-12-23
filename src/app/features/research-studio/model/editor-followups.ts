/**
 * Study-editor follow-ups to the research-kit redesign (2026-12-23): the selected model's sub-tabs, the History tab's
 * revision timeline, the comparison of two finished runs, and the notebook session actions of the Notebooks tab. Pure,
 * so the wording and the derivations are tested (`editor-followups.spec.ts`). Everything here reads only what the
 * engine sent; nothing is invented, and an unknown value stays unknown.
 */
import type { RkTimelineItem, RkTimelineLink } from '@shared/components/research-kit';
import { shortSha } from '@shared/components/research-kit';

import type {
  NotebookSession,
  ResearchStudyDetail,
  ResearchStudyRun,
  ResearchStudyTrial,
} from '../research-studio.types';
import type {
  RunComparison,
  RunComparisonCandidate,
  RunComparisonData,
} from '../types/run-compare.types';
import type { ConfirmCopy } from './editor-confirm';

// ── Trial detail sub-tabs ────────────────────────────────────────────────────

export type TrialView = 'evaluation' | 'replay' | 'examples' | 'predictions' | 'insights';

/**
 * The selected model's sub-tabs, in reading order. `testId` keeps the old "model links" ids (`rs-model-*`) on the tabs;
 * `anchor` is the section a tab opens (the old jump targets).
 */
export const TRIAL_VIEWS: readonly {
  id: TrialView;
  label: string;
  testId: string;
  anchor: string;
}[] = [
  {
    id: 'evaluation',
    label: 'Split plan & calibration',
    testId: 'rs-model-split',
    anchor: 'rs-trial-split',
  },
  { id: 'replay', label: 'Decision replay', testId: 'rs-model-eval', anchor: 'rs-trial-eval' },
  {
    id: 'examples',
    label: 'Training examples',
    testId: 'rs-model-examples',
    anchor: 'rs-trial-examples',
  },
  {
    id: 'predictions',
    label: 'Predictions & errors',
    testId: 'rs-model-preds',
    anchor: 'rs-trial-preds',
  },
  { id: 'insights', label: 'Insights', testId: 'rs-model-insights', anchor: 'rs-trial-tab-panel' },
];

export function isTrialView(v: unknown): v is TrialView {
  return typeof v === 'string' && TRIAL_VIEWS.some((x) => x.id === v);
}

// ── History: the revision timeline ───────────────────────────────────────────

/**
 * The study's revisions as a timeline, in the engine's order (newest first), with the draft on top: who froze each one,
 * when, its note and content hash, its parent, and a link to every run of it (from the runs list the page holds). The
 * draft is "unsaved" only while this browser holds edits; its time is the study's last update.
 */
export function revisionTimeline(
  study: Pick<
    ResearchStudyDetail,
    | 'id'
    | 'revisions'
    | 'updatedAtUtc'
    | 'forkedFromStudyId'
    | 'forkedFromRevisionId'
    | 'createdAtUtc'
  >,
  runs: readonly Pick<ResearchStudyRun, 'id' | 'revisionNumber' | 'status' | 'kind'>[],
  draftVersion: number,
  dirty: boolean,
): RkTimelineItem[] {
  const items: RkTimelineItem[] = [
    {
      id: 'draft',
      at: study.updatedAtUtc ?? null,
      kind: 'Draft',
      title: `Draft v${draftVersion}`,
      state: dirty
        ? { tone: 'warn', label: 'Unsaved edits in this browser' }
        : { tone: 'ok', label: 'Saved' },
      detail: study.revisions.length
        ? `Edits since revision ${study.revisions[0].revisionNumber}; “Freeze revision…” names the next version.`
        : 'No revision frozen yet; “Freeze revision…” names a version with a note.',
      testId: 'rs-rev-tl-draft',
    },
  ];
  const numberOf = new Map(study.revisions.map((r) => [r.id, r.revisionNumber]));
  for (const r of study.revisions) {
    const ofRev = runs.filter((x) => x.revisionNumber === r.revisionNumber);
    const links: RkTimelineLink[] = ofRev.map((x) => ({
      text: `Run #${x.id} (${x.status.toLowerCase()}${x.kind === 'Development' ? '' : ', ' + kindWords(x.kind)})`,
      route: ['/research-studio', study.id],
      queryParams: { tab: 'results', run: x.id },
      testId: `rs-rev-tl-run-${x.id}`,
    }));
    const parent = r.parentRevisionId == null ? null : numberOf.get(r.parentRevisionId);
    items.push({
      id: r.id,
      at: r.createdAtUtc,
      kind: 'Frozen',
      title: `Revision ${r.revisionNumber}${r.note ? ' — ' + r.note : ' (no note)'}`,
      detail: `by ${r.createdBy || 'unknown'} · content hash ${shortSha(r.contentHash)}`,
      details: [
        r.parentRevisionId == null
          ? 'First revision of this study.'
          : parent != null
            ? `From revision ${parent}.`
            : `From revision id ${r.parentRevisionId} (not listed on this study).`,
        ofRev.length
          ? `${ofRev.length} run${ofRev.length === 1 ? '' : 's'} of this revision.`
          : 'Not run yet.',
      ],
      links,
      testId: `rs-rev-tl-${r.revisionNumber}`,
    });
  }
  if (study.forkedFromStudyId) {
    items.push({
      id: 'fork',
      at: study.createdAtUtc ?? null,
      kind: 'Forked',
      title: `Forked from study #${study.forkedFromStudyId}`,
      detail: study.forkedFromRevisionId
        ? `From its revision id ${study.forkedFromRevisionId} (the number is listed on that study’s History).`
        : 'From its draft.',
      route: ['/research-studio', study.forkedFromStudyId],
      queryParams: { tab: 'history' },
      routeText: `Open study #${study.forkedFromStudyId}`,
      testId: 'rs-rev-tl-fork',
    });
  }
  return items;
}

function kindWords(kind: string): string {
  if (kind === 'FinalEvaluation') return 'final evaluation';
  if (kind === 'Reproduction') return 'reproduction';
  return kind.toLowerCase();
}

// ── Results: two finished runs side by side ──────────────────────────────────

/** A run can be compared once it ended with results: Completed (a cancelled run keeps its finished trials too). */
export function isComparableRun(r: Pick<ResearchStudyRun, 'status'>): boolean {
  return r.status === 'Completed' || r.status === 'Cancelled';
}

export interface RunPairRow {
  label: string;
  /** The unit, said once in the row's header cell. */
  unit: string;
  a: string;
  b: string;
  /** B − A in words, or "—" when either side is unknown or the figure is not a quantity. */
  diff: string;
  /** For a number: is B better (`ok`), worse (`bad`) or neither. */
  tone: 'ok' | 'bad' | null;
}

const UNKNOWN = 'not recorded';

function n(v: number | null | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function fixed(v: number | null, digits: number): string {
  return v === null
    ? UNKNOWN
    : v.toLocaleString('en-GB', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

function pctText(v: number | null, digits = 1): string {
  return v === null ? UNKNOWN : `${(v * 100).toFixed(digits)} %`;
}

function signedText(v: number, digits: number, unit = ''): string {
  const s = v > 0 ? '+' : v < 0 ? '−' : '±';
  return `${s}${Math.abs(v).toFixed(digits)}${unit}`;
}

function numRow(
  label: string,
  unit: string,
  a: number | null,
  b: number | null,
  digits: number,
  better: 'higher' | 'lower' | null,
  asPct = false,
): RunPairRow {
  const fmtv = (v: number | null) => (asPct ? pctText(v, digits) : fixed(v, digits));
  let diff = '—';
  let tone: RunPairRow['tone'] = null;
  if (a !== null && b !== null) {
    const d = b - a;
    diff = asPct ? signedText(d * 100, digits, ' pp') : signedText(d, digits);
    if (better && d !== 0) tone = (better === 'higher' ? d > 0 : d < 0) ? 'ok' : 'bad';
  }
  return { label, unit, a: fmtv(a), b: fmtv(b), diff, tone };
}

function textRow(
  label: string,
  a: string | null | undefined,
  b: string | null | undefined,
): RunPairRow {
  const av = a ?? UNKNOWN;
  const bv = b ?? UNKNOWN;
  return { label, unit: '', a: av, b: bv, diff: av === bv ? 'same' : 'differs', tone: null };
}

function durationSeconds(
  r: Pick<ResearchStudyRun, 'startedAtUtc' | 'completedAtUtc'>,
): number | null {
  if (!r.startedAtUtc || !r.completedAtUtc) return null;
  const a = Date.parse(r.startedAtUtc.endsWith('Z') ? r.startedAtUtc : r.startedAtUtc + 'Z');
  const b = Date.parse(r.completedAtUtc.endsWith('Z') ? r.completedAtUtc : r.completedAtUtc + 'Z');
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? (b - a) / 1000 : null;
}

/** The best candidate of a run by pooled Brier skill (negative controls and ensembles included, as the engine lists them). */
export function bestTrial(trials: readonly ResearchStudyTrial[]): ResearchStudyTrial | null {
  let best: ResearchStudyTrial | null = null;
  for (const t of trials) {
    const s = n(t.metrics?.pooled?.brierSkill ?? t.pooledBrierSkill);
    if (s === null) continue;
    const bs = best ? n(best.metrics?.pooled?.brierSkill ?? best.pooledBrierSkill) : null;
    if (bs === null || s > bs) best = t;
  }
  return best;
}

/**
 * Two finished runs side by side, as context for the engine's paired comparison: what each read (revision, kind,
 * market, decision bars, labelled rows, event rate) and how it ran (candidates, fits, wall time). B − A for every count;
 * "same / differs" for identities. Gaps round 2: no pooled per-run skill is differenced here and no data hash is
 * compared — the engine compares the runs on their common rows and decides whether they read the same data
 * (`runCompareRows`, `runCompareData`, `runCompareRefusal`). Derived only from the two run records.
 */
export function runPairRows(a: ResearchStudyRun, b: ResearchStudyRun): RunPairRow[] {
  const sa = a.summary;
  const sb = b.summary;
  return [
    textRow('Revision', `R${a.revisionNumber}`, `R${b.revisionNumber}`),
    textRow('Kind', kindWords(a.kind), kindWords(b.kind)),
    textRow(
      'Market',
      sa ? `${sa.dataset.symbol} ${sa.dataset.timeframe}` : null,
      sb ? `${sb.dataset.symbol} ${sb.dataset.timeframe}` : null,
    ),
    numRow(
      'Decision bars',
      'bars',
      n(sa?.dataset.decisionBars),
      n(sb?.dataset.decisionBars),
      0,
      null,
    ),
    numRow(
      'Labelled rows on the common mask',
      'rows',
      n(sa?.usableRowsCommon),
      n(sb?.usableRowsCommon),
      0,
      null,
    ),
    numRow('Event rate', '%', n(sa?.labels.eventRate), n(sb?.labels.eventRate), 1, null, true),
    numRow('Candidates', 'trials', a.trials.length, b.trials.length, 0, null),
    numRow('Fits executed', 'fits', a.fitsExecuted, b.fitsExecuted, 0, null),
    numRow('Fits reused', 'fits', a.fitsReused, b.fitsReused, 0, null),
    numRow('Wall time', 's', durationSeconds(a), durationSeconds(b), 0, null),
  ];
}

// ── Gaps round 2: the engine's paired comparison of two runs (GET studies/{id}/runs/compare) ─────────────

/** The per-row loss the engine compares, in words, with its unit (lower is better). */
export function runCompareMetric(metric: string): { label: string; unit: string } {
  if (metric === 'brier') return { label: 'Brier term', unit: 'squared probability error, 0–1' };
  if (metric === 'squaredError')
    return { label: 'Squared error', unit: "the target's unit, squared" };
  return { label: metric || 'Loss', unit: 'unit not stated by the engine' };
}

function lossText(v: number | null, metric: string): string {
  if (v === null || !Number.isFinite(v)) return '—';
  return metric === 'brier'
    ? v.toFixed(5)
    : v.toLocaleString('en-GB', { maximumSignificantDigits: 5 });
}

function signedLoss(v: number | null, metric: string): string {
  if (v === null || !Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : v < 0 ? '−' : '±'}${lossText(Math.abs(v), metric)}`;
}

function pText(p: number | null): string {
  if (p === null || !Number.isFinite(p)) return '—';
  return p < 0.001 ? '< 0.001' : p.toFixed(3);
}

/** The interval level the engine used: Bonferroni, alpha / the family size (two-sided), as a percentage. */
export function runCompareLevel(c: Pick<RunComparison, 'alpha' | 'comparisonFamily'>): string {
  const m = Math.max(1, c.comparisonFamily);
  const level = (1 - c.alpha / m) * 100;
  return `${Number(level.toFixed(2))} %`;
}

export interface RunCompareRow {
  key: string;
  commonRows: number;
  rowsOnlyInA: number;
  rowsOnlyInB: number;
  a: string;
  b: string;
  diff: string;
  interval: string;
  p: string;
  holm: string;
  /** What the engine's figures say, in words. */
  verdict: string;
  /** B better (`ok`: lower loss, significant after Holm), worse (`bad`) or not shown (null). */
  tone: 'ok' | 'bad' | null;
  note: string | null;
}

/** One aligned candidate as the comparison table shows it (the engine's figures, formatted; nothing recomputed). */
export function runCompareRow(x: RunComparisonCandidate, metric: string): RunCompareRow {
  const d = x.meanDifference;
  let verdict: string;
  let tone: RunCompareRow['tone'] = null;
  if (d === null) verdict = x.note ?? 'Not compared.';
  else if (x.significantAfterAdjustment && d < 0) {
    verdict = 'B has the lower loss (better), significant after Holm';
    tone = 'ok';
  } else if (x.significantAfterAdjustment && d > 0) {
    verdict = 'B has the higher loss (worse), significant after Holm';
    tone = 'bad';
  } else verdict = 'No difference shown after Holm';
  return {
    key: x.key,
    commonRows: x.commonRows,
    rowsOnlyInA: x.rowsOnlyInA,
    rowsOnlyInB: x.rowsOnlyInB,
    a: lossText(x.meanA, metric),
    b: lossText(x.meanB, metric),
    diff: signedLoss(d, metric),
    interval:
      x.intervalLow === null || x.intervalHigh === null
        ? '—'
        : `${signedLoss(x.intervalLow, metric)} to ${signedLoss(x.intervalHigh, metric)}`,
    p: pText(x.pValue),
    holm: pText(x.holmAdjustedP),
    verdict,
    tone,
    note: d === null ? null : x.note,
  };
}

export function runCompareRows(c: RunComparison): RunCompareRow[] {
  return c.candidates.map((x) => runCompareRow(x, c.metric));
}

/** The method line: the metric, the bootstrap and the adjustment, from the engine's own figures. */
export function runCompareMethod(c: RunComparison): string {
  const m = runCompareMetric(c.metric);
  return (
    `${m.label} per row (${m.unit}; lower is better), differenced B − A on the rows both runs scored. ` +
    `Moving-block bootstrap: block ${c.bootstrapBlock} bar(s), ${c.bootstrapResamples.toLocaleString('en-GB')} resamples, seed ${c.seed}; ` +
    `Holm across ${c.comparisonFamily} candidate(s), intervals at ${runCompareLevel(c)}.`
  );
}

function inputWords(d: Pick<RunComparisonData, 'kind' | 'key'>): string {
  return d.kind === 'candles'
    ? `the ${d.key} candles`
    : d.kind === 'sideInput'
      ? `side input ${d.key}`
      : `${d.kind} ${d.key}`;
}

function hashWords(h: string | null): string {
  return h ? shortSha(h) : 'nothing recorded';
}

/** The shared data inputs as a table: what, run A's hash, run B's hash, same / differs. */
export function runCompareData(data: readonly RunComparisonData[]): {
  what: string;
  a: string;
  b: string;
  same: boolean;
  hashA: string | null;
  hashB: string | null;
}[] {
  return data.map((d) => ({
    what: inputWords(d).replace(/^the /, ''),
    a: hashWords(d.hashA),
    b: hashWords(d.hashB),
    same: d.same,
    hashA: d.hashA,
    hashB: d.hashB,
  }));
}

/**
 * The engine's refusal in words. On different data (`data.data` names each input) every differing input gets its own
 * sentence; when the runs share no recorded candle snapshot that is said (whether they read the same data is unknown).
 * Any other refusal (a run not completed, a final evaluation, different tasks or horizons) is the engine's message.
 */
export function runCompareRefusal(
  message: string | null | undefined,
  data: Pick<RunComparison, 'sameData' | 'data'> | null | undefined,
): { differentData: boolean; headline: string; reasons: string[]; engine: string } {
  const engine = (message ?? '').trim() || 'The engine refused to compare the two runs.';
  if (!data || data.sameData || !Array.isArray(data.data))
    return { differentData: false, headline: 'No paired comparison', reasons: [], engine };
  const candles = data.data.filter((d) => d.kind === 'candles');
  const differing = data.data.filter((d) => !d.same);
  if (!candles.length)
    return {
      differentData: true,
      headline: 'No paired comparison: it is unknown whether the runs read the same data',
      reasons: [
        'The two runs share no recorded candle snapshot, so the engine cannot tell whether they read the same bytes.',
      ],
      engine,
    };
  return {
    differentData: true,
    headline: 'No paired comparison: the runs read different data',
    reasons: differing.map(
      (d) =>
        `Run A and run B read different ${inputWords(d).replace(/^the /, '')}: run A ${hashWords(d.hashA)}, run B ${hashWords(d.hashB)}.`,
    ),
    engine,
  };
}

// ── Notebooks: stopping a session ─────────────────────────────────────────────

/** Stopping a notebook session ends its kernel (what is not saved inside it is lost); the manifests are kept. */
export function stopNotebookConfirm(
  s: Pick<NotebookSession, 'id' | 'researchStudyId'>,
): ConfirmCopy {
  return {
    title: `Stop notebook session #${s.id}?`,
    message: `Ends session #${s.id}${s.researchStudyId ? ` of study #${s.researchStudyId}` : ''} now.`,
    details: [
      'The kernel shuts down: anything not saved inside the notebook is lost, and its access token stops working.',
      'Its reproducibility manifests and any model imports already recorded are kept.',
      'It stops counting against the organisation’s notebook quota. A stopped session cannot be resumed; start a new one instead.',
    ],
    confirmLabel: `Stop session #${s.id}`,
    cancelLabel: 'Keep it running',
    variant: 'destructive',
  };
}

// ── Build › Target (owner decision 2026-12-23) ────────────────────────────────

/**
 * The Target editor left Feature studio for its own tab: an old `?tab=featureStudio&section=target` link opens
 * `tab=target`. Any other tab / section is returned as it came.
 */
export function targetRedirect(tab: string | null, section: string | null): string | null {
  return tab === 'featureStudio' && section === 'target' ? 'target' : tab;
}

// ── History: the `?revision=` deep link (release/gaps, SMX UX gaps 2026-12-23) ──────────

/**
 * `?revision={revisionId}` names a frozen revision another area linked to (the same contract as release/gaps'
 * `model/revision-link.ts`): a positive safe integer, else null — the link is ignored, never an error. The History tab
 * then opens on its Table view (where the linked row is marked) with that revision chosen in the action row.
 */
export function revisionLinkOf(
  v: string | null | undefined,
  revisions: readonly { id: number }[] | null | undefined,
): number | null {
  if (!v || !/^[1-9]\d{0,15}$/.test(v)) return null;
  const n = Number(v);
  if (!Number.isSafeInteger(n)) return null;
  return revisions?.some((r) => r.id === n) ? n : null;
}
