/**
 * Entry points into the studio from other ML pages (plan §9 "Integrate entry points from ML Models, Training
 * Queue, Symbolic Features"). A link carries what the person was looking at as query parameters; the studies page
 * opens "New study" prefilled from them — the symbol and timeframe written into the worked example, the source
 * recorded in the description. Nothing is created until the person presses Create.
 *
 * A mined feature with an id (W4) is COPIED by the engine on Create (`POST mined-features/{id}/copy-as-draft`): translated
 * to Pine and verified bar by bar, or kept as a frozen native feature. The formula-as-a-comment prefill is only the
 * flagged fallback when the engine refuses the copy (or the link carries no feature id).
 */
import { setJsonValue } from './model/json-source';
import { TIMEFRAMES } from './model/study-schema';

export type StudioEntrySource = 'ml-models' | 'training-queue' | 'symbolic-features';

export interface StudioEntry {
  source: StudioEntrySource;
  symbol?: string | null;
  timeframe?: string | null;
  /** Symbolic feature id. */
  featureId?: number | null;
  /** Readable formula of a mined feature. */
  formula?: string | null;
  /** Training run id (training queue). */
  trainingRunId?: number | null;
  /** Learner architecture of that run. */
  architecture?: string | null;
}

const SOURCES: readonly StudioEntrySource[] = ['ml-models', 'training-queue', 'symbolic-features'];
const MAX_FORMULA = 2000;

/** Query parameters for a link into a prefilled new study. */
export function entryQueryParams(e: StudioEntry): Record<string, string> {
  const q: Record<string, string> = { new: '1', from: e.source };
  if (e.symbol) q['symbol'] = e.symbol;
  if (e.timeframe) q['timeframe'] = e.timeframe;
  if (e.featureId != null) q['feature'] = String(e.featureId);
  if (e.formula) q['formula'] = e.formula.slice(0, MAX_FORMULA);
  if (e.trainingRunId != null) q['run'] = String(e.trainingRunId);
  if (e.architecture) q['arch'] = e.architecture;
  return q;
}

/** Reads an entry from query parameters (anything malformed is dropped, never trusted). */
export function parseEntry(get: (key: string) => string | null): StudioEntry | null {
  if (get('new') !== '1') return null;
  const source = get('from') as StudioEntrySource | null;
  if (!source || !SOURCES.includes(source)) return null;
  const symbol = get('symbol');
  const timeframe = get('timeframe');
  const id = (k: string) => {
    const v = Number(get(k));
    return Number.isInteger(v) && v > 0 ? v : null;
  };
  return {
    source,
    symbol: symbol && /^[A-Za-z0-9._-]{1,20}$/.test(symbol) ? symbol.toUpperCase() : null,
    timeframe:
      timeframe && (TIMEFRAMES as readonly string[]).includes(timeframe) ? timeframe : null,
    featureId: id('feature'),
    formula: get('formula')?.slice(0, MAX_FORMULA) ?? null,
    trainingRunId: id('run'),
    architecture: get('arch')?.slice(0, 80) ?? null,
  };
}

/** What Create does for an entry: the engine's mined-feature copy, or a prefilled worked example. */
export type EntryCreatePlan = { kind: 'copyMinedFeature'; featureId: number } | { kind: 'prefill' };

export function entryCreatePlan(e: StudioEntry | null, copyRefused = false): EntryCreatePlan {
  if (e?.source === 'symbolic-features' && e.featureId != null && !copyRefused)
    return { kind: 'copyMinedFeature', featureId: e.featureId };
  return { kind: 'prefill' };
}

/** The sentence shown when the engine refused the copy: the prefilled study is offered instead, flagged. */
export function copyRefusedNote(featureId: number, message: string | null): string {
  return `The engine did not copy mined feature #${featureId}${message ? `: ${message}` : ''}. Press Create again for the prefilled study instead — its formula only as a comment in the feature program (no verified translation).`;
}

export interface EntryDraft {
  name: string;
  description: string;
  studyJson: string | null;
  featureSource: string | null;
}

/** The new study an entry proposes (the template with the entry's market written in). */
export function entryDraft(
  e: StudioEntry,
  templateStudyJson: string | null,
  templateFeatureSource: string | null,
): EntryDraft {
  const market = [e.symbol, e.timeframe].filter(Boolean).join(' ');
  let studyJson = templateStudyJson;
  if (studyJson) {
    try {
      if (e.symbol) studyJson = setJsonValue(studyJson, ['dataset', 'symbol'], e.symbol);
      if (e.timeframe) studyJson = setJsonValue(studyJson, ['dataset', 'timeframe'], e.timeframe);
    } catch {
      studyJson = templateStudyJson;
    }
  }
  let featureSource = templateFeatureSource;
  let name: string;
  let description: string;
  switch (e.source) {
    case 'symbolic-features':
      name = `Mined feature${e.featureId ? ` #${e.featureId}` : ''}${market ? ` — ${market}` : ''}`;
      description = `Does mined feature${e.featureId ? ` #${e.featureId}` : ''}${e.formula ? ` (${e.formula})` : ''} add information beyond the control set? Opened from Symbolic Features.`;
      if (featureSource && e.formula) {
        // Fallback only (no feature id, or the engine refused the copy): the formula as a comment, unverified.
        const header = [
          `// Mined feature${e.featureId ? ` #${e.featureId}` : ''}${market ? ` (${market})` : ''}: ${e.formula.replace(/\n/g, ' ')}`,
          '// Write it as a titled plot() below and add that title to a feature set to compare it on identical rows.',
        ].join('\n');
        featureSource = `${header}\n${featureSource}`;
      }
      break;
    case 'training-queue':
      name = `${market || 'Training run'} — private study`;
      description = `Opened from training run${e.trainingRunId ? ` #${e.trainingRunId}` : ''}${e.architecture ? ` (${e.architecture})` : ''}: study its features and target privately, on chronological folds, without touching the platform model.`;
      break;
    default:
      name = market ? `${market} — private study` : '';
      description = 'Opened from ML Models: a private study that never changes a platform model.';
  }
  return {
    name: name.slice(0, 200),
    description: description.slice(0, 4000),
    studyJson,
    featureSource,
  };
}
