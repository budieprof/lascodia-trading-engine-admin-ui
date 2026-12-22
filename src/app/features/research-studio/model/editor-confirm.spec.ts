import { describe, expect, it } from 'vitest';

import {
  archiveConfirm,
  cancelRunConfirm,
  discardRecoveryConfirm,
  dropCopyConfirm,
  forkCopy,
  forkDefaultName,
  notebookConfirm,
  loadRevisionConfirm,
  releaseActionConfirm,
  releaseTrialConfirm,
  resetTemplateConfirm,
  spendHoldoutConfirm,
} from './editor-confirm';
import { SHORTCUTS, matchShortcut } from './shortcuts';

const key = (k: Partial<KeyboardEvent> & { key: string }) => ({
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...k,
});

describe('editor confirmations (review 2026-12-16)', () => {
  it('a notebook start names the study, the quota it uses and how to stop it', () => {
    const c = notebookConfirm({ id: 7, name: 'Compression' });
    expect(c.message).toContain('study #7 “Compression”');
    expect(c.details.join(' ')).toMatch(/quota/);
    expect(c.details.join(' ')).toMatch(/server’s maximum lifetime/);
    expect(c.details.join(' ')).toMatch(/Notebooks list/);
    expect(c.variant).toBe('primary');
    const unbound = notebookConfirm(null, 45);
    expect(unbound.message).toMatch(/not bound to a study/);
    expect(unbound.details[0]).toContain('45 minutes');
    // Re-review B3: the confirmation reads the quota before it can be confirmed.
    expect(unbound.notebookQuota).toBe(true);
  });

  it('cancelling a run is destructive and says what is kept and that it cannot be resumed', () => {
    const running = cancelRunConfirm({
      id: 43,
      status: 'Running',
      revisionNumber: 3,
      progressDone: 4,
      progressTotal: 12,
    });
    expect(running.title).toBe('Cancel run #43?');
    expect(running.message).toContain('4 of 12 steps done');
    expect(running.details.join(' ')).toMatch(/finished are kept/);
    expect(running.details.join(' ')).toMatch(/cannot be resumed/);
    expect(running.variant).toBe('destructive');
    // Re-review B7: "Cancel" next to "Cancel run" was ambiguous.
    expect(running.confirmLabel).toBe('Cancel run #43');
    expect(running.cancelLabel).toBe('Keep running');
    const queued = cancelRunConfirm({
      id: 44,
      status: 'Queued',
      revisionNumber: 3,
      progressDone: 0,
      progressTotal: 0,
    });
    expect(queued.message).toMatch(/never starts/);
  });

  it('releasing a trial says it queues a refit and that nothing is scored before shadow', () => {
    const c = releaseTrialConfirm({ id: 501, key: 'candidate/Logistic' }, 'GBPUSD');
    expect(c.message).toContain('trial #501 (candidate/Logistic), scoring GBPUSD');
    expect(c.details.join(' ')).toMatch(/refit/);
    expect(c.details.join(' ')).toMatch(/never activates a strategy/);
  });

  it('archive is destructive and says nothing is deleted; restore is not', () => {
    const a = archiveConfirm({ id: 7, name: 'S' }, true);
    expect(a.variant).toBe('destructive');
    expect(a.details.join(' ')).toMatch(/nothing is deleted/);
    expect(archiveConfirm({ id: 7, name: 'S' }, false).confirmLabel).toBe('Restore the study');
  });

  it('a fork says what it copies: the SAVED draft (unsaved edits named) or one frozen revision', () => {
    const ctx = { studyId: 7, draftVersion: 3, dirty: true, private: true };
    const draft = forkCopy({ revisionId: null, revisionNumber: null, revisionNote: null }, ctx);
    expect(draft.title).toBe('Fork the saved draft?');
    expect(draft.message).toContain('saved draft of study #7 (draft v3');
    expect(draft.unsavedWarning).toMatch(/NOT part of the fork/);
    expect(draft.details.join(' ')).toMatch(/Not copied: revisions, runs, trials, releases/);
    expect(draft.details.join(' ')).toMatch(/private/);
    const rev = forkCopy({ revisionId: 902, revisionNumber: 2, revisionNote: 'horizon 24' }, ctx);
    expect(rev.title).toBe('Fork revision 2?');
    expect(rev.message).toContain('frozen revision 2 “horizon 24” of study #7');
    expect(rev.unsavedWarning).toBeNull();
    expect(
      forkCopy(
        { revisionId: null, revisionNumber: null, revisionNote: null },
        { ...ctx, dirty: false },
      ).unsavedWarning,
    ).toBeNull();
    expect(forkDefaultName('Compression')).toBe('Compression (fork)');
    expect(forkDefaultName('x'.repeat(300))).toHaveLength(200);
  });
});

describe('Go to tab shortcut', () => {
  it('Alt+G opens the list of every tab, by physical key (⌥G types © on a Mac)', () => {
    expect(matchShortcut(key({ key: 'g', altKey: true, code: 'KeyG' }), false, false)).toBe(
      'goToTab',
    );
    expect(matchShortcut(key({ key: '©', altKey: true, code: 'KeyG' }), true, true)).toBe(
      'goToTab',
    );
    expect(
      matchShortcut(key({ key: 'G', altKey: true, shiftKey: true, code: 'KeyG' }), false, false),
    ).toBeNull();
    expect(SHORTCUTS.some((s) => s.action === 'goToTab' && s.keys === 'Alt+G')).toBe(true);
  });
});

describe('console UX redesign: one click never writes', () => {
  it('the holdout spend needs the typed word SPEND and says what does not change', () => {
    const c = spendHoldoutConfirm(
      'candidate/trees',
      { symbol: 'EURUSD', timeframe: 'H1', from: '1 Jan 2024', to: '1 Jan 2025' },
      41,
    );
    expect(c.word).toBe('SPEND');
    expect(c.variant).toBe('destructive');
    expect(c.details.some((d) => d.startsWith('What does not change'))).toBe(true);
    expect(c.confirmLabel).toBe('Spend holdout and evaluate candidate/trees');
  });

  it('Withdraw asks for a typed word AND a required reason; Release for the acknowledgement and a reason', () => {
    const r = { id: 55, pineUsage: 'lascodia.ml.predict("x")', predecessorReleaseId: null };
    const w = releaseActionConfirm(r, 'Withdrawn');
    expect(w.word).toBe('WITHDRAW');
    expect(w.reason?.required).toBe(true);
    const rel = releaseActionConfirm(r, 'Released');
    expect(rel.ack).toBeTruthy();
    expect(rel.reason?.required).toBe(true);
    expect(releaseActionConfirm(r, 'Shadow').reason?.required).toBe(false);
    expect(releaseActionConfirm(r, 'Shadow').testId).toBe('rs-confirm-shadow');
    expect(releaseActionConfirm(r, 'Rollback').message).toContain('no predecessor');
  });

  it('local, undoable replacements still ask first and say how to undo', () => {
    expect(resetTemplateConfirm().details.join(' ')).toContain('Undo');
    expect(loadRevisionConfirm(2, true).details[0]).toContain('unsaved edits');
    expect(dropCopyConfirm('merge copy').details).toContain('Cannot be undone.');
    expect(discardRecoveryConfirm('15 Dec 2026, 14:05 UTC').variant).toBe('destructive');
  });
});
