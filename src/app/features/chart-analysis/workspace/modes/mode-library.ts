import { BUILT_IN_MODES } from './built-in-modes';
import {
  BUILT_IN_MODE_IDS,
  persistBundle,
  restoreBundle,
  withExposureFloor,
  type BuiltInModeId,
  type ChartMode,
  type ModeBundle,
  type PersistedModeBundle,
} from './chart-mode';

/**
 * C09 · the operator's modes: their changes to the six built-ins, the modes they made (customise / duplicate), and
 * which mode each layout was last in. Kept as one synced chart preference ({@link MODES_PREF_KEY}) so it follows the
 * operator across machines — none of it is device-local (sizes stay in `device-sizes.ts`).
 *
 * Pure: every function returns a new library. `ModeStore` keeps it in a signal and writes it.
 */
export const MODES_PREF_KEY = 'lascodia.chart.modes.v1';
export const MAX_USER_MODES = 24;
export const MAX_MODE_NAME = 40;

export interface ModeLibrary {
  v: 1;
  /** A built-in as the operator customised it (Reset removes the entry). */
  overrides: Partial<Record<BuiltInModeId, ModeBundle>>;
  /** Modes the operator made, in the order made. */
  custom: UserMode[];
  /** Per layout id (as text): the mode it was last put in. Absent: no mode. */
  activeByLayout: Record<string, string>;
}

export interface UserMode {
  id: string;
  name: string;
  /** The built-in it was made from; Reset goes back to that built-in's own bundle. */
  baseId?: BuiltInModeId;
  /** The bundle it was created with: Reset of a mode with no built-in base goes back to this. */
  origin: ModeBundle;
  bundle: ModeBundle;
}

export const EMPTY_LIBRARY: ModeLibrary = { v: 1, overrides: {}, custom: [], activeByLayout: {} };

function isBuiltIn(id: string): id is BuiltInModeId {
  return (BUILT_IN_MODE_IDS as readonly string[]).includes(id);
}

function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').slice(0, MAX_MODE_NAME);
}

/** Every mode the picker offers: the six built-ins (as customised), then the operator's. */
export function listModes(lib: ModeLibrary): ChartMode[] {
  const builtIns = BUILT_IN_MODE_IDS.map((id) => {
    const base = BUILT_IN_MODES[id];
    const override = lib.overrides[id];
    return override ? { ...base, bundle: override } : base;
  });
  const custom = lib.custom.map((m): ChartMode => ({
    id: m.id,
    name: m.name,
    summary: m.baseId ? `Your mode, made from ${BUILT_IN_MODES[m.baseId].name}` : 'Your mode',
    builtIn: false,
    ...(m.baseId ? { baseId: m.baseId } : {}),
    bundle: m.bundle,
  }));
  return [...builtIns, ...custom];
}

export function findMode(lib: ModeLibrary, id: string | null | undefined): ChartMode | null {
  if (!id) return null;
  return listModes(lib).find((m) => m.id === id) ?? null;
}

/** A built-in the operator changed: the picker says "customised" and offers Reset. */
export function isCustomised(lib: ModeLibrary, id: string): boolean {
  if (isBuiltIn(id)) return !!lib.overrides[id];
  const m = lib.custom.find((x) => x.id === id);
  if (!m) return false;
  const reset = m.baseId ? BUILT_IN_MODES[m.baseId].bundle : m.origin;
  return JSON.stringify(persistBundle(m.bundle)) !== JSON.stringify(persistBundle(reset));
}

/** Save the chart's current bundle into a mode ("Update mode"). */
export function customiseMode(lib: ModeLibrary, id: string, bundle: ModeBundle): ModeLibrary {
  const b = withExposureFloor(bundle);
  if (isBuiltIn(id)) return { ...lib, overrides: { ...lib.overrides, [id]: b } };
  if (!lib.custom.some((m) => m.id === id)) return lib;
  return { ...lib, custom: lib.custom.map((m) => (m.id === id ? { ...m, bundle: b } : m)) };
}

export type CreateModeResult = { lib: ModeLibrary; mode: ChartMode } | { error: string };

function unusedName(lib: ModeLibrary, wanted: string): string {
  const taken = new Set(listModes(lib).map((m) => m.name.toLowerCase()));
  if (!taken.has(wanted.toLowerCase())) return wanted;
  for (let n = 2; ; n++) {
    const candidate = `${wanted.slice(0, MAX_MODE_NAME - 4)} ${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** A new mode from a bundle (usually the chart now). A name already used gets a number. */
export function createMode(
  lib: ModeLibrary,
  name: string,
  bundle: ModeBundle,
  baseId?: BuiltInModeId,
  now = Date.now(),
): CreateModeResult {
  const clean = cleanName(name);
  if (!clean) return { error: 'A mode needs a name.' };
  if (lib.custom.length >= MAX_USER_MODES)
    return { error: `You have ${MAX_USER_MODES} modes, the most kept. Delete one first.` };
  const b = withExposureFloor(bundle);
  let id = `u_${now.toString(36)}`;
  while (lib.custom.some((m) => m.id === id)) id += 'x';
  const mode: UserMode = {
    id,
    name: unusedName(lib, clean),
    ...(baseId ? { baseId } : {}),
    origin: b,
    bundle: b,
  };
  const next = { ...lib, custom: [...lib.custom, mode] };
  return { lib: next, mode: findMode(next, id)! };
}

/** "Duplicate": a user mode with the source's bundle, named "<name> copy". */
export function duplicateMode(lib: ModeLibrary, id: string, now = Date.now()): CreateModeResult {
  const source = findMode(lib, id);
  if (!source) return { error: 'That mode no longer exists.' };
  const baseId = isBuiltIn(source.id) ? source.id : source.baseId;
  return createMode(lib, `${source.name} copy`, source.bundle, baseId, now);
}

/** "Reset": a built-in back to its own bundle; a user mode back to its base built-in, or to how it was made. */
export function resetMode(lib: ModeLibrary, id: string): ModeLibrary {
  if (isBuiltIn(id)) {
    if (!lib.overrides[id]) return lib;
    const { [id]: _gone, ...overrides } = lib.overrides;
    return { ...lib, overrides };
  }
  return {
    ...lib,
    custom: lib.custom.map((m) =>
      m.id === id ? { ...m, bundle: m.baseId ? BUILT_IN_MODES[m.baseId].bundle : m.origin } : m,
    ),
  };
}

export function renameMode(lib: ModeLibrary, id: string, name: string): ModeLibrary {
  const clean = cleanName(name);
  if (!clean || isBuiltIn(id)) return lib;
  const others = { ...lib, custom: lib.custom.filter((m) => m.id !== id) };
  const finalName = unusedName(others, clean);
  return {
    ...lib,
    custom: lib.custom.map((m) => (m.id === id ? { ...m, name: finalName } : m)),
  };
}

/** Delete a user mode. A built-in is never deleted. Layouts that were in it are left in no mode. */
export function removeMode(lib: ModeLibrary, id: string): ModeLibrary {
  if (isBuiltIn(id) || !lib.custom.some((m) => m.id === id)) return lib;
  const activeByLayout = Object.fromEntries(
    Object.entries(lib.activeByLayout).filter(([, modeId]) => modeId !== id),
  );
  return { ...lib, custom: lib.custom.filter((m) => m.id !== id), activeByLayout };
}

const layoutKey = (layoutId: number | null) => (layoutId === null ? 'unsaved' : String(layoutId));

export function activeModeId(lib: ModeLibrary, layoutId: number | null): string | null {
  const id = lib.activeByLayout[layoutKey(layoutId)];
  return id && findMode(lib, id) ? id : null;
}

/** Only this layout's entry changes: every other layout keeps its mode. */
export function setActiveMode(
  lib: ModeLibrary,
  layoutId: number | null,
  modeId: string | null,
): ModeLibrary {
  const key = layoutKey(layoutId);
  const { [key]: _old, ...rest } = lib.activeByLayout;
  return { ...lib, activeByLayout: modeId ? { ...rest, [key]: modeId } : rest };
}

/** The unsaved layout got its id: its mode moves with it. */
export function moveUnsavedMode(lib: ModeLibrary, layoutId: number): ModeLibrary {
  const id = lib.activeByLayout['unsaved'];
  if (!id) return lib;
  return setActiveMode(setActiveMode(lib, null, null), layoutId, id);
}

/** A layout was deleted: forget its entry, and only its entry. */
export function forgetLayout(lib: ModeLibrary, layoutId: number): ModeLibrary {
  return setActiveMode(lib, layoutId, null);
}

// ── Persistence ─────────────────────────────────────────────────────────────

interface PersistedLibrary {
  v: 1;
  overrides?: Partial<Record<string, PersistedModeBundle>>;
  custom?: {
    id: string;
    name: string;
    baseId?: string;
    origin?: PersistedModeBundle;
    bundle?: PersistedModeBundle;
  }[];
  activeByLayout?: Record<string, string>;
}

export function serializeLibrary(lib: ModeLibrary): string {
  const out: PersistedLibrary = {
    v: 1,
    overrides: Object.fromEntries(
      Object.entries(lib.overrides).map(([k, b]) => [k, persistBundle(b as ModeBundle)]),
    ),
    custom: lib.custom.map((m) => ({
      id: m.id,
      name: m.name,
      ...(m.baseId ? { baseId: m.baseId } : {}),
      origin: persistBundle(m.origin),
      bundle: persistBundle(m.bundle),
    })),
    activeByLayout: lib.activeByLayout,
  };
  return JSON.stringify(out);
}

/**
 * The stored library, tolerant of anything: unparsable text, an unknown version, a malformed entry or a hand-edited
 * bundle reads as the defaults for that part — never as a mode that hides exposure (`restoreBundle` applies the floor).
 */
export function parseLibrary(raw: string | null): ModeLibrary {
  if (!raw) return EMPTY_LIBRARY;
  let p: unknown;
  try {
    p = JSON.parse(raw);
  } catch {
    return EMPTY_LIBRARY;
  }
  if (!p || typeof p !== 'object' || (p as { v?: unknown }).v !== 1) return EMPTY_LIBRARY;
  const s = p as PersistedLibrary;
  const overrides: ModeLibrary['overrides'] = {};
  for (const [k, b] of Object.entries(s.overrides ?? {}))
    if (isBuiltIn(k) && b) overrides[k] = restoreBundle(b);
  const custom: UserMode[] = [];
  const seen = new Set<string>();
  for (const m of Array.isArray(s.custom) ? s.custom : []) {
    if (!m || typeof m.id !== 'string' || !m.id.startsWith('u_') || seen.has(m.id)) continue;
    const name = typeof m.name === 'string' ? cleanName(m.name) : '';
    if (!name) continue;
    seen.add(m.id);
    const bundle = restoreBundle(m.bundle);
    custom.push({
      id: m.id,
      name,
      ...(typeof m.baseId === 'string' && isBuiltIn(m.baseId) ? { baseId: m.baseId } : {}),
      origin: m.origin ? restoreBundle(m.origin) : bundle,
      bundle,
    });
    if (custom.length >= MAX_USER_MODES) break;
  }
  const activeByLayout: Record<string, string> = {};
  const raw2 = s.activeByLayout && typeof s.activeByLayout === 'object' ? s.activeByLayout : {};
  for (const [k, v] of Object.entries(raw2))
    if (typeof v === 'string' && (isBuiltIn(v) || seen.has(v))) activeByLayout[k] = v;
  return { v: 1, overrides, custom, activeByLayout };
}
