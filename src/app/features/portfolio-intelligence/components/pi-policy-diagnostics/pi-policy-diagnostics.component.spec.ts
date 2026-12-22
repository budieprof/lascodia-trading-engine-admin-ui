import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiPolicyDiagnosticsComponent } from './pi-policy-diagnostics.component';
import { POLICY_SOURCE, fixtureDiagnostics } from '../../testing/pi-author-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';
import type { PolicyDiagnostic } from '../../types/pi-author.types';

describe('PiPolicyDiagnosticsComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiPolicyDiagnosticsComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('shows code, path, line and column; a click jumps; unsafe rules are named', async () => {
    const src = POLICY_SOURCE.replace('"priority"', '"orderTicket": 1,\n  "priority"');
    s = setupPi(PiPolicyDiagnosticsComponent, { inputs: { diagnostics: fixtureDiagnostics(src) } });
    const jumps: PolicyDiagnostic[] = [];
    s.fixture.componentInstance.jump.subscribe((d) => jumps.push(d));
    await s.render();
    const row = s.q('pi-diag-policy.forbidden.orderPlacement') as HTMLButtonElement;
    expect(row.textContent).toContain('$.orderTicket');
    expect(row.textContent).toMatch(/line \d+, column \d+/);
    expect(s.q('pi-diag-unsafe-policy.forbidden.orderPlacement')!.textContent).toContain(
      'order placement',
    );
    row.click();
    expect(jumps[0].code).toBe('policy.forbidden.orderPlacement');
  });

  it('says so when the engine found nothing', async () => {
    s = setupPi(PiPolicyDiagnosticsComponent, { inputs: { diagnostics: [] } });
    await s.render();
    expect(s.q('pi-diag-none')).not.toBeNull();
  });
});
