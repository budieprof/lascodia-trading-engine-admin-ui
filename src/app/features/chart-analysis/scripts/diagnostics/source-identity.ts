import type { ScriptInputDto, ScriptInputValues } from '@core/api/scripting.types';
import { formatInputValue } from '@features/scripting/shared/text-diff';
import { formatResolution, type TvResolution } from '../../datafeed/resolution';
import type { ChartScriptResult } from '../chart-script.model';

/**
 * C25: what exactly is on the chart — the source the run used (its digest), the saved revision it is, the inputs it
 * ran with and the timeframe it was calculated on. Pure, display only: it reads the run and what the page knows of the
 * script; it never changes the run, its inputs or its source.
 *
 * Engine gap: `scripting/run` does not echo a digest of the source it ran, nor the revision. The digest here is the
 * console's own (SHA-256 of the exact UTF-8 text it sent), labelled so; the revision is the saved script's or the
 * strategy's, read from their records, and can only be as current as those reads.
 */

/** Where the script on the chart came from (`ChartScriptItem.source`, the editor's runs). */
export type ScriptOrigin = 'mine' | 'strategy' | 'example' | 'editor';

/** What the page knows of the script it ran: the facts the identity is built from. */
export interface IdentityFacts {
  name: string;
  origin: ScriptOrigin;
  /** The text the run sent; null when the engine ran its stored strategy script (`strategyId`). */
  source: string | null;
  /** The saved state's revision (`SavedChartScript.revision`, `GET strategy/{id}` `scriptRevision`); null: unknown. */
  revision?: string | null;
  /** The newest version number of a saved script (`latestVersion`); null/absent: not known. */
  versionNumber?: number | null;
  /** The text is exactly the saved one (false: edited since the save). Absent: not known. */
  matchesSaved?: boolean | null;
  /** The overrides the run sent (the chart's values). */
  values: ScriptInputValues;
  /** The chart's resolution. */
  resolution: TvResolution;
  /** The bars the run was computed on (`standard` / `heikinashi`). */
  chartType?: 'standard' | 'heikinashi';
  /** Bar Replay head the run ended at (Unix ms), if any. */
  until?: number | null;
}

export interface EffectiveInput {
  id: string;
  title: string;
  group: string | null;
  /** As the inputs table prints it. */
  value: string;
  /** The script's default (no override sent, or the override equals it). */
  isDefault: boolean;
  /** Where the `input.*()` call is (1-based); null when the engine did not say. */
  at: { line: number; column: number } | null;
}

export interface SourceIdentity {
  name: string;
  origin: ScriptOrigin;
  originLabel: string;
  /** "sha256:1a2b3c4d5e6f" — the console's digest of the text; null when it did not see the text (or yet). */
  digest: string | null;
  /** Words for the digest: what it is, or why there is none. */
  digestNote: string;
  revision: string | null;
  revisionText: string;
  inputs: EffectiveInput[];
  /** Overrides the run sent that the script no longer declares (ignored by the engine). */
  ignoredOverrides: string[];
  /** The timeframe the script was calculated on, as the toolbar prints it. */
  timeframe: string;
  timeframeNote: string | null;
  basis: string;
  /** Facts of the run: bars, its span, its time. */
  run: {
    bars: number | null;
    firstMs: number | null;
    lastMs: number | null;
    elapsedMs: number | null;
  };
  /** The `request.*` calls it makes (null: not reported). */
  requestCount: number | null;
}

const ORIGIN_LABEL: Record<ScriptOrigin, string> = {
  mine: 'My scripts',
  strategy: 'Engine strategy',
  example: 'Example',
  editor: 'Pine Editor (unsaved)',
};

export const DIGEST_NOTE =
  "Computed by this console from the exact text it sent (SHA-256, first 12 hex digits). The engine's run does not echo a digest.";
export const DIGEST_STORED =
  "The engine ran the strategy's stored script: this console did not see the text, so it has no digest of it.";
export const DIGEST_PENDING = 'Computing…';

/** The overrides as the engine applies them: each input's value, the default where none was sent. */
export function effectiveInputs(
  inputs: readonly ScriptInputDto[],
  values: ScriptInputValues,
): { inputs: EffectiveInput[]; ignored: string[] } {
  const declared = new Set(inputs.map((i) => i.id));
  const list = inputs.map((i): EffectiveInput => {
    const has = Object.prototype.hasOwnProperty.call(values, i.id);
    const v = has ? values[i.id] : i.defaultValue;
    const at = i.options?.findIndex((o) => o === v) ?? -1;
    const text =
      v === null || v === undefined
        ? 'na (no default)'
        : at >= 0 && i.optionTexts?.[at]
          ? i.optionTexts[at]
          : formatInputValue(v);
    return {
      id: i.id,
      title: i.title || i.id,
      group: i.group ?? null,
      value: text,
      isDefault: !has || values[i.id] === i.defaultValue,
      at:
        i.line && i.line > 0
          ? { line: i.line, column: i.column && i.column > 0 ? i.column : 1 }
          : null,
    };
  });
  const ignored = Object.keys(values)
    .filter((id) => !declared.has(id))
    .sort();
  return { inputs: list, ignored };
}

/** "v7 · rev 1a2b3c4d" and what it means for this run. */
export function revisionText(f: IdentityFacts): string {
  if (f.origin === 'editor') return 'Not saved: the editor’s text has no revision.';
  if (f.origin === 'example') return 'A built-in example: it has no revision.';
  const rev = f.revision ? `rev ${f.revision.slice(0, 12)}` : null;
  const ver =
    typeof f.versionNumber === 'number' && f.versionNumber > 0 ? `v${f.versionNumber}` : null;
  if (!rev && !ver) return 'Revision unknown: the engine sent none for this script.';
  const base = [ver, rev].filter(Boolean).join(' · ');
  if (f.matchesSaved === false) return `${base} — edited since: the chart runs unsaved changes.`;
  return base;
}

/** Builds the identity. `digest` is what {@link sourceDigest} gave for `facts.source` (undefined: not yet). */
export function sourceIdentity(
  facts: IdentityFacts,
  result: ChartScriptResult,
  digest?: string | null,
): SourceIdentity {
  const run = result.run;
  const { inputs, ignored } = effectiveInputs(result.inputs, facts.values);
  const runTf = run?.outputs?.bars.timeframe || null;
  const declTf = result.compile?.declaration?.timeframe || null;
  const chartTf = facts.resolution;
  const timeframe = declTf || runTf || chartTf;
  let timeframeNote: string | null = null;
  if (declTf && declTf !== (runTf ?? chartTf))
    timeframeNote = `The script declares timeframe = “${declTf}”: it is calculated on ${formatResolution(declTf)} bars, drawn on the chart's ${formatResolution(chartTf)}.`;
  else if (!runTf) timeframeNote = 'The run sent no output window: the chart’s timeframe is shown.';
  else if (runTf !== chartTf)
    timeframeNote = `Calculated on ${formatResolution(runTf)}; the chart shows ${formatResolution(chartTf)}.`;
  const times = run?.outputs?.bars.times ?? run?.bars.map((b) => b.t) ?? [];
  const digestText = facts.source === null ? null : (digest ?? null);
  return {
    name: facts.name,
    origin: facts.origin,
    originLabel: ORIGIN_LABEL[facts.origin],
    digest: digestText,
    digestNote:
      facts.source === null
        ? DIGEST_STORED
        : digest === undefined
          ? DIGEST_PENDING
          : digest === null
            ? 'This browser cannot compute a digest here (no Web Crypto).'
            : DIGEST_NOTE,
    revision: facts.revision ?? null,
    revisionText: revisionText(facts),
    inputs,
    ignoredOverrides: ignored,
    timeframe: formatResolution(timeframe),
    timeframeNote,
    basis:
      ((facts.chartType ?? 'standard') === 'heikinashi' ? 'Heikin-Ashi bars' : 'Standard bars') +
      (facts.until ? ' · to the Bar Replay head' : ''),
    run: {
      bars: run ? times.length : null,
      firstMs: times.length ? times[0] : null,
      lastMs: times.length ? times[times.length - 1] : null,
      elapsedMs: run?.elapsedMs ?? null,
    },
    requestCount:
      typeof result.compile?.requestCount === 'number' ? result.compile.requestCount : null,
  };
}

/**
 * `sha256:` + the first 12 hex digits of the SHA-256 of `text` as UTF-8 — exactly the bytes sent, line endings and
 * all. Null when Web Crypto is not available (a page served over plain http on another host).
 */
export async function sourceDigest(text: string): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const buf = await subtle.digest('SHA-256', new TextEncoder().encode(text));
  const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `sha256:${hex.slice(0, 12)}`;
}
