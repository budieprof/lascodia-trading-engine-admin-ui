import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import type { EaConfigProfile } from '@core/api/api.types';
import { EAAdminService } from '@core/services/ea-admin.service';
import {
  EA_OPERATOR,
  EA_READ_ONLY,
  buttons,
  ok,
  readOnlyNote,
  renderEa,
} from '../../testing/ea-access.testing';
import { EaConfigProfilePanelComponent } from './ea-config-profile-panel.component';

const PROFILE: EaConfigProfile = {
  id: 4,
  name: 'reference-unrestricted',
  description: 'The house reference.',
  configJson: '{"maxPosPerSymbol":3,"maxLotPerOrder":1.5,"maxSpreadPoints":40}',
  fieldCount: 3,
  capturedFromInstanceId: 'ea-1',
  createdAt: '2026-12-01T10:00:00Z',
  appliedCount: 2,
  lastAppliedAt: '2026-12-20T09:00:00Z',
};

/** Gaps round 2: listing profiles is `ea.read`; apply / delete / capture need `access.operator`. */
describe('EaConfigProfilePanelComponent — ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) =>
    renderEa(EaConfigProfilePanelComponent, {
      permissions,
      providers: [
        { provide: EAAdminService, useValue: { listConfigProfiles: () => ok([PROFILE]) } },
      ],
      inputs: { instanceId: 'ea-7' },
    });

  it('shows an ea.read viewer the profiles and their settings, with no apply, delete or capture', async () => {
    const { host } = await render(EA_READ_ONLY);
    expect(host.textContent).toContain('reference-unrestricted');
    expect(host.textContent).toContain('The house reference.');
    expect(host.querySelector('details.json pre')?.textContent).toContain('"maxPosPerSymbol": 3');
    expect(buttons(host, /Apply to this instance|Delete profile|Capture as profile/)).toHaveLength(
      0,
    );
    expect(host.querySelector('form.capture')).toBeNull();
    expect(host.textContent).not.toContain('live risk-limit change');
    expect(readOnlyNote(host, 'config-profiles')?.textContent).toContain(
      'Read only: changing the profiles needs',
    );
  });

  it('keeps apply, delete and capture for an operator', async () => {
    const { host } = await render(EA_OPERATOR);
    expect(buttons(host, /Apply to this instance/)).toHaveLength(1);
    expect(buttons(host, /Delete profile/)).toHaveLength(1);
    expect(host.querySelector('form.capture')).not.toBeNull();
    expect(readOnlyNote(host, 'config-profiles')).toBeNull();
  });
});
