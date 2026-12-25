import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';

import {
  ApiError,
  type DeadLetterDto,
  type EngineStatusDto,
  type PagedData,
  type ResponseData,
} from '@core/api/api.types';
import { RealtimeService } from '@core/realtime/realtime.service';
import { ConfigService } from '@core/services/config.service';
import { DeadLetterService } from '@core/services/dead-letter.service';
import { HealthService } from '@core/services/health.service';
import { WorkersService } from '@core/services/workers.service';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { HealthPageComponent } from './health-page.component';

/** Failure ≠ empty (review 2026-11-16): an outage must never read as "all clear". */
describe('HealthPageComponent — failure is not "all clear"', () => {
  const running: EngineStatusDto = {
    isRunning: true,
    activeStrategies: 3,
    openPositions: 1,
    pendingOrders: 0,
    paperMode: 'false',
    checkedAt: '2026-12-14T10:00:00Z',
  };
  const okStatus: ResponseData<EngineStatusDto> = {
    status: true,
    data: running,
    message: null,
    responseCode: '00',
  };
  const emptyDlq: ResponseData<PagedData<DeadLetterDto>> = {
    status: true,
    responseCode: '00',
    message: null,
    data: {
      data: [],
      pager: {
        totalItemCount: 0,
        filter: null,
        currentPage: 1,
        itemCountPerPage: 25,
        pageNo: 0,
        pageSize: 25,
      },
    },
  };

  afterEach(() => TestBed.resetTestingModule());

  async function render(opts: {
    status: () => Observable<ResponseData<EngineStatusDto>>;
    dlq: () => Observable<ResponseData<PagedData<DeadLetterDto>>>;
  }) {
    // styleUrl: resolved for the JIT runner (it cannot load the .scss).
    await resolveJitResources();
    TestBed.configureTestingModule({
      imports: [HealthPageComponent],
      providers: [
        provideRouter([]),
        { provide: HealthService, useValue: { getStatus: opts.status } },
        { provide: WorkersService, useValue: { canRead: () => true, list: () => of([]) } },
        { provide: DeadLetterService, useValue: { list: opts.dlq } },
        { provide: ConfigService, useValue: { getByKey: () => NEVER } },
        { provide: RealtimeService, useValue: { on: () => NEVER } },
      ],
    });
    const fixture = TestBed.createComponent(HealthPageComponent);
    // The stubs answer synchronously; the polled resources keep intervals alive, so no whenStable().
    fixture.detectChanges();
    fixture.detectChanges();
    return { fixture, text: () => (fixture.nativeElement as HTMLElement).textContent ?? '' };
  }

  it("shows the engine's refusal of the status read with a retry", async () => {
    const { fixture, text } = await render({
      status: () =>
        of({ status: false, data: null, message: 'Engine is starting up', responseCode: '-11' }),
      dlq: () => of(emptyDlq),
    });
    const err = (fixture.nativeElement as HTMLElement).querySelector('app-error-state');
    expect(err?.textContent).toContain('Unable to read engine status');
    expect(err?.textContent).toContain('Engine is starting up');
    expect(err?.querySelector('button')?.textContent).toContain('Retry');
    expect(text()).not.toContain('Nothing needs attention');
  });

  it('says the engine could not be reached on a transport failure', async () => {
    const { text } = await render({
      status: () => throwError(() => new HttpErrorResponse({ status: 0 })),
      dlq: () => of(emptyDlq),
    });
    expect(text()).toContain('The engine could not be reached.');
  });

  it('reports a failed dead-letter read as unknown, never as an empty queue', async () => {
    const refused = new ApiError('-11', 'Dead-letter store unavailable', {
      status: false,
      data: null,
      message: 'Dead-letter store unavailable',
      responseCode: '-11',
    });
    const { text } = await render({
      status: () => of(okStatus),
      dlq: () => throwError(() => refused),
    });
    expect(text()).toContain('The dead-letter queue could not be read.');
    expect(text()).toContain('Dead-letter store unavailable');
    expect(text()).not.toContain('No unresolved dead-letter events');
    expect(text()).toContain('Dead-letter queue could not be read');
    expect(text()).not.toContain('Nothing needs attention');
  });

  it('shows the all-clear only when every read succeeded', async () => {
    const { text } = await render({ status: () => of(okStatus), dlq: () => of(emptyDlq) });
    expect(text()).toContain('No unresolved dead-letter events');
    expect(text()).toContain('Nothing needs attention');
    expect(text()).not.toContain('could not be read');
  });
});
