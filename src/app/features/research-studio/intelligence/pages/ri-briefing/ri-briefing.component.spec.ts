import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiBriefingPageComponent } from './ri-briefing.component';
import {
  RI_URL,
  ok,
  paged,
  refused,
  riBriefing,
  riInvestigation,
  settle,
} from '../../testing/ri-fixtures';

const LATEST = `${RI_URL}/briefings/latest`;
const STATUS = `${RI_URL}/investigations/status`;
const LIST = `${RI_URL}/briefings/list?currentPage=1&itemCountPerPage=20`;
const LOOP = {
  byStage: { Analysing: 2, Closed: 5 },
  openBlockingObjections: 1,
  pendingTriggers: 3,
  openConfirmationRequests: 0,
  latestRanking: null,
  latestRankingAtUtc: null,
  queue: [riInvestigation()],
};

describe('RiBriefingPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiBriefingPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(): void {
    TestBed.configureTestingModule({
      imports: [RiBriefingPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('intel.read'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RiBriefingPageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  function flushRest(): void {
    http.expectOne(STATUS).flush(ok(LOOP));
    http
      .expectOne(LIST)
      .flush(
        ok(paged([riBriefing(), riBriefing({ id: 14, localDate: '2026-12-15', sections: null })])),
      );
  }

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('shows the latest briefing with linked items, the untrusted narrative, the loop and the list', async () => {
    setup();
    expect(q('rs-panel-loading')).not.toBeNull();
    http.expectOne(LATEST).flush(ok(riBriefing()));
    flushRest();
    await render();
    expect(q('ri-briefing-headline')!.textContent).toContain('2 items');
    const links = [...el.querySelectorAll('[data-testid="ri-briefing-items"] a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(links).toContain('/research-studio/intelligence/findings/101');
    expect(links).toContain('/research-studio/intelligence/mandates/12');
    expect(q('ri-untrusted')!.textContent).toContain('Briefing agent — untrusted');
    expect(q('ri-briefing-blocking')!.textContent).toContain('1');
    // Stages as a bar list with readable labels and counts (Closed counts too).
    expect(q('ri-briefing-stages')!.textContent).toContain('Analysing');
    expect(q('ri-briefing-stages')!.textContent).toContain('2');
    // The queue names its run, programme, question and last finding as links; times are UTC.
    const queueLinks = [...el.querySelectorAll('[data-testid="ri-briefing-loop"] a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(
      queueLinks.some((h) => h?.startsWith('/research-studio/intelligence/investigations/')),
    ).toBe(true);
    expect(q('ri-briefing-loop')!.textContent).toContain('UTC');
    expect(q('ri-briefing-row-14')).not.toBeNull();
  });

  it('"No briefing yet" (-14) is an empty state, not an error', async () => {
    setup();
    http
      .expectOne(LATEST)
      .flush(refused('No briefing yet', '-14'), { status: 404, statusText: 'Not Found' });
    flushRest();
    await render();
    expect(q('rs-panel-empty')!.textContent).toContain('No briefing yet');
    expect(q('rs-panel-notFound')).toBeNull();
    expect(q('rs-panel-error')).toBeNull();
  });

  it('a plain 404 is an ordinary failure state, never "not available yet"', async () => {
    setup();
    http.expectOne(LATEST).flush(null, { status: 404, statusText: 'Not Found' });
    http.expectOne(STATUS).flush(null, { status: 404, statusText: 'Not Found' });
    http.expectOne(LIST).flush(null, { status: 404, statusText: 'Not Found' });
    await render();
    expect(q('ri-pending')).toBeNull();
    // The loop and the list are ordinary not-found states (the latest briefing's 404 reads as "none yet").
    expect(el.querySelectorAll('[data-testid="rs-panel-notFound"]').length).toBe(2);
  });

  it('nothing material changed has its own wording', async () => {
    setup();
    http
      .expectOne(LATEST)
      .flush(ok(riBriefing({ nothingMaterial: true, itemCount: 0, sections: [] })));
    flushRest();
    await render();
    expect(q('ri-briefing-nothing')!.textContent).toContain('Nothing material changed');
    expect(q('ri-briefing-items')).toBeNull();
  });

  it('acknowledging is optional and shows who and when', async () => {
    setup();
    http.expectOne(LATEST).flush(ok(riBriefing()));
    flushRest();
    await render();
    q('ri-briefing-acknowledge')!.click();
    await render();
    const req = http.expectOne(`${RI_URL}/briefings/15/acknowledge`);
    expect(req.request.method).toBe('POST');
    req.flush(
      ok(riBriefing({ acknowledgedAtUtc: '2026-12-16T23:30:00Z', acknowledgedBy: 'owner' })),
    );
    await render();
    http.expectOne(LIST).flush(ok(paged([riBriefing()])));
    await render();
    expect(q('ri-briefing-ack')!.textContent).toContain('by owner');
    // Shown in UTC with the zone named, never the viewer's local time.
    expect(q('ri-briefing-ack')!.textContent).toContain('Acknowledged 16 Dec 2026, 23:30 UTC');
    expect(q('ri-briefing-acknowledge')).toBeNull();
  });

  it('"Brief me now" shows the requested briefing', async () => {
    setup();
    http.expectOne(LATEST).flush(ok(riBriefing()));
    flushRest();
    await render();
    q('ri-briefing-request')!.click();
    await render();
    // A confirmation first: it spends LLM budget; nothing is sent until confirmed.
    http.expectNone(`${RI_URL}/briefings/request`);
    const dialog = fixture.nativeElement.querySelector(
      'app-confirm-dialog [role="dialog"]',
    ) as HTMLElement;
    expect(dialog.textContent).toContain('spends LLM budget');
    const buttons = dialog.querySelectorAll('.dialog-actions button');
    expect(buttons[0].hasAttribute('data-autofocus')).toBe(true);
    (buttons[1] as HTMLButtonElement).click();
    await render();
    http.expectOne(`${RI_URL}/briefings/request`).flush(
      ok(
        riBriefing({
          id: 16,
          kind: 'OnDemand',
          status: 'Requested',
          sections: [],
          itemCount: 0,
          narrative: null,
        }),
      ),
    );
    await render();
    http.expectOne(LIST).flush(ok(paged([riBriefing()])));
    await render();
    expect(q('ri-briefing-notice')!.textContent).toContain('#16 requested');
    expect(q('ri-briefing-headline')!.textContent).toContain('Requested');
    expect(q('ri-briefing-back')).not.toBeNull();
  });

  it('a list row opens that briefing; the filters re-read the list', async () => {
    setup();
    http.expectOne(LATEST).flush(ok(riBriefing()));
    flushRest();
    await render();
    (q('ri-briefing-row-14')!.querySelector('button') as HTMLButtonElement).click();
    await render();
    http
      .expectOne(`${RI_URL}/briefings/14`)
      .flush(ok(riBriefing({ id: 14, localDate: '2026-12-15', summary: 'Older day.' })));
    await render();
    expect(q('ri-briefing-summary')!.textContent).toContain('Older day.');
    const box = q('ri-briefing-unack') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await render();
    http
      .expectOne(`${RI_URL}/briefings/list?unacknowledged=true&currentPage=1&itemCountPerPage=20`)
      .flush(ok(paged([])));
    await render();
    expect(q('rs-panel-empty')!.textContent).toContain('No briefings match');
  });

  it('a failed briefing shows its failure reason; the period and item count are facts', async () => {
    setup();
    http
      .expectOne(LATEST)
      .flush(ok(riBriefing({ status: 'Failed', failureReason: 'model timed out', sections: [] })));
    flushRest();
    await render();
    expect(q('ri-briefing-headline')!.textContent).toContain('could not be built');
    expect(q('ri-briefing-current')!.textContent).toContain('model timed out');
    expect(q('ri-briefing-current')!.textContent).toContain('Period (UTC)');
  });

  it('a quiet refresh that fails keeps the briefing and says it could not refresh', async () => {
    setup();
    http.expectOne(LATEST).flush(ok(riBriefing()));
    flushRest();
    await render();
    fixture.componentInstance.loadAll(true);
    http.expectOne(LATEST).flush(refused('db down', '-500'));
    http.expectOne(STATUS).flush(ok(LOOP));
    http.expectOne(LIST).flush(ok(paged([riBriefing()])));
    await render();
    expect(q('ri-briefing-headline')!.textContent).toContain('2 items');
    expect(q('ri-stale')!.textContent).toContain('db down');
  });

  it('a failed list read is an error, never empty', async () => {
    setup();
    http.expectOne(LATEST).flush(ok(riBriefing()));
    http.expectOne(STATUS).flush(ok(LOOP));
    http.expectOne(LIST).flush(refused('db down', '-500'));
    await render();
    expect(q('rs-panel-error')!.textContent).toContain('db down');
  });
});
