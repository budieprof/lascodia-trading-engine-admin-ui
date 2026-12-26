import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { formatBarTime } from '@shared/pine-chart/core/format';
import type { BarJump, ErrorJump } from './bar-jump';
import type { OutputSource } from './plot-sources';
import type { SourceIdentity } from './source-identity';

const KIND_LABEL: Record<OutputSource['kind'], string> = {
  plot: 'plot',
  candle: 'candles',
  marker: 'shape',
  background: 'background',
  barcolor: 'bar colour',
  hline: 'level',
  fill: 'fill',
};

/**
 * C25: the script on the chart, identified — the digest of the source it ran, its revision, the inputs it ran with
 * and the timeframe it was calculated on — with each output's series and source call, and a failure's line and bar.
 * Display only: every button asks the page to show something (a line in the editor, a bar on the chart, a series);
 * nothing here runs, saves or sends anything.
 */
@Component({
  selector: 'app-pine-source-identity',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="sid" aria-label="Script diagnostics">
      @if (identity(); as id) {
        <header class="sid__head">
          <strong class="sid__name" [title]="id.name">{{ id.name }}</strong>
          <span class="sid__chip">{{ id.originLabel }}</span>
        </header>
        <dl class="sid__facts">
          <dt>Source</dt>
          <dd>
            @if (id.digest; as d) {
              <code>{{ d }}</code>
            } @else {
              <span class="muted">no digest</span>
            }
            <span class="muted note">{{ id.digestNote }}</span>
          </dd>
          <dt>Revision</dt>
          <dd>
            {{ id.revisionText }}
            @if (id.revision) {
              <span class="muted note"
                >Saved revision at lookup. The engine does not identify the revision used for this
                run.</span
              >
            }
          </dd>
          <dt>Calculated on</dt>
          <dd>
            {{ id.timeframe }} · {{ id.basis }}
            @if (id.timeframeNote; as n) {
              <span class="muted note">{{ n }}</span>
            }
          </dd>
          <dt>Run</dt>
          <dd>
            @if (id.run.bars === null) {
              <span class="muted">no run result</span>
            } @else {
              {{ id.run.bars }} bars
              @if (id.run.firstMs !== null && id.run.lastMs !== null) {
                · {{ time(id.run.firstMs) }} → {{ time(id.run.lastMs) }} {{ timezone() }}
              }
              ·
              {{ id.run.elapsedMs === null ? 'run time not reported' : id.run.elapsedMs + ' ms' }}
            }
          </dd>
          <dt>request.*</dt>
          <dd>
            @if (id.requestCount === null) {
              <span class="muted">not reported by the engine</span>
            } @else {
              {{ id.requestCount }} call{{ id.requestCount === 1 ? '' : 's' }}
              @if (id.requestCount > 0) {
                <span class="muted note">Their timeframes are not reported by the engine.</span>
              }
            }
          </dd>
        </dl>

        <h4 class="sid__h">Inputs</h4>
        @if (id.inputs.length === 0) {
          <p class="muted">The script declares no inputs.</p>
        } @else {
          <table class="sid__table">
            <tbody>
              @for (i of id.inputs; track i.id) {
                <tr>
                  <td>{{ i.group ? i.group + ' › ' : '' }}{{ i.title }}</td>
                  <td class="mono">{{ i.value }}</td>
                  <td class="muted">{{ i.isDefault ? 'default' : 'set on the chart' }}</td>
                  <td>
                    @if (i.at; as at) {
                      <button type="button" (click)="lineJump.emit(at)">Line {{ at.line }}</button>
                    } @else {
                      <span class="muted">line not reported</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
        @if (id.ignoredOverrides.length) {
          <p class="warn">
            Ignored — the script no longer declares: {{ id.ignoredOverrides.join(', ') }}.
          </p>
        }

        <h4 class="sid__h">Outputs</h4>
        @if (outputs().length === 0) {
          <p class="muted">No outputs in this run.</p>
        } @else {
          <table class="sid__table">
            <tbody>
              @for (o of outputs(); track o.seriesKey) {
                <tr>
                  <td>{{ o.title }}</td>
                  <td class="muted">
                    {{ kind(o) }} · {{ o.pane === 'main' ? 'price pane' : 'own pane' }}
                  </td>
                  <td>
                    <button
                      type="button"
                      [attr.data-selected]="selected() === o.seriesKey ? '' : null"
                      [attr.aria-pressed]="selected() === o.seriesKey"
                      [attr.aria-label]="'Show series ' + o.title + ' · ' + o.seriesKey"
                      (click)="seriesFocus.emit(o.seriesKey)"
                    >
                      Show series
                    </button>
                  </td>
                  <td>
                    @if (o.source; as s) {
                      <button
                        type="button"
                        [title]="o.sourceNote ?? s.function + '()'"
                        (click)="lineJump.emit({ line: s.line, column: s.column })"
                      >
                        Line {{ s.line }}{{ o.sourceNote ? ' ?' : '' }}
                      </button>
                    } @else {
                      <span class="muted">{{ o.sourceNote }}</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }

        @if (error(); as e) {
          <h4 class="sid__h err">{{ e.kind === 'compile' ? 'Compile error' : 'Runtime error' }}</h4>
          <p class="err">{{ e.message }}</p>
          <p class="sid__row">
            @if (e.line; as l) {
              <button type="button" (click)="lineJump.emit(l)">Open line {{ l.line }}</button>
            } @else {
              <span class="muted">{{ e.lineReason }}</span>
            }
            @if (e.bar.state === 'ok') {
              <button type="button" (click)="jump(e.bar)">{{ barText(e.bar) }}</button>
            } @else {
              <span class="muted">{{ e.bar.reason }}</span>
            }
          </p>
        }
      } @else {
        <p class="muted">{{ emptyText() }}</p>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      min-height: 0;
      overflow: auto;
    }
    .sid {
      padding: 6px 10px;
      font-size: 12px;
      color: var(--text);
    }
    .sid__head {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
    }
    .sid__name {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .sid__chip {
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 0 6px;
      color: var(--text-muted);
    }
    .sid__facts {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      gap: 4px 12px;
      margin: 0;
    }
    .sid__facts dt {
      color: var(--text-muted);
    }
    .sid__facts dd {
      margin: 0;
      min-width: 0;
    }
    .note {
      display: block;
    }
    .sid__h {
      margin: 10px 0 4px;
      font-size: 12px;
    }
    .sid__table {
      width: 100%;
      border-collapse: collapse;
    }
    .sid__table td {
      padding: 2px 6px 2px 0;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    .sid__row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    button[data-selected] {
      outline: 2px solid var(--rk-focus);
    }
    button {
      background: none;
      border: 1px solid var(--border);
      border-radius: 4px;
      color: var(--accent);
      cursor: pointer;
      font: inherit;
      padding: 0 6px;
    }
    .mono,
    code {
      font-family: var(--font-mono, monospace);
    }
    .muted {
      color: var(--text-muted);
    }
    .warn {
      color: var(--warning, #b25000);
    }
    .err {
      color: var(--loss, #d70015);
    }
  `,
})
export class SourceIdentityPanelComponent {
  /** The script's identity (`sourceIdentity`); null: no run on the chart. */
  readonly identity = input<SourceIdentity | null>(null);
  /** Its outputs (`outputSources(result.run)`). */
  readonly outputs = input<readonly OutputSource[]>([]);
  /** Its failure (`errorJump(result, replayHead)`); null when it did not fail. */
  readonly error = input<ErrorJump | null>(null);
  readonly timezone = input('UTC');
  /** What to say with no identity. */
  readonly emptyText = input('No script run on the chart yet: add one, or pick one on the chart.');

  /** Open the editor at this line of the script. */
  readonly lineJump = output<{ line: number; column: number }>();
  /** Pan the chart to this bar (its open, Unix ms UTC) — the page's `focusBar`. */
  readonly barJump = output<number>();
  /** Show this output's series (its render-model key) on the chart. */
  readonly seriesFocus = output<string>();
  readonly selected = input<string | null>(null);

  protected time(ms: number): string {
    return formatBarTime(ms, this.timezone());
  }

  protected kind(o: OutputSource): string {
    return KIND_LABEL[o.kind];
  }

  protected barText(b: BarJump): string {
    const at = b.timeMs === null ? '' : ` · ${this.time(b.timeMs)} ${this.timezone()}`;
    return `Go to bar ${b.barIndex ?? '?'}${at}`;
  }

  protected jump(b: BarJump): void {
    if (b.state === 'ok' && b.timeMs !== null) this.barJump.emit(b.timeMs);
  }
}
