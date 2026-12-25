/**
 * RI-9 design and Critic decisions, pure (specs drive them). Every payload is the engine's and is read defensively. The
 * objection register is the ENGINE's (`GET investigations/{id}/objections`, b7b089312) — never reconstructed here.
 */
import type { ResearchForecast } from '../types/ri.types';
import type {
  ResearchObjectionEntry,
  ResearchObjectionRegister,
  DesignDocumentPayload,
  ResearchCriticPass,
  ResearchCriticResolution,
  ResearchDesign,
  ResearchDesignSummary,
} from '../types/ri-design.types';

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObj) : []);

export function designDocument(d: ResearchDesign | null): DesignDocumentPayload | null {
  return d && isObj(d.document) ? (d.document as DesignDocumentPayload) : null;
}

export interface DesignCheckRow {
  key: string;
  passed: boolean;
  detail: string;
}

export function designChecks(d: ResearchDesign | null): DesignCheckRow[] {
  return rows(d?.checks).map((c) => ({
    key: String(c['key'] ?? '—'),
    passed: c['passed'] === true,
    detail: String(c['detail'] ?? ''),
  }));
}

export const DESIGN_STATUS_TONE: Record<string, 'ok' | 'warn' | 'bad' | 'info' | 'muted'> = {
  Frozen: 'info',
  Executed: 'ok',
  Waiting: 'warn',
  ClosedSameAction: 'muted',
  ClosedInfeasible: 'bad',
  Superseded: 'muted',
};

export const DISPOSITION_TONE: Record<string, 'ok' | 'warn' | 'bad' | 'info'> = {
  Cleared: 'ok',
  Narrowed: 'info',
  Withheld: 'bad',
  Invalidated: 'bad',
  MissingReview: 'warn',
};

/** Withheld, invalidated or missing review blocks like an open objection (the engine's register rule). */
export function blocksRecommendation(disposition: string): boolean {
  return (
    disposition === 'Withheld' || disposition === 'Invalidated' || disposition === 'MissingReview'
  );
}

export interface ShownMaterial {
  text: string | null;
  shown: string[];
}

export function shownOf(p: ResearchCriticPass): ShownMaterial | null {
  if (!isObj(p.shown)) return null;
  const s = p.shown;
  return { text: str(s['text']), shown: Array.isArray(s['shown']) ? s['shown'].map(String) : [] };
}

export function hiddenOf(p: ResearchCriticPass): string[] {
  return Array.isArray(p.hidden)
    ? p.hidden.map((x) => (typeof x === 'string' ? x : JSON.stringify(x)))
    : [];
}

export interface ObjectionRow {
  kind: string;
  objection: string;
  disputedClaim: string | null;
  settlingEvidence: string | null;
  cheapestCheck: string | null;
  actionThatWouldChange: string | null;
  reversing: boolean;
  blocking: boolean;
  material: boolean;
  status: string | null;
  checkKey: string | null;
  detail: string | null;
  severity: number | null;
}

/** A pass's or resolution's objections, kinds as written (a pre-F-2 number is shown as written, never re-mapped). */
export function objectionsOf(v: unknown): ObjectionRow[] {
  return rows(v).map((o) => ({
    kind: String(o['kind'] ?? '—'),
    objection: String(o['objection'] ?? ''),
    disputedClaim: str(o['disputedClaim']),
    settlingEvidence: str(o['settlingEvidence']),
    cheapestCheck: str(o['cheapestCheck']),
    actionThatWouldChange: str(o['actionThatWouldChange']),
    reversing: o['reversing'] === true,
    blocking: o['blocking'] === true,
    material: o['material'] === true || o['reversing'] === true || o['blocking'] === true,
    status: str(o['status']),
    checkKey: str(o['checkKey']),
    detail: str(o['detail']),
    severity: typeof o['severity'] === 'number' ? (o['severity'] as number) : null,
  }));
}

export interface CheckResultRow {
  key: string;
  kind: string;
  ran: boolean;
  demonstrated: boolean;
  critical: boolean;
  invalidates: boolean;
  detail: string;
  narrowerClaim: string | null;
}

export function checkResultsOf(r: ResearchCriticResolution): CheckResultRow[] {
  return rows(r.deterministicChecks).map((c) => ({
    key: String(c['key'] ?? '—'),
    kind: String(c['kind'] ?? '—'),
    ran: c['ran'] === true,
    demonstrated: c['demonstrated'] === true,
    critical: c['critical'] === true,
    invalidates: c['invalidates'] === true,
    detail: String(c['detail'] ?? ''),
    narrowerClaim: str(c['narrowerClaim']),
  }));
}

/** Generic rows of a free-form engine document (decisive checks, invalidated, independence) as key → text pairs. */
export function entriesOf(v: unknown): { key: string; value: string }[] {
  if (Array.isArray(v))
    return v.map((x, i) => ({
      key: String(i + 1),
      value: typeof x === 'string' ? x : JSON.stringify(x),
    }));
  if (isObj(v))
    return Object.entries(v).map(([key, x]) => ({
      key,
      value: typeof x === 'string' ? x : JSON.stringify(x),
    }));
  return [];
}

export interface PassPair {
  iteration: number;
  blind: ResearchCriticPass | null;
  challenge: ResearchCriticPass | null;
}

/** Passes grouped per iteration with the BLIND reconstruction first, then the challenge (newest iteration first). */
export function passPairs(passes: readonly ResearchCriticPass[]): PassPair[] {
  const by = new Map<number, PassPair>();
  for (const p of passes) {
    const pair = by.get(p.iteration) ?? { iteration: p.iteration, blind: null, challenge: null };
    if (p.pass === 'Blind') pair.blind = pair.blind && pair.blind.id > p.id ? pair.blind : p;
    else pair.challenge = pair.challenge && pair.challenge.id > p.id ? pair.challenge : p;
    by.set(p.iteration, pair);
  }
  return [...by.values()].sort((a, b) => b.iteration - a.iteration);
}

export interface RegisterRow {
  key: string;
  /** What the row is, in words: "Critique #8", "Design plan #3", "Objection lookup". */
  source: string;
  kind: string;
  state: string;
  tone: 'ok' | 'warn' | 'bad' | 'info' | 'muted';
  blocking: boolean;
  summary: string;
  claim: string | null;
  settlingEvidence: string | null;
  cheapestCheck: string | null;
  /** Design plans: their study / revision references are Pending or Quarantined. */
  referenceState: string | null;
  /** A failed lookup: the register itself could not be evaluated — unresolved and blocking, never "clear". */
  lookupFailed: boolean;
  route: (string | number)[] | null;
  raisedAtUtc: string;
  /** A critique's severity in the engine's words ("2 · Material"); null for the other sources (engine gaps/ri). */
  severity: string | null;
}

const SOURCE_LABEL: Record<string, string> = {
  critique: 'Critique',
  resolution: 'Critique resolution',
  designPlan: 'Design plan',
  lookup: 'Objection lookup',
};

export const OBJECTION_STATE_TONE: Record<string, RegisterRow['tone']> = {
  Open: 'warn',
  Withheld: 'bad',
  Invalidated: 'bad',
  MissingReview: 'warn',
  Unresolved: 'bad',
};

const INTEL = '/research-studio/intelligence';

/** One engine register entry as a row (a lookup failure is always unresolved AND blocking, whatever the flags say). */
export function registerRow(e: ResearchObjectionEntry, i = 0): RegisterRow {
  const lookupFailed = e.source === 'lookup';
  const label = SOURCE_LABEL[e.source] ?? String(e.source);
  const route =
    e.source === 'resolution' && e.sourceId > 0
      ? [INTEL, 'critic-resolutions', e.sourceId]
      : e.source === 'designPlan' && e.sourceId > 0
        ? [INTEL, 'designs', e.sourceId]
        : null;
  return {
    key: `${e.source}:${e.sourceId}:${i}`,
    source: lookupFailed || !(e.sourceId > 0) ? label : `${label} #${e.sourceId}`,
    kind: String(e.kind),
    state: lookupFailed ? 'Unresolved' : String(e.state),
    tone: lookupFailed ? 'bad' : (OBJECTION_STATE_TONE[e.state] ?? 'muted'),
    blocking: lookupFailed || e.blocking,
    summary: e.summary,
    claim: e.claim,
    settlingEvidence: e.settlingEvidence,
    cheapestCheck: e.cheapestCheck,
    referenceState: e.referenceState,
    lookupFailed,
    route,
    raisedAtUtc: e.raisedAtUtc,
    severity:
      e.severity === null || e.severity === undefined
        ? null
        : `${e.severity} · ${severityText(e.severity, e.severityLabel)}`,
  };
}

export interface RegisterVerdict {
  tone: 'bad' | 'warn' | 'info';
  text: string;
}

/**
 * The register's verdict IN THE VIEWER'S SCOPE: the engine removed every entry the viewer may not see before computing
 * `blocking` / `unresolved`, so "nothing blocking" is only "nothing blocking that you can see" — never "unblocked".
 */
export function registerVerdict(r: ResearchObjectionRegister): RegisterVerdict {
  const rows = (Array.isArray(r.entries) ? r.entries : []).map((e, i) => registerRow(e, i));
  const blocking = r.blocking || rows.some((x) => x.blocking);
  const unresolved = r.unresolved || rows.some((x) => x.lookupFailed);
  if (rows.some((x) => x.lookupFailed))
    return {
      tone: 'bad',
      text: 'The objection lookup failed: the register is unresolved and the action stays withheld.',
    };
  if (blocking)
    return {
      tone: 'bad',
      text: `${rows.filter((x) => x.blocking).length} blocking objection(s) visible to you withhold the action${unresolved ? ' (some unresolved)' : ''}.`,
    };
  if (unresolved) return { tone: 'warn', text: 'Unresolved objections are visible to you.' };
  return {
    tone: 'info',
    text: 'No blocking objection is visible to you. Objections on research you cannot see are not shown and may still withhold the action.',
  };
}

export interface SpendRow {
  forecastId: number;
  forecast: { computeSeconds: number; llmTokens: number; exposureBuckets: number };
  actual: {
    computeSeconds: number | null;
    llmTokens: number | null;
    exposureBuckets: number | null;
  };
}

/** The Director's forecast against what was actually spent (the engine's numbers; null = not spent / not settled yet). */
export function spendOf(forecasts: readonly ResearchForecast[]): SpendRow[] {
  return forecasts.map((f) => ({
    forecastId: f.id,
    forecast: {
      computeSeconds: f.forecastComputeSeconds,
      llmTokens: f.forecastLlmTokens,
      exposureBuckets: f.forecastExposureBuckets,
    },
    actual: {
      computeSeconds: f.actualComputeSeconds,
      llmTokens: f.actualLlmTokens,
      exposureBuckets: f.actualExposureBuckets,
    },
  }));
}

/** The next decision of an investigation, in the engine's words, from what is open (design waiting, latest resolution, stage). */
export function nextDecision(
  investigationDecision: string,
  designs: readonly ResearchDesignSummary[],
  latestResolution: ResearchCriticResolution | null,
  register: ResearchObjectionRegister | null = null,
): string[] {
  const out: string[] = [];
  const open = designs.find((d) => d.status === 'Waiting' || d.status === 'Frozen');
  if (open?.status === 'Waiting')
    out.push(`Design #${open.id} is waiting${open.waitingFor ? ` for ${open.waitingFor}` : ''}.`);
  else if (open) out.push(`Design #${open.id} is frozen: its executions decide.`);
  if (latestResolution) {
    if (blocksRecommendation(String(latestResolution.disposition)))
      out.push(
        `The recommendation is withheld (${latestResolution.disposition}): ${latestResolution.reason}`,
      );
    else if (latestResolution.finalRecommendation)
      out.push(`Recommendation after the Critic: ${latestResolution.finalRecommendation}`);
  }
  if (register) out.push(registerVerdict(register).text);
  out.push(`The decision this investigation informs: ${investigationDecision}`);
  return out;
}

/**
 * The engine's objection severity scale (`ri-objection-severity/1`, engine `Loop/ResearchObjectionSeverity`): 1 Minor, 2
 * Material (the default), 3 Decisive. MIRRORS the engine for the Critic pass objections, whose stored JSON carries the number
 * only; critiques and register entries carry the engine's own `severityLabel`, which always wins (`severityText`). A value
 * outside 1..3 reads "Outside the scale" — never clamped.
 */
export const SEVERITY_SCALE: readonly { value: number; label: string }[] = [
  { value: 1, label: 'Minor' },
  { value: 2, label: 'Material' },
  { value: 3, label: 'Decisive' },
];

export const SEVERITY_SCALE_TEXT = '1 Minor · 2 Material · 3 Decisive';

export function severityWords(n: number | null | undefined): string | null {
  if (n === null || n === undefined) return null;
  return SEVERITY_SCALE.find((l) => l.value === n)?.label ?? 'Outside the scale';
}

/** The engine's label when sent, else the scale's words, else the number as sent. */
export function severityText(severity: number | null | undefined, label?: string | null): string {
  if (label) return label;
  return severityWords(severity) ?? '—';
}
