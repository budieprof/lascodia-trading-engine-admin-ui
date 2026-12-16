/**
 * Decisions of the W9 notebooks tab (engine `Notebooks/NotebookGovernance.cs`, `Notebooks/ModelImports.cs`,
 * `Notebooks/CustomTrainers.cs`): quota meters, manifest reading, the browser-side pre-checks of a model import
 * (the ENGINE remains the validator — these only stop an obviously wrong upload before it is sent) and the custom
 * trainer fold map. Pure: the components and specs share it.
 */
import { nodeAt, nodeValue, parseJsonSource } from './json-source';
import type {
  ImportKnownVector,
  ManifestPackage,
  NotebookManifest,
  NotebookQuota,
  NotebookQuotaSession,
} from '../types/governance.types';
import { engineUtcMs, foldLabel, formatUtc } from './studio-format';

// ── Quota ───────────────────────────────────────────────────────────────────

export interface QuotaMeter {
  id: 'sessions' | 'cpu' | 'storage';
  label: string;
  used: number;
  limit: number;
  /** 0..1 (capped), null when the limit is 0 / unknown. */
  ratio: number | null;
  text: string;
  tone: 'ok' | 'warn' | 'bad';
}

export function formatBytes(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

function meter(
  id: QuotaMeter['id'],
  label: string,
  used: number,
  limit: number,
  text: string,
): QuotaMeter {
  const ratio = limit > 0 ? Math.min(1, Math.max(0, used / limit)) : null;
  const tone: QuotaMeter['tone'] =
    ratio == null ? 'warn' : used >= limit ? 'bad' : ratio >= 0.8 ? 'warn' : 'ok';
  return { id, label, used, limit, ratio, text, tone };
}

/** The organisation's three notebook quotas as meters, each with its own words (a meter is never the only signal). */
export function quotaMeters(q: NotebookQuota): QuotaMeter[] {
  return [
    meter(
      'sessions',
      'Active sessions',
      q.activeSessions,
      q.maxSessions,
      `${q.activeSessions} of ${q.maxSessions}`,
    ),
    meter(
      'cpu',
      'Kernel CPU-minutes this month',
      q.cpuMinutesThisMonth,
      q.cpuMinutesPerMonth,
      `${Math.round(q.cpuMinutesThisMonth)} of ${q.cpuMinutesPerMonth}`,
    ),
    meter(
      'storage',
      'Storage (manifests + imports)',
      q.storageBytes,
      q.storageLimitBytes,
      `${formatBytes(q.storageBytes)} of ${formatBytes(q.storageLimitBytes)}`,
    ),
  ];
}

/** Why a new notebook would be refused now (or null). The engine's `full` / `fullReason` decide the session limit. */
export function quotaBlocker(q: NotebookQuota): string | null {
  if (!q.notebooksAllowedByPolicy)
    return 'The organisation’s research data-use policy does not allow notebooks.';
  if (q.full)
    return (
      q.fullReason ||
      `All ${q.maxActiveSessions} notebook session(s) of the organisation are in use.`
    );
  if (q.cpuMinutesPerMonth > 0 && q.cpuMinutesThisMonth >= q.cpuMinutesPerMonth)
    return 'The organisation’s kernel CPU-minutes for this month are used up (running kernels are stopped).';
  return null;
}

// ── Quota before starting a session (re-review B3) ─────────────────────────

/** Whose an active session is, in the words the confirmation uses. */
export function sessionHolder(s: Pick<NotebookQuotaSession, 'mine' | 'ownerDisplayName'>): string {
  if (s.mine) return 'yours';
  if (s.ownerDisplayName) return `by ${s.ownerDisplayName}`;
  return 'by another member (name not visible)';
}

/** "1 of 1 session in use — yours" (one holder per active session, in the engine's order). */
export function sessionsInUseText(q: NotebookQuota): string {
  const n = q.activeSessions;
  const head = `${n} of ${q.maxActiveSessions} session${q.maxActiveSessions === 1 ? '' : 's'} in use`;
  if (!q.sessions.length) return head;
  return `${head} — ${q.sessions.map(sessionHolder).join(', ')}`;
}

/** When a session slot frees up: the earliest expiry among the active sessions (UTC), null with none. */
export function nextSessionFreeUtc(q: NotebookQuota): string | null {
  let best: { at: number; utc: string } | null = null;
  for (const s of q.sessions) {
    const at = engineUtcMs(s.expiresAtUtc);
    if (at != null && (!best || at < best.at)) best = { at, utc: s.expiresAtUtc };
  }
  return best?.utc ?? null;
}

export interface QuotaSessionLine {
  id: number;
  holder: string;
  status: string;
  studyId: number | null;
  expires: string;
}

export function quotaSessionLines(q: NotebookQuota): QuotaSessionLine[] {
  return q.sessions.map((s) => ({
    id: s.id,
    holder: sessionHolder(s),
    status: s.status,
    studyId: s.studyId,
    expires: formatUtc(s.expiresAtUtc, 'd MMM y, HH:mm'),
  }));
}

/** What the start confirmation may do with the quota state it read. */
export type QuotaGate =
  | { kind: 'loading'; canConfirm: false; reason: string }
  | { kind: 'error'; canConfirm: false; reason: string }
  | { kind: 'blocked'; canConfirm: false; reason: string; quota: NotebookQuota }
  | { kind: 'ok'; canConfirm: true; reason: null; quota: NotebookQuota };

export function quotaGate(
  state: { loading: true } | { error: string } | { quota: NotebookQuota },
): QuotaGate {
  if ('loading' in state)
    return {
      kind: 'loading',
      canConfirm: false,
      reason: 'Reading the organisation’s notebook quota…',
    };
  if ('error' in state)
    return {
      kind: 'error',
      canConfirm: false,
      reason: `The quota could not be read; retry. ${state.error}`.trim(),
    };
  const blocker = quotaBlocker(state.quota);
  if (blocker) return { kind: 'blocked', canConfirm: false, reason: blocker, quota: state.quota };
  return { kind: 'ok', canConfirm: true, reason: null, quota: state.quota };
}

// ── Manifests ───────────────────────────────────────────────────────────────

/** Packages matching a search (name or version, case-insensitive), sorted by name. */
export function filterPackages(pkgs: readonly ManifestPackage[], q: string): ManifestPackage[] {
  const needle = q.trim().toLowerCase();
  return [...pkgs]
    .filter(
      (p) =>
        !needle ||
        p.name.toLowerCase().includes(needle) ||
        p.version.toLowerCase().includes(needle),
    )
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** The image check in words: the digest the kernel actually ran vs the pinned image. */
export function imageVerdict(
  m: Pick<NotebookManifest, 'imageMatchesPin' | 'imageDigest' | 'imageRef'>,
): {
  ok: boolean;
  text: string;
} {
  return m.imageMatchesPin
    ? { ok: true, text: 'Matches the pinned image.' }
    : {
        ok: false,
        text:
          `WARNING: the kernel ran ${m.imageDigest || 'an unknown image'}, which is NOT the pinned ${m.imageRef}. ` +
          'Results of this session may not reproduce on the pinned image.',
      };
}

/** Why the script export cannot be downloaded (or null). */
export function scriptUnavailableReason(m: Pick<NotebookManifest, 'scriptKept'>): string | null {
  return m.scriptKept
    ? null
    : 'The script bytes were dropped: the organisation was over its notebook storage quota when this manifest arrived (its record and hashes are kept).';
}

/** Cells in execution order (seq), failures counted. */
export function cellSummary(m: Pick<NotebookManifest, 'executedCells'>): {
  total: number;
  failed: number;
} {
  const cells = m.executedCells ?? [];
  return { total: cells.length, failed: cells.filter((c) => c.ok === false).length };
}

// ── Model import pre-checks ─────────────────────────────────────────────────

/** The declarative formats the inference adapter accepts (fallback when the contract has not loaded). */
export const IMPORT_FORMATS = [
  'studio-logistic/1',
  'linear/1',
  'studio-bagged-logistic/1',
  'studio-gbm/1',
  'tree-ensemble/1',
] as const;

/**
 * Binary signatures the engine refuses before parsing (pickles, zip archives, ELF / PE / Mach-O executables, numpy
 * files). ONNX is binary protobuf with no magic number: it is caught as "not UTF-8 JSON" (NUL bytes / invalid text).
 */
export function binaryKind(bytes: Uint8Array): string | null {
  const b = (i: number) => bytes[i] ?? -1;
  if (bytes.length === 0) return null;
  if (b(0) === 0x80 && b(1) >= 0x02 && b(1) <= 0x05) return 'a Python pickle';
  if (b(0) === 0x50 && b(1) === 0x4b && (b(2) === 0x03 || b(2) === 0x05 || b(2) === 0x07))
    return 'a zip archive';
  if (b(0) === 0x7f && b(1) === 0x45 && b(2) === 0x4c && b(3) === 0x46) return 'an ELF executable';
  if (b(0) === 0x4d && b(1) === 0x5a) return 'a Windows (PE) executable';
  const be = ((b(0) << 24) | (b(1) << 16) | (b(2) << 8) | b(3)) >>> 0;
  if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe].includes(be))
    return 'a Mach-O executable';
  if (
    b(0) === 0x93 &&
    b(1) === 0x4e &&
    b(2) === 0x55 &&
    b(3) === 0x4d &&
    b(4) === 0x50 &&
    b(5) === 0x59
  )
    return 'a numpy file';
  const head = bytes.subarray(0, Math.min(bytes.length, 4096));
  if (head.includes(0)) return 'a binary file (ONNX / protobuf or other non-text data)';
  return null;
}

export function importRefusal(kind: string): string {
  return `This is ${kind}. Only declarative JSON models are accepted (formats: ${IMPORT_FORMATS.join(', ')}); pickles, archives, executables, numpy files and binary protobuf (ONNX) are refused before parsing — no user code runs in the engine.`;
}

/** Lowercase hex SHA-256 of bytes (the uploader's integrity value; the engine recomputes it). */
export async function sha256Hex(
  bytes: Uint8Array | string,
  subtle: SubtleCrypto = crypto.subtle,
): Promise<string> {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  const digest = await subtle.digest('SHA-256', data as BufferSource);
  return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Feature names from a comma / newline separated list: trimmed, empty dropped (duplicates reported). */
export function parseFeatureNames(text: string): { names: string[]; duplicates: string[] } {
  const names = text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const n of names) {
    if (seen.has(n)) duplicates.add(n);
    seen.add(n);
  }
  return { names, duplicates: [...duplicates] };
}

/**
 * Known vectors, one per line: `x1, x2, …, xn => y` (or `; y`). Every input must have one value per feature and every
 * number must be finite. Returns the vectors or the first problem, with its line.
 */
export function parseKnownVectors(
  text: string,
  width: number,
): { vectors: ImportKnownVector[]; problem: string | null } {
  const vectors: ImportKnownVector[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(.*?)(?:=>|;)\s*([^,;]+)$/.exec(line);
    if (!m) return { vectors, problem: `Line ${i + 1}: write "x1, x2, … => y".` };
    const input = m[1]
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length)
      .map(Number);
    const output = Number(m[2].trim());
    if (input.some((x) => !Number.isFinite(x)) || !Number.isFinite(output))
      return { vectors, problem: `Line ${i + 1}: every value must be a finite number.` };
    if (width > 0 && input.length !== width)
      return {
        vectors,
        problem: `Line ${i + 1}: ${input.length} input value(s), the model has ${width} feature(s).`,
      };
    vectors.push({ input, output });
  }
  return { vectors, problem: null };
}

/** The pre-send problems of an import (the engine runs the real checks). */
export function importProblems(p: {
  format: string;
  modelJson: string;
  featureNames: readonly string[];
  duplicates: readonly string[];
  vectors: readonly ImportKnownVector[];
  vectorProblem: string | null;
  minKnownVectors: number;
  maxBytes: number | null;
  trainerName: string;
  trainerVersion: string;
}): string[] {
  const out: string[] = [];
  if (!p.format) out.push('Choose a model format.');
  if (!p.modelJson.trim()) out.push('Paste or choose the model JSON.');
  else {
    try {
      const v = JSON.parse(p.modelJson) as unknown;
      if (!v || typeof v !== 'object') out.push('The model must be a JSON object.');
    } catch {
      out.push('The model is not valid JSON.');
    }
  }
  const size = new TextEncoder().encode(p.modelJson).length;
  if (p.maxBytes != null && p.maxBytes > 0 && size > p.maxBytes)
    out.push(`The model is ${formatBytes(size)}; the limit is ${formatBytes(p.maxBytes)}.`);
  if (!p.featureNames.length) out.push('List the feature names in the model’s input order.');
  if (p.duplicates.length) out.push(`Feature names must be unique (${p.duplicates.join(', ')}).`);
  if (p.vectorProblem) out.push(p.vectorProblem);
  else if (p.vectors.length < p.minKnownVectors)
    out.push(
      `Give at least ${p.minKnownVectors} known input/output vector(s) (${p.vectors.length} so far).`,
    );
  if (!p.trainerName.trim()) out.push('Name the trainer that produced the model.');
  if (!p.trainerVersion.trim()) out.push('Give the trainer’s version.');
  return out;
}

/** A numeric limit from the custom-trainer contract by any of its likely names (null when absent). */
export function contractLimit(
  limits: Record<string, number> | null | undefined,
  ...names: string[]
): number | null {
  if (!limits) return null;
  const lower = Object.fromEntries(Object.entries(limits).map(([k, v]) => [k.toLowerCase(), v]));
  for (const n of names) {
    const v = lower[n.toLowerCase()];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}

/** The verification record of an import (JSON) as `name → passed/detail` rows where it can be read. */
export function verificationRows(
  v: unknown,
): { check: string; passed: boolean | null; detail: string }[] {
  if (!v || typeof v !== 'object') return [];
  const rows: { check: string; passed: boolean | null; detail: string }[] = [];
  const obj = v as Record<string, unknown>;
  for (const [k, val] of Object.entries(obj)) {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const o = val as Record<string, unknown>;
      const passed =
        typeof o['passed'] === 'boolean'
          ? (o['passed'] as boolean)
          : typeof o['ok'] === 'boolean'
            ? (o['ok'] as boolean)
            : null;
      rows.push({ check: k, passed, detail: JSON.stringify(val) });
    } else {
      rows.push({
        check: k,
        passed: typeof val === 'boolean' ? val : null,
        detail: Array.isArray(val) ? JSON.stringify(val) : String(val),
      });
    }
  }
  return rows;
}

// ── Custom trainers ─────────────────────────────────────────────────────────

/** `fold → imported model id` from rows; a fold left blank is an error (every fold needs its model). */
export function foldModelMap(rows: readonly { fold: number; importId: string }[]): {
  folds: Record<number, number>;
  problem: string | null;
} {
  const folds: Record<number, number> = {};
  for (const r of rows) {
    const id = Number(r.importId);
    if (!r.importId.trim() || !Number.isInteger(id) || id <= 0)
      return {
        folds,
        problem: `${foldLabel(r.fold)}: choose the accepted model import fitted on that fold.`,
      };
    folds[r.fold] = id;
  }
  if (!rows.length) return { folds, problem: 'The run has no folds to submit.' };
  return { folds, problem: null };
}

/** A training-data request still being prepared (poll again). */
export function isTrainingDataPending(status: string | null | undefined): boolean {
  return !!status && /^(queued|pending|preparing|running|requested)$/i.test(status);
}

export function isTrialPending(status: string | null | undefined): boolean {
  return !!status && /^(queued|pending|running|submitted)$/i.test(status);
}

/** A revision's feature sets (`features.sets`: name → columns, in order) from its study document (comments allowed). */
export function featureSetsOf(studyJson: string | null | undefined): Record<string, string[]> {
  if (!studyJson) return {};
  const parsed = parseJsonSource(studyJson);
  const node = nodeAt(parsed.root, ['features', 'sets']);
  if (!node) return {};
  const v = nodeValue(node);
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, string[]> = {};
  for (const [k, cols] of Object.entries(v as Record<string, unknown>))
    if (Array.isArray(cols)) out[k] = cols.filter((c): c is string => typeof c === 'string');
  return out;
}

// ── W11c: trainer-reported metrics ────────────────────────────────────────────

export const MAX_REPORTED_METRICS = 32;

/**
 * Parses `name = value` lines into the `reportedMetrics` map the engine accepts (W11c): at most 32, identifiers
 * (`[A-Za-z_][A-Za-z0-9_]{0,63}`), finite numbers, never one of the engine's own metric names (`knownMetrics`), no repeats.
 * Blank lines and `#` comments are ignored. Problems are sentences; the map is empty while any exists.
 */
export function parseReportedMetrics(
  text: string,
  knownMetrics: Readonly<Record<string, string>> | null | undefined,
): { metrics: Record<string, number>; problems: string[] } {
  const metrics: Record<string, number> = {};
  const problems: string[] = [];
  const known = new Set(Object.keys(knownMetrics ?? {}).map((k) => k.toLowerCase()));
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^([^=:\s]+)\s*[=:]\s*(\S+)$/.exec(line);
    if (!m) {
      problems.push(`Line ${i + 1}: write "name = number".`);
      continue;
    }
    const [, name, raw] = m;
    const value = Number(raw);
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name))
      problems.push(`Line ${i + 1}: "${name}" is not an identifier.`);
    else if (known.has(name.toLowerCase()))
      problems.push(`Line ${i + 1}: "${name}" is an engine metric; a trainer may not report it.`);
    else if (Object.prototype.hasOwnProperty.call(metrics, name))
      problems.push(`Line ${i + 1}: "${name}" repeats.`);
    else if (!Number.isFinite(value) || raw.trim() === '')
      problems.push(`Line ${i + 1}: "${raw}" is not a finite number.`);
    else metrics[name] = value;
  }
  if (Object.keys(metrics).length > MAX_REPORTED_METRICS)
    problems.push(`At most ${MAX_REPORTED_METRICS} reported metrics.`);
  return { metrics: problems.length ? {} : metrics, problems };
}

/** A run is pooled (several symbols) — read from the list summary's streams (W11c) or, for a full run, its summary. */
export function isPooledRun(r: {
  listSummary?: { streams: readonly unknown[] } | null;
  summary?: { pooledDatasets?: readonly unknown[] | null } | null;
}): boolean {
  if (r.listSummary) return r.listSummary.streams.length > 1;
  return !!r.summary?.pooledDatasets?.length;
}
