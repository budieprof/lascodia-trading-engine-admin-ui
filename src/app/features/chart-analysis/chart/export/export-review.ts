import { computed, linkedSignal, signal } from '@angular/core';
import { structuralEqual } from '@core/signals/structural-equal';
import type { NotificationService } from '@core/notifications/notification.service';
import {
  choicesFor,
  PRIVATE_DEFAULTS,
  redact,
  reportCsv,
  type ExportChoices,
  type ExportContext,
  type ExportFill,
  type ExportReport,
  type ExportTarget,
  type PriceFrame,
} from './export-data';
import { priceImage } from './export-image';

export interface ExportScope {
  /** Private guard values. Never spread this object into the document. */
  key: string;
  host: object;
  runs: readonly object[];
  context: ExportContext;
  fills: readonly ExportFill[];
  /** True only while waiting for the matching chart marks to paint. */
  paintPending?: boolean;
}
export interface ExportPreview {
  target: ExportTarget;
  options: ExportChoices;
  content: string;
  name: string;
  bars: number;
  fills: number;
  hasScripts: boolean;
  context: ExportContext;
}

interface Session {
  scope: ExportScope;
  report: ExportReport;
  preview: ExportPreview;
}

function matches(
  a: ExportScope,
  b: ExportScope | null,
  hasScripts: boolean,
  allowPending = false,
): boolean {
  return (
    !!b &&
    a.host === b.host &&
    a.key === b.key &&
    // A fresh run can reuse the title and key while withdrawing a plot.
    (!hasScripts ||
      (a.runs.length === b.runs.length && a.runs.every((run, i) => run === b.runs[i]))) &&
    structuralEqual(a.context, b.context) &&
    (b.paintPending ? allowPending : structuralEqual(a.fills, b.fills))
  );
}

function preview(
  report: ExportReport,
  target: ExportTarget,
  options: ExportChoices,
): ExportPreview {
  const selected = redact(report, options);
  const { context, bars, fills, columns } = report;
  const stem = (context.symbol + '-' + context.interval)
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .slice(0, 96);
  const csv = target === 'csv';
  return {
    context,
    target,
    options,
    name: 'chart-' + stem + (csv ? '.csv' : '.png'),
    content: csv ? reportCsv(selected) : priceImage(selected),
    bars: bars.length,
    fills: fills.length,
    hasScripts: columns.some((c) => c.script),
  };
}

/** Encode once, at preview. The clipboard receives those exact PNG bytes
 * within the user's activation, with no fetch or asynchronous encoding gap. */
function pngBlob(url: string): Blob {
  const bytes = atob(url.slice(url.indexOf(',') + 1));
  return new Blob([Uint8Array.from(bytes, (c) => c.charCodeAt(0))], { type: 'image/png' });
}

const expired = 'Chart data or access changed. Open a new preview.';

/** Local to the page. Polling the clock and the current quote must not
 * change a document the operator has already reviewed. */
export class ExportReview {
  readonly open = signal(false);
  private readonly scope = computed(() => (this.open() ? this.read() : null));
  readonly pending = computed(() => !!this.scope()?.paintPending);
  private readonly session = linkedSignal<ExportScope | null, Session | null>({
    source: this.scope,
    computation: (scope, previous) => {
      const active = previous?.value;
      // Keep the approved bytes during an ordinary poll. Scope, access and
      // selected runs still expire immediately, even before the next paint.
      return active && matches(active.scope, scope, active.preview.hasScripts, true)
        ? active
        : null;
    },
  });
  readonly preview = computed(() => this.session()?.preview ?? null);
  constructor(
    private readonly read: () => ExportScope | null,
    private readonly capture: (target: ExportTarget) => PriceFrame | null,
    private readonly notify: Pick<NotificationService, 'success' | 'error'>,
  ) {}

  start(target: ExportTarget) {
    this.cancel();
    const scope = this.read();
    if (!scope)
      return this.refuse('A current chart and market data access are required to export.');
    if (scope.paintPending)
      return this.refuse('Wait for the chart marks to finish drawing before exporting.');
    try {
      const frame = this.capture(target);
      if (!frame?.bars.length) return this.refuse('There are no plotted bars available to export.');
      const report = { ...frame, context: scope.context, fills: scope.fills };
      const prepared = preview(report, target, PRIVATE_DEFAULTS);
      if (!matches(scope, this.read(), prepared.hasScripts)) return this.refuse(expired);
      this.open.set(true);
      this.session.set({ scope, report, preview: prepared });
      return { ok: true, message: 'Export preview opened. Review it before saving.' };
    } catch {
      return this.refuse('The browser could not prepare the chart preview.');
    }
  }

  cancel(): void {
    this.open.set(false);
    this.session.set(null);
  }

  private refuse(message: string) {
    this.cancel();
    this.notify.error(message);
    return { ok: false, message };
  }

  private current(shown: ExportPreview): Session | null {
    const session = this.session();
    // Always read again at the action boundary, including after a file or
    // clipboard item is prepared. A pending paint never authorises a write.
    const scope = this.read();
    if (
      !session ||
      session.preview !== shown ||
      !scope ||
      !matches(session.scope, scope, shown.hasScripts, true)
    ) {
      this.refuse(expired);
      return null;
    }
    return scope.paintPending ? null : session;
  }

  change(shown: ExportPreview, key: keyof ExportChoices, activation?: Event): void {
    const session = this.current(shown);
    // Cancelling the native click rolls back the checkbox for Space and pointer
    // alike. Disabling it on every repaint would move focus out of the review.
    if (!session) return activation?.preventDefault();
    const options = choicesFor({ ...shown.options, [key]: !shown.options[key] });
    try {
      const prepared = preview(session.report, shown.target, options);
      if (!this.current(shown)) return activation?.preventDefault();
      this.session.set({ ...session, preview: prepared });
    } catch {
      activation?.preventDefault();
      this.refuse('The browser could not update the chart preview.');
    }
  }

  async confirm(shown: ExportPreview): Promise<void> {
    if (!this.current(shown)) return;
    const copy = shown.target === 'copy';
    let url: string | undefined;
    try {
      if (copy) {
        const clipboard = navigator.clipboard;
        if (!clipboard?.write || typeof ClipboardItem === 'undefined') {
          this.notify.error('Image copying is unavailable. Use Save image instead.');
          return;
        }
        const item = new ClipboardItem({ 'image/png': pngBlob(shown.content) });
        if (!this.current(shown)) return;
        const writing = clipboard.write([item]);
        this.cancel();
        await writing;
        this.notify.success('Chart image copied to the clipboard.');
      } else {
        if (shown.target === 'csv')
          url = URL.createObjectURL(new Blob([shown.content], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url ?? shown.content;
        link.download = shown.name;
        if (!this.current(shown)) return;
        link.click();
        this.cancel();
      }
    } catch {
      this.notify.error(
        copy ? 'The image could not be copied to the clipboard.' : 'The file could not be saved.',
      );
    } finally {
      if (url) {
        const created = url;
        setTimeout(() => URL.revokeObjectURL(created), 1000);
      }
    }
  }
}
