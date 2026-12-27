import { Injector, runInInjectionContext } from '@angular/core';
import { HubConnectionState } from '@microsoft/signalr';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { AuthService } from '@core/auth/auth.service';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ScriptingRealtimeService } from './scripting-realtime.service';

function connected() {
  const injector = Injector.create({
    providers: [
      { provide: AuthService, useValue: { isAuthenticated: () => false } },
      { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: '' } },
    ],
  });
  onTestFinished(() => injector.destroy());
  const service = runInInjectionContext(injector, () => new ScriptingRealtimeService());
  const invoke = vi.fn(async (_method: string, _id: string) => ({ seq: 1 }));
  const stop = vi.fn(async () => undefined);
  // No connection builder, tickets or transport. Exercise the service's
  // real join, leave and reconnect bookkeeping against an already open hub.
  Object.assign(service, { connection: { state: HubConnectionState.Connected, invoke, stop } });
  return { service, invoke, stop };
}

describe('Scripting hub session boundaries', () => {
  it('forgets a foreign room without sending its id and closes only an idle hub', async () => {
    const { service, invoke, stop } = connected();
    await service.subscribe('old');
    await service.subscribe('other');
    invoke.mockClear();
    service.forget('old');
    expect(stop).not.toHaveBeenCalled();
    await service['rejoin']();
    expect(invoke.mock.calls).toEqual([['SubscribeScriptSessionPatches', 'other']]);
    service.forget('other');
    expect(stop).toHaveBeenCalledOnce();
    expect(invoke).toHaveBeenCalledOnce();
  });
});
