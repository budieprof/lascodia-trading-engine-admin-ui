import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiReplayPageComponent } from './ei-replay.component';
import { EI_URL, eiReplay } from '../../testing/execution-fixtures';

describe('EiReplayPageComponent (cost-only replay, writes nothing)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiReplayPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('says it is a dry run; validates in place; posts the body; checks the decomposition exactly', async () => {
    s = setupPi(EiReplayPageComponent, { permissions: ['smx.read'] });
    await s.render();
    expect(s.q('ei-rp-dry-run')!.textContent).toContain('writes nothing');
    s.q('ei-rp-run')!.click();
    await s.render();
    expect(s.el.textContent).toContain('symbol is required.');
    typeInto(s.q('ei-rp-strategy'), '42');
    typeInto(s.q('ei-rp-symbol'), 'eurusd');
    await s.render();
    s.q('ei-rp-run')!.click();
    await s.render();
    const post = s.http.expectOne(
      (r) => r.method === 'POST' && r.url === `${EI_URL}/replays/cost-assumptions`,
    );
    expect(post.request.body).toEqual({
      strategyId: 42,
      symbol: 'EURUSD',
      from: null,
      to: null,
      earlierBacktestRunId: null,
      updatedBacktestRunId: null,
      asOf: null,
    });
    post.flush(ok(eiReplay()));
    await s.render();
    expect(s.q('ei-rp-sides')!.textContent).toContain('Realised execution costs');
    expect(s.q('ei-rp-delta-Commission')!.textContent).toContain('0.04');
    expect(s.q('ei-rp-check')!.textContent).toContain('decomposed exactly');
    expect(s.q('ei-rp-check')!.textContent).toContain('-0.12');
  });

  it('nothing to replay (-14) is its own state in the engine’s words', async () => {
    s = setupPi(EiReplayPageComponent, {
      permissions: ['smx.read'],
      query: { strategyId: '42', symbol: 'EURUSD' },
    });
    await s.render();
    s.q('ei-rp-run')!.click();
    await s.render();
    s.http.expectOne((r) => r.method === 'POST').flush(refused('Nothing to replay', '-14'));
    await s.render();
    expect(s.q('rs-panel-notFound')!.textContent).toContain('Nothing to replay');
  });
});
