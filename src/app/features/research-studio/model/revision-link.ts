/**
 * The Studio revision deep link (SMX UX gaps 2026-12-23): `/research-studio/{studyId}?tab=history&revision={revisionId}` opens the
 * study's History tab with that frozen revision marked. Other areas (the SX-3 feature catalogue) link here with the revision id the
 * engine sent; the editor never guesses one.
 */

/** `?revision=` as a revision id: a positive safe integer, else null (the link is ignored, never an error). */
export function linkedRevisionOf(v: string | null | undefined): number | null {
  if (!v || !/^[1-9]\d{0,15}$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : null;
}

/** Whether the linked revision is one of the study's revisions (a link to a revision the study does not have marks nothing). */
export function linkedRevisionPresent(
  revisions: readonly { id: number }[] | null | undefined,
  id: number | null,
): boolean {
  return id !== null && !!revisions?.some((r) => r.id === id);
}
