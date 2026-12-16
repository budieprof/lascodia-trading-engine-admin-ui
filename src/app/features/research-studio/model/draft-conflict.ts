/**
 * Two editors, one draft (plan §9 "On conflict preserve both edits and return a comparison reference";
 * T02 "Two stale editors cannot overwrite each other").
 *
 * The engine refuses a save whose edit token (`draftVersion`) is stale and answers the CURRENT version; nothing
 * is overwritten. The console then loads the saved draft, keeps a copy of both sides (draft-recovery conflict
 * copies), shows them side by side, and offers a three-way merge against the version both started from. Only a
 * clean merge, or the person's explicit choice of a side, is ever saved — and that save carries the version the
 * person has just looked at, so a third concurrent edit is refused again rather than overwritten.
 */
import type { ResponseData } from '@core/api/api.types';

import type { DraftSnapshot } from './editor-history';
import { nodeValue, parseJsonSource } from './json-source';
import { normalizeStudy } from './study-model';
import {
  type DiffLine,
  type MergeConflict,
  type ValueChange,
  diffLines,
  diffValues,
  mergeThreeWay,
  summarize,
} from './text-diff';

/** The engine's stale-draft refusal (`SaveResearchStudyDraftCommandHandler`): `-11`, data = the current version. */
export function staleDraftVersion(
  r: Pick<ResponseData<number>, 'status' | 'data' | 'message' | 'responseCode'>,
): number | null {
  if (r.status) return null;
  const msg = r.message ?? '';
  if (!/draft changed since you opened it|Reload before freezing/i.test(msg)) return null;
  return typeof r.data === 'number' && r.data > 0 ? r.data : -1;
}

export interface SideComparison {
  document: DiffLine[];
  documentSummary: { added: number; removed: number; identical: boolean };
  program: DiffLine[];
  programSummary: { added: number; removed: number; identical: boolean };
  /** What changed in the study, field by field, on the normalized plans. */
  planChanges: ValueChange[];
  nameChanged: boolean;
}

/** `from` → `to`, as the conflict panel and the revision diff show it. */
export function compareSnapshots(from: DraftSnapshot, to: DraftSnapshot): SideComparison {
  const document = diffLines(from.studyJson, to.studyJson);
  const program = diffLines(from.featureSource, to.featureSource);
  const a = normalizeStudy(from.studyJson);
  const b = normalizeStudy(to.studyJson);
  return {
    document,
    documentSummary: summarize(document),
    program,
    programSummary: summarize(program),
    planChanges: a && b ? diffValues(a, b) : [],
    nameChanged: from.name !== to.name,
  };
}

/**
 * A study document in canonical form for a READABLE comparison: parsed leniently (comments, trailing commas — the
 * feature's own parser), object keys sorted ordinally (as the engine's `StudyDocumentParser.Canonicalize` sorts them)
 * and pretty-printed with two spaces. A frozen revision is stored as the engine's minified canonical JSON while the
 * draft is the person's own text: diffing the raw texts compared one line against seventy (review 2026-12-16,
 * "+76 / −1"). Comments and layout are not part of the canonical form; a side that does not parse is returned
 * unchanged with `parsed: false`, and the caller says so.
 */
export function canonicalDocument(text: string): { text: string; parsed: boolean } {
  const p = parseJsonSource(text);
  if (p.error || !p.root) return { text, parsed: false };
  return { text: `${JSON.stringify(sortKeys(nodeValue(p.root)), null, 2)}\n`, parsed: true };
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)))
      out[k] = sortKeys(o[k]);
    return out;
  }
  return v;
}

export interface CanonicalComparison extends SideComparison {
  /** Whether each side's document was normalised (false = it did not parse; its raw text was compared). */
  documentNormalized: { from: boolean; to: boolean };
}

/**
 * The revision diff's comparison: the document section compares both sides in canonical form when BOTH parse (one
 * side alone canonical would show every line as changed), else the raw texts — and says which. The feature program
 * and the resolved settings are compared as `compareSnapshots` does.
 */
export function compareCanonical(from: DraftSnapshot, to: DraftSnapshot): CanonicalComparison {
  const base = compareSnapshots(from, to);
  const a = canonicalDocument(from.studyJson);
  const b = canonicalDocument(to.studyJson);
  if (!a.parsed || !b.parsed)
    return { ...base, documentNormalized: { from: a.parsed, to: b.parsed } };
  const document = diffLines(a.text, b.text);
  return {
    ...base,
    document,
    documentSummary: summarize(document),
    documentNormalized: { from: true, to: true },
  };
}

export interface DraftMerge {
  snapshot: DraftSnapshot;
  clean: boolean;
  documentConflicts: MergeConflict[];
  programConflicts: MergeConflict[];
  nameConflict: { mine: string; theirs: string } | null;
  /** A merged document must still parse; otherwise the merge is not offered as clean. */
  documentParses: boolean;
}

/** Three-way merge of this tab's edits (`mine`) with the draft saved elsewhere (`theirs`), from `base`. */
export function mergeDrafts(
  base: DraftSnapshot,
  mine: DraftSnapshot,
  theirs: DraftSnapshot,
): DraftMerge {
  const doc = mergeThreeWay(base.studyJson, mine.studyJson, theirs.studyJson);
  const program = mergeThreeWay(base.featureSource, mine.featureSource, theirs.featureSource);
  let name = theirs.name;
  let nameConflict: DraftMerge['nameConflict'] = null;
  if (mine.name !== base.name && theirs.name !== base.name && mine.name !== theirs.name)
    nameConflict = { mine: mine.name, theirs: theirs.name };
  else if (mine.name !== base.name) name = mine.name;
  const documentParses = doc.clean ? parseJsonSource(doc.text).error === null : false;
  return {
    snapshot: { studyJson: doc.text, featureSource: program.text, name },
    clean: doc.clean && program.clean && !nameConflict && documentParses,
    documentConflicts: doc.conflicts,
    programConflicts: program.conflicts,
    nameConflict,
    documentParses,
  };
}

/** Pending conflict shown by the editor until the person resolves it. */
export interface DraftConflictState {
  /** The draft both sides started from (what this tab last loaded or saved). */
  base: DraftSnapshot;
  mine: DraftSnapshot;
  theirs: DraftSnapshot;
  theirsVersion: number;
  /** Who saved the other draft and when, when the history says so. */
  theirsBy: string | null;
  theirsAtUtc: string | null;
  merge: DraftMerge;
  mineVsTheirs: SideComparison;
  /** How it was detected (save refused, another tab saved, another session saved, recovered edits). */
  cause: 'saveRefused' | 'otherTab' | 'otherSession' | 'recovery';
}

export function buildConflict(
  base: DraftSnapshot,
  mine: DraftSnapshot,
  theirs: DraftSnapshot,
  theirsVersion: number,
  cause: DraftConflictState['cause'],
  by: string | null = null,
  at: string | null = null,
): DraftConflictState {
  return {
    base,
    mine,
    theirs,
    theirsVersion,
    theirsBy: by,
    theirsAtUtc: at,
    merge: mergeDrafts(base, mine, theirs),
    mineVsTheirs: compareSnapshots(theirs, mine),
    cause,
  };
}
