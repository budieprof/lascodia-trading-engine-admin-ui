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
  type StudioOperationsState,
  type UsabilityTaskReport,
} from '../types/ops.types';
import { engineUtcMs, formatUtc } from './studio-format';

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

// ── Console redesign (research UI kit, 2026-12-22) ───────────────────────────

/** The headline as a short chip label (the full sentence stays the chip's hint). */
export function opsHeadlineLabel(o: StudioOperations): string {
  const st = o.state;
  if (st.admissionsPaused && st.batchPaused) return 'Admissions and batch paused';
  if (st.admissionsPaused) return 'Admissions paused';
  if (st.batchPaused) return 'Batch work paused';
  if (st.disabledCapabilities.length || st.notebookAdmissionDisabled) return 'Partly disabled';
  return 'All open';
}

/** A switch change the operator asked for (the page's pending dialog). */
export type OpsChange =
  | { kind: 'admissions'; admissionsPaused: boolean; batchPaused: boolean }
  | { kind: 'capability'; capability: StudioCapability; disabled: boolean }
  | { kind: 'notebooks'; admissionDisabled: boolean; revokeActive: boolean }
  | { kind: 'quarantine'; snapshotId: number; cause: SnapshotQuarantineCause };

/** The words a platform-wide pause asks to be typed (kit §10; as RI / PI kill switches). */
export const OPS_PAUSE_WORD = 'PAUSE';
/** The words "stop every notebook session and revoke its credential now" asks to be typed. */
export const OPS_REVOKE_WORD = 'REVOKE';

export interface OpsDialog {
  /** The ACTION as a question ("Pause run admissions for every organisation?"), never a state string. */
  title: string;
  message: string;
  /** The action on the confirm button ("Pause admissions"), never "Apply". */
  confirm: string;
  /** Stopping / narrowing is danger; reopening / resuming / enabling is primary. */
  tone: 'primary' | 'danger';
  /** A typed word, or null. */
  word: string | null;
}

/**
 * What the confirm dialog says for a change, given the switches now. Tone follows DIRECTION: anything that stops or
 * disables is danger (a platform-wide pause also takes the typed `PAUSE`, revoking every notebook `REVOKE`); reopening,
 * resuming and enabling are primary and take the reason only.
 */
export function opsDialog(p: OpsChange, now: StudioOperationsState | null | undefined): OpsDialog {
  switch (p.kind) {
    case 'admissions': {
      const pauseA = p.admissionsPaused && !now?.admissionsPaused;
      const pauseB = p.batchPaused && !now?.batchPaused;
      const reopenA = !p.admissionsPaused && !!now?.admissionsPaused;
      const resumeB = !p.batchPaused && !!now?.batchPaused;
      const drain =
        'Applies to every organisation at once. Running work drains, committed work is kept and serving (scores, bindings) continues.';
      if (pauseA && pauseB)
        return {
          title: 'Pause run admissions and batch work for every organisation?',
          message: `New run requests are deferred (retryable, with an id) and nothing new is claimed or built. ${drain}`,
          confirm: 'Pause both',
          tone: 'danger',
          word: OPS_PAUSE_WORD,
        };
      if (pauseA)
        return {
          title: 'Pause run admissions for every organisation?',
          message: `New run requests are deferred (retryable, with an id); the same request queues once admissions reopen. ${drain}`,
          confirm: 'Pause admissions',
          tone: 'danger',
          word: OPS_PAUSE_WORD,
        };
      if (pauseB)
        return {
          title: 'Pause batch work for every organisation?',
          message: `Queued runs stay queued and no release is built until batch work resumes. ${drain}`,
          confirm: 'Pause batch work',
          tone: 'danger',
          word: OPS_PAUSE_WORD,
        };
      if (reopenA && resumeB)
        return {
          title: 'Reopen run admissions and resume batch work for every organisation?',
          message: 'Run requests are admitted again and queued runs are claimed again.',
          confirm: 'Reopen and resume',
          tone: 'primary',
          word: null,
        };
      if (reopenA)
        return {
          title: 'Reopen run admissions for every organisation?',
          message:
            'Run requests are admitted again; deferred requests queue when they are retried.',
          confirm: 'Reopen admissions',
          tone: 'primary',
          word: null,
        };
      return {
        title: 'Resume batch work for every organisation?',
        message: 'Queued runs are claimed again and release builds continue.',
        confirm: 'Resume batch work',
        tone: 'primary',
        word: null,
      };
    }
    case 'capability': {
      const name = capabilityLabel(p.capability);
      return p.disabled
        ? {
            title: `Disable ${name} for every organisation?`,
            message: `Writes of “${p.capability}” will answer 503 (“disabled by a platform operator”) for everyone: ${CAPABILITY_EFFECT[p.capability]} Reads keep working.`,
            confirm: `Disable ${name}`,
            tone: 'danger',
            word: null,
          }
        : {
            title: `Enable ${name} for every organisation?`,
            message: `Writes of “${p.capability}” are accepted again.`,
            confirm: `Enable ${name}`,
            tone: 'primary',
            word: null,
          };
    }
    case 'notebooks':
      if (p.revokeActive)
        return {
          title:
            'Stop every active notebook session and revoke its credential, in every organisation?',
          message:
            'New notebook requests are refused, every active session is stopped and its kernel token revoked NOW, in every organisation. Each organisation’s history records it. Sessions cannot be resumed; people start new ones once admission is re-enabled.',
          confirm: 'Revoke now',
          tone: 'danger',
          word: OPS_REVOKE_WORD,
        };
      return p.admissionDisabled
        ? {
            title: 'Disable notebook admission for every organisation?',
            message:
              'New notebook requests and launcher claims are refused; running sessions continue until they end.',
            confirm: 'Disable admission',
            tone: 'danger',
            word: null,
          }
        : {
            title: 'Re-enable notebook admission for every organisation?',
            message: 'Notebook requests are admitted again.',
            confirm: 'Re-enable admission',
            tone: 'primary',
            word: null,
          };
    case 'quarantine':
      return {
        title: `Quarantine dataset snapshot #${p.snapshotId} in this organisation?`,
        message: `${QUARANTINE_CAUSE_TEXT[p.cause]}. Every run, trial, release, active binding revision and spent holdout derived from this content is recorded and blocked from reuse, release and qualification until it is reviewed (cleared or confirmed) in Research governance. Reports stay readable.`,
        confirm: 'Quarantine',
        tone: 'danger',
        word: null,
      };
  }
}

/** "What this means" (≤ 3, most consequential first), read only from the operations state on screen. */
export function opsHints(o: StudioOperations): string[] {
  const st = o.state;
  const out: string[] = [];
  if (st.admissionsPaused)
    out.push(
      'Run requests are deferred with a retryable id; nothing is lost, they queue once admissions reopen.',
    );
  if (st.batchPaused && o.queuedRuns > 0)
    out.push(
      `${o.queuedRuns} queued run(s) wait: batch work is paused, so nothing new is claimed.`,
    );
  else if (o.queuedRuns > 0 && o.studioSlotLimitNow === 0)
    out.push(
      `${o.queuedRuns} queued run(s) wait: platform training holds every compute slot right now.`,
    );
  if (o.activeQuarantines > 0)
    out.push(
      `${o.activeQuarantines} active quarantine(s) block reuse and release of what they reached; review them in Research governance.`,
    );
  if (!out.length)
    out.push('Everything is admitted and running; reads are never blocked by these switches.');
  return out.slice(0, 3);
}

/**
 * A task's elapsed time WITHOUT its target (the report shows the target in its own column). Same rules as
 * `elapsedText`: an untimed abandoned task says so, never 0; the engine's "until" is kept.
 */
export function elapsedOnlyText(
  t: Pick<UsabilityTaskReport, 'elapsedSeconds'> &
    Partial<
      Pick<UsabilityTaskReport, 'status' | 'startedAtUtc' | 'abandonedAtUtc' | 'elapsedUntil'>
    >,
): string {
  if (t.elapsedSeconds == null) {
    if (t.status === 'abandoned')
      return `not timed — abandoned${t.startedAtUtc ? ` (started ${formatUtc(t.startedAtUtc, 'HH:mm:ss')})` : ''}; the engine records no abandon time`;
    if (t.status === 'open') return 'in progress';
    return '—';
  }
  const total = Math.max(0, Math.round(t.elapsedSeconds));
  const text = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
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

/** A listed session's duration (start → end), or "open" while it runs; unknown when the times do not parse. */
export function sessionDurationText(
  startedAtUtc: string | null | undefined,
  endedAtUtc: string | null | undefined,
): string {
  if (!endedAtUtc) return 'still open';
  const a = engineUtcMs(startedAtUtc);
  const b = engineUtcMs(endedAtUtc);
  if (a === null || b === null) return 'unknown';
  return sessionTotalText(Math.max(0, (b - a) / 1000));
}
