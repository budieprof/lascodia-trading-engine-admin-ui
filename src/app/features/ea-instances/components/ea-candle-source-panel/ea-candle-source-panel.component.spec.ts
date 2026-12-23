import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { Permission } from '@core/auth/permissions.generated';
import type { CandleStreamSource } from '@core/api/api.types';
import { ConfigService } from '@core/services/config.service';
import { EAAdminService } from '@core/services/ea-admin.service';
import {
  EA_OPERATOR,
  EA_READ_ONLY,
  buttons,
  ok,
  readOnlyNote,
  renderEa,
} from '../../testing/ea-access.testing';
import { EACandleSourcePanelComponent } from './ea-candle-source-panel.component';

const SOURCE: CandleStreamSource = {
  globalInstanceId: 'ea-1',
  perSymbol: [{ symbol: 'XAUUSD', instanceId: 'ea-9' }],
  fleet: [
    {
      instanceId: 'ea-1',
      accountId: 3,
      accountName: 'Real9',
      brokerName: 'Exness',
      status: 0,
      chartSymbol: 'EURUSD',
      symbols: 'EURUSD',
      lastHeartbeat: null,
    },
  ],
};

/**
 * Gaps round 2: the designation is read on `ea.read`; a change needs `platform.data.manage` (its own key) AND
 * `access.operator` (every EA write).
 */
describe('EACandleSourcePanelComponent — ea.read, operator and platform.data.manage', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) =>
    renderEa(EACandleSourcePanelComponent, {
      permissions,
      providers: [
        { provide: EAAdminService, useValue: { getCandleSource: () => ok(SOURCE) } },
        { provide: ConfigService, useValue: { getHistory: () => ok([]) } },
      ],
    });

  it('shows an ea.read viewer the designations as text, with no control and the EA read-only line', async () => {
    const { host } = await render(EA_READ_ONLY);
    expect(host.querySelector('[data-testid="csp-ro-global"]')?.textContent).toContain('ea-1');
    expect(host.querySelector('[data-testid="csp-ro-override"]')?.textContent).toContain('ea-9');
    expect(host.querySelector('.csp-sym')?.textContent).toContain('XAUUSD');
    expect(host.querySelectorAll('select')).toHaveLength(0);
    expect(buttons(host, /Add override|✕/)).toHaveLength(0);
    expect(readOnlyNote(host, 'candle-source')?.textContent).toContain(
      'Read only: changing the candle source needs',
    );
    expect(host.querySelector('[data-testid="csp-readonly"]')).toBeNull();
  });

  it('keeps its own platform.data.manage line for an operator without that key', async () => {
    const { host } = await render(EA_OPERATOR);
    expect(host.querySelectorAll('select')).toHaveLength(0);
    expect(readOnlyNote(host, 'candle-source')).toBeNull();
    expect(host.querySelector('[data-testid="csp-readonly"]')?.textContent).toContain(
      'platform.data.manage',
    );
  });

  it('offers every control to an operator holding platform.data.manage', async () => {
    const { host } = await render([...EA_OPERATOR, Permission.PlatformDataManage]);
    expect(host.querySelectorAll('select').length).toBeGreaterThanOrEqual(2);
    expect(buttons(host, /Add override/)).toHaveLength(1);
    expect(host.querySelector('[data-testid="csp-readonly"]')).toBeNull();
    expect(readOnlyNote(host, 'candle-source')).toBeNull();
  });
});
