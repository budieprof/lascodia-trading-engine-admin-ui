/**
 * Display helpers for the RI-9 design & critique pages (design, designs/:id, critic-passes/:id, critic-resolutions/:id).
 * Pure: `ri-view-design.spec.ts`. Words only — every decision (blocking, pass pairing, check order) stays in
 * `model/ri-design.ts`, which mirrors the engine.
 */
import { spaced, type RkState } from '@shared/components/research-kit';

import { blocksRecommendation } from './ri-design';
import { riState } from './ri-states';

/** "Blind (pass 1)" / "Challenge (pass 2)". */
export function passWords(pass: string): string {
  return pass === 'Blind' ? 'Blind (pass 1)' : pass === 'Challenge' ? 'Challenge (pass 2)' : pass;
}

/** The pass page title: "Pass 1 — blind reconstruction" / "Pass 2 — challenge". */
export function passTitle(pass: string): string {
  return pass === 'Blind'
    ? 'Pass 1 — blind reconstruction'
    : pass === 'Challenge'
      ? 'Pass 2 — challenge'
      : `Critic pass (${pass})`;
}

/** The Critic's independence from the analyst ("DifferentModel" → "Different model"). */
export function independenceWords(v: string | null | undefined): string {
  return v ? spaced(v) : 'not recorded';
}

/** A challenge's verdict on the recommendation as a chip. */
export function agreementState(agrees: boolean | null | undefined): RkState {
  if (agrees === null || agrees === undefined)
    return { tone: 'neutral', label: 'No verdict recorded' };
  return agrees
    ? { tone: 'ok', label: 'agrees with the recommendation' }
    : { tone: 'warn', label: 'disagrees with the recommendation' };
}

/** The disposition chip, with the consequence the engine's register applies. */
export function dispositionState(d: string): RkState {
  const s = riState('disposition', d);
  return blocksRecommendation(d) ? { ...s, hint: 'Blocks the recommendation.' } : s;
}

/** A deterministic check's outcome: invalidates (bad) / demonstrated (ok) / not demonstrated (warn) / not run. */
export function checkOutcome(c: {
  ran?: boolean;
  demonstrated?: boolean;
  invalidates?: boolean;
}): RkState {
  if (!c.ran) return { tone: 'neutral', label: 'not run' };
  if (c.invalidates) return { tone: 'bad', label: 'invalidates' };
  return c.demonstrated
    ? { tone: 'ok', label: 'demonstrated' }
    : { tone: 'warn', label: 'not demonstrated' };
}

/** Rows of a JSON object as label/value (feasibility); nested values compact JSON, never dropped. */
export function objectRows(v: unknown): { key: string; value: string }[] {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return [];
  return Object.entries(v as Record<string, unknown>).map(([key, x]) => ({
    key: spaced(key),
    value:
      x === null || x === undefined
        ? 'not recorded'
        : typeof x === 'string'
          ? x
          : typeof x === 'number' || typeof x === 'boolean'
            ? String(x)
            : JSON.stringify(x),
  }));
}

/** An array of strings (decisive checks, hidden material, shown items); anything else → []. */
export function stringsOf(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))) : [];
}

/** A suite target (a fraction) as a percentage with its unit. */
export function targetText(t: number | null | undefined): string {
  if (t === null || t === undefined || !Number.isFinite(t)) return 'not sent';
  return t <= 1 ? `${Math.round(t * 1000) / 10} %` : String(t);
}
