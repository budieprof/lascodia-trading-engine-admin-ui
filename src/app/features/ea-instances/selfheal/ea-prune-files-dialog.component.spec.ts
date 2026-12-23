import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EAAdminService } from '@core/services/ea-admin.service';
import { EA_OPERATOR, EA_READ_ONLY, buttons, renderEa } from '../testing/ea-access.testing';
import { EaOpsService } from './ea-ops.service';
import { EaPruneFilesDialogComponent } from './ea-prune-files-dialog.component';

/** Gaps round 2: even the dry run is a host job (POST prune-files, `access.operator`). */
describe('EaPruneFilesDialogComponent — ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = async (permissions: readonly string[]) => {
    const pruneFiles = vi.fn(() =>
      of({ status: false, message: 'refused in the spec', data: null }),
    );
    const r = await renderEa(EaPruneFilesDialogComponent, {
      permissions,
      providers: [{ provide: EAAdminService, useValue: { pruneFiles } }, EaOpsService],
      inputs: { instanceId: 'ea-7', open: true },
    });
    return { ...r, pruneFiles };
  };

  it('never opens and never asks the host for an ea.read viewer', async () => {
    const { host, pruneFiles } = await render(EA_READ_ONLY);
    expect(pruneFiles).not.toHaveBeenCalled();
    expect(host.querySelector('.box')).toBeNull();
    expect(buttons(host, /Delete|Check again|Close/)).toHaveLength(0);
  });

  it('starts the dry run for an operator', async () => {
    const { host, pruneFiles } = await render(EA_OPERATOR);
    expect(pruneFiles).toHaveBeenCalledWith('ea-7', { dryRun: true });
    expect(host.querySelector('.box')).not.toBeNull();
  });
});
