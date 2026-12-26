import { describe, expect, it } from 'vitest';
import { Observable, Subject } from 'rxjs';

import { LATE, onlyCurrent, RequestSequencer, selectionKey } from './request-sequencer';

describe('selectionKey', () => {
  it('is the symbol upper-cased with the other parts in a fixed order', () => {
    expect(selectionKey({ symbol: ' eurusd ' })).toBe('EURUSD|||');
    expect(
      selectionKey({ symbol: 'EURUSD', resolution: '60', accounts: '1,2', organisation: 7 }),
    ).toBe('EURUSD|60|1,2|7');
  });
});

describe('RequestSequencer', () => {
  it('releases a synchronous read when applying it switches selection', () => {
    const reads = new RequestSequencer();
    reads.select('A');
    let released = 0;
    const seen: number[] = [];
    new Observable<number>((sub) => {
      sub.next(1);
      sub.next(2);
      return () => released++;
    })
      .pipe(onlyCurrent(reads, reads.begin()))
      .subscribe((value) => {
        seen.push(value);
        reads.select('B');
      });
    expect(seen).toEqual([1]);
    expect(released).toBe(1);
  });

  it('keeps a ticket current while the selection stays', () => {
    const s = new RequestSequencer();
    s.select({ symbol: 'EURUSD' });
    const t = s.begin('bars');
    expect(s.isCurrent(t)).toBe(true);
    expect(s.select({ symbol: 'eurusd' })).toBe(false);
    expect(s.isCurrent(t)).toBe(true);
  });

  it('drops every channel and aborts on a symbol change', () => {
    const s = new RequestSequencer();
    s.select({ symbol: 'EURUSD' });
    const bars = s.begin('bars');
    const orders = s.begin('orders');
    expect(s.select({ symbol: 'GBPUSD' })).toBe(true);
    expect(s.isCurrent(bars)).toBe(false);
    expect(s.isCurrent(orders)).toBe(false);
    expect(bars.signal.aborted).toBe(true);
    // The new selection's requests get a live signal.
    expect(s.begin('bars').signal.aborted).toBe(false);
  });

  it('drops on an account change too (NFR-CH06)', () => {
    const s = new RequestSequencer();
    s.select({ symbol: 'EURUSD', accounts: '27' });
    const t = s.begin('positions');
    s.select({ symbol: 'EURUSD', accounts: '27,31' });
    expect(s.isCurrent(t)).toBe(false);
  });

  it('a newer request on the same channel supersedes the older one, not other channels', () => {
    const s = new RequestSequencer();
    s.select('A');
    const first = s.begin('positions');
    const orders = s.begin('orders');
    const second = s.begin('positions');
    expect(s.isCurrent(first)).toBe(false);
    expect(s.isCurrent(second)).toBe(true);
    expect(s.isCurrent(orders)).toBe(true);
    expect(first.signal.aborted).toBe(false);
  });

  it('a switch back to the earlier symbol does not revive its old tickets', () => {
    const s = new RequestSequencer();
    s.select('EURUSD');
    const t = s.begin();
    s.select('GBPUSD');
    s.select('EURUSD');
    expect(s.isCurrent(t)).toBe(false);
  });

  it('accept applies a current answer and counts a late one', () => {
    const s = new RequestSequencer();
    s.select('EURUSD');
    const t = s.begin();
    const seen: number[] = [];
    expect(s.accept(t, 1, (v) => seen.push(v))).toBe(true);
    s.select('GBPUSD');
    expect(s.accept(t, 2, (v) => seen.push(v))).toBe(false);
    expect(seen).toEqual([1]);
    expect(s.dropped).toBe(1);
  });

  it('settle answers LATE for a value or an error that lands after the change', async () => {
    const s = new RequestSequencer();
    s.select('EURUSD');
    let resolve!: (v: string) => void;
    const t = s.begin();
    const pending = s.settle(t, new Promise<string>((r) => (resolve = r)));
    s.select('GBPUSD');
    resolve('bars of EURUSD');
    expect(await pending).toBe(LATE);

    const t2 = s.begin();
    const failed = s.settle(t2, Promise.reject(new Error('boom')));
    s.select('USDJPY');
    expect(await failed).toBe(LATE);
    expect(s.dropped).toBe(2);
  });

  it('settle passes a current value and a current error through', async () => {
    const s = new RequestSequencer();
    s.select('EURUSD');
    expect(await s.settle(s.begin(), Promise.resolve(5))).toBe(5);
    await expect(s.settle(s.begin(), Promise.reject(new Error('boom')))).rejects.toThrow('boom');
  });

  it('begin before any select is for the empty selection, and dispose aborts everything', () => {
    const s = new RequestSequencer();
    const t = s.begin();
    expect(s.isCurrent(t)).toBe(true);
    expect(s.current).toBe('');
    s.dispose();
    expect(s.isCurrent(t)).toBe(false);
    expect(t.signal.aborted).toBe(true);
  });
});

describe('onlyCurrent', () => {
  it('passes values while current and unsubscribes the source on a selection change', () => {
    const s = new RequestSequencer();
    s.select('EURUSD');
    const source = new Subject<number>();
    const seen: number[] = [];
    let completed = false;
    source.pipe(onlyCurrent(s, s.begin('bars'))).subscribe({
      next: (v) => seen.push(v),
      complete: () => (completed = true),
    });
    source.next(1);
    s.select('GBPUSD');
    source.next(2);
    expect(seen).toEqual([1]);
    expect(completed).toBe(true);
    expect(source.observed).toBe(false);
  });

  it('drops a value superseded on its channel without ending the stream early', () => {
    const s = new RequestSequencer();
    s.select('EURUSD');
    const source = new Subject<number>();
    const seen: number[] = [];
    source.pipe(onlyCurrent(s, s.begin('orders'))).subscribe((v) => seen.push(v));
    s.begin('orders');
    source.next(1);
    expect(seen).toEqual([]);
    expect(s.dropped).toBe(1);
  });

  it('turns a late error into completion, never an error shown for the old selection', () => {
    const s = new RequestSequencer();
    s.select('EURUSD');
    const source = new Subject<number>();
    let errored = false;
    source.pipe(onlyCurrent(s, s.begin())).subscribe({ error: () => (errored = true) });
    s.begin(); // superseded on its channel, selection unchanged
    source.error(new Error('late'));
    expect(errored).toBe(false);
  });

  it('completes at once for a ticket that is already stale', () => {
    const s = new RequestSequencer();
    s.select('EURUSD');
    const t = s.begin();
    s.select('GBPUSD');
    const source = new Subject<number>();
    let completed = false;
    source.pipe(onlyCurrent(s, t)).subscribe({ complete: () => (completed = true) });
    expect(completed).toBe(true);
    expect(source.observed).toBe(false);
  });
});
