import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { of } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { RiMemoryApiService } from '@features/research-studio/intelligence/services/ri-api.service';
import { labEnvelope, labFailure } from '@features/research-studio/laboratory/model/lab.logic';

import {
  CHART_LAB_PERMISSIONS,
  type ChartLabPort,
  type ChartSelection,
} from '../chart-lab.contracts';
import { ChartLabState } from '../chart-lab-state';
import { ChartLabSelectionQuestionComponent } from './chart-lab-selection-question.component';
import { CutVeilPrimitive } from './cut-veil-primitive';
import { DEVELOPMENT_LABEL, buildSelection, utcText, withDigest } from './selection';
import { SelectionBandPrimitive } from './selection-primitive';
import { selectionOfQuestion, type SelectionSource } from './selection-wire';

/** The reopen read (`?labQuestion=<id>`), every state worded. */
type ReopenState =
  | { kind: 'none' }
  | { kind: 'loading'; id: number }
  | { kind: 'ready'; id: number; source: SelectionSource }
  | { kind: 'no-selection'; id: number }
  | { kind: 'failed'; id: number; text: string };

export const NO_SELECTION_TEXT = 'This question carries no chart selection';

function positiveId(v: string | null): number | null {
  if (!v || !/^\d+$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * P2-A · selection capture, the RI question from a selection, and read-only reopen (`?labQuestion=<id>`). Captures
 * what the operator points at; never evaluates. A selection is development data, labelled so everywhere.
 */
@Component({
  selector: 'app-chart-lab-selection',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChartLabSelectionQuestionComponent],
  styles: `
    :host {
      display: block;
    }
    .dev {
      border: 1px solid var(--warning, #9a6700);
      color: var(--warning, #9a6700);
      border-radius: 4px;
      padding: 3px 6px;
      margin: 4px 0;
    }
    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 2px 8px;
      margin: 4px 0;
    }
    dt {
      color: var(--text-muted, #57606a);
    }
    dd {
      margin: 0;
      word-break: break-word;
    }
    button {
      font: inherit;
      margin: 2px 4px 2px 0;
      padding: 2px 8px;
      border: 1px solid var(--border, #c9ced6);
      border-radius: 4px;
      background: var(--surface, #fff);
      color: inherit;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.55;
      cursor: default;
    }
    textarea {
      font: inherit;
      width: 100%;
      box-sizing: border-box;
      min-height: 36px;
      border: 1px solid var(--border, #c9ced6);
      border-radius: 4px;
      background: var(--surface, #fff);
      color: inherit;
    }
    .note {
      color: var(--text-muted, #57606a);
      margin: 2px 0;
    }
    .bad {
      color: var(--danger, #cf222e);
    }
  `,
  template: `
    @switch (reopen().kind) {
      @case ('loading') {
        <p class="note" data-testid="chart-lab-selection-reopen-loading">
          Reading research question #{{ reopenId() }}…
        </p>
      }
      @case ('no-selection') {
        <p class="bad" data-testid="chart-lab-selection-reopen-none">
          {{ noSelectionText }} (question #{{ reopenId() }}).
        </p>
      }
      @case ('failed') {
        <p class="bad" data-testid="chart-lab-selection-reopen-failed">{{ reopenText() }}</p>
      }
    }

    @if (readOnly() && selection()) {
      <p data-testid="chart-lab-selection-readonly">
        Read only: the selection recorded in question #{{ state.questionId() }}.
        {{ sourceText() }} Bars after its clock are hidden.
      </p>
      <button type="button" data-testid="chart-lab-selection-close" (click)="closeReopened()">
        Close this selection
      </button>
    } @else if (!readOnly()) {
      <div>
        <button
          type="button"
          data-testid="chart-lab-selection-visible"
          [disabled]="picking() !== null"
          (click)="useVisible()"
        >
          Use visible range
        </button>
        <button
          type="button"
          data-testid="chart-lab-selection-pick"
          [disabled]="picking() !== null"
          (click)="pickWindow()"
        >
          Pick start / end
        </button>
        <button
          type="button"
          data-testid="chart-lab-selection-band"
          [disabled]="picking() !== null || fromMs() === null"
          (click)="pickBand()"
        >
          Pick price band
        </button>
        @if (priceLow() !== null) {
          <button type="button" data-testid="chart-lab-selection-band-clear" (click)="clearBand()">
            Clear price band
          </button>
        }
        @if (picking(); as p) {
          <p class="note" data-testid="chart-lab-selection-picking" role="status">
            {{ p }}
            <button type="button" (click)="cancelPick()">Cancel</button>
          </p>
        }
      </div>
      <label class="note" for="cls-note">Note (optional)</label>
      <textarea
        id="cls-note"
        data-testid="chart-lab-selection-note"
        [value]="note()"
        (change)="setNote($any($event.target).value)"
      ></textarea>
    }

    @if (problem(); as p) {
      <p class="bad" data-testid="chart-lab-selection-problem" role="alert">{{ p }}</p>
    }

    @if (selection(); as s) {
      <p class="dev" data-testid="chart-lab-selection-dev">{{ devLabel }}</p>
      <dl data-testid="chart-lab-selection-summary">
        <dt>Symbol</dt>
        <dd data-testid="chart-lab-selection-symbol">{{ s.symbol }}</dd>
        <dt>Timeframe</dt>
        <dd data-testid="chart-lab-selection-tf">{{ s.timeframe }}</dd>
        <dt>Window</dt>
        <dd data-testid="chart-lab-selection-window">{{ utc(s.fromMs) }} → {{ utc(s.toMs) }}</dd>
        <dt>Price band</dt>
        <dd data-testid="chart-lab-selection-prices">
          {{ s.priceLow === null ? 'none (whole range)' : s.priceLow + ' – ' + s.priceHigh }}
        </dd>
        <dt>Information cut</dt>
        <dd data-testid="chart-lab-selection-cut">{{ utc(s.clockCutoffMs) }}</dd>
        <dt>Isolated strategies</dt>
        <dd data-testid="chart-lab-selection-strategies">
          {{ s.strategyIds.length ? s.strategyIds.join(', ') : 'none' }}
        </dd>
        @if (s.note) {
          <dt>Note</dt>
          <dd>{{ s.note }}</dd>
        }
        <dt>Digest</dt>
        <dd data-testid="chart-lab-selection-digest">{{ s.digest }}</dd>
      </dl>
      @if (!readOnly()) {
        <app-chart-lab-selection-question [selection]="s" />
      }
    } @else if (!readOnly() && reopen().kind === 'none') {
      <p class="note" data-testid="chart-lab-selection-empty">
        No selection yet: use the visible range or pick a start and an end on the chart.
      </p>
    }
  `,
})
export class ChartLabSelectionComponent {
  readonly port = input.required<ChartLabPort>();
  readonly state = inject(ChartLabState);
  private readonly auth = inject(AuthService);
  private readonly ri = inject(RiMemoryApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });

  readonly devLabel = DEVELOPMENT_LABEL;
  readonly noSelectionText = NO_SELECTION_TEXT;
  readonly utc = utcText;

  readonly fromMs = signal<number | null>(null);
  readonly toMs = signal<number | null>(null);
  readonly priceLow = signal<number | null>(null);
  readonly priceHigh = signal<number | null>(null);
  readonly note = signal('');
  readonly problem = signal<string | null>(null);
  readonly picking = signal<string | null>(null);
  readonly reopen = signal<ReopenState>({ kind: 'none' });

  readonly selection = this.state.selection;
  readonly readOnly = this.state.selectionReadOnly;

  readonly reopenId = computed(() => {
    const r = this.reopen();
    return r.kind === 'none' ? null : r.id;
  });
  readonly reopenText = computed(() => {
    const r = this.reopen();
    return r.kind === 'failed' ? r.text : '';
  });
  readonly sourceText = computed(() => {
    const r = this.reopen();
    if (r.kind !== 'ready') return '';
    return r.source === 'structured'
      ? 'Stored on the question by the engine.'
      : "Kept in the question's text (an older engine's fallback); its digest verified.";
  });

  /** Created per component; the port hangs them on the price series. */
  private band: SelectionBandPrimitive | null = null;
  private veil: CutVeilPrimitive | null = null;
  private seq = 0;
  private readonly queryParam = this.route
    ? toSignal(this.route.queryParamMap)
    : toSignal(of(null));

  constructor() {
    effect((onCleanup) => {
      const port = this.port();
      const visible = () => port.visibleRangeMs();
      const band = new SelectionBandPrimitive(visible);
      const veil = new CutVeilPrimitive(visible);
      this.band = band;
      this.veil = veil;
      untracked(() => this.paint());
      const offBand = port.attachPricePrimitive(band);
      const offVeil = port.attachPricePrimitive(veil);
      onCleanup(() => {
        offBand();
        offVeil();
        this.band = null;
        this.veil = null;
      });
    });
    effect(() => {
      this.selection();
      this.readOnly();
      untracked(() => this.paint());
    });
    effect(() => {
      const id = positiveId(this.queryParam()?.get('labQuestion') ?? null);
      if (id !== null) untracked(() => this.load(id));
    });
    inject(DestroyRef).onDestroy(() => {
      if (this.picking()) this.port().cancelPick();
    });
  }

  private paint(): void {
    const sel = this.selection();
    this.band?.set(sel);
    this.veil?.set(sel && this.readOnly() ? sel.clockCutoffMs : null);
  }

  // ── capture ──

  useVisible(): void {
    const r = this.port().visibleRangeMs();
    if (!r) {
      this.problem.set('The chart has no visible range yet.');
      return;
    }
    this.fromMs.set(r.fromMs);
    this.toMs.set(r.toMs);
    void this.capture();
  }

  async pickWindow(): Promise<void> {
    this.picking.set('Click the first bar of the window (Esc cancels).');
    const a = await this.port().pickPoint('time');
    if (!a) return this.picking.set(null);
    this.picking.set('Click the last bar of the window (Esc cancels).');
    const b = await this.port().pickPoint('time');
    this.picking.set(null);
    if (!b) return;
    this.fromMs.set(Math.min(a.timeMs, b.timeMs));
    this.toMs.set(Math.max(a.timeMs, b.timeMs));
    await this.capture();
  }

  async pickBand(): Promise<void> {
    this.picking.set('Click one edge of the price band (Esc cancels).');
    const a = await this.port().pickPoint('price');
    if (!a || a.price === null) return this.picking.set(null);
    this.picking.set('Click the other edge of the price band (Esc cancels).');
    const b = await this.port().pickPoint('price');
    this.picking.set(null);
    if (!b || b.price === null) return;
    this.priceLow.set(Math.min(a.price, b.price));
    this.priceHigh.set(Math.max(a.price, b.price));
    await this.capture();
  }

  clearBand(): void {
    this.priceLow.set(null);
    this.priceHigh.set(null);
    void this.capture();
  }

  cancelPick(): void {
    this.port().cancelPick();
    this.picking.set(null);
  }

  setNote(v: string): void {
    this.note.set(v);
    if (this.fromMs() !== null) void this.capture();
  }

  /** Builds the selection from the inputs (or says why not) and shares it through `ChartLabState`. */
  async capture(): Promise<void> {
    if (this.readOnly()) return;
    const seq = ++this.seq;
    const built = buildSelection(
      this.port(),
      {
        fromMs: this.fromMs() ?? NaN,
        toMs: this.toMs() ?? NaN,
        priceLow: this.priceLow(),
        priceHigh: this.priceHigh(),
        note: this.note(),
      },
      Date.now(),
    );
    if (!built.ok) {
      this.problem.set(built.problem);
      this.state.selection.set(null);
      return;
    }
    const sel = await withDigest(built.draft);
    if (seq !== this.seq || this.readOnly()) return;
    this.problem.set(null);
    const prev = this.state.selection();
    if (prev?.digest !== sel.digest) this.state.questionId.set(null);
    this.state.selection.set(sel);
  }

  // ── reopen ──

  load(id: number): void {
    const seq = ++this.seq;
    if (!this.auth.hasPermission(CHART_LAB_PERMISSIONS.intelRead)) {
      this.reopen.set({ kind: 'failed', id, text: `Reopening question #${id} needs intel.read.` });
      return;
    }
    this.reopen.set({ kind: 'loading', id });
    this.ri.question(id).subscribe({
      next: async (r) => {
        const s = labEnvelope(r, 'This question', 'The question could not be read.');
        if (s.status !== 'ready' || !s.data) return this.failed(seq, id, s.status, s.message);
        const stored = await selectionOfQuestion(
          s.data as { decision?: string; chartSelection?: unknown },
        );
        if (seq !== this.seq) return;
        if (!stored) {
          this.reopen.set({ kind: 'no-selection', id });
          return;
        }
        this.open(id, stored.selection, stored.source);
      },
      error: (e: unknown) => {
        const s = labFailure(e, 'This question', 'The question could not be read.');
        this.failed(seq, id, s.status, s.message);
      },
    });
  }

  private failed(seq: number, id: number, status: string, message: string | null): void {
    if (seq !== this.seq) return;
    const text =
      status === 'unavailable'
        ? 'This engine does not serve Research Intelligence questions.'
        : status === 'notFound'
          ? `Question #${id} is hidden from you or does not exist.`
          : status === 'disabled'
            ? `Research Intelligence is switched off: ${message ?? 'no reason given'}`
            : status === 'forbidden'
              ? `Refused: ${message ?? 'needs intel.read'}`
              : (message ?? 'The question could not be read.');
    this.reopen.set({ kind: 'failed', id, text });
  }

  private open(id: number, sel: ChartSelection, source: SelectionSource): void {
    this.reopen.set({ kind: 'ready', id, source });
    this.problem.set(null);
    this.state.selectionReadOnly.set(true);
    this.state.selection.set(sel);
    this.state.questionId.set(id);
    this.state.tab.set('selection');
    this.port().goTo({
      symbol: sel.symbol,
      timeframe: sel.timeframe,
      fromMs: sel.fromMs,
      toMs: sel.toMs,
      label: `The selection recorded in research question #${id}`,
    });
  }

  closeReopened(): void {
    ++this.seq;
    this.state.selectionReadOnly.set(false);
    this.state.selection.set(null);
    this.state.questionId.set(null);
    this.reopen.set({ kind: 'none' });
  }
}
