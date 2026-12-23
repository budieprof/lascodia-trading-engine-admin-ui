import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import type { EAHealthDto } from '@core/api/ea-selfheal.types';
import { EAAdminService } from '@core/services/ea-admin.service';
import {
  EA_OPERATOR,
  EA_READ_ONLY,
  buttons,
  ok,
  readOnlyNote,
  renderEa,
} from '../testing/ea-access.testing';
import { EaHealthCardComponent } from './ea-health-card.component';
import { EaOpsService } from './ea-ops.service';

const HEALTH: EAHealthDto = {
  verdict: 'Degraded',
  problems: [
    {
      code: 'terminal.stopped',
      severity: 'error',
      text: 'The terminal is not running.',
      fix: { action: 'terminal/start', label: 'Start terminal' },
    },
    { code: 'beacon.old', severity: 'info', text: 'The beacon is older than a minute.', fix: null },
  ],
  heartbeatAgeSeconds: 30,
  state: 'Running',
  stateSinceUtc: null,
  stateReason: null,
  autoHeal: true,
  linkedBy: 'beacon',
  lastHealEvent: null,
};

/** Gaps round 2: the verdict and problems are `ea.read`; every one-click fix runs a command (`access.operator`). */
describe('EaHealthCardComponent — ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) =>
    renderEa(EaHealthCardComponent, {
      permissions,
      providers: [
        { provide: EAAdminService, useValue: { getHealth: () => ok(HEALTH) } },
        EaOpsService,
      ],
      inputs: { instanceId: 'ea-7' },
    });

  it('shows an ea.read viewer every problem, with no fix button and the read-only line', async () => {
    const { host } = await render(EA_READ_ONLY);
    expect(host.textContent).toContain('The terminal is not running.');
    expect(host.textContent).toContain('The beacon is older than a minute.');
    expect(buttons(host, /Start terminal/)).toHaveLength(0);
    expect(host.querySelectorAll('ul.problems button')).toHaveLength(0);
    expect(readOnlyNote(host, 'health-card')?.textContent).toContain(
      'Read only: changing the EA needs',
    );
  });

  it('keeps the fix for an operator', async () => {
    const { host } = await render(EA_OPERATOR);
    expect(buttons(host, /Start terminal/)).toHaveLength(1);
    expect(readOnlyNote(host, 'health-card')).toBeNull();
  });
});
