import { describe, expect, it } from 'vitest';

import type { ResearchStudyEvent } from '../research-studio.types';
import {
  combinedEffects,
  concernsStudy,
  cursorOf,
  eventGroup,
  eventLabel,
  eventTarget,
  eventTone,
  filterEvents,
  isActivityPayload,
  mergeEvents,
  pollIntervalMs,
  runAttempts,
  savedDraftVersion,
} from './activity';
import { SHORTCUTS, displayKeys, isMacPlatform, isTypingTarget, matchShortcut } from './shortcuts';

const ev = (
  id: number,
  kind: string,
  extra: Partial<ResearchStudyEvent> = {},
): ResearchStudyEvent => ({
  id,
  studyId: 7,
  kind,
  subjectType: kind.split('.')[0],
  subjectId: 1,
  actor: 'ana',
  atUtc: '2026-12-15T10:00:00Z',
  summary: kind,
  details: null,
  ...extra,
});

describe('activity feed', () => {
  it('merges pages and pushes by id without duplicates, in order', () => {
    const merged = mergeEvents(
      [ev(1, 'study.created'), ev(3, 'run.queued')],
      [ev(2, 'study.draftSaved'), ev(3, 'run.queued')],
    );
    expect(merged.map((e) => e.id)).toEqual([1, 2, 3]);
    expect(cursorOf(merged)).toBe(3);
    expect(cursorOf([], 9)).toBe(9);
  });

  it('labels, groups and tones events', () => {
    expect(eventLabel('run.failed')).toBe('Run failed');
    expect(eventLabel('future.kind')).toBe('future.kind');
    expect(eventGroup('holdout.read')).toBe('holdout');
    expect(eventTone('run.failed')).toBe('bad');
    expect(eventTone('release.built')).toBe('ok');
    expect(eventTone('data.exported')).toBe('warn');
  });

  it('says what to reload for a batch of events', () => {
    expect(combinedEffects(['run.completed', 'release.transitioned'])).toEqual({
      runs: true,
      study: false,
      releases: true,
      holdouts: false,
      draftSaved: false,
    });
    expect(combinedEffects(['study.draftSaved']).draftSaved).toBe(true);
  });

  it('reads realtime tickles and saved versions', () => {
    expect(isActivityPayload({ eventId: 3, kind: 'run.queued', studyId: 7 })).toBe(true);
    expect(isActivityPayload({ kind: 'x' })).toBe(false);
    expect(concernsStudy({ studyId: 7 }, 7)).toBe(true);
    expect(concernsStudy({ studyId: null }, 7)).toBe(false);
    expect(savedDraftVersion(ev(1, 'study.draftSaved', { details: { draftVersion: 12 } }))).toBe(
      12,
    );
    expect(
      savedDraftVersion(ev(1, 'study.draftSaved', { summary: 'Draft saved (version 4)' })),
    ).toBe(4);
    expect(savedDraftVersion(ev(1, 'run.queued'))).toBeNull();
    // Roadmap S1: the summary now ends with ": <impact>" — the version is still the parenthesised one
    expect(
      savedDraftVersion(
        ev(1, 'study.draftSaved', {
          summary: 'Draft saved (version 9): target changed against revision 3 (fits needed)',
        }),
      ),
    ).toBe(9);
    expect(
      savedDraftVersion(
        ev(1, 'study.draftSaved', {
          summary:
            'Draft saved (version 12): features, target changed against revision 104 (fits needed)',
        }),
      ),
    ).toBe(12);
    // a number only in the impact text is not a version
    expect(
      savedDraftVersion(
        ev(1, 'study.draftSaved', { summary: 'Draft saved: changed against revision 3' }),
      ),
    ).toBeNull();
  });

  it('links events to tabs and lists run attempts', () => {
    expect(eventTarget(ev(1, 'run.started'))).toEqual({ tab: 'results', id: 1 });
    expect(eventTarget({ subjectType: 'study', subjectId: 7, kind: 'revision.frozen' })).toEqual({
      tab: 'history',
      id: null,
    });
    const attempts = runAttempts([
      ev(1, 'run.queued'),
      ev(2, 'run.started', { details: { attempt: 1 } }),
      ev(3, 'run.started', { details: { attempt: 2 } }),
    ]);
    expect(attempts.map((a) => a.attempt)).toEqual([1, 2]);
  });

  it('polls slowly while live, faster without the hub, never while hidden', () => {
    expect(pollIntervalMs('live', false)).toBe(60_000);
    expect(pollIntervalMs('polling', false)).toBe(10_000);
    expect(pollIntervalMs('live', true)).toBeNull();
  });

  it('filters by group and text', () => {
    const list = [
      ev(1, 'run.queued', { summary: 'Run 4 queued' }),
      ev(2, 'release.created', { summary: 'Release 9' }),
    ];
    expect(filterEvents(list, new Set(['release']), '').map((e) => e.id)).toEqual([2]);
    expect(filterEvents(list, new Set(), 'run 4').map((e) => e.id)).toEqual([1]);
  });
});

describe('keyboard shortcuts', () => {
  const k = (
    key: string,
    mods: Partial<{
      ctrlKey: boolean;
      metaKey: boolean;
      shiftKey: boolean;
      altKey: boolean;
      code: string;
    }> = {},
  ) => ({
    key,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  });

  it('maps Mod keys per platform, also while typing', () => {
    expect(matchShortcut(k('s', { metaKey: true }), true, true)).toBe('save');
    expect(matchShortcut(k('s', { ctrlKey: true }), true, true)).toBeNull();
    expect(matchShortcut(k('s', { ctrlKey: true }), false, true)).toBe('save');
    expect(matchShortcut(k('Z', { ctrlKey: true, shiftKey: true }), false, false)).toBe('redo');
    expect(matchShortcut(k('y', { ctrlKey: true }), false, false)).toBe('redo');
    expect(matchShortcut(k('Enter', { metaKey: true }), true, true)).toBe('preview');
    expect(matchShortcut(k('Enter', { metaKey: true, shiftKey: true }), true, true)).toBe(
      'freezeRun',
    );
  });

  it('maps Alt digits to tabs (by code, so layouts that change the character still work)', () => {
    expect(matchShortcut(k('¡', { altKey: true, code: 'Digit1' }), true, true)).toBe('tab1');
    expect(matchShortcut(k('8', { altKey: true }), false, false)).toBe('tab8');
    expect(matchShortcut(k('V', { altKey: true, shiftKey: true, code: 'KeyV' }), false, true)).toBe(
      'toggleMode',
    );
  });

  it('single keys act only when not typing', () => {
    expect(matchShortcut(k('?'), false, false)).toBe('help');
    expect(matchShortcut(k('?'), false, true)).toBeNull();
    expect(matchShortcut(k('ArrowRight'), false, false)).toBe('nextBar');
    expect(matchShortcut(k('End'), false, false)).toBe('lastBar');
  });

  it('knows typing targets and platforms; the help table is complete', () => {
    const input = document.createElement('input');
    const box = document.createElement('input');
    box.type = 'checkbox';
    expect(isTypingTarget(input)).toBe(true);
    expect(isTypingTarget(box)).toBe(false);
    expect(isTypingTarget(document.createElement('button'))).toBe(false);
    expect(isMacPlatform({ platform: 'MacIntel' })).toBe(true);
    expect(isMacPlatform({ platform: 'Win32' })).toBe(false);
    expect(displayKeys('Mod+Shift+Z', true)).toBe('⌘⇧Z');
    expect(displayKeys('Mod+S', false)).toBe('Ctrl+S');
    expect(SHORTCUTS.length).toBeGreaterThan(8);
  });
});
