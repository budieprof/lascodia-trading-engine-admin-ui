import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiSealingPageComponent } from './ri-sealing.component';
import { RI_URL, ok, refused, typeInto } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import { riSealedItem } from '../../testing/ri-fixtures-judgment';

const LIST = `${RI_URL}/sealing/list`;
const doc = () => document;
const dq = (id: string) => doc().querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

describe('RiSealingPageComponent (intel.admin: sealing/list, seal, unseal)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(url = '/ri/sealing'): Promise<void> {
    p = await routedPage(RiSealingPageComponent, 'sealing', url, ['intel.read', 'intel.admin']);
  }

  it('lists sealed records by kind; benchmark cases are always sealed (no unseal)', async () => {
    await open();
    p.http.expectOne(LIST).flush(
      ok([
        riSealedItem(),
        riSealedItem({
          kind: 'benchmarkCase',
          id: 3,
          title: 'f01.paraphrase',
          sealedBy: 'system:benchmark',
        }),
      ]),
    );
    await p.render();
    const row = p.q('ri-sealing-row-question-77')!;
    expect(row.textContent).toContain('held out for the decision benchmark');
    expect(row.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/questions/77',
    );
    expect(p.q('ri-sealing-unseal-question-77')).not.toBeNull();
    expect(p.q('ri-sealing-row-benchmarkCase-3')!.textContent).toContain('always sealed');
    expect(p.q('ri-sealing-unseal-benchmarkCase-3')).toBeNull();
    // Kinds read as words; the unseal button keeps its full accessible name; counts are of the rows sent.
    expect(p.q('ri-sealing-row-benchmarkCase-3')!.textContent).toContain('Benchmark case');
    expect(p.q('ri-sealing-unseal-question-77')!.textContent!.replace(/\s+/g, ' ')).toContain(
      'Unseal question #77…',
    );
    expect(p.q('ri-sealing-kpi-total')!.textContent).toContain('2');
    expect(row.textContent).toContain('UTC');
    typeInto(p.q('ri-sealing-kind'), 'benchmarkCase');
    await p.render();
    p.http.expectOne(`${LIST}?kind=benchmarkCase`).flush(ok([]));
    await p.render();
    expect(p.q('rs-panel-empty')!.textContent).toContain('Nothing is sealed');
  });

  it('sealing needs a reason AND the typed word SEAL; the engine’s row count is announced', async () => {
    await open('/ri/sealing?kind=finding&id=101');
    p.http.expectOne(LIST).flush(ok([]));
    await p.render();
    expect((p.q('ri-sealing-new-kind') as HTMLSelectElement).value).toBe('finding');
    p.q('ri-sealing-new-open')!.click();
    await p.render();
    expect(dq('rs-reason-dialog')!.textContent).toContain('finding #101');
    // Focus starts on Cancel; no typed-word error before anything is typed.
    expect(dq('rs-reason-cancel')!.hasAttribute('data-autofocus')).toBe(true);
    expect(dq('rs-reason-dialog')!.textContent).not.toContain('Type SEAL to confirm.');
    typeInto(dq('rs-reason'), 'held out for evaluation');
    await p.render();
    expect((dq('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(true);
    typeInto(dq('typed-confirm'), 'SEAL');
    await p.render();
    dq('rs-reason-confirm')!.click();
    const req = p.http.expectOne(`${RI_URL}/sealing/seal`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      kind: 'finding',
      id: 101,
      reason: 'held out for evaluation',
    });
    req.flush(ok(2, '2 record(s) sealed for evaluation.'));
    await p.render();
    p.http.expectOne(LIST).flush(ok([riSealedItem({ kind: 'finding', id: 101 })]));
    await p.render();
    expect(p.q('ri-sealing-notice')!.textContent).toContain('2 record(s) sealed');
    expect(dq('rs-reason-dialog')).toBeNull();
  });

  it('a question seal says what cascades; unsealing needs UNSEAL; a refusal stays in the dialog', async () => {
    await open();
    p.http.expectOne(LIST).flush(ok([riSealedItem()]));
    await p.render();
    p.q('ri-sealing-unseal-question-77')!.click();
    await p.render();
    expect(dq('rs-reason-dialog')!.textContent).toContain('becomes visible to agents');
    typeInto(dq('rs-reason'), 'evaluation finished');
    typeInto(dq('typed-confirm'), 'SEAL');
    await p.render();
    expect((dq('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(true);
    typeInto(dq('typed-confirm'), 'UNSEAL');
    await p.render();
    dq('rs-reason-confirm')!.click();
    const req = p.http.expectOne(`${RI_URL}/sealing/unseal`);
    expect(req.request.body).toEqual({ kind: 'question', id: 77, reason: 'evaluation finished' });
    req.flush(refused('question not found', '-14'));
    await p.render();
    expect(dq('rs-reason-error')!.textContent).toContain('question not found');
    // cascade wording for a question seal
    doc()
      .querySelector<HTMLButtonElement>('[data-testid="rs-reason-dialog"] .btn-secondary')!
      .click();
    await p.render();
    typeInto(p.q('ri-sealing-new-id'), '41');
    await p.render();
    p.q('ri-sealing-new-open')!.click();
    await p.render();
    expect(dq('rs-reason-dialog')!.textContent).toContain(
      'its findings, decision records and descriptors are sealed with it',
    );
  });

  it('a forbidden list (no intel.admin on the engine side) is its own state', async () => {
    await open();
    p.http.expectOne(LIST).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await p.render();
    expect(p.q('rs-panel-forbidden')).not.toBeNull();
  });
});
