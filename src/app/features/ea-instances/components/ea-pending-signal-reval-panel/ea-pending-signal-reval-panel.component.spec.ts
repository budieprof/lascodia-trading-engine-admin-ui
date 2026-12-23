import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import type { EAPendingSignalRevalConfig } from '@core/api/api.types';
import { AuditTrailService } from '@core/services/audit-trail.service';
import { EAAdminService } from '@core/services/ea-admin.service';
import { EAInstancesService } from '@core/services/ea-instances.service';
import {
  EA_OPERATOR,
  EA_READ_ONLY,
  buttons,
  facts,
  formControls,
  ok,
  readOnlyNote,
  renderEa,
} from '../../testing/ea-access.testing';
import { EAPendingSignalRevalPanelComponent } from './ea-pending-signal-reval-panel.component';

const CONFIG = {
  instanceId: 'ea-1',
  enabled: true,
  atrTrigger: 1.5,
  ttlHours: 6,
  cooldownMinutes: 10,
  maxAttempts: 3,
  siblingValidationEnabled: false,
  siblingWindowMinutes: 60,
  minSiblingConfidence: 0.7,
} as EAPendingSignalRevalConfig;

/** Gaps round 2: the value is read on `ea.read`; the PUT needs `access.operator`. */
describe('EAPendingSignalRevalPanelComponent — ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) =>
    renderEa(EAPendingSignalRevalPanelComponent, {
      permissions,
      providers: [
        {
          provide: EAInstancesService,
          useValue: { list: () => ok([{ id: 1, instanceId: 'ea-1' }]) },
        },
        { provide: EAAdminService, useValue: { getPendingSignalReval: () => ok(CONFIG) } },
        { provide: AuditTrailService, useValue: {} },
      ],
    });

  it('shows an ea.read viewer the engine-wide values, with no field and no Save', async () => {
    const { host } = await render(EA_READ_ONLY);
    expect(facts(host, 'pending-signal-reval')).toEqual({
      'Park & re-validate': 'On',
      'ATR trigger': '1.5 × ATR',
      TTL: '6 h',
      Cooldown: '10 min',
      'Max attempts': '3 tries',
      'Sibling validation': 'Off',
      'Sibling window': '60 min',
      'Min sibling confidence': '0.7',
    });
    expect(formControls(host)).toHaveLength(0);
    expect(buttons(host, /Save|Revert/)).toHaveLength(0);
    expect(readOnlyNote(host, 'pending-signal-reval')?.textContent).toContain(
      'Read only: changing this setting needs',
    );
    expect(host.querySelector('.psr-pill.warn')?.textContent).toContain('Armed');
  });

  it('keeps the editor for an operator', async () => {
    const { host } = await render(EA_OPERATOR);
    expect(formControls(host).length).toBeGreaterThan(0);
    expect(buttons(host, /^Save$/)).toHaveLength(1);
    expect(readOnlyNote(host, 'pending-signal-reval')).toBeNull();
  });
});
