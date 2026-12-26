import { SelectValueDirective } from '@shared/directives/select-value.directive';
import { quantityWord, snapQuantityDown, type InstrumentFacts } from '../datafeed/instrument-facts';
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { ChartIconComponent } from '../icons/chart-icon.component';
import type { ReplayController } from './replay-controller';
import { SPEEDS as TICK_SPEEDS } from './tick-replay';
import { formatUtcMs } from '../orderflow/canvas-text';
import type { PaperSide } from './paper-broker';
import { ReplayStatusComponent } from './replay-status.component';
import { utcStamp } from './replay-status';
import { ReplayBookmarks, type ReplayBookmark } from './replay-bookmarks';
import { NO_TARGETS, type JumpKind, type JumpTargets } from './replay-navigation';

/** Speeds offered, in steps per second. */
const SPEEDS = [1, 2, 4, 10, 30, 60] as const;

/**
 * Bar Replay's controls under the chart (CC-I4): where it starts (a click on the chart or a date and time), step /
 * play / pause / speed, intrabar steps, and the paper account — market buys and sells at the head with a stop and
 * target in pips, their P&L at the head and the closed trades' tally. Paper trades live in this browser tab only.
 *
 * The page owns the controller and the start (it may have to load history back to a date first); this component
 * reads the controller and asks it to move.
 */
@Component({
  selector: 'app-replay-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SelectValueDirective, ChartIconComponent, DecimalPipe, ReplayStatusComponent],
  template: `
    @if (enhanced() && !statusOnChart()) {
      <app-replay-status [status]="replay().status()" [formatTime]="formatTime()" />
    }
    <div class="rp-row" role="toolbar" aria-label="Bar replay">
      <button
        type="button"
        class="rp-btn"
        [class.on]="replay().selecting()"
        (click)="pickStart.emit()"
        title="Choose the start on the chart: click a bar"
      >
        Select bar
      </button>
      <label class="rp-start" title="Start replay at a date and time on the chart's clock">
        Start at
        <input
          type="datetime-local"
          (change)="startAt.emit($any($event.target).value)"
          aria-label="Start replay at"
        />
      </label>
      <span class="rp-sep"></span>
      <button
        type="button"
        class="rp-btn"
        (click)="replay().step(-1)"
        title="Back one step (Shift+←)"
        aria-label="Back one step"
      >
        <app-chart-icon name="step-back" [size]="18" />
      </button>
      <button
        type="button"
        class="rp-btn"
        (click)="replay().togglePlay()"
        [title]="replay().isPlaying() ? 'Pause (Shift+↓)' : 'Play (Shift+↓)'"
        [attr.aria-label]="replay().isPlaying() ? 'Pause' : 'Play'"
      >
        <app-chart-icon [name]="replay().isPlaying() ? 'pause' : 'play'" [size]="18" />
      </button>
      <button
        type="button"
        class="rp-btn"
        (click)="replay().step(1)"
        title="Forward one step (Shift+→)"
        aria-label="Forward one step"
      >
        <app-chart-icon name="step-forward" [size]="18" />
      </button>
      <input
        type="range"
        class="rp-scrub"
        min="1"
        [max]="total()"
        [value]="replay().cursor().index"
        (input)="replay().setIndex(+$any($event.target).value)"
        aria-label="Replay position"
      />
      <span class="rp-muted">{{ replay().cursor().index }} / {{ total() }}</span>
      <span class="rp-head" data-testid="replay-head">{{ tickHeadLabel() ?? headLabel() }}</span>
      @if (replay().tickHead() !== null && replay().tick; as tick) {
        <label class="rp-muted" title="Replay speed against real time">
          Speed
          <select
            [appSelectValue]="tick.speed()"
            (change)="replay().setSpeed(+$any($event.target).value)"
            aria-label="Replay speed"
          >
            @for (s of tickSpeeds; track s) {
              <option [value]="s" [attr.selected]="enhanced() && s === tick.speed() ? '' : null"
                >{{ s }}×</option
              >
            }
          </select>
        </label>
      } @else {
        <label class="rp-muted">
          Speed
          <select
            [appSelectValue]="replay().speed()"
            (change)="replay().setSpeed(+$any($event.target).value)"
            aria-label="Steps per second"
          >
            @for (s of speeds; track s) {
              <option [value]="s" [attr.selected]="enhanced() && s === replay().speed() ? '' : null"
                >{{ s }}/s</option
              >
            }
          </select>
        </label>
      }
      @if (!replay().tradeFocus() && replay().tick) {
        <button
          type="button"
          class="rp-btn"
          [class.on]="replay().tickMode()"
          (click)="replay().setTickMode(!replay().tickMode())"
          data-testid="replay-ticks"
          title="Step through every recorded tick and book change (the market-data store), or play them at 1×–100× real time"
        >
          Ticks
        </button>
      }
      @if (replay().tickMode() && replay().tick; as tick) {
        @if (tick.loading()) {
          <span class="rp-muted">Loading ticks and book…</span>
        } @else if (tick.buffering()) {
          <span class="rp-muted">Buffering…</span>
        }
      }
      @if (!replay().tradeFocus() && !replay().tickMode() && replay().intrabarSource(); as src) {
        <label
          class="rp-muted"
          [title]="'Step through each bar’s ' + (src === '1' ? '1-minute' : '1-hour') + ' bars'"
        >
          <input
            type="checkbox"
            [checked]="replay().intrabar()"
            (change)="replay().setIntrabar($any($event.target).checked)"
          />
          {{ src === '1' ? '1m' : '1h' }} steps
        </label>
      }
      @if (replay().loadingIntrabar()) {
        <span class="rp-muted">Loading intrabar bars…</span>
      }
      <span class="rp-grow"></span>
      <button
        type="button"
        class="rp-btn"
        (click)="exit.emit()"
        title="Leave Bar Replay (paper trades end with it)"
        >Exit</button
      >
    </div>
    @if (enhanced()) {
      <div class="rp-row rp-nav" role="toolbar" aria-label="Replay jumps and bookmarks">
        <span class="rp-muted">Jump</span>
        <span class="rp-pair" role="group" aria-label="Decisions">
          <button
            type="button"
            class="rp-btn"
            (click)="jump('decision', -1)"
            data-testid="replay-prev-decision"
            title="Back to the previous strategy decision on this chart"
          >
            ◂
          </button>
          <span class="rp-muted">Decision</span>
          <button
            type="button"
            class="rp-btn"
            (click)="jump('decision', 1)"
            data-testid="replay-next-decision"
            title="Forward to the next strategy decision on this chart (shown once the head reaches it)"
          >
            ▸
          </button>
        </span>
        <span class="rp-pair" role="group" aria-label="Fills">
          <button
            type="button"
            class="rp-btn"
            (click)="jump('fill', -1)"
            data-testid="replay-prev-fill"
            title="Back to the previous fill on this chart"
          >
            ◂
          </button>
          <span class="rp-muted">Fill</span>
          <button
            type="button"
            class="rp-btn"
            (click)="jump('fill', 1)"
            data-testid="replay-next-fill"
            title="Forward to the next fill on this chart (shown once the head reaches it)"
          >
            ▸
          </button>
        </span>
        <span class="rp-sep"></span>
        @if (symbol()) {
          <input
            class="rp-label"
            type="text"
            maxlength="60"
            placeholder="Bookmark name"
            aria-label="Bookmark name"
            [value]="bookmarkLabel()"
            (input)="bookmarkLabel.set($any($event.target).value)"
          />
          <button
            type="button"
            class="rp-btn"
            (click)="addBookmark()"
            data-testid="replay-bookmark-add"
            title="Bookmark the replay head (kept in this browser)"
          >
            Bookmark
          </button>
          <select
            aria-label="Go to a bookmark"
            data-testid="replay-bookmarks"
            (change)="pickBookmark($any($event.target))"
          >
            <option value="" selected>
              {{ bookmarks().length ? 'Bookmarks (' + bookmarks().length + ')' : 'No bookmarks' }}
            </option>
            @for (b of bookmarks(); track b.id) {
              <option [value]="b.id">{{ bookmarkText(b) }}</option>
            }
          </select>
          @if (lastBookmark(); as b) {
            <button
              type="button"
              class="rp-link"
              (click)="removeBookmark(b.id)"
              data-testid="replay-bookmark-remove"
              [title]="'Delete the bookmark ' + bookmarkText(b)"
              >Delete bookmark</button
            >
          }
        } @else {
          <span class="rp-muted">Bookmarks: the chart’s symbol is not known yet.</span>
        }
      </div>
      @if (replay().tradeFocus(); as f) {
        <div class="rp-note rp-focus" role="status" data-testid="replay-trade-focus">
          Replaying {{ f.label }} on loaded bars ·
          {{
            f.passed
              ? 'its exit is behind the head.'
              : 'play pauses once its exit is behind the head, if recorded.'
          }}
        </div>
      }
      @if (navNote() ?? replay().jumpNote(); as note) {
        <div class="rp-note" role="status" data-testid="replay-jump-note">{{ note }}</div>
      }
    }
    @if (!replay().tradeFocus() && replay().intrabarNote(); as note) {
      <div class="rp-note" role="status">{{ note }}</div>
    }
    @if (replay().tickMode() && replay().tick?.note(); as note) {
      <div class="rp-note" role="status">{{ note }}</div>
    }
    <div class="rp-row rp-paper" aria-label="Paper trading">
      <span
        class="rp-tag"
        title="Simulated in this browser tab only: nothing is sent to the engine or a broker"
        >Paper</span
      >
      <label class="rp-muted"
        >{{ qtyTitle() }}
        <input
          class="rp-num"
          type="number"
          [min]="qtyStep() ?? 0"
          [step]="qtyStep() ?? 'any'"
          [value]="size() ?? ''"
          (input)="lots.set(num($any($event.target).value))"
      /></label>
      <label class="rp-muted"
        >Stop
        <input
          class="rp-num"
          type="number"
          min="0"
          step="1"
          [placeholder]="unitLabel()"
          [value]="stopPips() ?? ''"
          (input)="stopPips.set(num($any($event.target).value))"
      /></label>
      <label class="rp-muted"
        >Target
        <input
          class="rp-num"
          type="number"
          min="0"
          step="1"
          [placeholder]="unitLabel()"
          [value]="targetPips() ?? ''"
          (input)="targetPips.set(num($any($event.target).value))"
      /></label>
      <button type="button" class="rp-btn rp-buy" (click)="order('buy')" [disabled]="!head()">
        Buy {{ head() ? (head()!.close + head()!.spread | number: digitsFormat()) : '' }}
      </button>
      <button type="button" class="rp-btn rp-sell" (click)="order('sell')" [disabled]="!head()">
        Sell {{ head() ? (head()!.close | number: digitsFormat()) : '' }}
      </button>
      <span class="rp-muted" [title]="spreadTitle()">{{ spreadText() }}</span>
      @if (refusal(); as why) {
        <span class="rp-warn" role="alert">{{ why }}</span>
      }
    </div>
    @if (replay().openRows().length || tally().trades) {
      <div class="rp-row rp-trades">
        @for (t of replay().openRows(); track t.id) {
          <span
            class="rp-trade"
            [class.up]="(t.money ?? t.pips) >= 0"
            [class.down]="(t.money ?? t.pips) < 0"
          >
            {{ t.side === 'buy' ? 'Buy' : 'Sell' }} {{ t.lots }} &#64;
            {{ t.entry | number: digitsFormat() }}
            @if (t.stop !== null) {
              · SL {{ t.stop | number: digitsFormat() }}
            }
            @if (t.target !== null) {
              · TP {{ t.target | number: digitsFormat() }}
            }
            · {{ signed(t.pips, 1) }} {{ unitLabel() }} · {{ money(t.money) }}
            <button type="button" class="rp-link" (click)="replay().close(t.id)">Close</button>
          </span>
        }
        <span class="rp-grow"></span>
        <span class="rp-tally" data-testid="paper-tally">
          Closed {{ tally().trades }} · won {{ tally().wins }} · {{ signed(tally().pips, 1) }}
          {{ unitLabel() }} · {{ money(tally().money) }} · {{ signed(tally().r, 2) }}R
          @if (replay().openRows().length) {
            · open {{ signed(tally().openPips, 1) }} {{ unitLabel() }}
          }
        </span>
        @if (replay().openRows().length) {
          <button type="button" class="rp-btn" (click)="replay().closeAll()">Close all</button>
        }
        <button
          type="button"
          class="rp-btn"
          (click)="replay().resetPaper()"
          title="Clear the paper trades"
          >Reset</button
        >
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      flex: 0 0 auto;
      background: var(--tv-bg);
      font-size: 12px;
      border-top: 1px solid var(--border, #e6e9ef);
    }
    .rp-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      padding: 4px 10px;
    }
    .rp-btn {
      border: 1px solid var(--border, #e6e9ef);
      border-radius: 6px;
      background: transparent;
      color: inherit;
      font: inherit;
      padding: 3px 8px;
      cursor: pointer;
    }
    .rp-btn:hover:not(:disabled) {
      background: var(--surface-hover, rgba(0, 0, 0, 0.05));
    }
    .rp-btn:disabled {
      opacity: 0.5;
      cursor: default;
    }
    .rp-btn.on {
      border-color: var(--tv-blue, #2962ff);
      color: var(--tv-blue, #2962ff);
    }
    .rp-buy {
      color: #26a69a;
      border-color: #26a69a;
    }
    .rp-sell {
      color: #ef5350;
      border-color: #ef5350;
    }
    select,
    input[type='datetime-local'],
    .rp-num {
      border: 1px solid var(--border, #e6e9ef);
      border-radius: 4px;
      background: transparent;
      color: inherit;
      font: inherit;
      padding: 2px 4px;
    }
    .rp-num {
      width: 64px;
    }
    .rp-start,
    label {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .rp-scrub {
      flex: 1 1 120px;
      min-width: 100px;
    }
    .rp-muted {
      color: var(--text-muted, #787b86);
    }
    .rp-head {
      font-variant-numeric: tabular-nums;
    }
    .rp-sep {
      width: 1px;
      height: 18px;
      background: var(--border, #e6e9ef);
    }
    .rp-grow {
      flex: 1 1 auto;
    }
    .rp-tag {
      padding: 1px 6px;
      border-radius: 4px;
      background: #7e57c2;
      color: #fff;
      font-weight: 600;
    }
    .rp-note,
    .rp-warn {
      color: var(--warning, #f57c00);
    }
    .rp-note {
      padding: 0 10px 4px;
    }
    .rp-trade {
      font-variant-numeric: tabular-nums;
    }
    .rp-trade.up {
      color: #26a69a;
    }
    .rp-trade.down {
      color: #ef5350;
    }
    .rp-tally {
      font-variant-numeric: tabular-nums;
    }
    .rp-pair {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .rp-label {
      width: 120px;
      border: 1px solid var(--border, #e6e9ef);
      border-radius: 4px;
      background: transparent;
      color: inherit;
      font: inherit;
      padding: 2px 4px;
    }
    .rp-focus {
      color: inherit;
    }
    .rp-link {
      border: none;
      background: none;
      color: var(--tv-blue, #2962ff);
      cursor: pointer;
      font: inherit;
      padding: 0 2px;
    }
  `,
})
export class ReplayPanelComponent {
  readonly replay = input.required<ReplayController>();
  /** The bars loaded (the scrubber's range). */
  readonly total = input.required<number>();
  /** The head's time as the page prints it. */
  readonly headLabel = input<string>('');
  /** Price digits of the symbol. */
  readonly digits = input<number>(5);
  /**
   * The symbol's instrument facts (UI03): the distance unit and its label, the quantity step and unit, the P&L
   * currency. Null = not known: sizes and distances show "—" and an order is refused.
   */
  readonly facts = input<InstrumentFacts | null>(null);
  readonly unitLabel = computed(() => this.facts()?.distanceLabel ?? '—');
  readonly qtyStep = computed(() => this.facts()?.quantityStep ?? null);
  readonly qtyTitle = computed(() => {
    const f = this.facts();
    const w = f ? quantityWord(f) : 'size';
    return w.charAt(0).toUpperCase() + w.slice(1);
  });

  /** The chart's symbol (bookmarks are kept per symbol); empty: not known. */
  /** P1-REPLAY (C23): the status strip, jumps and bookmarks; the page turns them on behind chart-readability. */
  readonly enhanced = input(false);
  /** A pane strip stays visible even when the operator scrolls this panel. */
  readonly statusOnChart = input(false);
  readonly symbol = input<string>('');
  /** The decisions and fills on the chart the jump buttons go to (the page's records). */
  readonly jumpTargets = input<JumpTargets>(NO_TARGETS);
  /** How the page prints an instant on the chart's clock (`precise`: to the millisecond); default UTC. */
  readonly formatTime = input<((ms: number, precise: boolean) => string) | null>(null);

  /** A bookmark before the loaded history: the page loads history back to it, then starts replay there. */
  readonly loadBackTo = output<number>();

  private readonly bookmarkStore = new ReplayBookmarks();
  private readonly bookmarkVersion = signal(0);
  readonly bookmarkLabel = signal('');
  readonly bookmarks = computed<ReplayBookmark[]>(() => {
    this.bookmarkVersion();
    const sym = this.symbol();
    return sym ? this.bookmarkStore.list(sym) : [];
  });
  /** The bookmark most recently added or visited (the one "Delete bookmark" removes). */
  readonly lastBookmark = signal<ReplayBookmark | null>(null);
  /** Words from the panel's own navigation (bookmarks). */
  readonly navNote = signal<string | null>(null);

  jump(kind: JumpKind, dir: 1 | -1): void {
    this.navNote.set(null);
    this.replay().jump(kind, dir, this.jumpTargets());
  }

  addBookmark(): void {
    const r = this.replay();
    const tick = r.tickHead();
    const at = tick ?? r.closedHead()?.time ?? null;
    if (at === null) {
      this.navNote.set('Nothing to bookmark yet: start replay first.');
      return;
    }
    const b = this.bookmarkStore.add(
      this.symbol(),
      at,
      tick !== null ? 'tick' : 'bar',
      this.bookmarkLabel(),
    );
    this.bookmarkVersion.update((v) => v + 1);
    this.bookmarkLabel.set('');
    this.lastBookmark.set(b);
    this.navNote.set(b ? null : 'This bookmark could not be kept.');
  }

  goToBookmark(id: string): void {
    const b = this.bookmarks().find((x) => x.id === id);
    if (!b) return;
    this.lastBookmark.set(b);
    const moved = this.replay().jumpToTime(b.timeMs);
    if (moved === 'before-history' && this.replay().tradeFocus()) {
      this.navNote.set(
        'This bookmark is before the loaded bars. Exit trade replay to load earlier history.',
      );
    } else if (moved === 'before-history') {
      this.navNote.set('That bookmark is before the loaded history: loading it…');
      this.loadBackTo.emit(b.timeMs);
    } else {
      this.navNote.set(moved === 'none' ? 'Start replay first.' : null);
    }
  }

  /** A bookmark chosen in the list: go there, and put the list back on its title. */
  pickBookmark(select: HTMLSelectElement): void {
    const id = select.value;
    select.value = '';
    if (id) this.goToBookmark(id);
  }

  removeBookmark(id: string): void {
    this.bookmarkStore.remove(this.symbol(), id);
    this.bookmarkVersion.update((v) => v + 1);
    this.lastBookmark.set(null);
  }

  bookmarkText(b: ReplayBookmark): string {
    const when = (this.formatTime() ?? utcStamp)(b.timeMs, b.basis === 'tick');
    return b.label ? `${b.label} · ${when}` : when;
  }

  /** Choose the start with a click on the chart. */
  readonly pickStart = output<void>();
  /** Start at a `yyyy-mm-ddThh:mm` on the chart's clock. */
  readonly startAt = output<string>();
  readonly exit = output<void>();

  readonly speeds = SPEEDS;
  readonly tickSpeeds = TICK_SPEEDS;
  /** In tick replay the head is an instant to the millisecond. */
  readonly tickHeadLabel = computed(() => {
    const h = this.replay().tickHead();
    return h === null ? null : formatUtcMs(h);
  });
  /** The size typed in; null = the default (0.1 lot on FX as always, else the instrument's minimum / one step). */
  readonly lots = signal<number | null>(null);
  readonly size = computed(() => {
    const typed = this.lots();
    if (typed !== null) return typed;
    const f = this.facts();
    if (!f) return null;
    return f.isFx ? 0.1 : (f.minQuantity ?? f.quantityStep);
  });
  readonly stopPips = signal<number | null>(null);
  readonly targetPips = signal<number | null>(null);
  /** Why the last order was refused. */
  readonly refusal = signal<string | null>(null);

  readonly head = computed(() => this.replay().headUnit());
  readonly tally = computed(() => this.replay().tally());
  readonly digitsFormat = computed(() => `1.${this.digits()}-${this.digits()}`);

  readonly spreadText = computed(() => {
    const points = this.replay().headSpreadPoints();
    if (points === null) return 'Spread: not recorded (0 charged)';
    const unit = this.facts()?.distanceUnit ?? 0;
    if (!(unit > 0)) return `Spread ${points} broker points`;
    const pips = (points * 10 ** -this.digits()) / unit;
    return `Spread ${pips.toFixed(1)} ${this.unitLabel()}`;
  });
  readonly spreadTitle = computed(() =>
    this.replay().headSpreadPoints() === null
      ? 'These bars carry no recorded spread: buys fill at the bid.'
      : 'The spread the broker recorded for the bar at the head (or the last one recorded before it): a buy pays it.',
  );

  order(side: PaperSide): void {
    const size = this.size();
    const f = this.facts();
    // On the instrument's step (floored), as a real order would be; an unknown step keeps what was typed.
    const snapped = size !== null && f?.quantityStep ? snapQuantityDown(f, size) : size;
    if (snapped === null || !(snapped > 0)) {
      this.refusal.set(
        f?.quantityStep ? `Below one step (${f.quantityStep}).` : 'Enter a size above 0.',
      );
      return;
    }
    this.refusal.set(this.replay().place(side, snapped, this.stopPips(), this.targetPips()));
  }

  num(raw: string): number | null {
    const v = Number(raw);
    return raw === '' || !Number.isFinite(v) || v <= 0 ? null : v;
  }

  /** Money in the P&L currency, or "money unknown" when the instrument's money facts are not known. */
  money(v: number | null): string {
    if (v === null) return 'money unknown';
    const ccy = this.facts()?.pnlCurrency ?? '';
    return `${this.signed(v, 2)}${ccy ? ` ${ccy}` : ''}`;
  }

  signed(v: number, digits: number): string {
    return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}`;
  }
}
