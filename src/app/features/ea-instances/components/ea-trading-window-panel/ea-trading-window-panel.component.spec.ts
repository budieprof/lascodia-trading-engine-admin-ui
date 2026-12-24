import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import type { TradingWindowConfig } from '@core/api/api.types';
import { EAFleetService } from '@core/services/ea-fleet.service';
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
import { EATradingWindowPanelComponent } from './ea-trading-window-panel.component';

const POLICY: TradingWindowConfig = {
  enabled: true,
  startUtc: '22:00',
  endUtc: '06:00',
  days: ['Mon', 'Tue', 'Wed'],
  flattenOnExit: false,
};

/** Gaps round 2: the policy is read on `ea.read`; the full-replace PUT needs `access.operator`. */
describe('EATradingWindowPanelComponent — ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) =>
    renderEa(EATradingWindowPanelComponent, {
      permissions,
      providers: [{ provide: EAFleetService, useValue: { getTradingWindow: () => ok(POLICY) } }],
    });

  it('shows an ea.read viewer the loaded policy as values, with no field and no Save', async () => {
    const { host } = await render(EA_READ_ONLY);
    expect(host.querySelector('.status-pill')?.textContent).toContain('ENFORCED');
    expect(facts(host, 'trading-window')).toEqual({
      'Trading window': 'On',
      'Flatten at exit': 'Off',
      'Start (UTC)': '22:00',
      'End (UTC)': '06:00',
      'Active days': 'Mon, Tue, Wed',
    });
    expect(formControls(host)).toHaveLength(0);
    expect(buttons(host, /Save/)).toHaveLength(0);
    expect(readOnlyNote(host, 'trading-window')?.textContent).toContain(
      'Read only: changing the trading window needs',
    );
  });

  it('keeps the form and Save for an operator', async () => {
    const { host } = await render(EA_OPERATOR);
    expect(host.querySelectorAll('input[type="time"]')).toHaveLength(2);
    expect(buttons(host, /^Save$/)).toHaveLength(1);
    expect(readOnlyNote(host, 'trading-window')).toBeNull();
  });
});
