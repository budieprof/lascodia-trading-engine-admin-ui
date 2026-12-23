import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiBoundaryCheckPageComponent } from './ri-boundary-check.component';
import { RI_URL, ok, refused, settle } from '../../testing/ri-fixtures';
import { riBoundaryCrossed, riBoundaryStopped } from '../../testing/ri-fixtures-method';

describe('RiBoundaryCheckPageComponent (RI-12)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiBoundaryCheckPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(id: string): void {
    TestBed.configureTestingModule({
      imports: [RiBoundaryCheckPageComponent],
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
    fixture = TestBed.createComponent(RiBoundaryCheckPageComponent);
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

  it('Stopped: the six rechecks in order, the failed premise flagged, the rest not reached, changed premises', async () => {
    setup('71');
    http.expectOne(`${RI_URL}/boundary-checks/71`).flush(ok(riBoundaryStopped()));
    await render();
    expect(q('ri-bcd-outcome')!.textContent).toContain('Stopped');
    expect(q('ri-bcd-verdict')!.textContent).toContain('nothing irreversible ran');
    expect(q('ri-bcd-check-objections')!.textContent).toContain('this premise stopped the step');
    expect(q('ri-bcd-check-budget')!.textContent).toContain('not reached');
    expect(q('ri-bcd-check-eligibility')!.textContent).toContain('passed');
    expect(q('ri-bcd-changed')!.textContent).toContain('objections');
    expect(q('ri-bcd-premises')!.textContent).toContain('critique:8');
    // title = the verdict; trail and rail link the question, the run and the mandate
    expect(el.querySelector('h2')!.textContent).toContain('Stopped at objections');
    const trail = [...el.querySelectorAll('nav[aria-label="Related records"] a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(trail).toContain('/research-studio/intelligence/questions/41');
    expect(trail).toContain('/research-studio/intelligence/agents/77');
    const rail = [...q('ri-bcd-links')!.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(rail).toContain('/research-studio/intelligence/mandates/12');
    expect(rail.some((h) => h?.includes('boundary-checks?confirmationId=4'))).toBe(true);
    // the premises are facts, not raw JSON blobs
    expect(q('ri-bcd-premises')!.querySelector('dl')).not.toBeNull();
  });

  it('Crossed: every recheck passed, nothing changed', async () => {
    setup('70');
    http.expectOne(`${RI_URL}/boundary-checks/70`).flush(ok(riBoundaryCrossed()));
    await render();
    expect(q('ri-bcd-verdict')!.textContent).toContain('ran once');
    expect(el.querySelectorAll('[data-testid^="ri-bcd-check-"] .tone-ok')).toHaveLength(6);
    expect(q('ri-bcd-changed')!.textContent).toContain('none');
  });

  it('each research link reads the engine link state: linked, hidden from you, or none', async () => {
    setup('74');
    http.expectOne(`${RI_URL}/boundary-checks/74`).flush(
      ok(
        riBoundaryCrossed({
          id: 74,
          questionId: 21,
          questionLink: 'linked',
          confirmationId: null,
          confirmationLink: 'withheld',
          handoffId: null,
          handoffLink: 'none',
          strategyId: null,
          strategyLink: 'none',
        }),
      ),
    );
    await render();
    expect(q('ri-bcd-link-question')!.textContent).toContain('#21');
    expect(q('ri-bcd-link-confirmation')!.textContent).toContain('hidden from you');
    expect(q('ri-bcd-link-handoff')!.textContent).toContain('none');
    expect(q('ri-bcd-link-strategy')!.textContent).toContain('none');
  });

  it('an older engine without link states shows no link facts', async () => {
    setup('75');
    http.expectOne(`${RI_URL}/boundary-checks/75`).flush(ok(riBoundaryCrossed({ id: 75 })));
    await render();
    expect(q('ri-bcd-link-question')).toBeNull();
  });

  it('the strategy note reads the check: only a Crossed handoff says "Paused draft"', async () => {
    setup('72');
    http
      .expectOne(`${RI_URL}/boundary-checks/72`)
      .flush(ok(riBoundaryStopped({ id: 72, strategyId: 5 })));
    await render();
    expect(q('ri-bcd-strategy')!.textContent).toContain('Strategy #5');
    expect(q('ri-bcd-strategy-note')).toBeNull();
    expect(el.textContent).not.toContain('Paused draft');
    fixture.destroy();
    TestBed.resetTestingModule();

    setup('73');
    http
      .expectOne(`${RI_URL}/boundary-checks/73`)
      .flush(ok(riBoundaryCrossed({ id: 73, boundary: 'Handoff', strategyId: 5 })));
    await render();
    expect(q('ri-bcd-strategy-note')!.textContent).toContain(
      'created as a Paused draft by this handoff',
    );
  });

  it('hidden (its question, confirmation, handoff or strategy is hidden from you) reads exactly like missing', async () => {
    setup('9');
    http.expectOne(`${RI_URL}/boundary-checks/9`).flush(refused('Boundary check not found', '-14'));
    await render();
    expect(q('rs-panel-notFound')!.textContent).toContain(
      'This boundary check is hidden from you or does not exist.',
    );
  });
});
