import { describe, expect, it } from 'vitest';
import type { ActivatedRouteSnapshot } from '@angular/router';

import {
  REMOUNT_ON_PARAM_CHANGE,
  RemountOnParamChangeStrategy,
} from '@core/routing/remount-on-param-change.strategy';
import { unsavedChangesGuard } from '@features/scripting/shared/unsaved-changes';
import { RESEARCH_STUDIO_ROUTES } from './research-studio.routes';

describe('Research Studio routes (review 2026-12-16: fork showed the old study under the new URL)', () => {
  const editor = RESEARCH_STUDIO_ROUTES.find((r) => r.path === ':id')!;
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
