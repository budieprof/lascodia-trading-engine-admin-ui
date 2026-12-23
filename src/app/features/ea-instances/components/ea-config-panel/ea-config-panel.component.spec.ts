import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import type { EAConfigInputs } from '@core/api/api.types';
import { CurrencyPairsService } from '@core/services/currency-pairs.service';
import { EAAdminService } from '@core/services/ea-admin.service';
import {
  EA_OPERATOR,
  EA_READ_ONLY,
  buttons,
  formControls,
  ok,
  readOnlyNote,
  renderEa,
} from '../../testing/ea-access.testing';
import { EAConfigPanelComponent } from './ea-config-panel.component';

const INPUTS = {
  symbols: 'EURUSD,GBPUSD',
  maxPosPerSymbol: 3,
  maxLotPerOrder: 1.5,
} as unknown as EAConfigInputs;

/** Gaps round 2: the settings are read on `ea.read`; every push / SetInputs needs `access.operator`. */
describe('EAConfigPanelComponent — ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) =>
    renderEa(EAConfigPanelComponent, {
      permissions,
      providers: [
        { provide: EAAdminService, useValue: { listFleet: () => ok([]) } },
        { provide: CurrencyPairsService, useValue: { list: () => ok({ data: [] }) } },
      ],
      inputs: { instanceId: 'ea-7', inputs: INPUTS },
    });

  it('shows an ea.read viewer every live setting as its value, with no control and no push', async () => {
    const { host } = await render(EA_READ_ONLY);
    expect(readOnlyNote(host, 'config')?.textContent).toContain(
      "Read only: changing this EA's settings needs",
    );
    const values = Array.from(host.querySelectorAll('[data-testid="ea-config-ro-value"]')).map(
      (v) => v.textContent?.trim(),
    );
    expect(values).toContain('3 positions');
    expect(values).toContain('1.5 lots');
    expect(values).toContain('EURUSD, GBPUSD');
    const groups = host.querySelector('.groups') as HTMLElement;
    expect(formControls(host, groups)).toHaveLength(0);
    expect(groups.querySelectorAll('.switch, .stp, .btn-save, app-ea-symbol-picker')).toHaveLength(
      0,
    );
    expect(buttons(host, /Review & push|No changes|Discard|Switch off the gate/)).toHaveLength(0);
    // Finding a setting is a read: the search stays.
    expect(host.querySelector('input[aria-label="Find a setting"]')).not.toBeNull();
  });

  it('shows the restart settings as values, with no Apply & restart', async () => {
    const { host, render: rerender } = await render(EA_READ_ONLY);
    buttons(host, /Restart settings/)[0].click();
    await rerender();
    expect(
      host.querySelectorAll('[data-testid="ea-config-ro-restart-value"]').length,
    ).toBeGreaterThan(0);
    expect(formControls(host, host.querySelector('.groups') as HTMLElement)).toHaveLength(0);
    expect(host.querySelector('.ro-foot')).toBeNull();
    expect(buttons(host, /Apply & restart/)).toHaveLength(0);
  });

  it('keeps the editors, Review & push and Apply & restart for an operator', async () => {
    const { host, render: rerender } = await render(EA_OPERATOR);
    expect(readOnlyNote(host, 'config')).toBeNull();
    expect(host.querySelectorAll('[data-testid="ea-config-ro-value"]')).toHaveLength(0);
    expect(formControls(host, host.querySelector('.groups') as HTMLElement).length).toBeGreaterThan(
      0,
    );
    expect(buttons(host, /No changes/)).toHaveLength(1);
    buttons(host, /Restart settings/)[0].click();
    await rerender();
    expect(host.querySelector('.ro-foot')).not.toBeNull();
    expect(buttons(host, /Apply & restart/)).toHaveLength(1);
  });
});
