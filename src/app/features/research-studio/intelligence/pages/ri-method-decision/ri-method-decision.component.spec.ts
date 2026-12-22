import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiMethodDecisionPageComponent } from './ri-method-decision.component';
import { RI_URL, ok, refused, settle } from '../../testing/ri-fixtures';
import { riMethodDecision, riMethodDecisionDetail } from '../../testing/ri-fixtures-method';

describe('RiMethodDecisionPageComponent (RI-11 one recorded decision)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiMethodDecisionPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(id: string): void {
    TestBed.configureTestingModule({
      imports: [RiMethodDecisionPageComponent],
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
    fixture = TestBed.createComponent(RiMethodDecisionPageComponent);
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

  it('forecasts, scores against the base rate (Missing named, never 0), follow-ups with Missing apart, pending reason', async () => {
    setup('301');
    http.expectOne(`${RI_URL}/method-learning/decisions/301`).flush(ok(riMethodDecisionDetail()));
    await render();
    expect(q('ri-mdd-digest')!.textContent).toContain('verifies');
    expect(q('ri-mdd-forecasts')!.textContent).toContain('30.0 %');
    expect(q('ri-mdd-score-DecisionChange')!.textContent).toContain('Brier 0.0900');
    expect(q('ri-mdd-score-Durability')!.textContent).toContain('missing — operational end');
    expect(q('ri-mdd-score-Durability')!.textContent).not.toContain('Brier 0.0000');
    expect(q('ri-mdd-followup-1')!.textContent).toContain('first evidence');
    expect(q('ri-mdd-missing')!.textContent).toContain('RI-10 stop #8');
    expect(q('ri-mdd-pending')!.textContent).toContain('horizon not reached');
    expect(q('ri-mdd-alternatives')!.querySelectorAll('li')).toHaveLength(2);
  });

  it('a digest that no longer verifies is shown as such', async () => {
    setup('301');
    http
      .expectOne(`${RI_URL}/method-learning/decisions/301`)
      .flush(ok(riMethodDecisionDetail({ decision: riMethodDecision({ digestValid: false }) })));
    await render();
    expect(q('ri-mdd-digest')!.textContent).toContain('does NOT verify');
  });

  it('hidden or missing is not found; an invalid id never calls the engine', async () => {
    setup('9');
    http
      .expectOne(`${RI_URL}/method-learning/decisions/9`)
      .flush(refused('Decision not found.', '-14'));
    await render();
    expect(q('rs-panel-notFound')).not.toBeNull();
    fixture.destroy();
    TestBed.resetTestingModule();
    setup('abc');
    await render();
    expect(q('rs-panel-notFound')).not.toBeNull();
  });
});
