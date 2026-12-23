import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EAAdminService } from '@core/services/ea-admin.service';
import {
  EA_OPERATOR,
  EA_READ_ONLY,
  buttons,
  readOnlyNote,
  renderEa,
} from '../testing/ea-access.testing';
import { EaHostLogsComponent } from './ea-host-logs.component';
import { EaOpsService } from './ea-ops.service';

/** Gaps round 2: a host-log read is a TailLog job on the host (POST host-logs, `access.operator`). */
describe('EaHostLogsComponent — ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) => {
    const requestHostLogs = vi.fn();
    return renderEa(EaHostLogsComponent, {
      permissions,
      providers: [{ provide: EAAdminService, useValue: { requestHostLogs } }, EaOpsService],
      inputs: { instanceId: 'ea-7' },
    }).then((r) => ({ ...r, requestHostLogs }));
  };

  it('shows an ea.read viewer the panel and the read-only line, with no Fetch and no picker', async () => {
    const { host, requestHostLogs } = await render(EA_READ_ONLY);
    expect(host.textContent).toContain('Host logs');
    expect(host.querySelector('.controls')).toBeNull();
    expect(buttons(host, /Fetch|Refresh|EA log|Terminal journal/)).toHaveLength(0);
    expect(readOnlyNote(host, 'host-logs')?.textContent).toContain(
      'Read only: changing the host (reading a log runs a job there) needs',
    );
    expect(requestHostLogs).not.toHaveBeenCalled();
  });

  it('keeps the log picker and Fetch for an operator', async () => {
    const { host } = await render(EA_OPERATOR);
    expect(host.querySelector('.controls')).not.toBeNull();
    expect(buttons(host, /^Fetch$/)).toHaveLength(1);
    expect(readOnlyNote(host, 'host-logs')).toBeNull();
  });
});
