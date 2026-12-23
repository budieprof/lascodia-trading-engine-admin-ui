import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import {
  EA_OPERATOR,
  EA_READ_ONLY,
  buttons,
  readOnlyNote,
  renderEa,
} from '../testing/ea-access.testing';
import { EaActionDialogComponent } from './ea-action-dialog.component';

/** Gaps round 2: every action this dialog confirms is an EA write; an ea.read viewer never gets Confirm. */
describe('EaActionDialogComponent — ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) =>
    renderEa(EaActionDialogComponent, {
      permissions,
      inputs: { open: true, title: 'Restart the terminal?', confirmLabel: 'Restart terminal' },
    });

  it('shows an ea.read viewer the question and Cancel only, with the read-only line', async () => {
    const { host } = await render(EA_READ_ONLY);
    expect(host.textContent).toContain('Restart the terminal?');
    expect(buttons(host, /Restart terminal/)).toHaveLength(0);
    expect(buttons(host, /Cancel/)).toHaveLength(1);
    expect(host.querySelector('textarea')).toBeNull();
    expect(readOnlyNote(host, 'action-dialog')?.textContent).toContain(
      'Read only: changing the EA needs',
    );
  });

  it('keeps the reason and Confirm for an operator', async () => {
    const { host } = await render(EA_OPERATOR);
    expect(buttons(host, /Restart terminal/)).toHaveLength(1);
    expect(host.querySelector('textarea')).not.toBeNull();
    expect(readOnlyNote(host, 'action-dialog')).toBeNull();
  });
});
