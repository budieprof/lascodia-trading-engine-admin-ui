/**
 * Preview ordering (plan §1: "A preview request carries a draft revision and sequence number so a late
 * response cannot overwrite a newer chart"; §5: "Cancel obsolete previews automatically").
 *
 * Every request gets the next sequence number and the editor's draft version; the engine echoes both
 * (`StudyPreviewDto.draftVersion/sequence`). An answer is shown only when it is the answer to the NEWEST
 * request — by the echo when the engine sends one, and by the request's own ticket otherwise (an older engine).
 * The caller aborts the obsolete HTTP request (unsubscribing an Angular HttpClient call aborts it); this class
 * decides, so the rule is testable without timers.
 */
export interface PreviewTicket {
  sequence: number;
  draftVersion: number;
  /** Content key of what was previewed (document + program); a later edit makes the chart "stale". */
  contentKey: string;
  issuedAt: number;
}

export type PreviewVerdict = 'accept' | 'stale-sequence' | 'stale-draft' | 'superseded';

export class PreviewSequencer {
  private seq = 0;
  private latest: PreviewTicket | null = null;
  private shown: PreviewTicket | null = null;

  /** A ticket for a new request; any older in-flight request is now obsolete. */
  issue(draftVersion: number, contentKey: string, now = Date.now()): PreviewTicket {
    this.latest = { sequence: ++this.seq, draftVersion, contentKey, issuedAt: now };
    return this.latest;
  }

  /** The newest request, if it has not been answered yet. */
  pending(): PreviewTicket | null {
    return this.latest && this.latest !== this.shown ? this.latest : null;
  }

  /** Invalidates every request in flight (an edit, a reload, a draft restore). */
  invalidate(): void {
    this.seq++;
    this.latest = null;
  }

  /**
   * Whether the answer to `ticket` may replace the chart. `echo` is what the engine sent back (null fields
   * when the engine predates the echo).
   */
  judge(
    ticket: PreviewTicket,
    echo: {
      sequence?: number | null;
      draftVersion?: number | null;
      /** Roadmap S1: the engine says the request named an older draft version than the saved one. */
      stale?: boolean | null;
      /** Roadmap S1: the saved draft version when the preview was computed. */
      currentDraftVersion?: number | null;
    },
  ): PreviewVerdict {
    if (!this.latest || ticket.sequence !== this.latest.sequence) return 'superseded';
    if (echo.sequence != null && echo.sequence !== ticket.sequence) return 'stale-sequence';
    if (echo.draftVersion != null && echo.draftVersion !== ticket.draftVersion)
      return 'stale-draft';
    // Draft recovery (plan T02 "excludes stale previews"): a recovered editor's draft is behind the saved one.
    if (echo.stale === true) return 'stale-draft';
    if (echo.currentDraftVersion != null && echo.currentDraftVersion > ticket.draftVersion)
      return 'stale-draft';
    this.shown = ticket;
    return 'accept';
  }

  /** The ticket whose answer is on screen. */
  current(): PreviewTicket | null {
    return this.shown;
  }

  /** The chart shows something other than the current draft (an edit since, or another draft version). */
  isStale(draftVersion: number, contentKey: string): boolean {
    return (
      !!this.shown &&
      (this.shown.draftVersion !== draftVersion || this.shown.contentKey !== contentKey)
    );
  }

  /** Forget what is shown (a recovered draft must never inherit a preview). */
  clearShown(): void {
    this.shown = null;
  }
}

/** A cheap, stable content key (FNV-1a over both texts) — equality of drafts, not security. */
export function contentKey(studyJson: string, featureSource: string): string {
  let h = 0x811c9dc5;
  const s = `${studyJson}\u0000${featureSource}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${s.length.toString(36)}-${(h >>> 0).toString(36)}`;
}
