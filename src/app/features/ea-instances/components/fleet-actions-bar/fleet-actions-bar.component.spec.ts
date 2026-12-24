import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { EAAdminService } from '@core/services/ea-admin.service';
import { EA_OPERATOR, EA_READ_ONLY, readOnlyNote, renderEa } from '../../testing/ea-access.testing';
import { FleetActionsBarComponent } from './fleet-actions-bar.component';

/** Gaps round 2: the fleet page opens on `ea.read`; every fleet action is a write (`access.operator`). */
describe('FleetActionsBarComponent — ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) =>
    renderEa(FleetActionsBarComponent, {
      permissions,
      providers: [{ provide: EAAdminService, useValue: {} }],
    });

  it('shows an ea.read viewer the fleet scope and the read-only line, with no action and no menu', async () => {
    const { host } = await render(EA_READ_ONLY);
    expect(host.textContent).toContain('Fleet ops');
    expect(host.textContent).toContain('Targets every live instance');
    expect(host.querySelectorAll('button.action')).toHaveLength(0);
    expect(host.querySelector('ui-dropdown-menu')).toBeNull();
    const note = readOnlyNote(host, 'fleet-actions');
    expect(note?.textContent).toContain('Read only: changing the fleet needs');
    expect(note?.querySelector('code')?.textContent).toBe('access.operator');
  });

  it('keeps every fleet action for an operator', async () => {
    const { host } = await render(EA_OPERATOR);
    expect(host.querySelectorAll('button.action').length).toBeGreaterThan(0);
    expect(host.querySelector('ui-dropdown-menu')).not.toBeNull();
    expect(readOnlyNote(host, 'fleet-actions')).toBeNull();
  });
});
