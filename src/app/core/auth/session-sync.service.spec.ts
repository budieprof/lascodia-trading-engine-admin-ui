import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Injector, runInInjectionContext, signal } from '@angular/core';

import { BrowserLocation } from '@core/browser/browser-location';
import { NotificationService } from '@core/notifications/notification.service';
import { LAST_TENANT_KEY, LAST_USER_KEY, appStorage } from '@core/storage/app-storage';
import { bffSession } from '@core/testing/bff-fixtures';

import { BffSessionService } from './bff-session.service';
import type { BffSession } from './bff.types';
import { IDENTITY_CHANGED_NOTICE, SessionSyncService } from './session-sync.service';

/**
 * Security review 2026-12-22: one browser, one cookie session, several tabs. When ANOTHER PERSON signs in (same
 * organisation or not), every tab still showing the previous person must reload — their pages, stores and
 * permission-gated controls belong to someone else. Before, only an organisation change was announced.
 */
describe('SessionSyncService — another person in the same browser', () => {
  const posted: unknown[] = [];
  class FakeChannel {
    onmessage: ((e: MessageEvent) => void) | null = null;
    postMessage(m: unknown) {
      posted.push(m);
    }
    close() {}
  }
  const original = globalThis.BroadcastChannel;

  function setup(current: BffSession | null) {
    const session = signal<BffSession | null>(current);
    const browser = { reload: vi.fn(), assign: vi.fn() };
    const notify = { warning: vi.fn(), error: vi.fn() };
    const injector = Injector.create({
      providers: [
        {
          provide: BffSessionService,
          useValue: { session, clear: vi.fn(() => session.set(null)) },
        },
        { provide: BrowserLocation, useValue: browser },
        { provide: NotificationService, useValue: notify },
        { provide: SessionSyncService, useClass: SessionSyncService },
      ],
    });
    const sync = runInInjectionContext(injector, () => injector.get(SessionSyncService));
    sync.start();
    return { sync, browser, notify, session };
  }

  beforeEach(() => {
    posted.length = 0;
    localStorage.clear();
    (globalThis as { BroadcastChannel: unknown }).BroadcastChannel = FakeChannel;
    vi.useFakeTimers();
  });
  afterEach(() => {
    (globalThis as { BroadcastChannel: unknown }).BroadcastChannel = original;
    vi.useRealTimers();
  });

  it('a load as a different person (same organisation) announces it; the same person does not', () => {
    const { sync } = setup(bffSession());
    sync.noteSessionAtStartup(3, 12); // first load: nothing to compare
    expect(posted).toEqual([]);
    sync.noteSessionAtStartup(3, 12); // same person again
    expect(posted).toEqual([]);
    sync.noteSessionAtStartup(3, 99); // Bob signed in in this browser
    expect(posted).toEqual([{ type: 'identity-changed', tenantId: 3, userId: 99 }]);
    expect(appStorage.getItem(LAST_USER_KEY)).toBe('99');
    expect(appStorage.getItem(LAST_TENANT_KEY)).toBe('3');
  });

  it('a tab showing another person reloads at once on the announcement; a tab of that person ignores it', () => {
    const alice = setup(
      bffSession({ user: { id: 12, username: 'alice', displayName: 'Alice', email: 'a@x' } }),
    );
    alice.sync.receive({ type: 'identity-changed', tenantId: 3, userId: 99 });
    expect(alice.notify.warning).toHaveBeenCalledWith(IDENTITY_CHANGED_NOTICE);
    expect(alice.browser.reload).toHaveBeenCalledTimes(1);
    // a burst acts once
    alice.sync.receive({ type: 'identity-changed', tenantId: 3, userId: 99 });
    expect(alice.browser.reload).toHaveBeenCalledTimes(1);

    const bob = setup(
      bffSession({ user: { id: 99, username: 'bob', displayName: 'Bob', email: 'b@x' } }),
    );
    bob.sync.receive({ type: 'identity-changed', tenantId: 3, userId: 99 });
    expect(bob.browser.reload).not.toHaveBeenCalled();
  });

  it('an organisation switch by the SAME person keeps its delayed reload; by another person it reloads at once', () => {
    const same = setup(bffSession());
    same.sync.receive({ type: 'tenant-switched', tenantId: 1, userId: 12 });
    expect(same.browser.reload).not.toHaveBeenCalled();
    vi.runOnlyPendingTimers();
    expect(same.browser.reload).toHaveBeenCalledTimes(1);

    const other = setup(bffSession());
    other.sync.receive({ type: 'tenant-switched', tenantId: 1, userId: 99 });
    expect(other.browser.reload).toHaveBeenCalledTimes(1);
  });

  it('a signed-out tab has nothing to protect', () => {
    const t = setup(null);
    t.sync.receive({ type: 'identity-changed', tenantId: 3, userId: 99 });
    expect(t.browser.reload).not.toHaveBeenCalled();
  });

  it('a cancelled reload (unsaved-changes prompt) still leaves the previous person’s page', () => {
    const t = setup(bffSession());
    const leave = vi.fn();
    t.sync.identityChanged(leave);
    expect(t.browser.reload).toHaveBeenCalledTimes(1);
    vi.runOnlyPendingTimers();
    expect(leave).toHaveBeenCalledTimes(1);
  });
});
