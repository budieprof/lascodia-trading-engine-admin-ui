/**
 * W11d training examples (engine `ResearchStudioTrialExamples.cs`): how the panel reads a refusal, the verification
 * record, column headers, cells (withheld ≠ na ≠ value) and the pager. Pure: the component and its specs share it.
 */
import { HttpErrorResponse } from '@angular/common/http';

import { ApiError, type ResponseData } from '@core/api/api.types';
import { loadErrorMessage } from '@core/api/load-error';

import type {
  ExamplePartition,
  TrialExampleColumn,
  TrialExampleRow,
  TrialExampleVerification,
  TrialExamples,
  UnverifiedProof,
} from '../types/examples.types';
import { EXAMPLES_MAX_PAGE_SIZE, UNVERIFIED_PROOFS } from '../types/examples.types';

/** Every way the engine can refuse the examples, each shown in its own words and state. */
export type ExamplesRefusalKind =
  | 'unverified'
  | 'holdoutSealed'
  | 'quarantined'
  | 'dataCorrected'
  | 'dataRights'
  | 'ensemble'
  | 'notCompleted'
  | 'rights'
  | 'notFound'
  | 'disabled'
  | 'error';

export interface ExamplesRefusal {
  kind: ExamplesRefusalKind;
  /** One-line headline for the state. */
  title: string;
  /** The engine's own words (prefix stripped where it is a code). */
  message: string;
  /**
   * Re-review B1: the content proof an `examples.unverified: <proof>: <detail>` refusal names (null for every other
   * refusal, and for an unverified one that names no known proof — then the whole message is shown).
   */
  proof: UnverifiedProof | null;
  /** The proof in words ("Fold row digests"), null with `proof`. */
  proofLabel: string | null;
}

/** Re-review B1: each content proof in words (the same names the verification checks use). */
export const PROOF_LABELS: Readonly<Record<UnverifiedProof, string>> = {
  dataSnapshots: 'Data snapshots',
  foldRowDigests: 'Fold row digests',
  foldRowCounts: 'Fold row counts',
  foldWindow: 'Fold window',
  exclusions: 'Exclusions',
  fitKey: 'Fit key',
  storedPredictions: 'Stored predictions',
  featureProgram: 'Feature program',
};

/** Splits the text after `examples.unverified:` into the named proof and its detail (`<proof>: <detail>`). */
export function unverifiedProof(rest: string): { proof: UnverifiedProof | null; detail: string } {
  const m = /^([A-Za-z]+)\s*:\s*([\s\S]*)$/.exec(rest.trim());
  if (m && (UNVERIFIED_PROOFS as readonly string[]).includes(m[1]))
    return { proof: m[1] as UnverifiedProof, detail: m[2].trim() || rest.trim() };
  return { proof: null, detail: rest.trim() };
}

const TITLES: Record<ExamplesRefusalKind, string> = {
  unverified: 'Not served: the rebuilt rows could not be proven to be the rows the fold used',
  holdoutSealed: 'Sealed: these rows reach an unspent holdout',
  quarantined: 'Quarantined: the run is held for review',
  dataCorrected: 'Not served: the data changed since the run',
  dataRights: 'Not served under the organisation’s data rights',
  ensemble: 'An ensemble fits no model on rows of its own',
  notCompleted: 'Only completed runs have training examples',
  rights: 'Your access does not include training examples',
  notFound: 'Not found, or not visible to you',
  disabled: 'Disabled by a platform operator',
  error: 'Could not load the training examples',
};

function strip(message: string, prefix: string): string {
  return message.startsWith(prefix) ? message.slice(prefix.length).trim() : message;
}

/** Classifies a refused envelope's code + message. */
export function examplesRefusal(
  code: string | null | undefined,
  message: string | null | undefined,
  httpStatus?: number,
): ExamplesRefusal {
  const m = (message ?? '').trim() || 'The engine refused the request.';
  const make = (kind: ExamplesRefusalKind, text = m): ExamplesRefusal => ({
    kind,
    title: TITLES[kind],
    message: text,
    proof: null,
    proofLabel: null,
  });
  if (httpStatus === 503 || code === '-503') return make('disabled');
  if (httpStatus === 404 || code === '-14') return make('notFound');
  if (httpStatus === 403 || code === '-403') return make('rights');
  if (m.startsWith('examples.unverified:')) {
    const { proof, detail } = unverifiedProof(strip(m, 'examples.unverified:'));
    if (!proof) return make('unverified', detail);
    const label = PROOF_LABELS[proof];
    return {
      kind: 'unverified',
      title: `Not served: the ${label.toLowerCase()} proof failed, so the rebuilt rows could not be proven to be the rows the fold used`,
      message: detail,
      proof,
      proofLabel: label,
    };
  }
  if (m.startsWith('holdout.sealed:')) return make('holdoutSealed', strip(m, 'holdout.sealed:'));
  if (m.startsWith('run.quarantined:')) return make('quarantined', strip(m, 'run.quarantined:'));
  if (m.startsWith('data.corrected')) return make('dataCorrected', strip(m, 'data.corrected:'));
  if (
    /data-use consent|data-use policy|opted out of research|dataset rule #|licensed input/i.test(m)
  )
    return make('dataRights');
  if (/is an ensemble|fitted nothing on rows of its own/i.test(m)) return make('ensemble');
  if (/completed development run|completed final evaluation/i.test(m)) return make('notCompleted');
  return make('error');
}

export function examplesRefusalOfEnvelope(
  res: ResponseData<TrialExamples> | null | undefined,
): ExamplesRefusal | null {
  if (res && res.status && res.data) return null;
  return examplesRefusal(res?.responseCode ?? null, res?.message ?? null);
}

export function examplesRefusalOfError(err: unknown): ExamplesRefusal {
  if (err instanceof HttpErrorResponse) {
    const body = err.error as { responseCode?: unknown; message?: unknown } | null;
    const code = typeof body?.responseCode === 'string' ? body.responseCode : null;
    const msg = typeof body?.message === 'string' ? body.message : loadErrorMessage(err, '');
    return examplesRefusal(code, msg, err.status);
  }
  if (err instanceof ApiError) return examplesRefusal(err.code, err.message);
  return examplesRefusal(null, loadErrorMessage(err, 'The request failed.'));
}

/** A trial whose key names an ensemble or stack (`<set>/ens:<id>`, `stack:`): examples are per member. */
export function isEnsembleTrialKey(key: string): boolean {
  return /(^|\/)(ens|stack):/.test(key);
}

export interface VerificationCheck {
  label: string;
  ok: boolean;
  detail: string;
}

/** Every check the engine made before serving the rows. */
export function verificationChecks(v: TrialExampleVerification): VerificationCheck[] {
  const fitKeyComparable = !/notComparable/i.test(v.fitKey);
  return [
    {
      label: 'Fold row digests',
      ok: v.foldRowDigestsMatched,
      detail: `${v.foldsChecked} fold(s) rebuilt to their stored fit / calibration / test row digests`,
    },
    {
      label: 'Data snapshots',
      ok: v.dataSnapshotsMatched,
      detail: 'every stream hashes as the run’s dataset snapshot',
    },
    {
      label: 'Runtime',
      // Re-review B1: a newer runtime is not a failure by itself — every content proof below held.
      ok: v.runtimeMatched || v.runtimeChanged,
      detail: v.runtimeMatched
        ? 'this server’s software runtime is the run’s'
        : v.runtimeChanged
          ? `changed since the run (run: ${v.runRuntime ?? 'not recorded'}; now: ${v.currentRuntime ?? 'not reported'}) — the rows are proven identical by every content proof`
          : 'this server’s software runtime is not the run’s',
    },
    {
      label: 'Fit key',
      ok: fitKeyComparable,
      detail: fitKeyComparable
        ? `recomputed from the exact inputs and targets: ${v.fitKey.slice(0, 16)}`
        : `not comparable${v.fitKeyNote ? ` — ${v.fitKeyNote}` : ''} (proven by digests and stored predictions instead)`,
    },
    {
      label: 'Stored predictions',
      ok: v.storedPredictionsMatched,
      detail: `${v.testRowsChecked} test row(s) re-scored by the stored fold model to their stored scores`,
    },
  ];
}

/** Re-review B1: both runtime strings of a page served on a newer runtime (null when the runtime is the run's). */
export interface RuntimeChange {
  run: string;
  current: string;
}

export function runtimeChange(v: {
  runtimeMatched: boolean;
  runtimeChanged: boolean;
  runRuntime: string | null;
  currentRuntime: string | null;
}): RuntimeChange | null {
  if (!v.runtimeChanged || v.runtimeMatched) return null;
  return { run: v.runRuntime ?? 'not recorded', current: v.currentRuntime ?? 'not reported' };
}

export interface VerificationBadge {
  ok: boolean;
  text: string;
  /** Served on a newer runtime (proven identical): both runtime strings, shown under the badge. Not an error. */
  runtimeChange: RuntimeChange | null;
}

/** The badge: verified (with the method) or, impossible for a served page, the first failed check. */
export function verificationBadge(v: TrialExampleVerification): VerificationBadge {
  const failed = verificationChecks(v).filter((c) => !c.ok && c.label !== 'Fit key');
  const change = runtimeChange(v);
  if (failed.length)
    return {
      ok: false,
      text: `Not verified: ${failed.map((c) => c.label.toLowerCase()).join(', ')}`,
      runtimeChange: change,
    };
  const tail = `rebuilt ${v.fromCache ? 'earlier, from cache' : 'now'} · rows digest ${v.partitionRowsDigest.slice(0, 12)}`;
  return {
    ok: true,
    text: change
      ? `Served on a newer engine runtime — proven identical: every content proof held (${v.method}) · ${tail}`
      : `Verified (${v.method}) · ${tail}`,
    runtimeChange: change,
  };
}

/** Column header: name, then unit and type when they say something. */
export function columnHeader(c: TrialExampleColumn): string {
  const unit = c.unit && c.unit !== 'none' && c.unit !== 'unitless' ? c.unit : '';
  const parts = [unit, c.type && c.type !== 'float' ? c.type : ''].filter(Boolean);
  return parts.length ? `${c.name} (${parts.join(', ')})` : c.name;
}

/** Column tooltip: id, range, origin, dependencies, datasets, and the withheld rule. */
export function columnTitle(c: TrialExampleColumn): string {
  const range =
    c.min != null || c.max != null ? ` · range [${c.min ?? '−∞'}, ${c.max ?? '∞'}]` : '';
  const deps = c.dependsOn.length ? ` · depends on ${c.dependsOn.join(', ')}` : '';
  const data = c.datasets.length ? ` · reads ${c.datasets.join(', ')}` : '';
  const withheld = c.withheld ? ` · WITHHELD: ${c.withheldReason ?? 'licensed input'}` : '';
  return `${c.id} · ${c.origin}${range}${deps}${data}${withheld}`;
}

/** Columns in the model's order (`values[index]`). */
export function orderedColumns(cols: readonly TrialExampleColumn[]): TrialExampleColumn[] {
  return [...cols].sort((a, b) => a.index - b.index);
}

export type ExampleCell =
  { kind: 'value'; text: string } | { kind: 'na' } | { kind: 'withheld'; reason: string };

/** A cell: a withheld column is never shown as blank or na. */
export function exampleCell(row: TrialExampleRow, col: TrialExampleColumn): ExampleCell {
  if (col.withheld) return { kind: 'withheld', reason: col.withheldReason ?? 'licensed input' };
  const v = row.values[col.index];
  if (v === null || v === undefined || !Number.isFinite(v)) return { kind: 'na' };
  const a = Math.abs(v);
  const text =
    a !== 0 && (a < 1e-3 || a >= 1e6) ? v.toExponential(4) : String(Number(v.toPrecision(6)));
  return { kind: 'value', text };
}

/** Exclusion reason in words. */
export function exclusionText(reason: string | null): string {
  switch (reason) {
    case 'fitPurged':
      return 'purged before a later boundary (fit)';
    case 'calibrationPurged':
      return 'purged before the test window (calibration)';
    case 'calibrationEmbargoed':
      return 'embargoed after the fit window';
    case 'testEmbargoed':
      return 'embargoed after the calibration window';
    case 'unlabelled':
      return 'unlabelled (the horizon reached past the data)';
    case 'cohortSplit':
      return 'cross-section split across partitions (ranking)';
    case null:
      return '—';
    default:
      return reason;
  }
}

/** Only test rows have an out-of-sample prediction; a fit or calibration row links to its bar. */
export function rowHasPrediction(partition: ExamplePartition | string): boolean {
  return partition === 'test';
}

export interface PagerWindow {
  page: number;
  pages: number;
  first: number;
  last: number;
  total: number;
}

export function examplesPager(p: TrialExamples['pager'], rows: number): PagerWindow {
  const size = Math.max(
    1,
    Math.min(EXAMPLES_MAX_PAGE_SIZE, p.itemCountPerPage || EXAMPLES_MAX_PAGE_SIZE),
  );
  const total = Math.max(0, p.totalItemCount);
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(Math.max(1, p.currentPage || 1), pages);
  const first = total === 0 ? 0 : (page - 1) * size + 1;
  return { page, pages, first, last: total === 0 ? 0 : first + rows - 1, total };
}

/** A requested page size the engine accepts. */
export function clampPageSize(n: number): number {
  return Math.max(1, Math.min(EXAMPLES_MAX_PAGE_SIZE, Math.floor(n) || 50));
}
