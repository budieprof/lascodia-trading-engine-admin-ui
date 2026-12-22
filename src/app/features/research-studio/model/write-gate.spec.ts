import { describe, expect, it } from 'vitest';

import {
  WRITE_GATES,
  blockReason,
  blockText,
  canWrite,
  gateRefusal,
  studyBlock,
  type WriteGate,
} from './write-gate';

const ALL = (_k: string) => true;
const NONE = (_k: string) => false;
const open = { isArchived: false, quarantineId: null, access: { canWrite: true } };
const STATES = {
  open,
  archived: { ...open, isArchived: true },
  sharedReadOnly: { ...open, access: { canWrite: false } },
  quarantined: { ...open, quarantineId: 4 },
} as const;
const GATES = Object.keys(WRITE_GATES) as WriteGate[];

describe('the one study write gate (console UX review 2026-12-22)', () => {
  it('every state × every gate: the state blocks every write, forking aside on an archived study', () => {
    for (const gate of GATES) {
      expect(canWrite(gate, STATES.open, ALL), `${gate} open`).toBe(true);
      expect(blockReason(gate, STATES.sharedReadOnly, ALL), `${gate} shared`).toBe(
        'sharedReadOnly',
      );
      expect(blockReason(gate, STATES.quarantined, ALL), `${gate} quarantined`).toBe('quarantined');
      expect(blockReason(gate, STATES.archived, ALL), `${gate} archived`).toBe(
        gate === 'fork' ? null : 'archived',
      );
    }
  });

  it('the study state is named before a missing key; a missing key names that key', () => {
    for (const gate of GATES) {
      expect(blockReason(gate, STATES.quarantined, NONE)).toBe('quarantined');
      expect(blockReason(gate, STATES.open, NONE)).toEqual({
        permission: WRITE_GATES[gate].permission,
      });
    }
    expect(gateRefusal('evaluate', STATES.open, NONE)).toBe(
      'Spending a holdout needs studio.evaluate.',
    );
    expect(gateRefusal('release', STATES.archived, ALL)).toContain('archived');
    expect(gateRefusal('release', STATES.archived, ALL)).not.toContain('studio.');
    expect(gateRefusal('notebook', STATES.sharedReadOnly, ALL)).toContain(
      'shared with you read-only',
    );
    expect(gateRefusal('import', STATES.quarantined, ALL)).toContain('quarantined');
    expect(gateRefusal('edit', STATES.open, ALL)).toBe('');
  });

  it('most binding block first: shared read-only, then quarantined, then archived', () => {
    expect(studyBlock({ isArchived: true, quarantineId: 3, access: { canWrite: false } })).toBe(
      'sharedReadOnly',
    );
    expect(studyBlock({ isArchived: true, quarantineId: 3 })).toBe('quarantined');
    expect(studyBlock({ isArchived: true })).toBe('archived');
    expect(studyBlock({ isArchived: true }, { archivedAllowed: true })).toBeNull();
  });

  it('no study loaded offers nothing', () => {
    expect(canWrite('edit', null, ALL)).toBe(false);
    expect(blockText(null)).toBe('');
  });
});
