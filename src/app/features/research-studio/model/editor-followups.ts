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
import { trialDeltas, type TrialDelta } from './run-watch';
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
 * Two finished runs side by side: what each read (revision, data window, hash, decision bars, labelled rows, event
 * rate) and what it found (candidates, best skill, fits). B − A for every quantity; "same / differs" for identities.
 * Derived only from the two run records.
 */
export function runPairRows(a: ResearchStudyRun, b: ResearchStudyRun): RunPairRow[] {
  const sa = a.summary;
  const sb = b.summary;
  const ba = bestTrial(a.trials);
  const bb = bestTrial(b.trials);
  return [
    textRow('Revision', `R${a.revisionNumber}`, `R${b.revisionNumber}`),
    textRow('Kind', kindWords(a.kind), kindWords(b.kind)),
    textRow(
      'Market',
      sa ? `${sa.dataset.symbol} ${sa.dataset.timeframe}` : null,
      sb ? `${sb.dataset.symbol} ${sb.dataset.timeframe}` : null,
    ),
    textRow(
      'Data hash',
      sa ? shortSha(sa.dataset.contentHash) : null,
      sb ? shortSha(sb.dataset.contentHash) : null,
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
    textRow('Best candidate (by Brier skill)', ba?.key ?? null, bb?.key ?? null),
    numRow(
      'Best Brier skill vs baseline',
      '%',
      n(ba?.metrics?.pooled?.brierSkill ?? ba?.pooledBrierSkill),
      n(bb?.metrics?.pooled?.brierSkill ?? bb?.pooledBrierSkill),
      2,
      'higher',
      true,
    ),
    numRow('Fits executed', 'fits', a.fitsExecuted, b.fitsExecuted, 0, null),
    numRow('Fits reused', 'fits', a.fitsReused, b.fitsReused, 0, null),
    numRow('Wall time', 's', durationSeconds(a), durationSeconds(b), 0, null),
  ];
}

/** The candidates of both runs paired by key (B − A). */
export function runPairDeltas(a: ResearchStudyRun, b: ResearchStudyRun): TrialDelta[] {
  return trialDeltas(a.trials, b.trials);
}

/** A caution when the two runs did not read the same data (their differences may come from the data, not the change). */
export function runPairCaution(a: ResearchStudyRun, b: ResearchStudyRun): string | null {
  const ha = a.summary?.dataset.contentHash;
  const hb = b.summary?.dataset.contentHash;
  if (!ha || !hb)
    return 'One run has no data summary: the two cannot be shown to read the same data.';
  if (ha !== hb)
    return 'The runs read different data (their data hashes differ): a difference may come from the data, not the study change. Use the paired comparison of two candidates for a verdict on common rows.';
  return null;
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
