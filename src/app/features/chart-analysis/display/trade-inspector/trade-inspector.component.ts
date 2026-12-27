import { ExitReplayPanelComponent } from './exit-replay/exit-replay-panel.component';
import { replayableTrade } from './exit-replay/exit-replay.logic';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import type { AccessSubject } from '@core/auth/route-access';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';

import { decisionSections } from './decision-reconstruction';
import { executionComparison } from './execution-comparison';
import { inspectorLinks } from './trade-inspector-links';
import { currentInspectorLink, InspectorLinkGuard } from './inspector-link-guard';
import { TradeInspectorLoader } from './trade-inspector-loader';
import { tradeSections } from './trade-inspector-model';
import type { TradeEvidence, TradeInspectorSubject } from './trade-inspector.types';

type Tab = 'trade' | 'decision' | 'execution' | 'exit';

const SOURCE_BADGE: Record<TradeInspectorSubject['source'], string> = {
  account: 'Account',
  paper: 'Paper',
  simulation: 'Simulation',
  replay: 'Replay',
};

/**
 * C16–C18 full trade inspector: the trade (source, ids, fills, outcome), the decision reconstructed from what was
 * recorded then, and intended against actual execution. A non-modal dialog (`appModalA11y`, trap off: the chart stays
 * usable); Escape or Close closes it and the host returns focus. It reads only (`TradeInspectorReads`, GETs) and offers
 * no trading action: its only outputs are `closed` and `goToCandle` (the first mismatched candle, UTC ms).
 */
@Component({
  selector: 'app-trade-inspector',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalA11yDirective, RouterLink, InspectorLinkGuard, ExitReplayPanelComponent],
  providers: [TradeInspectorLoader],
  host: {
    '(pointerdown)': '$event.stopPropagation()',
    '(click)': '$event.stopPropagation()',
    '(dblclick)': '$event.stopPropagation()',
    '(wheel)': '$event.stopPropagation()',
    '(contextmenu)': '$event.stopPropagation()',
  },
  template: `
    <section
      role="dialog"
      [attr.aria-label]="'Trade inspector · ' + subject().symbol"
      appModalA11y
      [appModalA11yTrap]="false"
      (dismiss)="closed.emit()"
    >
      <header>
        <strong>{{ badge() }} · {{ subject().symbol }}</strong>
        <button type="button" class="btn btn-sm" data-autofocus (click)="closed.emit()"
          >Close</button
        >
      </header>
      <div role="tablist" aria-label="Inspector views">
        @for (t of tabs(); track t.id) {
          <button
            type="button"
            role="tab"
            class="btn btn-sm"
            [id]="'ti-tab-' + t.id"
            [attr.aria-selected]="tab() === t.id"
            [attr.aria-controls]="'ti-panel-' + t.id"
            (click)="tab.set(t.id)"
          >
            {{ t.label }}
          </button>
        }
      </div>
      <div
        class="body"
        role="tabpanel"
        [id]="'ti-panel-' + tab()"
        [attr.aria-labelledby]="'ti-tab-' + tab()"
      >
        @for (s of sections(); track s.id) {
          <section class="block" [attr.data-section]="s.id">
            <h3>{{ s.title }}</h3>
            @if (s.notice) {
              <p class="notice">{{ s.notice }}</p>
            }
            @if (s.fields.length) {
              <dl>
                @for (f of s.fields; track $index) {
                  <dt>{{ f.label }}</dt>
                  <dd
                    [class.missing]="f.missing"
                    [class.pos]="f.tone === 'pos'"
                    [class.neg]="f.tone === 'neg'"
                  >
                    @if (f.kind && !f.missing) {
                      <span class="kind">{{ f.kind }}</span>
                    }
                    {{ f.value }}
                    @if (f.note) {
                      <small>{{ f.note }}</small>
                    }
                  </dd>
                }
              </dl>
            }
          </section>
        }
        @if (tab() === 'exit') {
          <app-exit-replay-panel
            [positionId]="subject().positionId ?? null"
            [paperExecutionId]="subject().paperExecutionId ?? null"
          />
        }
        @if (tab() === 'decision' && links().length) {
          <section class="block" data-section="links">
            <h3>Investigate further</h3>
            <ul>
              @for (l of links(); track l.id) {
                <li>
                  @if (l.url) {
                    <a
                      [routerLink]="l.url"
                      [queryParams]="l.queryParams ?? null"
                      [appInspectorLink]="l.current"
                      >{{ l.label }}</a
                    >
                  } @else {
                    <span class="missing">{{ l.label }} · {{ l.blocked }}</span>
                  }
                </li>
              }
            </ul>
          </section>
        }
        @if (tab() === 'execution') {
          @if (execution().firstDivergence; as first) {
            <button type="button" class="btn btn-sm" (click)="goToCandle.emit(first.candleMs)">
              Go to the first mismatched candle
            </button>
          }
        }
      </div>
      <span role="status" aria-live="polite">{{ status() }}</span>
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
        box-sizing: border-box;
        max-height: 100%;
        overflow: hidden;
        color: var(--text-primary);
        font: 12px/1.45 var(--font-family);
        font-variant-numeric: tabular-nums;
        overflow-wrap: anywhere;
        background: var(--rk-surface);
        border: 1px solid var(--rk-hairline-strong);
        border-radius: 8px;
      }
      section[role='dialog'] {
        display: flex;
        flex-direction: column;
        max-height: inherit;
      }
      header,
      [role='tablist'] {
        display: flex;
        flex: none;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px;
        padding: 5px 10px;
        background: var(--rk-surface-sunken);
      }
      header {
        justify-content: space-between;
      }
      [role='tab'][aria-selected='true'] {
        font-weight: 600;
        border-bottom: 2px solid var(--rk-focus);
      }
      .body {
        overflow: auto;
        overscroll-behavior: contain;
        padding: 4px 10px 10px;
      }
      .block + .block {
        border-top: 1px solid var(--rk-hairline);
      }
      h3 {
        margin: 8px 0 4px;
        font-size: 12px;
        font-weight: 600;
      }
      .notice {
        margin: 0 0 4px;
        color: var(--text-secondary);
      }
      dl {
        display: grid;
        grid-template-columns: minmax(0, 36%) minmax(0, 1fr);
        gap: 3px 8px;
        margin: 0 0 6px;
      }
      dt {
        color: var(--text-secondary);
      }
      dd {
        margin: 0;
      }
      dd small {
        display: block;
        color: var(--text-secondary);
      }
      .missing {
        font-style: italic;
        color: var(--text-secondary);
      }
      .pos {
        color: var(--rk-positive, inherit);
      }
      .neg {
        color: var(--rk-negative, inherit);
      }
      .kind {
        display: inline-block;
        margin-right: 4px;
        padding: 0 4px;
        border: 1px solid var(--rk-hairline-strong);
        border-radius: 3px;
        font-size: 10px;
        text-transform: uppercase;
        letter-spacing: 0.03em;
      }
      ul {
        margin: 0 0 6px;
        padding-left: 16px;
      }
      [role='status']:not(:empty) {
        display: block;
        padding: 4px 10px;
        color: var(--text-secondary);
      }
      button:focus-visible,
      a:focus-visible {
        outline: 2px solid var(--rk-focus);
        outline-offset: 1px;
      }
    `,
  ],
})
export class TradeInspectorComponent {
  private readonly auth = inject(AuthService);
  private readonly loader = inject(TradeInspectorLoader);

  readonly subject = input.required<TradeInspectorSubject>();
  /** Read the parent's selection synchronously, even before inputs refresh. */
  readonly currentSubject = input.required<() => TradeInspectorSubject | null>();
  /** Pips a compared fill may move before it counts as a divergence. */
  readonly tolerancePips = input(0.5);
  readonly closed = output<void>();
  /** The first mismatched candle (UTC ms) — the host scrolls the chart to it. */
  readonly goToCandle = output<number>();

  /** C19: "Alternative exit" only for a trade the engine can replay (a position or a paper execution). */
  protected readonly tabs = computed<readonly { id: Tab; label: string }[]>(() => [
    { id: 'trade', label: 'Trade' },
    { id: 'decision', label: 'Decision' },
    { id: 'execution', label: 'Execution' },
    ...(replayableTrade(this.subject())
      ? [{ id: 'exit' as const, label: 'Alternative exit' }]
      : []),
  ]);
  protected readonly tab = signal<Tab>('trade');
  protected readonly evidence = this.loader.evidence;

  protected readonly badge = computed(() => SOURCE_BADGE[this.subject().source]);
  protected readonly execution = computed(() =>
    executionComparison(this.subject(), this.evidence(), this.tolerancePips()),
  );
  protected readonly sections = computed(() => {
    const s = this.subject();
    const ev = this.evidence();
    switch (this.tab()) {
      case 'trade':
        return tradeSections(s, ev);
      case 'decision':
        return decisionSections(s, ev);
      case 'exit':
        return [];
      default:
        return this.execution().sections;
    }
  });
  protected readonly links = computed(() => {
    const who: AccessSubject = {
      hasPermission: (k) => this.auth.hasPermission(k),
      bff: this.auth.mode === 'bff',
      platformStaff: false,
    };
    const subject = this.subject();
    return inspectorLinks(subject, this.evidence(), who).map((link) => ({
      ...link,
      current: () =>
        this.tab() === 'decision' &&
        currentInspectorLink(link, subject, this.currentSubject()(), this.evidence(), who),
    }));
  });
  protected readonly status = computed(() => {
    const pending = Object.values(this.evidence() as TradeEvidence).filter(
      (r) => r.state === 'loading',
    ).length;
    return pending ? `Reading ${pending} engine record${pending === 1 ? '' : 's'}…` : '';
  });

  constructor() {
    effect(() => {
      const s = this.subject();
      untracked(() => {
        this.tab.set('trade');
        this.loader.open(s);
      });
    });
  }
}
