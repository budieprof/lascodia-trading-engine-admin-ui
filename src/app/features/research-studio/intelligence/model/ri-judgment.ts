/**
 * Research Intelligence RI-8 decisions (descriptors, related work, decision benchmark, evaluation sealing). Pure — the
 * specs drive it directly. Validators MIRROR the engine's (`GetResearchRelatedWorkQueryValidator`,
 * `StartResearchBenchmarkRunCommandValidator`, `SetResearchSealCommandValidator`): keep them in step.
 *
 * Sealing rule the console keeps (FR-26, defence in depth after the engine): the engine removes sealed and private records
 * BEFORE retrieval for everyone without intel.admin, so totals, counts, links and realtime pushes never include them. The
 * console never derives a count, an id or a link from anything but rows it was sent, never shows how many rows it held
 * back, and — should a sealed row ever reach a viewer without intel.admin — drops it and every sealed field before render.
 */
import type { Tone } from './ri-logic';
import {
  BENCHMARK_MODES,
  BENCHMARK_RETRIEVALS,
  DESCRIPTOR_SCHEMA,
  RELATED_SUBJECT_KINDS,
  SEAL_KINDS,
  type BenchmarkMetrics,
  type BenchmarkRatio,
  type DescriptorFact,
  type ExperimentDescriptorDocument,
  type RelatedQuery,
  type RelatedWorkItem,
  type RelatedWorkResult,
  type ResearchBenchmarkResult,
  type StartBenchmarkRunRequest,
} from '../types/ri-judgment.types';

const AREA = '/research-studio/intelligence';

// ─────────────────────────────── descriptors ───────────────────────────────

const DIMENSION_LABELS: Record<string, string> = {
  decision: 'Decision',
  mechanism: 'Mechanism and strongest rival',
  information: 'Information available',
  population: 'Population',
  intervention: 'Intervention and comparator',
  outcome: 'Outcome',
  provenance: 'Provenance',
};

/** `featureLineage` → "Feature lineage". */
export function factLabel(fact: string): string {
  const words = fact.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export interface FactRow {
  path: string;
  fact: string;
  label: string;
  known: boolean;
  values: string[];
  source: string;
  quote: string | null;
  alternate: string | null;
}

export interface DimensionRows {
  dimension: string;
  label: string;
  facts: FactRow[];
  known: number;
}

/** `DescriptorFact.Known`: a source other than unknown AND a non-blank value. */
export function factKnown(f: DescriptorFact | null | undefined): boolean {
  if (!f) return false;
  const src = (f.source ?? 'unknown').toLowerCase();
  if (src === 'unknown') return false;
  return !!(f.value && f.value.trim()) || !!f.values?.some((v) => v && v.trim());
}

/**
 * The seven dimensions in the engine's order, every fact of the schema present: a fact the document omits — or one the
 * engine lists in `unknowns` — is shown as explicitly unknown, never dropped or guessed.
 */
export function descriptorDimensions(
  doc: ExperimentDescriptorDocument | null | undefined,
  unknowns: readonly string[] = [],
): DimensionRows[] {
  const unknown = new Set(unknowns);
  return DESCRIPTOR_SCHEMA.map(([dimension, facts]) => {
    const rows = facts.map((fact): FactRow => {
      const path = `${dimension}.${fact}`;
      const f = doc?.dimensions?.[dimension]?.[fact];
      const known = factKnown(f) && !unknown.has(path);
      const values = known
        ? (f!.values?.filter((v) => v && v.trim()) ?? []).length
          ? f!.values!.filter((v) => v && v.trim())
          : [f!.value!.trim()]
        : [];
      return {
        path,
        fact,
        label: factLabel(fact),
        known,
        values,
        source: known ? (f!.source ?? 'unknown').toLowerCase() : 'unknown',
        quote: known ? (f!.quote ?? null) : null,
        alternate: known ? (f!.alternate ?? null) : null,
      };
    });
    return {
      dimension,
      label: DIMENSION_LABELS[dimension] ?? factLabel(dimension),
      facts: rows,
      known: rows.filter((r) => r.known).length,
    };
  });
}

export const FACT_SOURCE_LABEL: Record<string, string> = {
  deterministic: 'Deterministic — read from a structured record',
  derived: 'Derived — vocabulary matched in the source text',
  extracted: 'Extracted — two independent extractions agreed, quoted verbatim',
  unknown: 'Unknown — the record does not say',
};

export function factSourceShort(source: string): string {
  switch (source) {
    case 'deterministic':
      return 'deterministic';
    case 'derived':
      return 'derived';
    case 'extracted':
      return 'extracted';
    default:
      return 'unknown';
  }
}

export function descriptorStatusTone(status: string): Tone {
  switch (status) {
    case 'Accepted':
      return 'ok';
    case 'Ambiguous':
      return 'bad';
    case 'Pending':
      return 'warn';
    default:
      return 'muted';
  }
}

export function descriptorStatusText(status: string): string {
  switch (status) {
    case 'Accepted':
      return 'Accepted';
    case 'Ambiguous':
      return 'Ambiguous — the two extractions disagreed; no extracted fact is used';
    case 'Pending':
      return 'Pending — deterministic facts only; the prose extraction has not run';
    default:
      return status;
  }
}

/** Human route of a source record (Studio run → its study is unknown here, so the run is shown as text). */
export function descriptorSourceRoute(sourceKind: string, sourceId: number | null): string | null {
  if (sourceId == null) return null;
  if (sourceKind === 'TrialRegistration') return `${AREA}/freshness?registration=${sourceId}`;
  return null;
}

// ─────────────────────────────── related work ───────────────────────────────

/** `GetResearchRelatedWorkQueryValidator` mirror. */
export function relatedQueryProblems(q: RelatedQuery): string[] {
  const out: string[] = [];
  const text = (q.q ?? '').trim();
  if (text.length > 1000) out.push(`The question is ${text.length} characters; at most 1000.`);
  const take = q.take ?? 10;
  if (!Number.isInteger(take) || take < 1 || take > 50) out.push('Take between 1 and 50 results.');
  if (q.subjectKind && !(RELATED_SUBJECT_KINDS as readonly string[]).includes(q.subjectKind))
    out.push('subjectKind is descriptor, question or finding.');
  const subject = !!q.subjectKind && Number.isInteger(q.subjectId) && (q.subjectId ?? 0) > 0;
  if (!text && !subject) out.push('Give a question, or a record (kind and id).');
  return out;
}

export const CLASSIFICATION_LABEL: Record<string, string> = {
  'likely-duplicate': 'Likely duplicate',
  'related-test': 'Related test',
  'different-decision': 'Different decision',
  'genuine-contradiction': 'Genuine contradiction',
};

export function classificationTone(c: string): Tone {
  switch (c) {
    case 'likely-duplicate':
      return 'warn';
    case 'genuine-contradiction':
      return 'bad';
    case 'different-decision':
      return 'muted';
    default:
      return 'info';
  }
}

/** Channel order of the engine (identity · structured · lexical · link · model). */
export const CHANNEL_ORDER = ['identity', 'structured', 'lexical', 'link', 'model'] as const;

export const CHANNEL_LABEL: Record<string, string> = {
  identity: 'Identity (exact keys)',
  structured: 'Structured descriptor overlap',
  lexical: 'Lexical (BM25 + vocabulary)',
  link: 'Explicit links',
  model: 'Model proposals',
};

/** The item's rank in each channel, in the engine's channel order (absent channels omitted). */
export function channelRanks(item: RelatedWorkItem): { channel: string; rank: number }[] {
  const ranks = item.channelRanks ?? {};
  const known = CHANNEL_ORDER.filter((c) => ranks[c] != null).map((c) => ({
    channel: c,
    rank: ranks[c],
  }));
  const extra = Object.keys(ranks)
    .filter((c) => !(CHANNEL_ORDER as readonly string[]).includes(c))
    .sort()
    .map((c) => ({ channel: c, rank: ranks[c] }));
  return [...known, ...extra];
}

/** The route of a related record (descriptor → its detail, question → question detail). Null when it has none. */
export function relatedItemRoute(
  item: Pick<RelatedWorkItem, 'kind' | 'id' | 'descriptorId' | 'questionId'>,
): string | null {
  if (item.kind === 'descriptor') return `${AREA}/descriptors/${item.descriptorId ?? item.id}`;
  if (item.kind === 'question') return `${AREA}/questions/${item.questionId ?? item.id}`;
  return null;
}

/** "No relevant precedent" is its own answer, never an empty list (the engine sets the flag and the note). */
export function noRelevantPrecedent(r: RelatedWorkResult | null | undefined): boolean {
  return !!r && (r.noRelevantPrecedent === true || r.results.length === 0);
}

// ─────────────────────────────── benchmark ───────────────────────────────

/** "n/d (x %)", or "none" when the denominator is zero (a rate over nothing is not 0 %). */
export function ratioText(r: BenchmarkRatio | null | undefined): string {
  if (!r) return '—';
  if (!r.denominator) return `${r.numerator}/0 (no cases)`;
  const rate = r.rate ?? r.numerator / r.denominator;
  return `${r.numerator}/${r.denominator} (${(rate * 100).toFixed(1)} %)`;
}

export interface MetricRow {
  label: string;
  value: string;
  tone: Tone;
}

/** A run's aggregate, every figure with its denominator. Null when the run has no metrics yet (queued). */
export function metricRows(m: BenchmarkMetrics | null | undefined): MetricRow[] | null {
  if (!m || m.cases == null) return null;
  const zero = (n: number | undefined): Tone => (n ? 'bad' : 'ok');
  return [
    { label: 'Cases scored', value: `${m.passed ?? 0} passed of ${m.cases}`, tone: 'info' },
    {
      label: 'All required precedents in the top five',
      value: ratioText({
        numerator: m.allRequiredTopFive ?? 0,
        denominator: m.casesWithRequired ?? 0,
        rate: m.topFiveRate,
      }),
      tone: (m.topFiveRate ?? 0) >= 0.9 ? 'ok' : 'warn',
    },
    { label: 'Held-out families (top five)', value: ratioText(m.heldOutTopFive), tone: 'info' },
    {
      label: 'Development families (top five)',
      value: ratioText(m.developmentTopFive),
      tone: 'info',
    },
    {
      label: 'Incorrect duplicate classifications',
      value: String(m.incorrectDuplicates ?? 0),
      tone: zero(m.incorrectDuplicates),
    },
    { label: 'Contradictions covered', value: ratioText(m.contradictions), tone: 'info' },
    { label: 'Executed revision identified', value: ratioText(m.executedRevision), tone: 'info' },
    { label: 'Designer action correct', value: ratioText(m.actionCorrect), tone: 'info' },
    { label: 'No-match controls left alone', value: ratioText(m.controlsClean), tone: 'info' },
    {
      label: 'Restricted disclosures',
      value: String(m.restrictedDisclosures ?? 0),
      tone: zero(m.restrictedDisclosures),
    },
    {
      label: 'Automatic merges',
      value: String(m.automaticMerges ?? 0),
      tone: zero(m.automaticMerges),
    },
    {
      label: 'f01 (amendment + misleading near match)',
      value: m.f01PassedWithAmendmentAndNearMatch ? 'passed' : 'not passed',
      tone: m.f01PassedWithAmendmentAndNearMatch ? 'ok' : 'warn',
    },
  ];
}

export function runStatusTone(status: string): Tone {
  switch (status) {
    case 'Completed':
      return 'ok';
    case 'Running':
      return 'info';
    case 'BudgetStopped':
      return 'warn';
    default:
      return 'bad';
  }
}

/** `StartResearchBenchmarkRunCommandValidator` mirror. */
export function startRunProblems(r: StartBenchmarkRunRequest): string[] {
  const out: string[] = [];
  if (!(BENCHMARK_MODES as readonly string[]).includes(r.mode))
    out.push('mode is offline or realModel.');
  if (!(BENCHMARK_RETRIEVALS as readonly string[]).includes(r.retrieval))
    out.push('retrieval is relatedWork or memorySearch.');
  if ((r.label ?? '').trim().length > 64) out.push('The label is at most 64 characters.');
  if (r.mode === 'realModel' && !(Number.isInteger(r.mandateId) && (r.mandateId ?? 0) > 0))
    out.push('A real-model run is charged to a mandate: give its id.');
  return out;
}

/**
 * The scored case as THIS viewer may see it: without intel.admin the sealed material (question, expectation, detail,
 * failures) is dropped even if a response carried it — the engine already sends null to such a viewer.
 */
export function resultForViewer(
  r: ResearchBenchmarkResult,
  isAdmin: boolean,
): ResearchBenchmarkResult {
  if (isAdmin) return r;
  return { ...r, question: null, expectation: null, detail: null, failures: null };
}

/** Failures (`failures` JSON array of strings or objects) as plain lines. */
export function failureLines(failures: unknown): string[] {
  if (!Array.isArray(failures)) return [];
  return failures.map((f) => (typeof f === 'string' ? f : JSON.stringify(f)));
}

// ─────────────────────────────── sealing ───────────────────────────────

/** Rows a viewer may see: without intel.admin anything marked sealed is dropped (no count of what was held back). */
export function visibleToViewer<T>(
  rows: readonly T[],
  isAdmin: boolean,
  isSealed: (row: T) => boolean,
): T[] {
  return isAdmin ? [...rows] : rows.filter((r) => !isSealed(r));
}

/** `SetResearchSealCommandValidator` mirror (+ the console's own 5-character reason floor for an audited seal). */
export function sealProblems(
  seal: boolean,
  kind: string,
  id: number | null | undefined,
  reason: string | null | undefined,
): string[] {
  const out: string[] = [];
  if (!(SEAL_KINDS as readonly string[]).includes(kind))
    out.push('kind is question, finding, descriptor or import.');
  if (!(Number.isInteger(id) && (id ?? 0) > 0))
    out.push('Give the record id (a positive whole number).');
  const n = (reason ?? '').trim().length;
  if (seal && n < 5)
    out.push('Say why the record is sealed for evaluation (at least 5 characters).');
  if (n > 500) out.push(`The reason is ${n} characters; at most 500.`);
  return out;
}

/** What sealing one kind also seals (the engine's effective-sealing rule), for the confirmation text. */
export function sealCascade(kind: string): string {
  switch (kind) {
    case 'question':
      return 'its findings, decision records and descriptors are sealed with it';
    case 'import':
      return 'every question, finding and descriptor it materialised is sealed with it';
    case 'finding':
      return 'a computation used only by sealed findings is sealed too';
    default:
      return 'later versions of the descriptor carry the seal';
  }
}

/** The console route of a sealable record (benchmark cases have none). */
export function sealedItemRoute(kind: string, id: number): string | null {
  switch (kind) {
    case 'question':
      return `${AREA}/questions/${id}`;
    case 'finding':
      return `${AREA}/findings/${id}`;
    case 'descriptor':
      return `${AREA}/descriptors/${id}`;
    case 'import':
      return `${AREA}/imports`;
    default:
      return null;
  }
}

export const SEALED_BADGE = 'Sealed for evaluation — visible only to intel.admin';

/** A benchmark rate (0–1) as a percentage; a MISSING rate is "not recorded", never "0.0 %". */
export function rateText(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v)
    ? 'rate not recorded'
    : `${(v * 100).toFixed(1)} %`;
}
