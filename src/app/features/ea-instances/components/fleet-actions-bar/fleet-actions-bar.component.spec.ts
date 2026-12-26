import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NotificationService } from '@core/notifications/notification.service';
import { EAAdminService } from '@core/services/ea-admin.service';
import { EA_OPERATOR, EA_READ_ONLY, readOnlyNote, renderEa } from '../../testing/ea-access.testing';
import { FleetActionsBarComponent } from './fleet-actions-bar.component';

/** Gaps round 2: the fleet page opens on `ea.read`; every fleet action is a write (`access.operator`). */
describe('FleetActionsBarComponent — ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) =>
    renderEa(FleetActionsBarComponent, {
      permissions,
      providers: [{ provide: EAAdminService, useValue: {} }],
    });

  it('shows an ea.read viewer the fleet scope and the read-only line, with no action and no menu', async () => {
    const { host } = await render(EA_READ_ONLY);
    expect(host.textContent).toContain('Fleet ops');
    expect(host.textContent).toContain('Targets every live instance');
    expect(host.querySelectorAll('button.action')).toHaveLength(0);
    expect(host.querySelector('ui-dropdown-menu')).toBeNull();
    const note = readOnlyNote(host, 'fleet-actions');
    expect(note?.textContent).toContain('Read only: changing the fleet needs');
    expect(note?.querySelector('code')?.textContent).toBe('access.operator');
  });

  it('keeps every fleet action for an operator', async () => {
    const { host } = await render(EA_OPERATOR);
    expect(host.querySelectorAll('button.action').length).toBeGreaterThan(0);
    expect(host.querySelector('ui-dropdown-menu')).not.toBeNull();
    expect(readOnlyNote(host, 'fleet-actions')).toBeNull();
  });
});

/** A fleet flatten only queues commands: nothing the bar says may read as "closed". */
describe('FleetActionsBarComponent — what a fleet flatten says', () => {
  afterEach(() => TestBed.resetTestingModule());

  interface Drive {
    currentKey: { set(k: string): void };
    reason: string;
    confirmWord: string;
    killClosePositions: boolean;
    confirm(): void;
  }

  async function run(key: 'flatten' | 'killSwitch', answer: unknown, closePositions = true) {
    const notify = {
      success: vi.fn(),
      error: vi.fn(),
      sticky: vi.fn(),
      stickyError: vi.fn(),
    };
    const call = vi.fn(() => answer);
    const { fixture } = await renderEa(FleetActionsBarComponent, {
      permissions: EA_OPERATOR,
      providers: [
        { provide: EAAdminService, useValue: { fleetFlatten: call, fleetKillSwitch: call } },
        { provide: NotificationService, useValue: notify },
      ],
    });
    const c = fixture.componentInstance as unknown as Drive;
    c.currentKey.set(key);
    c.reason = 'news';
    c.confirmWord = 'FLEET';
    c.killClosePositions = closePositions;
    c.confirm();
    expect(call).toHaveBeenCalledTimes(1);
    return notify;
  }
  const answered = (queued: number, targeted: number) =>
    of({ status: true, data: { queued, targeted }, message: 'ok', responseCode: '00' });

  it('says queued is not closed when every instance took it', async () => {
    const notify = await run('flatten', answered(3, 3));
    expect(notify.sticky).toHaveBeenCalledWith(
      'warning',
      expect.stringContaining('Queued is not closed'),
    );
    expect(notify.stickyError).not.toHaveBeenCalled();
  });

  it('0 of 0: nothing to close, nothing sent, and no success', async () => {
    const notify = await run('flatten', answered(0, 0));
    expect(notify.sticky).toHaveBeenCalledWith(
      'warning',
      expect.stringContaining('there was nothing to close'),
    );
    expect(notify.success).not.toHaveBeenCalled();
  });

  it('keeps an error on screen when some instances were not reached', async () => {
    const notify = await run('flatten', answered(2, 3));
    expect(notify.stickyError).toHaveBeenCalledWith(
      expect.stringContaining('queued for 2 of 3 live instance(s). The others were NOT asked'),
    );
    expect(notify.success).not.toHaveBeenCalled();
  });

  it('a lost answer is unknown', async () => {
    const notify = await run(
      'killSwitch',
      throwError(() => ({ status: 0 })),
    );
    expect(notify.stickyError).toHaveBeenCalledWith(
      expect.stringContaining('did not confirm the flatten of the fleet'),
    );
  });

  it('a halt-only kill switch says what it said before', async () => {
    const notify = await run('killSwitch', answered(3, 3), false);
    expect(notify.success).toHaveBeenCalledWith(
      'Fleet killSwitch: queued for 3 of 3 live instance(s).',
    );
  });
});
