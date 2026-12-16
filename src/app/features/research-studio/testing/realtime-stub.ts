import { type Provider, signal } from '@angular/core';
import { HubConnectionState } from '@microsoft/signalr';
import { Subject, filter, map } from 'rxjs';

import { RealtimeService } from '@core/realtime/realtime.service';

/**
 * A RealtimeService stand-in for Studio component specs: no socket, a settable hub state and `push(name, payload)` to
 * deliver a server event (only the members Studio services read).
 */
export function realtimeStub(initial: HubConnectionState = HubConnectionState.Connected) {
  const pushes = new Subject<{ name: string; payload: unknown }>();
  const state = signal(initial);
  const stub = {
    state,
    connect: () => Promise.resolve(),
    on: (name: string) =>
      pushes.pipe(
        filter((m) => m.name === name),
        map((m) => m.payload),
      ),
  };
  return {
    provider: { provide: RealtimeService, useValue: stub } as Provider,
    state,
    push: (name: string, payload: unknown) => pushes.next({ name, payload }),
  };
}
