import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { ApiService } from '@core/api/api.service';

import { PlaybookAlignmentCardComponent } from './playbook-alignment-card.component';

const MD = [
  '# report',
  '',
  '| Measure | last 30 days |',
  '|---|---|',
  '| fill: with LLM | 60.0% |',
  '',
  '**ALERT:** fills',
].join('\n');

function render(response: unknown) {
  TestBed.configureTestingModule({
    imports: [PlaybookAlignmentCardComponent],
    providers: [{ provide: ApiService, useValue: { getEnvelope: () => response } }],
  });
  const f = TestBed.createComponent(PlaybookAlignmentCardComponent);
  f.detectChanges();
  return f.nativeElement as HTMLElement;
}

describe('PlaybookAlignmentCardComponent', () => {
  it('shows a drifting report with its alert and its table', () => {
    const el = render(
      of([
        {
          symbol: 'EURUSD',
          reportedAtUtc: new Date().toISOString(),
          markdown: MD,
          alerts: ['fills with the analyst 60% < 80% over 30 days'],
        },
      ]),
    );
    const card = el.querySelector('[data-testid="alignment-card"]')!;
    expect(card.classList.contains('drift')).toBe(true);
    expect(card.textContent).toContain('EURUSD');
    expect(card.textContent).toContain('Drift: fills with the analyst 60%');
    expect(card.querySelectorAll('tbody tr').length).toBe(1);
  });

  it('stays hidden when the engine has no report or no endpoint', () => {
    expect(render(of([])).querySelector('[data-testid="alignment-card"]')).toBeNull();
    TestBed.resetTestingModule();
    expect(
      render(throwError(() => new Error('404'))).querySelector('[data-testid="alignment-card"]'),
    ).toBeNull();
  });
});
