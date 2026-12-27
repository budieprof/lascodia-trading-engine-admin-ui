import { signal } from '@angular/core';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIVE_CUT, cutAt } from '../../replay/cut/information-cut';
import { ExportReview, type ExportScope } from './export-review';
import { IMAGE_FILL_LIMIT } from './export-image';
import type { PriceFrame } from './export-data';

const time = 1700000000123;
function setup() {
  const ctx = { fillText: vi.fn(), fillRect: vi.fn(), drawImage: vi.fn() };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  );
  const encode = vi
    .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
    .mockReturnValue('data:image/png;base64,AQID');
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const write = vi.fn(async (_items: ClipboardItem[]) => {});
  vi.stubGlobal('navigator', { clipboard: { write } });
  const prepare = vi.fn();
  vi.stubGlobal(
    'ClipboardItem',
    class {
      constructor(public readonly contents: Record<string, Blob>) {
        prepare(contents);
      }
    },
  );
  const create = vi.fn((_blob: Blob) => 'blob:chart');
  const revoke = vi.fn();
  vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke });
  const scope: ExportScope = {
    key: 'org:8:user:7:accounts:71',
    host: {},
    runs: [],
    context: {
      symbol: 'EURUSD',
      interval: '1h',
      style: 'Candles',
      source: 'Venue A',
      zone: 'UTC',
      cut: LIVE_CUT,
    },
    fills: [
      {
        source: 'closed',
        leg: 'exit',
        price: 1.123456789,
        side: 'sell',
        time,
        account: 7123,
        lots: 0.737,
        pnl: -456.78,
        currency: 'EUR',
        note: 'secret note',
      },
    ],
  };
  const read = signal<ExportScope | null>(scope);
  const blocked = vi.fn(() => false);
  const capture = vi.fn((): PriceFrame => ({
    bars: [{ time, open: 1.1, low: 1.1, high: 1.2, close: 1.19, volume: 83, values: [] }],
    columns: [],
  }));
  const notify = { error: vi.fn(), success: vi.fn() };
  const review = new ExportReview(() => (blocked() ? null : read()), capture, notify);
  const labels = () => ctx.fillText.mock.calls.map((c) => c[0]).join('\n');
  return {
    review,
    read,
    blocked,
    capture,
    notify,
    scope,
    click,
    create,
    revoke,
    write,
    prepare,
    encode,
    labels,
    ctx,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('C39/C40 · a write needs a current review', () => {
  it('keeps the six export choices focusable during a paint and guards their native clicks', () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        'src/app/features/chart-analysis/chart/export/export-preview.component.ts',
      ),
      'utf8',
    );
    const fieldset = source.match(/<fieldset[\s\S]*?<\/fieldset>/)![0];
    expect(fieldset).not.toContain('[disabled]="review().pending()"');
    expect(fieldset).toContain('[attr.aria-disabled]="review().pending()"');
    const inputs = fieldset.match(/<input[\s\S]*?\/>/g) ?? [];
    expect(inputs).toHaveLength(6);
    for (const input of inputs) {
      const key = input.match(/\[checked\]="opts\.(\w+)"/)![1];
      expect(input).toContain(`(click)="review().change(doc, '${key}', $event)"`);
      if (key === 'notes')
        expect(input).toContain('[disabled]="!opts.accounts || !opts.sizes || !opts.money"');
      else expect(input).not.toContain('[disabled]');
    }
  });

  it('cancels a pending checkbox activation without losing focus, then accepts it after the same fills repaint', () => {
    const { review, read, scope, click, write } = setup();
    review.start('csv');
    const shown = review.preview()!;
    const input = document.createElement('input');
    input.type = 'checkbox';
    document.body.append(input);
    try {
      input.addEventListener('click', (event) => review.change(shown, 'fills', event));
      input.focus();
      for (let poll = 0; poll < 3; poll++) {
        read.set({ ...scope, fills: [], paintPending: true });
        const activation = new MouseEvent('click', { bubbles: true, cancelable: true });
        expect(input.dispatchEvent(activation)).toBe(false);
        expect(activation.defaultPrevented).toBe(true);
        expect(input.checked).toBe(false);
        expect(document.activeElement).toBe(input);
        expect(review.preview()).toBe(shown);
        read.set({ ...scope, fills: scope.fills.map((fill) => ({ ...fill })) });
      }
      input.click();
      expect(input.checked).toBe(true);
      expect(review.preview()?.options.fills).toBe(true);
      expect(document.activeElement).toBe(input);
      expect(click).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
    } finally {
      input.remove();
    }
  });
  it.each(['csv', 'copy', 'png'] as const)(
    'blocks %s writes while paint is pending, even with no previous fills',
    async (target) => {
      const { review, scope, read, write, create, click } = setup();
      read.set({ ...scope, fills: [] });
      review.start(target);
      const shown = review.preview()!;
      read.set({ ...scope, fills: [], paintPending: true });
      await review.confirm(shown);
      expect(write).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
      expect(click).not.toHaveBeenCalled();
      expect(review.preview()).toBe(shown);
      read.set({ ...scope, fills: [], key: 'revoked', paintPending: true });
      expect(review.preview()).toBeNull();
      read.set({ ...scope, fills: [] });
      expect(review.preview()).toBeNull();
    },
  );

  it('blocks a new review while the first frame is pending', () => {
    const { review, scope, read, capture } = setup();
    read.set({ ...scope, fills: [], paintPending: true });
    expect(review.start('csv').ok).toBe(false);
    expect(capture).not.toHaveBeenCalled();
  });

  it('does not copy if painting starts during clipboard preparation', async () => {
    const { review, scope, read, prepare, write } = setup();
    review.start('copy');
    const shown = review.preview()!;
    prepare.mockImplementation(() => read.set({ ...scope, paintPending: true }));
    await review.confirm(shown);
    expect(write).not.toHaveBeenCalled();
    expect(review.preview()).toBe(shown);
  });

  it.each([true, false])(
    'retires an old Pine column when the same layer key gets a new result (included %s)',
    async (included) => {
      const { review, scope, read, capture, click } = setup();
      read.set({ ...scope, runs: [{ title: 'unchanged' }] });
      capture.mockReturnValue({
        bars: [{ time, open: 2, high: 3, low: 1, close: 2, volume: 2, values: [0.123456789] }],
        columns: [{ name: 'Pine plot 1', script: true }],
      });
      review.start('csv');
      if (included) review.change(review.preview()!, 'scripts');
      const shown = review.preview()!;
      expect(shown.content.includes('0.123456789')).toBe(included);
      read.set({ ...scope, runs: [{ title: 'unchanged' }] });
      expect(review.preview()).toBeNull();
      await review.confirm(shown);
      expect(click).not.toHaveBeenCalled();
    },
  );

  it('expires before presenting a preview if access changes while capturing the frame', () => {
    const { review, read, encode, click } = setup();
    encode.mockImplementation(() => {
      read.set(null);
      return 'data:image/png;base64,AQID';
    });
    expect(review.start('png').ok).toBe(false);
    expect(review.preview()).toBeNull();
    expect(review.open()).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });

  it('refuses missing access before reading any chart surface', () => {
    const { review, read, capture, click, create } = setup();
    read.set(null);
    expect(review.start('csv').ok).toBe(false);
    expect(capture).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it.each(['csv', 'copy', 'png'] as const)(
    'cancels a %s preview without writing or carrying over opt-ins',
    (target) => {
      const { review, click, write, create } = setup();
      expect(review.start(target).ok).toBe(true);
      review.change(review.preview()!, 'fills');
      expect(review.preview()?.options.fills).toBe(true);
      review.cancel();
      expect(review.preview()).toBeNull();
      expect(review.open()).toBe(false);
      review.start(target);
      expect(review.preview()?.options.fills).toBe(false);
      expect(click).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    },
  );

  it.each([
    'account',
    'tenant',
    'permission',
    'symbol',
    'interval',
    'zone',
    'cut',
    'source',
    'host',
    'hidden',
    'correction',
    'logout',
  ] as const)('discards a prepared document on %s change and never revives it', async (change) => {
    const { review, read, scope, click, write, create } = setup();
    review.start('csv');
    review.change(review.preview()!, 'fills');
    const old = review.preview()!;
    const next = { ...scope, context: { ...scope.context } };
    if (change === 'host') next.host = {};
    else if (change === 'hidden') next.fills = [];
    else if (change === 'correction') next.fills = [{ ...scope.fills[0], lots: 5 }];
    else if (change === 'cut') next.context.cut = cutAt(time, 'tick');
    else if (
      change === 'symbol' ||
      change === 'interval' ||
      change === 'zone' ||
      change === 'source'
    )
      next.context[change] = 'new';
    else next.key = change;
    read.set(change === 'logout' ? null : next);
    expect(review.preview()).toBeNull();
    read.set(scope);
    expect(review.preview()).toBeNull();
    await review.confirm(old);
    expect(click).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it.each(['csv', 'copy', 'png'] as const)(
    'rechecks non-reactive access before confirming %s',
    async (target) => {
      const { review, blocked, write, create, click } = setup();
      review.start(target);
      const shown = review.preview()!;
      blocked.mockReturnValue(true);
      await review.confirm(shown);
      expect(write).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
      expect(click).not.toHaveBeenCalled();
    },
  );

  it('rechecks the clipboard after creating the PNG item', async () => {
    const { review, prepare, blocked, write } = setup();
    review.start('copy');
    prepare.mockImplementation(() => blocked.mockReturnValue(true));
    await review.confirm(review.preview()!);
    expect(prepare).toHaveBeenCalledOnce();
    expect(write).not.toHaveBeenCalled();
  });

  it('revokes an unused URL after access changed during file preparation', async () => {
    vi.useFakeTimers();
    const { review, create, blocked, revoke, click } = setup();
    review.start('csv');
    create.mockImplementation(() => {
      blocked.mockReturnValue(true);
      return 'blob:expired';
    });
    await review.confirm(review.preview()!);
    expect(create).toHaveBeenCalledOnce();
    expect(click).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1001);
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:expired');
  });

  it('does not grant a previous preview authority to save a new selection', async () => {
    const { review, click } = setup();
    review.start('csv');
    const old = review.preview()!;
    review.change(old, 'fills');
    expect(review.preview()?.content).not.toBe(old.content);
    await review.confirm(old);
    expect(click).not.toHaveBeenCalled();
  });

  it('downloads the exact CSV once, even after an identical poll, then releases the URL', async () => {
    vi.useFakeTimers();
    const { review, read, scope, capture, create, click, revoke } = setup();
    review.start('csv');
    const old = review.preview()!;
    read.set({ ...scope, fills: [{ ...scope.fills[0] }] });
    expect(review.preview()).toBe(old);
    await review.confirm(old);
    expect(click).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledOnce();
    expect(await create.mock.calls[0][0].text()).toBe(old.content);
    expect(capture).toHaveBeenCalledOnce();
    expect(review.open()).toBe(false);
    vi.advanceTimersByTime(1001);
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:chart');
  });

  it('builds a private PNG without sampling any chart pixels and copies those same bytes', async () => {
    const { review, ctx, labels, prepare, write, encode, click } = setup();
    review.start('copy');
    expect(labels()).toContain('EURUSD  ·  1h  ·  Candles');
    expect(labels()).toContain('Source Venue A');
    expect(labels()).toContain('Chart time zone UTC');
    expect(labels()).toContain('Replay Off');
    expect(labels()).toContain('Cutoff (UTC, exclusive) Live · no cutoff');
    expect(labels()).toContain(new Date(time).toISOString());
    expect(labels()).not.toMatch(/7123|0\.737|456\.78|secret note|1\.123456789/);
    expect(ctx.drawImage).not.toHaveBeenCalled();
    await review.confirm(review.preview()!);
    expect(write).toHaveBeenCalledOnce();
    expect(encode).toHaveBeenCalledOnce();
    expect(
      Array.from(new Uint8Array(await prepare.mock.calls[0][0]['image/png'].arrayBuffer())),
    ).toEqual([1, 2, 3]);
    expect(click).not.toHaveBeenCalled();
  });

  it('labels the image limit and removes exit notes immediately on a renewed redaction', async () => {
    const { review, read, scope, ctx, labels, click, capture } = setup();
    read.set({
      ...scope,
      fills: Array.from({ length: IMAGE_FILL_LIMIT + 1 }, (_, i) => ({
        ...scope.fills[0],
        time: time + i,
      })),
    });
    review.start('png');
    for (const key of ['fills', 'accounts', 'sizes', 'money', 'notes'] as const)
      review.change(review.preview()!, key);
    expect(labels()).toContain('Latest 12 of 13 visible fills');
    expect(labels()).toContain('secret note');
    ctx.fillText.mockClear();
    review.change(review.preview()!, 'accounts');
    expect(labels()).not.toMatch(/secret note|7123/);
    expect(labels()).toContain('0.737 lots');
    expect(labels()).toContain('-456.78 EUR');
    await review.confirm(review.preview()!);
    expect(click).toHaveBeenCalledOnce();
    expect(capture).toHaveBeenCalledOnce();
  });

  it('refuses a failed PNG encoding without opening the legacy path', () => {
    const { review, encode, click, notify } = setup();
    encode.mockReturnValue('data:,');
    expect(review.start('png').ok).toBe(false);
    expect(review.preview()).toBeNull();
    expect(click).not.toHaveBeenCalled();
    expect(notify.error).toHaveBeenCalledOnce();
  });
});
