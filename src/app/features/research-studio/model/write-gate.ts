/**
 * ONE write gate for the study editor (console UX review 2026-12-22, release fix). Every write affordance of every tab asks
 * the same question: does the person hold the key, AND is the study open to writes — not archived, not shared with them
 * read-only, not quarantined? The answer names the ACTUAL block, so a refusal never says "needs studio.x" when the real
 * reason is the study's state. Pure: the editor page and its tabs read it; specs drive it.
 *
 * Forking is the one write that an ARCHIVED study allows (a fork is a new study; the archive stays read-only).
 */

/** The study's own state blocking writes (whatever keys the person holds). */
export type StudyBlock = 'archived' | 'sharedReadOnly' | 'quarantined';

/** Why a write is not offered: the study's state, or the permission key the person lacks. */
export type WriteBlock = StudyBlock | { permission: string };

/** The fields of a study the gate reads (`ResearchStudyDetail`). */
export interface GateStudy {
  isArchived?: boolean | null;
  quarantineId?: number | null;
  access?: { canWrite?: boolean | null } | null;
}

/** Every write affordance of the editor and its tabs, with the key it needs. */
export const WRITE_GATES = {
  edit: { permission: 'studio.edit', action: 'Editing' },
  run: { permission: 'studio.run', action: 'Running' },
  evaluate: { permission: 'studio.evaluate', action: 'Spending a holdout' },
  fork: { permission: 'studio.edit', action: 'Forking', archivedAllowed: true },
  release: { permission: 'studio.release', action: 'Releasing a trial' },
  bind: { permission: 'studio.bind', action: 'Binding a release' },
  notebook: { permission: 'studio.notebook', action: 'Opening a notebook' },
  import: { permission: 'studio.import', action: 'Importing a model' },
  share: { permission: 'studio.share', action: 'Sharing' },
  propose: { permission: 'studio.propose', action: 'Proposing an experiment' },
} as const satisfies Record<
  string,
  { permission: string; action: string; archivedAllowed?: boolean }
>;

export type WriteGate = keyof typeof WRITE_GATES;

/**
 * The study's own block, most binding first: a read-only share (the viewer cannot lift it), a quarantine (a research
 * manager must clear it), then archived (the owner can restore it). Null when the study is open to writes — or not loaded
 * (`null` study = nothing is offered either: callers treat "no study" as blocked).
 */
export function studyBlock(
  s: GateStudy | null | undefined,
  opts: { archivedAllowed?: boolean } = {},
): StudyBlock | null {
  if (!s) return null;
  if (s.access?.canWrite === false) return 'sharedReadOnly';
  if (s.quarantineId) return 'quarantined';
  if (s.isArchived && !opts.archivedAllowed) return 'archived';
  return null;
}

/** Why `gate` is not offered for this study and person — null when it is (or when no study is loaded: see `canWrite`). */
export function blockReason(
  gate: WriteGate,
  s: GateStudy | null | undefined,
  has: (permission: string) => boolean,
): WriteBlock | null {
  const g = WRITE_GATES[gate];
  const state = studyBlock(s, {
    archivedAllowed: 'archivedAllowed' in g ? g.archivedAllowed : false,
  });
  if (state) return state;
  if (!has(g.permission)) return { permission: g.permission };
  return null;
}

/** True when the affordance is offered: the study is loaded, open to it, and the person holds the key. */
export function canWrite(
  gate: WriteGate,
  s: GateStudy | null | undefined,
  has: (permission: string) => boolean,
): boolean {
  return !!s && blockReason(gate, s, has) === null;
}

/** The refusal, naming the actual block (never a permission key when the study's state is the reason). */
export function blockText(block: WriteBlock | null, action = 'This'): string {
  if (!block) return '';
  if (block === 'archived')
    return 'The study is archived: restore it from History before changing it.';
  if (block === 'sharedReadOnly')
    return 'This study is shared with you read-only: only its owner (or a full share) can change it.';
  if (block === 'quarantined')
    return 'The study is quarantined for review: nothing can be changed until a research manager clears it.';
  return `${action} needs ${block.permission}.`;
}

/** The refusal of one gate in the editor's words (empty when the gate is open). */
export function gateRefusal(
  gate: WriteGate,
  s: GateStudy | null | undefined,
  has: (permission: string) => boolean,
): string {
  return blockText(blockReason(gate, s, has), WRITE_GATES[gate].action);
}
