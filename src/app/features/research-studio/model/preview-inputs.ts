/**
 * Roadmap S1 "diagnose a missing feed from the preview": the preview's `inputs` (`StreamInputsReport`) read into what a
 * person needs to see first — the missing open-market slots of the primary feed and its LONGEST missing intervals by date,
 * then each context feed's alignment (fresh / fallback / stale-excluded) and coverage. Pure.
 */
import type { ContextAlignmentStats, FeedCoverage, StreamInputsReport } from '../types/data.types';

export interface MissingFeedFinding {
  feed: string;
  /** e.g. "EURUSD H1". */
  label: string;
  missingSlots: number;
  /** The longest gaps, longest first (the engine lists at most 25). */
  longest: { fromUtc: string; toExclusiveUtc: string; slots: number }[];
}

function finding(c: FeedCoverage | null | undefined): MissingFeedFinding | null {
  if (!c || !(c.missingSlots > 0)) return null;
  const longest = [...(c.longestMissing ?? [])].sort((a, b) => b.slots - a.slots);
  return {
    feed: c.feed,
    label: `${c.symbol} ${c.timeframe}`,
    missingSlots: c.missingSlots,
    longest,
  };
}

/** Every feed of the preview with missing open-market slots — the primary first, then each context feed. */
export function missingFeeds(inputs: StreamInputsReport | null | undefined): MissingFeedFinding[] {
  if (!inputs) return [];
  return [finding(inputs.coverage), ...(inputs.contextCoverage ?? []).map(finding)].filter(
    (f): f is MissingFeedFinding => f !== null,
  );
}

/** A context feed whose decisions were excluded (stale beyond its cap) or fell back, or that had no bar yet. */
export function contextProblems(
  rows: readonly ContextAlignmentStats[] | null | undefined,
): ContextAlignmentStats[] {
  return (rows ?? []).filter((r) => r.stale > 0 || r.fallback > 0 || r.noBarYet > 0);
}

/** The one-line verdict shown above the details. */
export function inputsVerdict(
  inputs: StreamInputsReport | null | undefined,
): { tone: 'ok' | 'warn' | 'bad'; text: string } | null {
  if (!inputs) return null;
  const missing = missingFeeds(inputs);
  const ctx = contextProblems(inputs.context);
  if (missing.length) {
    const top = missing[0];
    const gap = top.longest[0];
    return {
      tone: 'bad',
      text: `${top.label} (${top.feed}) is missing ${top.missingSlots} open-market slot(s)${gap ? `; the longest gap runs from ${gap.fromUtc} to ${gap.toExclusiveUtc} (${gap.slots} slots)` : ''}.${missing.length > 1 ? ` ${missing.length - 1} more feed(s) have gaps.` : ''}`,
    };
  }
  if (ctx.length)
    return {
      tone: 'warn',
      text: `${ctx.length} context feed(s) did not align on every decision (excluded, fallback or no bar yet).`,
    };
  return { tone: 'ok', text: 'Every feed is complete over the preview window.' };
}
