import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { EAAdminService } from '@core/services/ea-admin.service';
import { EaOpsService } from '../../selfheal/ea-ops.service';
import { EA_OPERATOR, EA_READ_ONLY, readOnlyNote, renderEa } from '../../testing/ea-access.testing';
import { EAControlPanelComponent } from './ea-control-panel.component';

/** Gaps round 2: every operator control queues a command (`access.operator`); `ea.read` sees none. */
describe('EAControlPanelComponent — ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) =>
    renderEa(EAControlPanelComponent, {
      permissions,
      providers: [{ provide: EAAdminService, useValue: {} }, EaOpsService],
      inputs: { instanceId: 'ea-7' },
    });

  it('shows an ea.read viewer the panel and the read-only line, with no command card', async () => {
    const { host } = await render(EA_READ_ONLY);
    expect(host.textContent).toContain('Operator controls');
    expect(host.querySelectorAll('button.action')).toHaveLength(0);
    expect(host.querySelector('.group-title')).toBeNull();
    expect(readOnlyNote(host, 'control-panel')?.textContent).toContain(
      'Read only: changing the EA needs',
    );
  });

  it('keeps the safety and maintenance commands for an operator', async () => {
    const { host } = await render(EA_OPERATOR);
    const titles = Array.from(host.querySelectorAll('.group-title')).map((h) =>
      h.textContent?.trim(),
    );
    expect(titles).toEqual(['Safety', 'Maintenance']);
    expect(host.querySelectorAll('button.action').length).toBeGreaterThan(0);
    expect(readOnlyNote(host, 'control-panel')).toBeNull();
  });
});
