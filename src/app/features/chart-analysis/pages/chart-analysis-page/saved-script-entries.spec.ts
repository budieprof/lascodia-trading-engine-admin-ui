import { describe, expect, it, vi } from 'vitest';
import { EMPTY, of, Subject, take, throwError } from 'rxjs';
import { SavedScriptEntries } from './saved-script-entries';
import type { SavedSource } from '../../scripts/script-attachment';

const detail: SavedSource = { id: '9', name: 'Trend', source: 'plot(close)', kind: 'indicator' };

describe('shared saved script versions', () => {
  const setup = () => {
    let grant = { reader: 'first', allowed: true };
    const entries = new SavedScriptEntries(() => grant);
    const response = new Subject<SavedSource>();
    const request = vi.fn(() => response);
    const entry = entries.request(9, request);
    return {
      entry,
      entries,
      request,
      response,
      change: (reader: string, allowed = true) => {
        grant = { reader, allowed };
      },
    };
  };

  it('reads once across main and linked inputs and replays after take(1)', () => {
    const { entry, entries, request, response } = setup();
    const second = entries.request(9, request);
    expect(second).toBe(entry);
    expect(request).not.toHaveBeenCalled();
    const received: SavedSource[] = [];
    for (const consumer of [entry, second])
      consumer.source.pipe(take(1)).subscribe((saved) => received.push(saved));
    expect(entries.activeReads).toBe(1);
    response.next(detail);
    expect(response.observed).toBe(false);
    expect(entries.activeReads).toBe(0);
    entry.source.subscribe((saved) => received.push(saved));
    expect(received).toEqual([detail, detail, detail]);
    expect(request).toHaveBeenCalledOnce();
  });

  it('does not reopen a synchronous detail when a later pane subscribes', () => {
    const grant = { allowed: true };
    const entries = new SavedScriptEntries(() => grant);
    const request = vi.fn(() => of(detail));
    for (let i = 0; i < 3; i++)
      entries
        .request(9, request)
        .source.pipe(take(1))
        .subscribe((saved) => expect(saved).toEqual(detail));
    expect(request).toHaveBeenCalledOnce();
    expect(entries.activeReads).toBe(0);
  });

  it('cancels only when the last waiting attachment leaves', () => {
    const { entry, entries, response } = setup();
    const first = entry.source.subscribe();
    const second = entry.source.subscribe();
    first.unsubscribe();
    expect(response.observed).toBe(true);
    second.unsubscribe();
    expect(response.observed).toBe(false);
    expect(entries.activeReads).toBe(0);
  });

  it.each(['success', 'error', 'grant', 'layout', 'removed', 'save'])(
    'serializes fresh attachments without inheriting a retired confirmation (%s)',
    (stage) => {
      const { entry, entries, response, change } = setup();
      const first = vi.fn();
      const second = vi.fn();
      const third = vi.fn();
      const fresh = new Subject<SavedSource>();
      const other = new Subject<SavedSource>();
      entry.source.pipe(take(1)).subscribe({ next: first, error: vi.fn() });
      const a = entries.freshForAttachment(9, fresh).subscribe(second);
      const b = entries.freshForAttachment(9, other).subscribe(third);
      expect(entries.activeReads).toBe(1);
      expect(response.observed).toBe(true);
      expect(fresh.observed).toBe(false);
      if (stage === 'grant') change('other');
      if (stage === 'layout') entries.clear();
      if (stage === 'removed') {
        a.unsubscribe();
        b.unsubscribe();
      }
      if (stage === 'save') entries.discard(9);
      if (stage === 'error') response.error(new Error('Unavailable'));
      else response.next(detail);
      const attached = stage === 'success' || stage === 'error';
      expect(first).toHaveBeenCalledTimes(Number(stage === 'success' || stage === 'removed'));
      expect(entries.activeReads).toBe(Number(attached));
      expect(fresh.observed).toBe(attached);
      expect(other.observed).toBe(false);
      expect(second).not.toHaveBeenCalled();
      expect(third).not.toHaveBeenCalled();
      fresh.next({ ...detail, source: 'plot(high)' });
      for (const receive of [second, third]) {
        if (attached)
          expect(receive).toHaveBeenCalledExactlyOnceWith({ ...detail, source: 'plot(high)' });
        else expect(receive).not.toHaveBeenCalled();
      }
      expect(entries.activeReads).toBe(0);
    },
  );

  it.each(['save', 'reader', 'regrant', 'layout'])(
    'invalidates waiting and verified answers on %s',
    (stage) => {
      for (const answered of [false, true]) {
        const { entry, entries, response, change, request } = setup();
        const received = vi.fn();
        entry.source.subscribe(received);
        if (answered) response.next(detail);
        expect(received).toHaveBeenCalledTimes(Number(answered));
        received.mockClear();
        if (stage === 'save') entries.discard(9);
        if (stage === 'reader') change('second');
        if (stage === 'regrant') {
          change('first', false);
          entries.sync();
          const denied = entries.request(9, request);
          denied.source.subscribe(received);
          change('first');
        }
        if (stage === 'layout') entries.clear();
        expect(entry.latest).toBeUndefined();
        const fresh = entries.request(9, () => of({ ...detail, source: 'plot(low)' }));
        expect(fresh.version).toBeGreaterThan(entry.version);
        expect(response.observed).toBe(false);
        response.next(detail);
        entry.source.subscribe(received);
        expect(request).toHaveBeenCalledOnce();
        expect(received).not.toHaveBeenCalled();
        fresh.source.subscribe(received);
        expect(received).toHaveBeenCalledExactlyOnceWith({ ...detail, source: 'plot(low)' });
      }
    },
  );

  it.each(['text', 'error'])(
    'rejects late %s before the permission effect observes the new grant',
    (stage) => {
      const { entry, response, change } = setup();
      const next = vi.fn();
      const error = vi.fn();
      entry.source.subscribe({ next, error });
      change('second');
      if (stage === 'text') response.next(detail);
      else response.error(new Error('offline'));
      expect(entry.latest).toBeUndefined();
      expect(next).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
      expect(response.observed).toBe(false);
    },
  );

  it('shares a failure with both waiters and opens only one request on the next retry', () => {
    const { entry, entries, response, request } = setup();
    const failed = vi.fn();
    entry.source.subscribe({ error: failed });
    entries.request(9, request).source.subscribe({ error: failed });
    const error = new Error('Offline');
    response.error(error);
    expect(failed.mock.calls).toEqual([[error], [error]]);
    expect(response.observed).toBe(false);
    expect(entries.activeReads).toBe(0);
    expect(request).toHaveBeenCalledOnce();

    const answer = new Subject<SavedSource>();
    const next = vi.fn();
    const fetch = vi.fn(() => answer);
    for (let i = 0; i < 2; i++) {
      entries.retryFailed(9);
      entries.request(9, fetch).source.subscribe(next);
    }
    expect(fetch).toHaveBeenCalledOnce();
    expect(entries.activeReads).toBe(1);
    answer.next(detail);
    expect(next.mock.calls).toEqual([[detail], [detail]]);
    expect(entries.activeReads).toBe(0);
    entries.retryFailed(9);
    expect(entries.get(9)?.latest).toBe(detail);
  });

  it('keeps another script’s read alive when one id is superseded', () => {
    const { entry, entries, response } = setup();
    const other = new Subject<SavedSource>();
    const received = vi.fn();
    entry.source.subscribe();
    entries.request(10, () => other).source.subscribe(received);
    expect(entries.activeReads).toBe(2);
    entries.discard(9);
    expect(entries.activeReads).toBe(1);
    expect(response.observed).toBe(false);
    other.next({ ...detail, id: '10' });
    expect(received).toHaveBeenCalledExactlyOnceWith({ ...detail, id: '10' });
    expect(entries.activeReads).toBe(0);
  });

  it.each(['empty', 'error', 'wrong id', 'invalid'])(
    'shares one failed request without polling after %s',
    (stage) => {
      const grant = { allowed: true };
      const entries = new SavedScriptEntries(() => grant);
      const read = vi.fn(() =>
        stage === 'empty'
          ? EMPTY
          : stage === 'error'
            ? throwError(() => new Error('offline'))
            : of({
                ...detail,
                id: stage === 'wrong id' ? '3' : '9',
                source: stage === 'invalid' ? '' : detail.source,
              }),
      );
      const error = vi.fn();
      const next = vi.fn();
      for (let i = 0; i < 2; i++) entries.request(9, read).source.subscribe({ error, next });
      expect(error).toHaveBeenCalledTimes(2);
      expect(next).not.toHaveBeenCalled();
      expect(read).toHaveBeenCalledOnce();
      expect(entries.activeReads).toBe(0);
      expect(entries.get(9)?.latest).toBeUndefined();
      entries.discard(9);
      entries.request(9, () => of(detail)).source.subscribe(next);
      expect(next).toHaveBeenCalledExactlyOnceWith(detail);
    },
  );
});
