/**
 * Copying a mined feature into a study (W4 `POST mined-features/{id}/copy-as-draft`). The engine works on the SAVED
 * draft (refused with the edit token when it moved) and rewrites the study document as plain JSON — so it refuses a
 * draft with comments or trailing commas ("not valid JSON"). The console therefore offers "copy into this study" only
 * with nothing unsaved here and a strictly-JSON document, and says why otherwise.
 */
import type { CopiedMinedFeature, MinedFeature } from '../types/data.types';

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
  if (!isStrictJson(o.studyJson))
    return 'the study document has comments or trailing commas; the engine rewrites the document as plain JSON and refuses it. Remove them (or copy as a new study).';
  return null;
}

export function isStrictJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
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
  return `Mined feature #${m.id} ${m.name} copied as output “${c.outputName}”: ${how}. Draft v${c.draftVersion}.`;
}
