import type { OrderBookSnapshot } from './chart-panels.types';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { InstrumentFacts } from '../../datafeed/instrument-facts';
import type { LiveQuote } from '../../overlays/trade-layer';

import { AccountStripComponent } from './account-strip.component';
import { ChartPanelsState } from './chart-panels-state.service';
import { DepthPanelComponent } from './depth-panel.component';
import { LadderPanelComponent } from '../../dom/ladder-panel.component';
import { MultibookPanelComponent } from '../../multibook/multibook-panel.component';
import { FundamentalsPanelComponent } from '../../fundamentals/fundamentals-panel.component';
import { NotesPanelComponent } from './notes-panel.component';
import { SentimentPanelComponent } from './sentiment-panel.component';
import type { SidePanel } from './chart-panels.types';

const TITLES: Record<SidePanel, string> = {
  notes: 'Notes & ideas',
  depth: 'Broker depth',
  ladder: 'Price ladder (DOM)',
  multibook: 'Multibook (all sources)',
  sentiment: 'Sentiment',
  account: 'Account',
  fundamentals: 'Fundamentals',
};

/**
 * The chart's SP-I9 side panels in one place: the page renders this once, inside its side-pane slot, and the open
 * panel ({@link ChartPanelsState}) decides what shows — notes and ideas, broker depth, sentiment or the account strip.
 */
@Component({
  selector: 'app-chart-panels-dock',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NotesPanelComponent,
    DepthPanelComponent,
    LadderPanelComponent,
    MultibookPanelComponent,
    SentimentPanelComponent,
    AccountStripComponent,
    FundamentalsPanelComponent,
  ],
  template: `
    <div class="cpd-title">
      <span>{{ title() }} · {{ symbol() }}</span>
      <button
        type="button"
        class="cpd-close"
        (click)="state.close()"
        [attr.aria-label]="'Close ' + title()"
      >
        ×
      </button>
    </div>
    @switch (panel()) {
      @case ('notes') {
        <app-notes-panel
          [symbol]="symbol()"
          [timeframe]="timeframe()"
          [timeZone]="timeZone()"
          (symbolSelected)="symbolSelected.emit($event)"
        />
      }
      @case ('depth') {
        <app-depth-panel
          [symbol]="symbol()"
          [digits]="digits()"
          [asOfUtc]="replayAt()"
          [sourceId]="sourceId()"
          [tickReplayBook]="tickReplayBook()"
        />
      }
      @case ('ladder') {
        <app-ladder-panel
          [symbol]="symbol()"
          [digits]="digits()"
          [facts]="facts()"
          [quote]="quote()"
          [activePaneId]="activePaneId()"
          [replay]="replay()"
          [synthetic]="synthetic()"
        />
      }
      @case ('multibook') {
        <app-multibook-panel [symbol]="symbol()" [digits]="digits()" [facts]="facts()" />
      }
      @case ('sentiment') {
        <app-sentiment-panel [symbol]="symbol()" [timeZone]="timeZone()" />
      }
      @case ('account') {
        <app-account-strip [symbol]="symbol()" [digits]="digits()" [timeZone]="timeZone()" />
      }
      @case ('fundamentals') {
        <app-fundamentals-panel [symbol]="symbol()" />
      }
    }
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .cpd-title {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 2px 10px 6px;
        font-weight: 600;
        color: var(--text-muted, #787b86);
      }
      .cpd-close {
        font: inherit;
        font-size: 16px;
        line-height: 1;
        color: inherit;
        background: transparent;
        border: 0;
        cursor: pointer;
      }
    `,
  ],
})
export class ChartPanelsDockComponent {
  readonly state = inject(ChartPanelsState);

  readonly panel = input.required<SidePanel>();
  readonly symbol = input.required<string>();
  /** The chart resolution's label ("1h", "1D") — stored with a new note. */
  readonly timeframe = input<string>('');
  readonly digits = input<number>(5);
  /** The chart's instrument facts, for the ladder's route and resolving state (UI05). */
  readonly facts = input<InstrumentFacts | null>(null);
  /** The chart symbol's live quote with its own time, for the ladder's order moves. */
  readonly quote = input<LiveQuote | null>(null);
  /** The trade-target guard's facts, for the ladder's new orders. */
  readonly activePaneId = input<string | null>(null);
  readonly replay = input(false);
  readonly synthetic = input(false);
  /** The chart's time zone. */
  readonly timeZone = input<string | null>(null);
  /** Bar Replay's head (UTC ms): the depth panel shows the book as of then (OF-5); null when live. */
  readonly replayAt = input<number | null>(null);
  /** The chart's market-data source pick (null = automatic). */
  readonly sourceId = input<string | null>(null);
  /** Tick replay's book at the head (undefined outside tick replay). */
  readonly tickReplayBook = input<OrderBookSnapshot | null | undefined>(undefined);
  /** A note about another symbol asked for that symbol's chart. */
  readonly symbolSelected = output<string>();

  readonly title = computed(() => TITLES[this.panel()]);
}
