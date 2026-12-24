import { describe, expect, it } from 'vitest';
import type { ActivatedRouteSnapshot } from '@angular/router';

import {
  REMOUNT_ON_PARAM_CHANGE,
  RemountOnParamChangeStrategy,
} from '@core/routing/remount-on-param-change.strategy';
import { unsavedChangesGuard } from '@features/scripting/shared/unsaved-changes';
import type { UrlSegment } from '@angular/router';

import { RESEARCH_STUDIO_ROUTES, isStudyId, studyIdMatcher } from './research-studio.routes';

describe('Research Studio routes (review 2026-12-16: fork showed the old study under the new URL)', () => {
  const editor = RESEARCH_STUDIO_ROUTES.find((r) => r.matcher === studyIdMatcher)!;
  const snap = (id: string) =>
    ({ routeConfig: editor, params: { id } }) as unknown as ActivatedRouteSnapshot;

  it('gives every study its own editor instance, and still asks before leaving unsaved edits', () => {
    expect(editor.data?.[REMOUNT_ON_PARAM_CHANGE]).toBe(true);
    expect(editor.canDeactivate).toContain(unsavedChangesGuard);
    const strategy = new RemountOnParamChangeStrategy();
    expect(strategy.shouldReuseRoute(snap('8'), snap('7'))).toBe(false);
    expect(strategy.shouldReuseRoute(snap('7'), snap('7'))).toBe(true);
  });
});

describe('re-review B6: only a study id opens the editor', () => {
  const seg = (path: string) => ({ path, parameters: {} }) as unknown as UrlSegment;

  it('accepts positive integers only', () => {
    for (const ok of ['1', '7', '123456', '9007199254740991']) expect(isStudyId(ok)).toBe(true);
    for (const bad of [
      'operations',
      'NaN',
      '0',
      '-3',
      '07',
      '1.5',
      '1e3',
      ' 7',
      '',
      '99999999999999999',
    ])
      expect(isStudyId(bad)).toBe(false);
  });

  it('the matcher binds :id for one numeric segment and nothing else', () => {
    expect(studyIdMatcher([seg('42')])?.posParams?.['id'].path).toBe('42');
    expect(studyIdMatcher([seg('operations')])).toBeNull();
    expect(studyIdMatcher([seg('0')])).toBeNull();
    expect(studyIdMatcher([seg('7'), seg('x')])).toBeNull();
  });

  it('static pages come first and anything else reaches the not-found page (no editor, no API call)', () => {
    const paths = RESEARCH_STUDIO_ROUTES.map((r) => r.path ?? (r.matcher ? '<study id>' : '?'));
    expect(paths).toEqual([
      '',
      'bindings',
      'governance',
      'ops',
      'usability',
      'intelligence',
      // Strategy discovery's static pages (start, campaigns, builder) also come before the study matcher.
      'discover',
      'campaigns',
      'builder',
      // The Alpha Research Laboratory (`lab/*`) comes before the study matcher too.
      'lab',
      '<study id>',
      '**',
    ]);
    expect(RESEARCH_STUDIO_ROUTES.every((r) => r.path !== ':id')).toBe(true);
  });
});
