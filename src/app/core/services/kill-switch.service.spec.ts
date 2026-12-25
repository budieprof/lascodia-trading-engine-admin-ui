import { describe, it, expect, vi } from 'vitest';
import { Injector } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, of, throwError, type Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import { KillSwitchService, normaliseKillSwitch } from './kill-switch.service';

function serviceWith(answers: Array<() => Observable<unknown>>) {
  let i = 0;
  const api = { get: vi.fn(() => answers[Math.min(i++, answers.length - 1)]()), put: vi.fn() };
  const injector = Injector.create({
    providers: [{ provide: ApiService, useValue: api }, { provide: KillSwitchService }],
  });
  return injector.get(KillSwitchService);
}

async function poll(svc: KillSwitchService): Promise<void> {
  await firstValueFrom(svc.getGlobal()).catch(() => undefined);
}

describe('normaliseKillSwitch', () => {
  it('turns the engine’s bare boolean into a status (true = engaged)', () => {
    expect(normaliseKillSwitch(true)).toEqual({
      enabled: true,
      reason: null,
      changedAt: null,
      changedBy: null,
    });
  });

  it('keeps a disengaged switch (false is a value, not "no data")', () => {
    expect(normaliseKillSwitch(false)?.enabled).toBe(false);
  });

  it('passes a full status object through', () => {
    const dto = {
      enabled: true,
      reason: 'drill',
      changedAt: '2026-10-19T00:00:00Z',
      changedBy: 'op',
    };
    expect(normaliseKillSwitch(dto)).toBe(dto);
  });

  it('rejects anything else', () => {
    expect(normaliseKillSwitch(null)).toBeNull();
    expect(normaliseKillSwitch({})).toBeNull();
    expect(normaliseKillSwitch('true')).toBeNull();
  });
});

describe('KillSwitchService global read failure (failure ≠ last known state)', () => {
  const engaged = () => of({ status: true, data: true });
  const refused = () =>
    of({ status: false, data: null, message: 'Engine busy', responseCode: '-11' });
  const down = () => throwError(() => new HttpErrorResponse({ status: 0 }));

  it('one failed poll is a blip: the state is not marked unknown', async () => {
    const svc = serviceWith([engaged, down]);
    await poll(svc);
    await poll(svc);
    expect(svc.isGlobalEngaged()).toBe(true);
    expect(svc.globalReadFailure()).toBeNull();
  });

  it('two failed polls in a row mark the state unknown with the reason, keeping the last known value', async () => {
    const svc = serviceWith([engaged, down, down]);
    await poll(svc);
    await poll(svc);
    await poll(svc);
    expect(svc.isGlobalEngaged()).toBe(true);
    expect(svc.globalReadFailure()?.message).toBe('The engine could not be reached.');
  });

  it('a status:false answer is a failure too, carrying the engine message', async () => {
    const svc = serviceWith([refused]);
    await poll(svc);
    await poll(svc);
    expect(svc.isGlobalEngaged()).toBe(false);
    expect(svc.globalReadFailure()?.message).toBe('Engine busy');
  });

  it('keeps the first failure time while it keeps failing, and the next good read clears it', async () => {
    const svc = serviceWith([down, down, down, engaged]);
    await poll(svc);
    await poll(svc);
    const since = svc.globalReadFailure()?.since;
    await poll(svc);
    expect(svc.globalReadFailure()?.since).toBe(since);
    await poll(svc);
    expect(svc.globalReadFailure()).toBeNull();
    expect(svc.isGlobalEngaged()).toBe(true);
  });
});
