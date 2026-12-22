/**
 * RI-9 design and Critic decisions, pure (specs drive them). Every payload is the engine's and is read defensively; the
 * objection register is COMPOSED here from two engine reads (the investigation's open blocking critiques and its latest
 * critique resolution) because the engine serves no register route — labelled as such, and it cannot show the register's
 * third source (design plans whose study / revision references are unresolved).
 */
import type { ResearchCritique, ResearchForecast } from '../types/ri.types';
import type {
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

export interface RegisterEntry {
  source: 'critique' | 'resolution';
  id: number;
  kind: string;
  summary: string;
  raisedAtUtc: string;
}

/**
 * The objection register as far as the console can read it: every OPEN BLOCKING critique of the investigation, and its
 * latest critique resolution when that is Withheld / Invalidated / MissingReview (the engine's register rule).
 */
export function registerEntries(
  critiques: readonly ResearchCritique[],
  resolutions: readonly ResearchCriticResolution[],
): RegisterEntry[] {
  const out: RegisterEntry[] = critiques
    .filter((c) => c.blocking && c.status === 'Open')
    .map((c) => ({
      source: 'critique' as const,
      id: c.id,
      kind: String(c.kind),
      summary: c.objection,
      raisedAtUtc: c.createdAtUtc,
    }));
  const latest = [...resolutions].sort((a, b) => b.id - a.id)[0];
  if (latest && blocksRecommendation(String(latest.disposition)))
    out.push({
      source: 'resolution',
      id: latest.id,
      kind: 'Resolution',
      summary: `critique resolution ${latest.disposition}: ${latest.reason}`,
      raisedAtUtc: latest.recordedAtUtc,
    });
  return out;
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
  out.push(`The decision this investigation informs: ${investigationDecision}`);
  return out;
}
