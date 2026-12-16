import { Injector, runInInjectionContext } from '@angular/core';
import { HubConnectionBuilder, HubConnectionState, type HubConnection } from '@microsoft/signalr';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { RealtimeService } from './realtime.service';

vi.mock('./hub-auth', () => ({
  hubConnectPlan: async () => ({ url: 'http://127.0.0.1/trading', options: {} }),
}));

class Hub {
  state = HubConnectionState.Connected;
  handlers = new Map<string, (payload: unknown) => void>();
  reconnecting = () => {};
  rejoined = () => {};
  closed = () => {};
  on(name: string, callback: (payload: unknown) => void) {
    this.handlers.set(name, callback);
  }
  onreconnecting(callback: () => void) {
    this.reconnecting = callback;
  }
  onreconnected(callback: () => void) {
    this.rejoined = callback;
  }
  onclose(callback: () => void) {
    this.closed = callback;
  }
  start = vi.fn(async () => {});
  stop = vi.fn(async () => {});
  invoke = vi.fn(async (_name: string, ..._args: unknown[]) => {});
}

function session() {
  const first = new Hub();
  const next = new Hub();
  vi.spyOn(HubConnectionBuilder.prototype, 'build')
    .mockReturnValueOnce(first as unknown as HubConnection)
    .mockReturnValueOnce(next as unknown as HubConnection);
  const auth = { mode: 'bff', isAuthenticated: vi.fn(() => true) };
  const injector = Injector.create({
    providers: [
      { provide: AuthService, useValue: auth },
      { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://127.0.0.1' } },
    ],
  });
  const service = runInInjectionContext(injector, () => new RealtimeService());
  const received: unknown[] = [];
  service.on('orderFilled').subscribe((value) => received.push(value));
  return { service, first, next, auth, received, injector };
}

describe('Trading hub session boundaries', () => {
  afterEach(() => vi.restoreAllMocks());

  it('drops buffered fills after revocation, before the disconnect effect runs', async () => {
    const { service, first, auth, received, injector } = session();
    try {
      await service.connect();
      first.handlers.get('orderFilled')!(71);
      auth.isAuthenticated.mockReturnValue(false);
      first.handlers.get('orderFilled')!(72);
      expect(received).toEqual([71]);
    } finally {
      injector.destroy();
    }
  });

  it('keeps root listeners but drops old rooms, late callbacks and stale stop completion', async () => {
    const { service, first, next, received, injector } = session();
    try {
      await service.connect();
      await service.join('account-71', 'EnterRoom', 'account-71');
      let finish!: () => void;
      first.stop.mockImplementationOnce(() => new Promise<void>((done) => (finish = done)));
      const stopping = service.disconnect();
      await service.connect();
      await service.join('account-81', 'EnterRoom', 'account-81');
      first.handlers.get('orderFilled')!(71);
      first.reconnecting();
      first.rejoined();
      first.closed();
      finish();
      await stopping;
      next.handlers.get('orderFilled')!(81);
      expect(received).toEqual([81]);
      expect(service.isConnected()).toBe(true);
      expect(next.invoke.mock.calls).toEqual([['EnterRoom', 'account-81']]);
      next.reconnecting();
      next.rejoined();
      expect(next.invoke).toHaveBeenCalledTimes(2);
    } finally {
      injector.destroy();
    }
  });

  it('does not replay a room removed while another join was awaiting its acknowledgement', async () => {
    const { service, first, injector } = session();
    try {
      await service.join('keep', 'EnterRoom', 'keep');
      await service.join('leave', 'EnterRoom', 'leave');
      let finish!: () => void;
      first.invoke.mockImplementationOnce(() => new Promise<void>((done) => (finish = done)));
      const opening = service.connect();
      await vi.waitFor(() => expect(first.invoke).toHaveBeenCalledOnce());
      await service.leave('leave', 'LeaveRoom', 'leave');
      finish();
      await opening;
      expect(first.invoke.mock.calls).toEqual([
        ['EnterRoom', 'keep'],
        ['LeaveRoom', 'leave'],
      ]);
    } finally {
      injector.destroy();
    }
  });
});
