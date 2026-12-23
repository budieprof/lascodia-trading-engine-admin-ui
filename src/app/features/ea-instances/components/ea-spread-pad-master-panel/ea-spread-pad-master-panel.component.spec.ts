import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';

import { AuditTrailService } from '@core/services/audit-trail.service';
import { EAInstancesService } from '@core/services/ea-instances.service';
import { SpreadReactiveService } from '@core/services/spread-reactive.service';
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
import { EASpreadPadMasterPanelComponent } from './ea-spread-pad-master-panel.component';

/** Gaps round 2: the master switch is shown to `ea.read`; changing it needs `access.operator`. */
describe('EASpreadPadMasterPanelComponent — ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) =>
    renderEa(EASpreadPadMasterPanelComponent, {
      permissions,
      providers: [
        { provide: SpreadReactiveService, useValue: { getConfig: () => of({ padEnabled: true }) } },
        { provide: EAInstancesService, useValue: { list: () => ok([]) } },
        { provide: AuditTrailService, useValue: {} },
      ],
    });

  it('shows an ea.read viewer the engine-wide switch as a value, with no checkbox and no Save', async () => {
    const { host } = await render(EA_READ_ONLY);
    expect(facts(host, 'spread-pad-master')).toEqual({ 'Spread padding (engine-wide)': 'On' });
    expect(formControls(host)).toHaveLength(0);
    expect(buttons(host, /Save|Revert/)).toHaveLength(0);
    expect(readOnlyNote(host, 'spread-pad-master')?.textContent).toContain(
      'Read only: changing this setting needs',
    );
  });

  it('keeps the switch and Save for an operator', async () => {
    const { host } = await render(EA_OPERATOR);
    expect(host.querySelector('input[type="checkbox"]')).not.toBeNull();
    expect(buttons(host, /^Save$/)).toHaveLength(1);
    expect(readOnlyNote(host, 'spread-pad-master')).toBeNull();
  });
});
