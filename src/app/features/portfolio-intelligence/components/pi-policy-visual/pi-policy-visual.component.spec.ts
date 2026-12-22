import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiPolicyVisualComponent } from './pi-policy-visual.component';
import { POLICY_SOURCE, fixtureVisual } from '../../testing/pi-author-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';
import type { PolicyVisualEdit } from '../../types/pi-author.types';

describe('PiPolicyVisualComponent (visual editor from the engine model)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiPolicyVisualComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  function mount(disabled = false) {
    s = setupPi(PiPolicyVisualComponent, {
      inputs: { model: fixtureVisual(POLICY_SOURCE), disabled },
    });
    const edits: PolicyVisualEdit[] = [];
    s.fixture.componentInstance.edit.subscribe((e) => edits.push(e));
    return { s, edits };
  }

  it('renders one form per node, absent sections dashed with an Add, and source-only nodes read-only', async () => {
    const { s } = mount();
    await s.render();
    expect(s.q('pi-vis-node-caps')).not.toBeNull();
    expect(s.q('pi-vis-add-section-sizing')).not.toBeNull();
    const only = s.q('pi-vis-source-only-source-layout')!;
    expect(only.textContent).toContain('annotation');
    expect(only.querySelector('input, select, textarea')).toBeNull();
  });

  it('emits set / unset / add / rename / remove edits — never text', async () => {
    const { s, edits } = mount();
    await s.render();
    const f = s.q('pi-vis-f-caps-maxConcurrentPositions') as HTMLInputElement;
    f.value = '4';
    f.dispatchEvent(new Event('change'));
    (s.q('pi-vis-unset-caps-maxOpenRiskPct') as HTMLButtonElement).click();
    (s.q('pi-vis-add-section-sizing') as HTMLButtonElement).click();
    const key = s.q('pi-vis-add-key-reserves') as HTMLInputElement;
    key.value = 'cushion';
    (s.q('pi-vis-add-reserves') as HTMLButtonElement).click();
    const rn = s.q('pi-vis-rename-input-reserves-reserve-1') as HTMLInputElement;
    rn.value = 'buffer2';
    (s.q('pi-vis-rename-reserves-reserve-1') as HTMLButtonElement).click();
    (s.q('pi-vis-remove-reserves-reserve-1') as HTMLButtonElement).click();
    expect(edits).toEqual([
      { op: 'set', nodeId: 'caps', field: 'maxConcurrentPositions', value: 4 },
      { op: 'unset', nodeId: 'caps', field: 'maxOpenRiskPct' },
      { op: 'add', nodeId: 'document', field: 'sizing', value: {} },
      { op: 'add', nodeId: 'reserves', key: 'cushion', value: {} },
      { op: 'rename', nodeId: 'reserves/reserve-1', newKey: 'buffer2' },
      { op: 'remove', nodeId: 'reserves/reserve-1' },
    ]);
  });

  it('checks inputs before sending: out of bounds and bad keys emit nothing', async () => {
    const { s, edits } = mount();
    await s.render();
    const f = s.q('pi-vis-f-caps-maxConcurrentPositions') as HTMLInputElement;
    f.value = '500';
    f.dispatchEvent(new Event('change'));
    const key = s.q('pi-vis-add-key-reserves') as HTMLInputElement;
    key.value = 'buffer';
    (s.q('pi-vis-add-reserves') as HTMLButtonElement).click();
    await s.render();
    expect(edits).toEqual([]);
    expect(s.q('pi-vis-ferr-caps-maxConcurrentPositions')!.textContent).toContain('at most 200');
  });

  it('read-only when disabled (a frozen policy, a past revision)', async () => {
    const { s } = mount(true);
    await s.render();
    expect((s.q('pi-vis-f-caps-maxConcurrentPositions') as HTMLInputElement).disabled).toBe(true);
    expect(s.q('pi-vis-remove-reserves-reserve-1')).toBeNull();
    expect(s.q('pi-vis-add-reserves')).toBeNull();
  });
});
