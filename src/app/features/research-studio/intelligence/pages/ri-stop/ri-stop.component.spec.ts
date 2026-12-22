import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiStopPageComponent } from './ri-stop.component';
import { RI_URL, ok, refused, settle } from '../../testing/ri-fixtures';
import { riOperationalStop, riStop } from '../../testing/ri-fixtures-stopping';

describe('RiStopPageComponent (RI-10 stop record)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiStopPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(id: string): void {
    TestBed.configureTestingModule({
      imports: [RiStopPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('intel.read'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id })) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RiStopPageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  const render = async () => {
    await settle();
    fixture.detectChanges();
  };
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('a scientific stop: conclusion and narrowest claim apart from the operational side; trigger, evidence, events', async () => {
    setup('7');
    http.expectOne(`${RI_URL}/stops/7`).flush(ok(riStop()));
    await render();
    expect(q('ri-stop-scientific')!.textContent).toContain('rejected for scope');
    expect(q('ri-stop-narrowest')!.textContent).toContain('registered scope');
    expect(q('ri-stop-operational')!.textContent).toContain('The evidence decided it');
    expect(q('ri-stop-trigger-text')!.textContent).toContain('new registration');
    expect(q('ri-stop-trigger')!.textContent).toContain('ri-reopen/1');
    expect(q('ri-stop-evidence')!.textContent).toContain('c0ffee00');
    expect(q('ri-stop-last-event')!.textContent).toContain('design:4');
    expect(q('ri-stop-reopen')!.textContent).toContain('Not reopened');
    expect(q('ri-stop-event-90')!.textContent).toContain('not matching');
    expect(q('ri-stop-depends')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/questions/41',
    );
  });

  it('an operational stop reads "not assessed" — never a rejection — with its operational reason apart', async () => {
    setup('8');
    http.expectOne(`${RI_URL}/stops/8`).flush(
      ok(
        riStop({
          summary: riOperationalStop(),
          operationalDetail: 'mandate #12 spent',
          events: [],
        }),
      ),
    );
    await render();
    expect(q('ri-stop-scientific')!.textContent).toContain('not assessed');
    expect(q('ri-stop-scientific')!.textContent).toContain('not a rejection');
    expect(q('ri-stop-narrowest')).toBeNull();
    expect(q('ri-stop-operational')!.textContent).toContain('budget expired');
    expect(q('ri-stop-operational')!.textContent).toContain('mandate #12 spent');
  });

  it('reopen history names the event and the woken investigation', async () => {
    setup('7');
    http.expectOne(`${RI_URL}/stops/7`).flush(
      ok(
        riStop({
          summary: {
            ...riStop().summary,
            status: 'Reopened',
            reopenedByEventKey: 'api:reg-1300',
            reopenedInvestigationId: 23,
          },
        }),
      ),
    );
    await render();
    expect(q('ri-stop-reopen')!.textContent).toContain('api:reg-1300');
    expect(q('ri-stop-reopen')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/investigations/23',
    );
  });

  it('hidden or missing is not found', async () => {
    setup('99');
    http.expectOne(`${RI_URL}/stops/99`).flush(refused('Stop not found.', '-14'));
    await render();
    expect(q('rs-panel-notFound')).not.toBeNull();
    expect(el.textContent).toContain('Hidden from you or does not exist');
  });

  it('leads with the narrowest conclusion; the trail and rail link every related record; raw JSON is facts', async () => {
    setup('7');
    http.expectOne(`${RI_URL}/stops/7`).flush(ok(riStop()));
    await render();
    expect(el.querySelector('h2, h1')!.textContent).toContain('registered scope');
    const trail = [...el.querySelectorAll('nav[aria-label="Related records"] a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(trail).toContain('/research-studio/intelligence/programmes/3');
    expect(trail).toContain('/research-studio/intelligence/questions/41');
    expect(trail).toContain('/research-studio/intelligence/investigations/21');
    const rail = [...q('ri-stop-links')!.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(rail).toContain('/research-studio/intelligence/decisions/investigation:21');
    expect(rail).toContain('/research-studio/intelligence/designs/3');
    // the trigger is facts (schema shown as a value), the verbatim document stays under "As recorded"
    expect(q('ri-stop-trigger')!.querySelector('dl')).not.toBeNull();
    expect(q('ri-stop-trigger')!.textContent).toContain('As recorded');
    // the event's own time and its processed time, in UTC
    expect(q('ri-stop-event-90')!.textContent).toContain('UTC');
    expect(q('ri-stop-event-90')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/designs/4',
    );
  });

  it('engine 5381633de: a withheld woken investigation reads "hidden from you", never as not reopened', async () => {
    setup('7');
    const stop = riStop();
    http.expectOne(`${RI_URL}/stops/7`).flush(
      ok(
        riStop({
          summary: {
            ...stop.summary,
            status: 'Reopened',
            reopenedByEventKey: 'api:reg-1300',
            reopenedInvestigationId: null,
            reopenedInvestigationLink: 'withheld',
          },
          events: [
            {
              ...stop.events[0],
              decision: 'Reopened',
              wokenInvestigationId: null,
              wokenInvestigationLink: 'withheld',
            },
          ],
        }),
      ),
    );
    await render();
    expect(q('ri-stop-reopened-withheld')!.textContent).toContain(
      'an investigation hidden from you',
    );
    expect(q('ri-stop-reopen')!.querySelector('a')).toBeNull();
    expect(q('ri-stop-woke-withheld-90')!.textContent).toContain(
      'woke an investigation hidden from you',
    );
  });

  it('engine 5381633de: a withheld woken investigation reads "hidden from you", never as not reopened', async () => {
    setup('7');
    const stop = riStop();
    http.expectOne(`${RI_URL}/stops/7`).flush(
      ok(
        riStop({
          summary: {
            ...stop.summary,
            status: 'Reopened',
            reopenedByEventKey: 'api:reg-1300',
            reopenedInvestigationId: null,
            reopenedInvestigationLink: 'withheld',
          },
          events: [
            {
              ...stop.events[0],
              decision: 'Reopened',
              wokenInvestigationId: null,
              wokenInvestigationLink: 'withheld',
            },
          ],
        }),
      ),
    );
    await render();
    expect(q('ri-stop-reopened-withheld')!.textContent).toContain(
      'an investigation hidden from you',
    );
    expect(q('ri-stop-reopen')!.querySelector('a')).toBeNull();
    expect(q('ri-stop-woke-withheld-90')!.textContent).toContain(
      'woke an investigation hidden from you',
    );
  });
});
