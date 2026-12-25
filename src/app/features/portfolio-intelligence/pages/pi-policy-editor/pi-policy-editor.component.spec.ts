import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';

import { appStorage } from '@core/storage/app-storage';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { clearDraft } from '../../model/pi-author';
import type { TestRequest } from '@angular/common/http/testing';

import { PiPolicyEditorPageComponent } from './pi-policy-editor.component';
import { PI_URL, ok, refused, settle } from '../../testing/pi-fixtures';
import {
  POLICY_SOURCE,
  fixtureApplyVisual,
  fixtureValidate,
  piPolicy,
  piRevisions,
  piSaveResult,
} from '../../testing/pi-author-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';
import type {
  PolicyVisualApplyRequest,
  PolicyValidationRequest,
} from '../../types/pi-author.types';

function route(
  params: Record<string, string>,
  query: Record<string, string> = {},
  data: Record<string, unknown> = {},
) {
  const q = new BehaviorSubject(convertToParamMap(query));
  return {
    provide: ActivatedRoute,
    useValue: {
      snapshot: {
        paramMap: convertToParamMap(params),
        queryParamMap: convertToParamMap(query),
        data,
      },
      queryParamMap: q.asObservable(),
    },
  };
}

describe('PiPolicyEditorPageComponent (policy workspace)', () => {
  beforeAll(async () => resolveJitResources());
  beforeEach(() => {
    clearDraft(appStorage, 41);
    clearDraft(appStorage, 'new');
  });
  let s: PiSetup<PiPolicyEditorPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  const answerValidate = (req: TestRequest) => {
    const b = req.request.body as PolicyValidationRequest;
    req.flush(ok(fixtureValidate(b.source, b.registry ?? null, b.againstPolicyId ?? null)));
  };

  async function open(permissions = ['portfolio.read', 'portfolio.manage']) {
    s = setupPi(PiPolicyEditorPageComponent, { permissions, providers: [route({ id: '41' })] });
    s.http.expectOne(`${PI_URL}/policies/41`).flush(ok(piPolicy()));
    await settle();
    answerValidate(s.http.expectOne(`${PI_URL}/policies/validate`));
    await s.render();
    s.http
      .match((r) => r.url.startsWith(`${PI_URL}/policies/41/revisions`))
      .forEach((r) => r.flush(ok(piRevisions())));
    await s.render();
    return s;
  }

  it('shows the source, the visual model, the never-live statement and the revisions', async () => {
    const t = await open();
    expect((t.q('pi-pol-source') as HTMLTextAreaElement).value).toBe(POLICY_SOURCE);
    expect(t.q('pi-pol-never-live')!.textContent).toContain('never changes the live account');
    expect(t.q('pi-vis-node-caps')).not.toBeNull();
    expect(t.q('pi-vis-source-only-source-layout')!.textContent).toContain(
      '"$layout": { "x": 10 }',
    );
    expect(t.q('pi-rev-table')!.textContent).toContain('v2');
    // Revision authors (contract §11): the display name when the engine sends one, else the raw author; the raw actor
    // stays in the title.
    expect(t.q('pi-rev-author-2')!.textContent).toContain('Ada Lovelace');
    expect(t.q('pi-rev-author-2')!.getAttribute('title')).toBe('Person:1');
    expect(t.q('pi-rev-author-1')!.textContent).toContain('person #1');
    expect(t.q('pi-pol-save')).not.toBeNull();
  });

  it('a visual edit is ONE splice, adopted only after the round trip is proven; the registry goes back', async () => {
    const t = await open();
    const input = t.q('pi-vis-f-caps-maxConcurrentPositions') as HTMLInputElement;
    input.value = '4';
    input.dispatchEvent(new Event('change'));
    const req = t.http.expectOne(`${PI_URL}/policies/visual`);
    const body = req.request.body as PolicyVisualApplyRequest;
    expect(body.edits).toEqual([
      { op: 'set', nodeId: 'caps', field: 'maxConcurrentPositions', value: 4 },
    ]);
    expect(body.registry).not.toBeNull();
    req.flush(ok(fixtureApplyVisual(body.source, body.edits, body.registry ?? null)));
    await settle();
    answerValidate(t.http.expectOne(`${PI_URL}/policies/validate`));
    await t.render();
    const text = (t.q('pi-pol-source') as HTMLTextAreaElement).value;
    expect(text).toBe(
      POLICY_SOURCE.replace('"maxConcurrentPositions": 5', '"maxConcurrentPositions": 4'),
    );
    expect(t.q('pi-pol-dirty')!.textContent).toContain('Unsaved');
  });

  it('a splice that does not match is NOT adopted', async () => {
    const t = await open();
    t.fixture.componentInstance.applyVisual({
      op: 'set',
      nodeId: 'caps',
      field: 'maxConcurrentPositions',
      value: 4,
    });
    const req = t.http.expectOne(`${PI_URL}/policies/visual`);
    const r = fixtureApplyVisual(
      POLICY_SOURCE,
      [{ op: 'set', nodeId: 'caps', field: 'maxConcurrentPositions', value: 4 }],
      null,
    );
    req.flush(ok({ ...r, source: r.source + '// extra' }));
    await t.render();
    expect((t.q('pi-pol-source') as HTMLTextAreaElement).value).toBe(POLICY_SOURCE);
    expect(t.q('pi-vis-problem')!.textContent).toContain('Not adopted');
  });

  it('a refused unsafe rule shows the engine’s named code and blocks saving', async () => {
    const t = await open();
    t.fixture.componentInstance.onSource(
      POLICY_SOURCE.replace('"priority"', '"orderTicket": 1,\n  "priority"'),
    );
    await new Promise((r) => setTimeout(r, 400));
    answerValidate(t.http.expectOne(`${PI_URL}/policies/validate`));
    await t.render();
    expect(t.q('pi-pol-unsafe')!.textContent).toContain('policy.forbidden.orderPlacement');
    expect(t.q('pi-diag-unsafe-policy.forbidden.orderPlacement')).not.toBeNull();
    expect((t.q('pi-pol-save') as HTMLButtonElement).disabled).toBe(true);
  });

  it('a stale save (-409) opens the conflict panel: nothing overwritten, both texts kept, a merge offered', async () => {
    const t = await open();
    const mine = POLICY_SOURCE.replace('"maxOpenRiskPct": 3', '"maxOpenRiskPct": 2');
    t.fixture.componentInstance.onSource(mine);
    await new Promise((r) => setTimeout(r, 400));
    answerValidate(t.http.expectOne(`${PI_URL}/policies/validate`));
    await t.render();
    t.fixture.componentInstance.save('Lower open risk');
    const put = t.http.expectOne(`${PI_URL}/policies/41`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toMatchObject({
      source: mine,
      expectedVersion: 2,
      reason: 'Lower open risk',
    });
    put.flush(
      refused(
        'The policy changed since version 2 (now v3): reload and re-apply your edit.',
        '-409',
      ),
    );
    await settle();
    const theirs = POLICY_SOURCE.replace(
      '"name": "Fund the candidate"',
      '"name": "Fund the candidate (v3)"',
    );
    t.http
      .expectOne(`${PI_URL}/policies/41`)
      .flush(ok(piPolicy({ version: 3, sourceText: theirs })));
    t.http.expectOne(`${PI_URL}/policies/41?version=2`).flush(ok(piPolicy()));
    await t.render();
    expect(t.q('pi-pol-conflict')!.textContent).toContain('v2 → v3');
    expect((t.q('pi-pol-conflict-mine') as HTMLTextAreaElement).value).toBe(mine);
    expect((t.q('pi-pol-conflict-theirs') as HTMLTextAreaElement).value).toBe(theirs);
    expect((t.q('pi-pol-source') as HTMLTextAreaElement).value).toBe(mine);
    expect(t.q('pi-pol-merge')!.textContent).toContain('combine cleanly');
    (t.q('pi-pol-use-merged') as HTMLButtonElement).click();
    await settle();
    answerValidate(t.http.expectOne(`${PI_URL}/policies/validate`));
    t.http.match(() => true).forEach((r) => r.flush(ok(piRevisions())));
    await t.render();
    const merged = (t.q('pi-pol-source') as HTMLTextAreaElement).value;
    expect(merged).toContain('"maxOpenRiskPct": 2');
    expect(merged).toContain('Fund the candidate (v3)');
    expect(t.fixture.componentInstance.baseVersion()).toBe(3);
    // Nothing was re-sent on its own.
    t.http.expectNone((r) => r.method === 'PUT');
  });

  it('a successful save names the stages and the comparisons made stale', async () => {
    const t = await open();
    t.fixture.componentInstance.onSource(POLICY_SOURCE.replace('5', '4'));
    await new Promise((r) => setTimeout(r, 400));
    answerValidate(t.http.expectOne(`${PI_URL}/policies/validate`));
    await t.render();
    t.fixture.componentInstance.save('Fewer slots');
    t.http.expectOne(`${PI_URL}/policies/41`).flush(ok(piSaveResult(), 'Saved v3.'));
    await settle();
    // The reload comes in waves: the policy (and its revisions / validation), then the revisions panel re-reads once the
    // new version arrives. Answer every wave until nothing is open (bounded), then assert.
    for (let wave = 0; wave < 5; wave++) {
      const open = t.http.match(() => true);
      if (!open.length) break;
      open.forEach((r) =>
        r.flush(
          ok(
            r.request.url.includes('revisions')
              ? piRevisions()
              : r.request.url.includes('validate')
                ? fixtureValidate(POLICY_SOURCE, null, 41)
                : piPolicy({ version: 3 }),
          ),
        ),
      );
      await t.render();
    }
    const n = t.q('pi-pol-notice')!.textContent!;
    expect(n).toContain('v3');
    expect(n).toContain('caps');
    expect(n).toContain('#91');
    expect(n).toContain('live account is unchanged');
  });

  it('a reader (portfolio.read only) can try edits but gets no save, freeze or comparison', async () => {
    const t = await open(['portfolio.read']);
    expect(t.q('pi-pol-save')).toBeNull();
    expect(t.q('pi-pol-freeze')).toBeNull();
    expect(t.q('pi-pol-compare')).toBeNull();
    expect(t.q('pi-pol-readonly-role')!.textContent).toContain('portfolio.manage');
  });

  it('a non-numeric id is not-found with no engine call', async () => {
    s = setupPi(PiPolicyEditorPageComponent, { providers: [route({ id: 'abc' })] });
    await s.render();
    expect(s.q('pi-pol-invalid')).not.toBeNull();
    s.http.expectNone(() => true);
  });

  it('discarding the edit kept in this browser is confirmed first (never one click)', async () => {
    const t = await open();
    const c = t.fixture.componentInstance;
    c.recovery.set({
      v: 1,
      baseVersion: 2,
      source: POLICY_SOURCE + '\n// mine',
      savedAtUtc: '2026-12-20T10:00:00Z',
    });
    await t.render();
    (t.q('pi-pol-discard') as HTMLButtonElement).click();
    await t.render();
    // The dialog is open and the kept edit is still there until it is confirmed.
    expect(c.recovery()).not.toBeNull();
    expect(t.el.textContent).toContain('Discard the edit kept in this browser?');
  });

  it('the header names the policy, its scope and comparisons as facts', async () => {
    const t = await open();
    expect(t.q('pi-pol-title')!.textContent).toContain(piPolicy().name);
    expect(t.q('pi-pol-comparisons')!.textContent).toContain('saved');
    expect(t.q('pi-pol-status')!.textContent).toContain(piPolicy().status);
  });

  it('diagnostics sit with the source', async () => {
    const t = await open();
    const src = t.q('pi-pol-source')!.closest('section')!;
    expect(src.querySelector('app-pi-policy-diagnostics')).not.toBeNull();
  });
});
