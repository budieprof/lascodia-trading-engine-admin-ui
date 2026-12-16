/**
 * Decisions of the W10 operator console and the T16 usability page (engine `ResearchStudioOperations.cs`,
 * `ResearchStudioUsability.cs`, runbook `docs/runbooks/research-studio-operations.md`). Pure: the pages and specs share it.
 */
import type { ResponseData } from '@core/api/api.types';
import { AuthResponseCode } from '@core/auth/bff.types';

import {
  STUDIO_CAPABILITIES,
  type SnapshotQuarantine,
  type SnapshotQuarantineCause,
  type StudioCapability,
  type StudioOperations,
  type UsabilityTaskReport,
} from '../types/ops.types';
import { formatUtc } from './studio-format';

/** Plan §12 causes of a dataset-snapshot quarantine, in words (ops page and the run dataset's "declare a data problem"). */
export const QUARANTINE_CAUSE_TEXT: Record<SnapshotQuarantineCause, string> = {
  badData: 'Bad dataset (wrong or corrupt candles)',
  leakage: 'Leakage (data available before it could have been)',
  contaminatedHoldout: 'Contaminated holdout',
};

/**
 * The answer to `POST ops/quarantines` as one outcome: quarantined (with what it reached), sent for a second approver
 * (`-202-approval` — never a failure), or refused in the engine's words.
 */
export function quarantineOutcome(r: ResponseData<SnapshotQuarantine> | null | undefined): {
  kind: 'quarantined' | 'approval' | 'refused';
  text: string;
} {
  if (r?.responseCode === AuthResponseCode.ApprovalPending)
    return {
      kind: 'approval',
      text: r.message || 'Sent for a second approver; nothing is quarantined yet.',
    };
  if (!r || !r.status)
    return { kind: 'refused', text: (r?.message ?? '').trim() || 'The quarantine was refused.' };
  const q = r.data;
  const a = q?.affected;
  const id = q?.quarantineId ?? q?.id;
  const reach = a
    ? ` It reached ${a.runIds.length} run(s), ${a.trialIds.length} trial(s), ${a.releaseIds.length} release(s), ${a.activeBindingRevisionIds.length} active binding revision(s) and ${a.spentHoldoutIds.length} spent holdout(s).`
    : '';
  return {
    kind: 'quarantined',
    text: `${r.message || 'Quarantined.'}${id != null ? ` Quarantine #${id}` : ''}${id != null ? ' — review it in Research governance.' : ''}${reach}`,
  };
}

/** What disabling each capability stops (writes answer HTTP 503 `-503`; GETs, `ops/*` and `usability/*` never). */
export const CAPABILITY_EFFECT: Record<StudioCapability, string> = {
  authoring:
    'Creating, saving, freezing, forking and archiving studies; target saves; sharing and governance changes; proposals; model imports and custom trainers.',
  previews:
    'Validate, preview, target preview, feature diagnostics, replays, comparisons, alias checks and preflight.',
  runs: 'Queuing and cancelling runs, reproductions, cost-scenario replays and schedules (submissions are refused, not deferred).',
  evaluation: 'Reserving and spending holdouts (final evaluation).',
  exports: 'Run exports (bundles) — reading results stays possible.',
  releases: 'Release builds and transitions, candidates, qualification and binding rollbacks.',
  bindings: 'Creating and changing model bindings.',
  notebooks: 'Requesting notebooks and the launcher’s claims, reports and manifests.',
};

export function capabilityLabel(c: string): string {
  return c.charAt(0).toUpperCase() + c.slice(1);
}

export function isKnownCapability(c: string): c is StudioCapability {
  return (STUDIO_CAPABILITIES as readonly string[]).includes(c);
}

/** The capabilities to show: the engine's list (it may know more), ours as a fallback, ours first. */
export function capabilityList(ops: StudioOperations | null): string[] {
  const engine = ops?.capabilities?.length ? ops.capabilities : [];
  const all = [...STUDIO_CAPABILITIES, ...engine.filter((c) => !isKnownCapability(c))];
  return all;
}

/** A refusal that means "someone changed the switches since you loaded them" (stale `expectedVersion`). */
export function isStaleVersion(message: string | null | undefined): boolean {
  return !!message && /\b(stale|version|changed since|expected ?version|concurrent)/i.test(message);
}

export function formatAge(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.round(seconds));
  if (s < 90) return `${s} s`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  if (s < 172_800) return `${(s / 3600).toFixed(1)} h`;
  return `${(s / 86_400).toFixed(1)} d`;
}

/** One sentence on the compute budget the Studio shares with platform ML training. */
export function slotSentence(o: StudioOperations): string {
  return (
    `${o.computeBudgetSlots} compute slot(s) shared with platform ML training; ${o.reservedTrainingSlots} always kept for ` +
    `training, ${o.runningPlatformTraining} training run(s) now — the Studio may hold ${o.studioSlotLimitNow} slot(s) now.`
  );
}

/** The headline state of the switches, worst first. */
export function opsHeadline(o: StudioOperations): { tone: 'ok' | 'warn' | 'bad'; text: string } {
  const st = o.state;
  if (st.admissionsPaused && st.batchPaused)
    return { tone: 'bad', text: 'Admissions and batch work are paused.' };
  if (st.admissionsPaused)
    return { tone: 'bad', text: 'Run admissions are paused (requests are deferred, retryable).' };
  if (st.batchPaused)
    return {
      tone: 'bad',
      text: 'Batch work is paused (nothing new is claimed; running work drains).',
    };
  if (st.disabledCapabilities.length || st.notebookAdmissionDisabled)
    return {
      tone: 'warn',
      text: `Partly disabled: ${[
        ...st.disabledCapabilities.map(capabilityLabel),
        ...(st.notebookAdmissionDisabled ? ['Notebook admission'] : []),
      ].join(', ')}.`,
    };
  return { tone: 'ok', text: 'Everything open.' };
}

// ── T16 usability ─────────────────────────────────────────────────────────────

/**
 * A pseudonym check mirroring the engine's validator (1–40 of `A-Z a-z 0-9 _ -`, so no spaces) and refusing what looks
 * like an e-mail or a real name — participants are pseudonymous (usability protocol).
 */
export function pseudonymProblem(participant: string): string | null {
  const p = participant.trim();
  if (!p) return 'Give the participant a pseudonym (e.g. P07).';
  if (/@/.test(p))
    return 'That looks like an e-mail address. Use a pseudonym (e.g. P07), never personal data.';
  if (/^[A-Z][a-z]+\s+[A-Z][a-z]+/.test(p))
    return 'That looks like a real name. Use a pseudonym (e.g. P07), never personal data.';
  if (p.length > 40) return 'At most 40 characters.';
  if (!/^[A-Za-z0-9_-]+$/.test(p)) return 'Letters, digits, "_" and "-" only (e.g. P07).';
  return null;
}

/**
 * A task's elapsed time against its target. The engine (review fix 2026-12-16) times a COMPLETED task start → completion,
 * an ABANDONED one start → the abandonment mark and an open task of an ENDED session start → session end, and says which
 * in `elapsedUntil`. Old answers timed completed tasks only: an abandoned task there is said to be untimed — never shown
 * as a duration, and never as 0. A 0-second time is the engine's clamp of an end recorded at or before the start mark.
 */
export function elapsedText(
  t: Pick<UsabilityTaskReport, 'elapsedSeconds' | 'targetMinutes'> &
    Partial<
      Pick<UsabilityTaskReport, 'status' | 'startedAtUtc' | 'abandonedAtUtc' | 'elapsedUntil'>
    >,
): string {
  if (t.elapsedSeconds == null) {
    if (t.status === 'abandoned')
      return `not timed — abandoned${t.startedAtUtc ? ` (started ${formatUtc(t.startedAtUtc, 'HH:mm:ss')})` : ''}; the engine records no abandon time (target ${t.targetMinutes} min)`;
    if (t.status === 'open') return `in progress (target ${t.targetMinutes} min)`;
    return '—';
  }
  const total = Math.max(0, Math.round(t.elapsedSeconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  const text = `${m}:${String(s).padStart(2, '0')} of ${t.targetMinutes} min`;
  const until =
    t.elapsedUntil === 'abandoned'
      ? ` until abandoned${t.abandonedAtUtc ? ` at ${formatUtc(t.abandonedAtUtc, 'HH:mm:ss')}` : ''}`
      : t.elapsedUntil === 'sessionEnded'
        ? ' until the session ended (never completed)'
        : '';
  return total === 0
    ? `${text}${until} (end recorded at or before the start mark)`
    : `${text}${until}`;
}

/** Within target: only a completed task has a verdict. */
export function withinTargetText(t: Pick<UsabilityTaskReport, 'status' | 'withinTarget'>): string {
  if (t.status === 'completed') return t.withinTarget ? 'yes' : 'no';
  return t.status === 'abandoned' ? 'n/a (abandoned)' : 'n/a (not finished)';
}

/** A session's total time: minutes and seconds, or why there is none. */
export function sessionTotalText(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null) return 'session not ended';
  const total = Math.max(0, Math.round(totalSeconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')} (${(total / 60).toFixed(1)} min)`;
}

export function taskTone(
  t: Pick<UsabilityTaskReport, 'status' | 'withinTarget'>,
): 'ok' | 'warn' | 'bad' | 'open' {
  if (t.status === 'completed') return t.withinTarget ? 'ok' : 'warn';
  if (t.status === 'abandoned') return 'bad';
  return 'open';
}
