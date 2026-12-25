import { describe, expect, it } from 'vitest';

import { DEFAULT_LAYER_GROUPS } from '../../overlays/layer-groups';
import { BUILT_IN_MODES } from './built-in-modes';
import { captureMode, sameBundle, type ModeBundle } from './chart-mode';
import {
  EMPTY_LIBRARY,
  MAX_USER_MODES,
  activeModeId,
  createMode,
  customiseMode,
  duplicateMode,
  findMode,
  forgetLayout,
  isCustomised,
  listModes,
  moveUnsavedMode,
  parseLibrary,
  removeMode,
  renameMode,
  resetMode,
  serializeLibrary,
  setActiveMode,
  type ModeLibrary,
} from './mode-library';

const NEWS: ModeBundle = {
  ...captureMode({ display: {}, layerGroups: DEFAULT_LAYER_GROUPS, sidePane: 'news' }),
};

function made(lib: ModeLibrary, name: string, now = 1): ModeLibrary {
  const r = createMode(lib, name, NEWS, undefined, now);
  if (!('lib' in r)) throw new Error(r.error);
  return r.lib;
}

describe('mode library (C09)', () => {
  it('lists the six built-ins first, then the operator’s modes', () => {
    const lib = made(EMPTY_LIBRARY, 'Scalping');
    expect(listModes(lib).map((m) => m.name)).toEqual([
      'Clean',
      'Technical',
      'Trading',
      'Strategy',
      'Research',
      'Order Flow',
      'Scalping',
    ]);
  });

  it('customises a built-in and resets it to its own bundle', () => {
    const lib = customiseMode(EMPTY_LIBRARY, 'trading', NEWS);
    expect(isCustomised(lib, 'trading')).toBe(true);
    expect(findMode(lib, 'trading')!.bundle.sidePane).toBe('news');
    const reset = resetMode(lib, 'trading');
    expect(isCustomised(reset, 'trading')).toBe(false);
    expect(findMode(reset, 'trading')!.bundle).toBe(BUILT_IN_MODES.trading.bundle);
  });

  it('duplicates a built-in as a user mode that resets to that built-in', () => {
    const r = duplicateMode(EMPTY_LIBRARY, 'clean', 5);
    if (!('lib' in r)) throw new Error(r.error);
    expect(r.mode).toMatchObject({ name: 'Clean copy', builtIn: false, baseId: 'clean' });
    const edited = customiseMode(r.lib, r.mode.id, NEWS);
    expect(isCustomised(edited, r.mode.id)).toBe(true);
    const back = resetMode(edited, r.mode.id);
    expect(sameBundle(findMode(back, r.mode.id)!.bundle, BUILT_IN_MODES.clean.bundle)).toBe(true);
  });

  it('resets a mode made from scratch to how it was made', () => {
    const lib = made(EMPTY_LIBRARY, 'Mine');
    const id = lib.custom[0].id;
    const edited = customiseMode(lib, id, BUILT_IN_MODES.clean.bundle);
    expect(findMode(resetMode(edited, id), id)!.bundle.sidePane).toBe('news');
  });

  it('numbers a name already used, refuses an empty one, and caps the count', () => {
    const a = made(EMPTY_LIBRARY, 'Trading', 1);
    expect(a.custom[0].name).toBe('Trading 2');
    expect(createMode(a, '   ', NEWS)).toEqual({ error: 'A mode needs a name.' });
    let lib = EMPTY_LIBRARY;
    for (let i = 0; i < MAX_USER_MODES; i++) lib = made(lib, `M${i}`, i + 1);
    const r = createMode(lib, 'One more', NEWS);
    expect('error' in r && r.error).toContain('Delete one first');
  });

  it('renames only user modes', () => {
    const lib = made(EMPTY_LIBRARY, 'Old');
    const id = lib.custom[0].id;
    expect(findMode(renameMode(lib, id, '  New  name '), id)!.name).toBe('New name');
    expect(renameMode(lib, 'clean', 'Mine')).toBe(lib);
  });

  it('remembers the mode per layout and changes only that layout’s entry', () => {
    let lib = setActiveMode(EMPTY_LIBRARY, 1, 'trading');
    lib = setActiveMode(lib, 2, 'clean');
    lib = setActiveMode(lib, 1, 'research');
    expect(activeModeId(lib, 1)).toBe('research');
    expect(activeModeId(lib, 2)).toBe('clean');
    expect(activeModeId(forgetLayout(lib, 1), 2)).toBe('clean');
    expect(activeModeId(forgetLayout(lib, 1), 1)).toBeNull();
  });

  it('moves the unsaved layout’s mode to its new id', () => {
    const lib = moveUnsavedMode(setActiveMode(EMPTY_LIBRARY, null, 'clean'), 42);
    expect(activeModeId(lib, 42)).toBe('clean');
    expect(activeModeId(lib, null)).toBeNull();
  });

  it('deletes a user mode and leaves the layouts that used it in no mode; never deletes a built-in', () => {
    let lib = made(EMPTY_LIBRARY, 'Mine');
    const id = lib.custom[0].id;
    lib = setActiveMode(setActiveMode(lib, 1, id), 2, 'clean');
    const gone = removeMode(lib, id);
    expect(findMode(gone, id)).toBeNull();
    expect(activeModeId(gone, 1)).toBeNull();
    expect(activeModeId(gone, 2)).toBe('clean');
    expect(removeMode(lib, 'clean')).toBe(lib);
  });

  it('serialises and parses back to the same library', () => {
    let lib = customiseMode(made(EMPTY_LIBRARY, 'Mine'), 'technical', NEWS);
    lib = setActiveMode(lib, 3, lib.custom[0].id);
    const back = parseLibrary(serializeLibrary(lib));
    expect(serializeLibrary(back)).toBe(serializeLibrary(lib));
  });

  it('reads garbage as the empty library and drops bad entries', () => {
    expect(parseLibrary(null)).toBe(EMPTY_LIBRARY);
    expect(parseLibrary('{nope')).toBe(EMPTY_LIBRARY);
    expect(parseLibrary('{"v":2}')).toBe(EMPTY_LIBRARY);
    const lib = parseLibrary(
      JSON.stringify({
        v: 1,
        overrides: { bogus: {}, clean: { display: {}, sidePane: 'news' } },
        custom: [
          { id: 'x', name: 'bad id' },
          { id: 'u_1', name: '' },
          { id: 'u_2', name: 'Ok' },
        ],
        activeByLayout: { '1': 'u_2', '2': 'u_gone', '3': 'clean' },
      }),
    );
    expect(Object.keys(lib.overrides)).toEqual(['clean']);
    expect(lib.custom.map((m) => m.id)).toEqual(['u_2']);
    expect(lib.activeByLayout).toEqual({ '1': 'u_2', '3': 'clean' });
  });
});
