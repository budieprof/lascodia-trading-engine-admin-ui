import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NotificationService } from '@core/notifications/notification.service';
import { EAAdminService } from '@core/services/ea-admin.service';
import { EaOpsService } from '../../selfheal/ea-ops.service';
import { EA_OPERATOR, EA_READ_ONLY, readOnlyNote, renderEa } from '../../testing/ea-access.testing';
import { EAControlPanelComponent } from './ea-control-panel.component';

/** Gaps round 2: every operator control queues a command (`access.operator`); `ea.read` sees none. */
describe('EAControlPanelComponent — ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) =>
    renderEa(EAControlPanelComponent, {
      permissions,
      providers: [{ provide: EAAdminService, useValue: {} }, EaOpsService],
      inputs: { instanceId: 'ea-7' },
    });

  it('shows an ea.read viewer the panel and the read-only line, with no command card', async () => {
    const { host } = await render(EA_READ_ONLY);
    expect(host.textContent).toContain('Operator controls');
    expect(host.querySelectorAll('button.action')).toHaveLength(0);
    expect(host.querySelector('.group-title')).toBeNull();
    expect(readOnlyNote(host, 'control-panel')?.textContent).toContain(
      'Read only: changing the EA needs',
    );
  });

  it('keeps the safety and maintenance commands for an operator', async () => {
    const { host } = await render(EA_OPERATOR);
    const titles = Array.from(host.querySelectorAll('.group-title')).map((h) =>
      h.textContent?.trim(),
    );
    expect(titles).toEqual(['Safety', 'Maintenance']);
    expect(host.querySelectorAll('button.action').length).toBeGreaterThan(0);
    expect(readOnlyNote(host, 'control-panel')).toBeNull();
  });
});

/** The EA is asked to close; the panel never says it did. */
describe('EAControlPanelComponent — what a flatten says', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function flatten(answer: unknown, tracked: boolean) {
    const notify = {
      success: vi.fn(),
      info: vi.fn(),
      error: vi.fn(),
      sticky: vi.fn(),
      stickyError: vi.fn(),
    };
    const ops = { trackCommand: vi.fn() };
    const { fixture } = await renderEa(EAControlPanelComponent, {
      permissions: EA_OPERATOR,
      providers: [
        { provide: EAAdminService, useValue: { flatten: () => answer } },
        { provide: EaOpsService, useValue: tracked ? ops : null },
        { provide: NotificationService, useValue: notify },
      ],
      inputs: { instanceId: 'ea-7' },
    });
    const c = fixture.componentInstance as unknown as {
      currentKey: { set(k: string): void };
      reason: string;
      confirmWord: string;
      canConfirm(): boolean;
      confirm(): void;
    };
    c.currentKey.set('flatten');
    c.reason = 'news';
    c.canConfirm = () => true;
    c.confirm();
    return { notify, ops };
  }
  const queued = of({ status: true, data: { commandId: 5 }, message: 'ok', responseCode: '00' });

  it('tracked: sent, and queued is not closed', async () => {
    const { notify, ops } = await flatten(queued, true);
    expect(ops.trackCommand).toHaveBeenCalledWith('ea-7', 5, 'Flatten positions');
    expect(notify.sticky).toHaveBeenCalledWith(
      'warning',
      expect.stringContaining('Queued is not closed'),
    );
  });

  it('untracked: close requests sent', async () => {
    const { notify } = await flatten(queued, false);
    expect(notify.sticky).toHaveBeenCalledWith(
      'warning',
      expect.stringContaining('Flatten of EA ea-7: close requests sent'),
    );
  });

  it('a lost answer stays on screen as unknown', async () => {
    const { notify } = await flatten(
      throwError(() => ({ status: 504 })),
      true,
    );
    expect(notify.stickyError).toHaveBeenCalledWith(expect.stringContaining('did not confirm'));
    expect(notify.error).not.toHaveBeenCalled();
  });
});
