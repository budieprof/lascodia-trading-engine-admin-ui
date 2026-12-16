/**
 * Copying a mined feature into a study (W4 `POST mined-features/{id}/copy-as-draft`). The engine works on the SAVED
 * draft (refused with the edit token when it moved), so "copy into this study" is offered only with nothing unsaved
 * here. Since W11c the copy is TEXT-PRESERVING: only the metadata member (and the `features.native` element) are
 * inserted — comments, trailing commas, key order and layout are kept — and the answer carries the new draft text and
 * each insertion, which the console replays on the text it had to prove the round trip.
 */
import type { CopiedMinedFeature, DraftTextInsertion, MinedFeature } from '../types/data.types';

/** Why "copy into this study" is not offered now (null = it is). */
export function copyIntoStudyBlocker(o: {
  readOnly: boolean;
  dirty: boolean;
  studyJson: string;
  studyId: number;
}): string | null {
  if (o.studyId <= 0) return 'there is no study here.';
  if (o.readOnly) return 'you cannot write this study.';
  if (o.dirty)
    return 'save (or discard) your unsaved edits first — the engine copies into the saved draft.';
  return null;
}

/**
 * Replays the engine's insertions on the text it started from: steps in order, each step's offsets measured in the text
 * before that step (applied from the end so earlier offsets stay valid). Null when an offset is outside the text.
 */
export function applyInsertions(
  text: string,
  insertions: readonly DraftTextInsertion[],
): string | null {
  const steps = [...new Set(insertions.map((i) => i.step))].sort((a, b) => a - b);
  let out = text;
  for (const step of steps) {
    const mine = insertions.filter((i) => i.step === step).sort((a, b) => b.offset - a.offset);
    for (const ins of mine) {
      if (ins.offset < 0 || ins.offset > out.length) return null;
      out = out.slice(0, ins.offset) + ins.text + out.slice(ins.offset);
    }
  }
  return out;
}

/** Whether the engine's new draft is exactly the previous text plus its insertions (the round trip). */
export function verifiesRoundTrip(previous: string, c: CopiedMinedFeature): boolean {
  if (!c.textPreserving) return false;
  return applyInsertions(previous, c.insertions) === c.draftStudyJson;
}

/** One sentence for a copied feature: where it went, how (verified Pine or frozen native) and the verification. */
export function copiedSentence(
  m: Pick<MinedFeature, 'id' | 'name'>,
  c: CopiedMinedFeature,
): string {
  const how =
    c.translation === 'pine'
      ? `translated to Pine and verified on ${c.verifiedBars} bar(s)${c.maxRelativeError != null ? ` (max relative error ${c.maxRelativeError.toExponential(2)})` : ''}`
      : `kept as a frozen native feature${c.reason ? ` (${c.reason})` : ''}`;
  const text = c.textPreserving
    ? ` ${c.insertions.length} insertion(s) in ${insertionSteps(c.insertions)} step(s) into the saved document; everything else kept byte for byte.`
    : '';
  const context = contextSeriesSentences(c);
  return `Mined feature #${m.id} ${m.name} copied as output “${c.outputName}”: ${how}. Draft v${c.draftVersion}.${text}${context.length ? ' ' + context.join(' ') : ''}`;
}

/** How many distinct steps the engine's text-preserving edit took (1 metadata, 2 native, 3… context series). */
export function insertionSteps(insertions: readonly DraftTextInsertion[]): number {
  return new Set(insertions.map((i) => i.step)).size;
}

/**
 * The context series a copy declared (a native tree reading another symbol) and the ones the draft already had —
 * one sentence each, so the person sees why the document gained a `dataset.contextSeries` entry.
 */
export function contextSeriesSentences(
  c: Pick<CopiedMinedFeature, 'contextSeriesAdded' | 'contextSeriesAlreadyDeclared'>,
): string[] {
  const out: string[] = [];
  const added = c.contextSeriesAdded ?? [];
  if (added.length)
    out.push(
      `Added context series ${added
        .map((s) => `${s.symbol} ${s.timeframe} (id “${s.id}”)`)
        .join(
          ', ',
        )} to dataset.contextSeries so the feature can read ${added.length === 1 ? 'it' : 'them'}.`,
    );
  const known = c.contextSeriesAlreadyDeclared ?? [];
  if (known.length) out.push(`Already declared, nothing added: ${known.join(', ')}.`);
  return out;
}

/**
 * The engine's refusal of a copy, made explicit: a copy refused by the engine changed nothing (it is validated before it is
 * saved), so say so when the engine's own sentence does not.
 */
export function copyRefusalText(message: string | null | undefined, fallback: string): string {
  const m = (message ?? '').trim() || fallback;
  return /nothing (was|has been) changed/i.test(m) ? m : `${m} Nothing was changed.`;
}
