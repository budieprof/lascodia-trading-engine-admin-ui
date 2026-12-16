/**
 * Decisions of the W10 operator console and the T16 usability page (engine `ResearchStudioOperations.cs`,
 * `ResearchStudioUsability.cs`, runbook `docs/runbooks/research-studio-operations.md`). Pure: the pages and specs share it.
 */
import {
  STUDIO_CAPABILITIES,
  type StudioCapability,
  type StudioOperations,
  type UsabilityTaskReport,
} from '../types/ops.types';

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

export const USABILITY_SESSIONS_KEY = 'lascodia.researchStudio.usabilitySessions';

export interface RememberedSession {
  id: number;
  participant: string;
  startedAtUtc: string;
}

/** Sessions started in this browser (the engine has no list endpoint). Newest first, at most 50, junk dropped. */
export function readRememberedSessions(store: Pick<Storage, 'getItem'>): RememberedSession[] {
  try {
    const raw = JSON.parse(store.getItem(USABILITY_SESSIONS_KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(
        (x): x is RememberedSession =>
          !!x &&
          typeof x === 'object' &&
          Number.isInteger((x as RememberedSession).id) &&
          (x as RememberedSession).id > 0 &&
          typeof (x as RememberedSession).participant === 'string' &&
          typeof (x as RememberedSession).startedAtUtc === 'string',
      )
      .slice(0, 50);
  } catch {
    return [];
  }
}

export function rememberSession(
  store: Pick<Storage, 'getItem' | 'setItem'>,
  s: RememberedSession,
): RememberedSession[] {
  const next = [s, ...readRememberedSessions(store).filter((x) => x.id !== s.id)].slice(0, 50);
  store.setItem(USABILITY_SESSIONS_KEY, JSON.stringify(next));
  return next;
}

export function forgetSession(
  store: Pick<Storage, 'getItem' | 'setItem'>,
  id: number,
): RememberedSession[] {
  const next = readRememberedSessions(store).filter((x) => x.id !== id);
  store.setItem(USABILITY_SESSIONS_KEY, JSON.stringify(next));
  return next;
}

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

export function elapsedText(
  t: Pick<UsabilityTaskReport, 'elapsedSeconds' | 'targetMinutes'>,
): string {
  if (t.elapsedSeconds == null) return '—';
  const m = Math.floor(t.elapsedSeconds / 60);
  const s = Math.round(t.elapsedSeconds % 60);
  return `${m}:${String(s).padStart(2, '0')} of ${t.targetMinutes} min`;
}

export function taskTone(
  t: Pick<UsabilityTaskReport, 'status' | 'withinTarget'>,
): 'ok' | 'warn' | 'bad' | 'open' {
  if (t.status === 'completed') return t.withinTarget ? 'ok' : 'warn';
  if (t.status === 'abandoned') return 'bad';
  return 'open';
}
