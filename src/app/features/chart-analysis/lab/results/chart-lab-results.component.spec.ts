import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiService } from '@core/api/api.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { LabActivityService } from '@features/research-studio/laboratory/services/lab-context.service';
import { FakeLabActivity } from '@features/research-studio/laboratory/testing/lab-testbed';

import type { ChartLabPort, ChartViewportTarget } from '../chart-lab.contracts';
import { ChartLabState } from '../chart-lab-state';
import { ChartLabResultsComponent } from './chart-lab-results.component';
import { FirstLossPrimitive } from './first-loss-primitive';
import { ATTRIBUTION_DTO, TRIAL_DTOS } from './results-fixtures';
import { TrialWindowsPrimitive } from './trial-windows-primitive';

const ok = (data: unknown) => of({ status: true, responseCode: '00', message: 'ok', data });

const INVESTIGATION = {
  id: 21,
  questionId: 5,
  questionTitle: 'Why does the EURUSD H1 breakout die after costs?',
  kind: 'FailureAttribution',
  status: 'Completed',
  outcome: 'CostKilled',
  trialCount: 16,
  findingId: 150,
  findingState: 'Linked',
  stopRecordId: null,
  stopRecordState: 'None',
  closestPriorFindingId: null,
  closestPriorState: 'Fresh',
  attributionIds: [41],
  version: 3,
};

class FakePort implements ChartLabPort {
  readonly sym = signal('EURUSD');
  readonly head = signal<number | null>(null);
  readonly attached: unknown[] = [];
  readonly detached: unknown[] = [];
  readonly targets: ChartViewportTarget[] = [];
  canvas: HTMLCanvasElement | null = null;
  symbol = () => this.sym();
  timeframe = () => 'H1';
  visibleRangeMs = () => ({ fromMs: 1, toMs: 2 });
  replayHeadMs = () => this.head();
  isolatedStrategyIds = () => [];
  pickPoint = () => Promise.resolve(null);
  cancelPick = () => undefined;
  attachPricePrimitive = (p: unknown) => {
    this.attached.push(p);
    return () => this.detached.push(p);
  };
  goTo = (t: ChartViewportTarget) => {
    this.targets.push(t);
  };
  snapshotCanvas = vi.fn(() => this.canvas);
}

describe('chart-lab results tab', () => {
  let fixture: ComponentFixture<ChartLabResultsComponent>;
  let port: FakePort;
  let activity: FakeLabActivity;
  let state: ChartLabState;
  let get: ReturnType<typeof vi.fn>;
  const write = vi.fn(() => {
    throw new Error('the results tab never writes');
  });

  function setup(
    grants: string[] = ['lab.read'],
    answer: (path: string) => unknown = (path) => {
      if (path === '/alpha-lab/attributions/41') return ok(ATTRIBUTION_DTO);
      if (path === '/alpha-lab/investigations/21') return ok(INVESTIGATION);
      if (path.startsWith('/alpha-lab/investigations/21/trials'))
        return ok({ pager: { totalItemCount: 3 }, data: TRIAL_DTOS });
      throw new Error('unexpected GET ' + path);
    },
  ) {
    get = vi.fn(answer);
    activity = new FakeLabActivity();
    port = new FakePort();
    TestBed.configureTestingModule({
      imports: [ChartLabResultsComponent],
      providers: [
        provideRouter([]),
        provideAuthWithPermissions(...grants),
        ChartLabState,
        {
          provide: ApiService,
          useValue: { get, post: write, put: write, patch: write, delete: write },
        },
      ],
    });
    TestBed.overrideComponent(ChartLabResultsComponent, {
      set: { providers: [{ provide: LabActivityService, useValue: activity }] },
    });
    state = TestBed.inject(ChartLabState);
    fixture = TestBed.createComponent(ChartLabResultsComponent);
    fixture.componentRef.setInput('port', port);
    fixture.detectChanges();
  }
  const el = () => fixture.nativeElement as HTMLElement;
  const q = (id: string) => el().querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const render = () => {
    TestBed.tick();
    fixture.detectChanges();
  };
  const paths = () => get.mock.calls.map((c) => c[0] as string);

  afterEach(() => {
    fixture?.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('chart-lab: empty state until an attribution or investigation is chosen; nothing read', () => {
    setup();
    expect(q('chart-lab-results-empty')!.textContent).toContain(
      'Explain a window from the Laboratory tab',
    );
    expect(get).not.toHaveBeenCalled();
    expect(port.attached).toEqual([]);
  });

  it('chart-lab: without lab.read it says so and reads nothing', () => {
    setup(['intel.read']);
    state.attributionId.set(41);
    render();
    expect(q('chart-lab-results-needs')!.textContent).toContain('Needs lab.read');
    expect(get).not.toHaveBeenCalled();
  });

  it('chart-lab: shows the attribution summary as sent, the trace basis and hidden sections', () => {
    setup();
    state.attributionId.set(41);
    render();
    expect(paths()).toEqual(['/alpha-lab/attributions/41']);
    expect(q('chart-lab-results-stage')!.textContent).toBe('CostSurvival');
    expect(q('chart-lab-results-rule')!.textContent).toBe('it loses after costs in the replay');
    expect(q('chart-lab-results-idealised')!.textContent).toBe('4.2');
    expect(q('chart-lab-results-realistic')!.textContent).toBe('-1.3');
    expect(q('chart-lab-results-residual')!.textContent).toBe('0.01');
    expect(q('chart-lab-results-efficiency')!.textContent).toBe('0.0001');
    expect(q('chart-lab-results-trial-count')!.textContent).toBe('16');
    expect(q('chart-lab-results-shares')!.textContent).toContain('spread: -3.1');
    expect(q('chart-lab-results-trace')!.textContent).toContain('the signal trace is not compared');
    expect(q('chart-lab-results-fl-time')!.textContent).toBe('2026-11-05 14:00 UTC');
    const hidden = q('chart-lab-results-hidden')!.textContent!;
    expect(hidden).toContain('hidden: needs smx.read');
    expect(hidden).toContain('hidden: needs portfolio.read');
    expect(hidden).toContain('hidden: needs sd.read');
    expect(q('chart-lab-results-dev')!.textContent).toContain('development data');
    expect(q('chart-lab-results-matches')!.textContent).toContain(
      "Not available yet: waits for the laboratory's scanner (AL-2)",
    );
    expect(q('chart-lab-results-attr-open')!.getAttribute('href')).toBe(
      '/research-studio/lab/investigations/21/attribution',
    );
  });

  it('chart-lab: draws the first-loss primitive at the engine time and detaches when the record goes', () => {
    setup();
    state.attributionId.set(41);
    render();
    const fl = port.attached.find((p) => p instanceof FirstLossPrimitive) as FirstLossPrimitive;
    expect(fl).toBeDefined();
    expect(fl.current().mark).toEqual({
      atMs: Date.parse('2026-11-05T14:00:00Z'),
      label: 'spread · entry filled 1.2 pips worse',
    });
    expect(fl.current().ticks).toHaveLength(2);
    // Replay head before the divergence: the mark is not drawn.
    port.head.set(Date.parse('2026-11-04T00:00:00Z'));
    render();
    expect(fl.current().mark).toBeNull();
    expect(fl.current().band?.toMs).toBe(Date.parse('2026-11-04T00:00:00Z'));
    expect(q('chart-lab-results-cut')!.textContent).toContain('the first-loss mark');
    state.attributionId.set(null);
    render();
    expect(port.detached).toContain(fl);
  });

  it('chart-lab: another symbol is not drawn; "Show on chart" goes to the record viewport', () => {
    setup();
    port.sym.set('USDJPY');
    state.attributionId.set(41);
    render();
    expect(port.attached).toEqual([]);
    expect(q('chart-lab-results-attr-elsewhere')!.textContent).toContain('On EURUSD');
    (q('chart-lab-results-goto-attribution') as HTMLButtonElement).click();
    expect(port.targets).toEqual([
      {
        symbol: 'EURUSD',
        timeframe: 'H1',
        fromMs: Date.parse('2026-11-02T00:00:00Z'),
        toMs: Date.parse('2026-11-20T00:00:00Z'),
        focusMs: Date.parse('2026-11-05T14:00:00Z'),
        label: 'Attribution #41 (development data)',
      },
    ]);
  });

  it('chart-lab: the investigation, its links and its trials (only this symbol drawn, others "Go to")', () => {
    setup();
    state.investigationId.set(21);
    render();
    expect(paths()).toEqual([
      '/alpha-lab/investigations/21',
      '/alpha-lab/investigations/21/trials?currentPage=1&itemCountPerPage=50',
    ]);
    expect(q('chart-lab-results-link-0')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/findings/150',
    );
    expect(q('chart-lab-results-link-1')!.textContent).toBe('Stop record: none yet');
    expect(q('chart-lab-results-link-2')!.textContent).toContain('fresh question');
    expect(q('chart-lab-results-inv-open')!.getAttribute('href')).toBe(
      '/research-studio/lab/investigations/21',
    );
    const tw = port.attached.find(
      (p) => p instanceof TrialWindowsPrimitive,
    ) as TrialWindowsPrimitive;
    expect(tw.current().map((b) => b.label)).toEqual([
      'Trial #501 · 12 trades',
      'Trial #503 · 3 trades',
    ]);
    const go = q('chart-lab-results-goto-trial-502') as HTMLButtonElement;
    expect(go.textContent!.trim()).toBe('Go to GBPUSD');
    go.click();
    expect(port.targets[0]).toMatchObject({ symbol: 'GBPUSD', timeframe: 'H4' });
  });

  it('chart-lab: the tickle re-reads only the record shown', () => {
    setup();
    state.attributionId.set(41);
    state.investigationId.set(21);
    render();
    get.mockClear();
    activity.push('lab.attribution.completed', 'lab-attribution', 99);
    render();
    // Another attribution finished: the investigation and its trials re-read, attribution 41 does not.
    expect(paths()).toEqual([
      '/alpha-lab/investigations/21',
      '/alpha-lab/investigations/21/trials?currentPage=1&itemCountPerPage=50',
    ]);
    get.mockClear();
    activity.push('lab.attribution.completed', 'lab-attribution', 41);
    render();
    expect(paths()).toContain('/alpha-lab/attributions/41');
    get.mockClear();
    activity.push('lab.investigation.running', 'lab-investigation', 77);
    render();
    expect(paths()).toEqual([]);
  });

  it('chart-lab: worded read states (not on engine, switched off, hidden, refused)', () => {
    setup(['lab.read'], (path) => {
      if (path.includes('attributions'))
        return throwError(() => new HttpErrorResponse({ status: 404 }));
      if (path.endsWith('/trials?currentPage=1&itemCountPerPage=50'))
        return of({
          status: false,
          responseCode: '-503',
          message: 'Investigations are off.',
          data: null,
        });
      return of({
        status: false,
        responseCode: '-14',
        message: 'Investigation not found',
        data: null,
      });
    });
    state.attributionId.set(41);
    state.investigationId.set(21);
    render();
    expect(q('chart-lab-results-attr-unavailable')!.textContent).toContain('Not on this engine');
    expect(q('chart-lab-results-inv-notFound')!.textContent).toContain(
      'hidden from you or does not exist',
    );
    expect(q('chart-lab-results-trials-disabled')!.textContent).toContain(
      'Switched off: Investigations are off.',
    );
  });

  it('chart-lab: an empty trial page reads empty only after a successful read', () => {
    setup(['lab.read'], (path) =>
      path.includes('/trials') ? ok({ pager: { totalItemCount: 0 }, data: [] }) : ok(INVESTIGATION),
    );
    state.investigationId.set(21);
    render();
    expect(q('chart-lab-results-trials-empty')!.textContent).toContain('No trials recorded yet');
  });

  it('chart-lab: the redacted snapshot downloads a PNG locally with the caption only', () => {
    setup();
    state.attributionId.set(41);
    state.investigationId.set(21);
    render();
    const texts: string[] = [];
    const ctx = {
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillText: (t: string) => texts.push(t),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AA==',
    );
    const clicks: { href: string; download: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicks.push({ href: this.href, download: this.download });
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    port.canvas = document.createElement('canvas');
    (q('chart-lab-results-snapshot') as HTMLButtonElement).click();
    render();
    expect(port.snapshotCanvas).toHaveBeenCalledWith(
      'EURUSD H1 · laboratory results · development data',
    );
    expect(clicks).toHaveLength(1);
    expect(clicks[0].href).toMatch(/^data:image\/png/);
    expect(clicks[0].download).toMatch(/^lab-eurusd-inv21-attr41-\d{12}Z\.png$/);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatch(
      /^Symbol: EURUSD {2}· {2}Timeframe: H1 {2}· {2}Window: 2026-11-02 00:00 UTC → 2026-11-20 00:00 UTC {2}· {2}Investigation: #21 {2}· {2}Attribution: #41 {2}· {2}Taken: .+ UTC {2}· {2}Data: development data$/,
    );
    expect(texts[0].toLowerCase()).not.toMatch(/account|login|balance|p&l|pnl|lot|position/);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(q('chart-lab-results-snapshot-note')!.textContent).toContain('nothing uploaded');
    expect(write).not.toHaveBeenCalled();
  });

  it('chart-lab: no chart drawn means nothing saved, and says so', () => {
    setup();
    state.attributionId.set(41);
    render();
    (q('chart-lab-results-snapshot') as HTMLButtonElement).click();
    render();
    expect(q('chart-lab-results-snapshot-note')!.textContent).toContain('nothing was saved');
  });
});
