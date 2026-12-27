import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScriptingRunService } from '../api/scripting-run.service';
import { FixtureReplayApi } from '../testing/fixture-replay-api';
import { overlayStrategyFixture } from '../testing/pine-fixtures';
import { PineReplayComponent } from './pine-replay.component';

describe('Pine replay controls in editor and monitor previews', () => {
  afterEach(() => TestBed.resetTestingModule());

  it.each([
    ['other symbol', 'plot(request.security("USDJPY", "60", close))'],
    ['import', 'import author/library/1 as lib'],
    ['unknown source', undefined],
  ] as const)(
    'shows the refusal and removes replay and bookmark controls for %s',
    async (_, source) => {
      const api = new FixtureReplayApi(overlayStrategyFixture(30));
      const start = vi.spyOn(api, 'startReplay');
      const step = vi.spyOn(api, 'stepReplay');
      const stop = vi.spyOn(api, 'stopReplay');
      TestBed.configureTestingModule({
        imports: [PineReplayComponent],
        providers: [{ provide: ScriptingRunService, useValue: api }],
      });
      const fixture = TestBed.createComponent(PineReplayComponent);
      const controls = fixture.componentInstance;
      const root: HTMLElement = fixture.nativeElement;
      const request = { symbol: 'EURUSD', timeframe: '60', source: 'plot(close)' };
      fixture.componentRef.setInput('request', request);
      fixture.detectChanges();
      expect(root.textContent).toContain('Bar Replay');
      controls.arm();
      fixture.componentRef.setInput('request', { ...request, source });
      fixture.componentRef.setInput('pickedBar', { barIndex: 5 });
      fixture.detectChanges();
      expect(controls.armed()).toBe(false);
      controls.mark.set(
        JSON.stringify({ version: 1, start: 5, bar: 8, fingerprint: 'a'.repeat(64) }),
      );
      await controls.restore();
      fixture.detectChanges();
      expect(root.querySelector('[role="status"]')?.textContent?.trim()).toBe(
        'Replay is off for scripts that load other data, because the steps could show later prices. Run the script in full instead.',
      );
      expect(root.querySelector('button, input')).toBeNull();
      expect(start).not.toHaveBeenCalled();
      expect(step).not.toHaveBeenCalled();
      expect(stop).not.toHaveBeenCalled();

      fixture.componentRef.setInput('request', request);
      fixture.detectChanges();
      expect(root.textContent).toContain('Bar Replay');
      controls.startAt(5);
      await fixture.whenStable();
      expect(start).toHaveBeenCalledOnce();
    },
  );
});
