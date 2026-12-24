import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import type { EATerminalDto } from '@core/api/ea-selfheal.types';
import { EAAdminService } from '@core/services/ea-admin.service';
import { SecurityApiService } from '@features/security/security-api.service';
import {
  EA_OPERATOR,
  EA_READ_ONLY,
  buttons,
  ok,
  readOnlyNote,
  renderEa,
} from '../testing/ea-access.testing';
import { EaOpsService } from './ea-ops.service';
import { EaTerminalCardComponent } from './ea-terminal-card.component';

const TERMINAL = {
  daemonId: 2,
  daemonHostId: 'mac2',
  daemonName: 'mac2',
  daemonOnline: true,
  daemonLastSeenAt: null,
  installId: 'inst-1',
  installName: 'Exness Real9',
  desiredState: 'Running',
  autoHeal: true,
  instanceAutoHeal: true,
  installAutoHeal: true,
  desiredStateChangedAt: null,
  desiredStateChangedBy: null,
  desiredStateReason: null,
  runtime: null,
  runtimeUpdatedAt: null,
  beacon: null,
  linkedBy: 'beacon',
  latestRelease: null,
  eaBinaryIsLatest: null,
} as EATerminalDto;

/** Gaps round 2: the terminal's state is `ea.read`; start / stop / restart / auto-heal / recovery / clean-up / deploy are writes. */
describe('EaTerminalCardComponent — ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) =>
    renderEa(EaTerminalCardComponent, {
      permissions,
      providers: [
        { provide: EAAdminService, useValue: { getTerminal: () => ok(TERMINAL) } },
        { provide: SecurityApiService, useValue: {} },
        EaOpsService,
      ],
      inputs: { instanceId: 'ea-7' },
    });

  it('shows an ea.read viewer the terminal, with no action and the read-only line', async () => {
    const { host } = await render(EA_READ_ONLY);
    expect(host.textContent).toContain('Online');
    expect(host.textContent).toContain('Exness Real9');
    expect(host.querySelector('.actions')).toBeNull();
    expect(
      buttons(host, /terminal|auto-heal|Force recovery|Clean up old files|Update EA/),
    ).toHaveLength(0);
    expect(readOnlyNote(host, 'terminal-card')?.textContent).toContain(
      'Read only: changing the terminal needs',
    );
  });

  it('keeps the terminal controls for an operator', async () => {
    const { host } = await render(EA_OPERATOR);
    expect(buttons(host, /Restart terminal/)).toHaveLength(1);
    expect(buttons(host, /Turn auto-heal off/)).toHaveLength(1);
    expect(readOnlyNote(host, 'terminal-card')).toBeNull();
  });
});
