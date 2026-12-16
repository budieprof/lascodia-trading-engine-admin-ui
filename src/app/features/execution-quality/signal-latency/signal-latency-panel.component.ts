import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';

import { ExecutionQualityService } from '@core/services/execution-quality.service';
import { createPolledResource } from '@core/polling/polled-resource';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { EmptyStateComponent } from '@shared/components/feedback/empty-state.component';
import { ErrorStateComponent } from '@shared/components/feedback/error-state.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import {
  CLOCK_NOTE,
  fmtLatency,
  inScope,
  LATENCY_WINDOWS,
  pickStat,
  stageLabel,
  statOf,
  waterfall,
  windowOf,
  type LatencyPercentile,
  type LatencyWindowName,
  type SignalLatencyGroup,
} from './signal-latency.logic';

/**
 * Signal → fill latency (engine `execution-quality/signal-latency`): the stage waterfall at p50 / p95 / max for the last
 * hour, day or week, the same per trading account and per EA instance, and the slowest signals of the last day.
 */
@Component({
  selector: 'app-signal-latency-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, EmptyStateComponent, ErrorStateComponent, RefreshButtonComponent],
  template: `
    <section class="sl" aria-label="Signal to fill latency">
      <div class="sl-head">
        <p class="sl-help">
          How long a live trade takes from the moment its signal is approved to the moment the
          engine records the fill, stage by stage. Each bar is that stage's own {{ pct() }}, so the
          bars need not add up to the end-to-end figure below them. Stages marked "EA vs engine
          clock" compare two clocks: a few ms of clock difference can read as 0.
        </p>
        <div class="sl-controls">
          <div class="seg" role="group" aria-label="Time window">
            @for (w of windows; track w) {
              <button
                type="button"
                [class.on]="win() === w"
                [attr.aria-pressed]="win() === w"
                (click)="win.set(w)"
              >
                {{ w }}
              </button>
            }
          </div>
          <div class="seg" role="group" aria-label="Percentile">
            @for (p of percentiles; track p) {
              <button
                type="button"
                [class.on]="pct() === p"
                [attr.aria-pressed]="pct() === p"
                (click)="pct.set(p)"
              >
                {{ p }}
              </button>
            }
          </div>
          <app-refresh-button [refreshing]="resource.refreshing()" (refresh)="resource.refresh()" />
        </div>
      </div>

      @if (resource.loading()) {
        <p class="muted">Loading…</p>
      } @else if (resource.error() && !report()) {
        <app-error-state
          title="Could not load signal latency"
          [message]="errorText()"
          (retry)="resource.refresh()"
        />
      } @else if (!current() || current()!.orders === 0) {
        <app-empty-state
          title="No live signal orders in this window"
          description="Latency is measured on orders the EA claims from an approved signal. Try a longer window."
        />
      } @else {
        <div class="wf" role="table" aria-label="Latency by stage">
          @for (b of chart().bars; track b.key) {
            <div
              class="wf-row"
              role="row"
              [title]="b.description + ' (' + clockNote[b.clock] + ')'"
            >
              <span class="wf-label" role="rowheader">
                {{ b.label }}
                @if (b.clock !== 'engine') {
                  <small class="muted">{{ clockNote[b.clock] }}</small>
                }
              </span>
              <span class="wf-track" role="cell">
                @if (b.durationMs !== null) {
                  <span
                    class="wf-bar"
                    [class]="'wf-bar c-' + b.clock"
                    [style.left.%]="b.leftPct"
                    [style.width.%]="b.widthPct"
                  ></span>
                }
              </span>
              <span class="wf-val" role="cell">
                {{ fmt(b.durationMs) }}
                <small class="muted">{{ b.samples ? 'n=' + b.samples : 'not measured' }}</small>
              </span>
            </div>
          }
          <div class="wf-row wf-total" role="row">
            <span class="wf-label" role="rowheader">Approved → fill recorded</span>
            <span class="wf-track" role="cell">
              @if (chart().totalMs !== null && chart().scaleMs > 0) {
                <span
                  class="wf-bar c-total"
                  [style.width.%]="(chart().totalMs! / chart().scaleMs) * 100"
                ></span>
              }
            </span>
            <span class="wf-val" role="cell">
              {{ fmt(chart().totalMs) }}
              <small class="muted">n={{ chart().totalSamples }} of {{ current()!.orders }}</small>
            </span>
          </div>
        </div>

        <div class="sl-grid">
          @for (t of tables(); track t.title) {
            <div>
              <h4>{{ t.title }}</h4>
              <table class="sl-table">
                <thead>
                  <tr>
                    <th scope="col">{{ t.title === 'By EA instance' ? 'Instance' : 'Account' }}</th>
                    <th scope="col">Orders</th>
                    <th scope="col">Total</th>
                    <th scope="col">Pushed → claimed</th>
                    <th scope="col">Broker fill</th>
                    @if (t.pickup) {
                      <th scope="col" title="Measured inside the EA: DLL receive → claim sent">
                        EA pickup
                      </th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (g of t.rows; track g.label) {
                    <tr>
                      <td class="lbl" [title]="g.label">{{ g.label }}</td>
                      <td>{{ windowOf(g.windows, win())?.orders ?? 0 }}</td>
                      <td>{{ cell(g, 'total') }}</td>
                      <td>{{ cell(g, 'pickup') }}</td>
                      <td>{{ cell(g, 'brokerFill') }}</td>
                      @if (t.pickup) {
                        <td>{{ fmt(pct() === 'p50' ? g.eaPickupP50Ms : g.eaPickupP95Ms) }}</td>
                      }
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="6" class="muted">Nothing in scope.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </div>

        <h4>Slowest signals, last 24 h</h4>
        <table class="sl-table">
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Symbol</th>
              <th scope="col">Instance</th>
              <th scope="col">Claimed</th>
              <th scope="col">Total</th>
              <th scope="col">Slowest stage</th>
            </tr>
          </thead>
          <tbody>
            @for (s of slowest(); track s.orderId) {
              <tr>
                <td>
                  <a [routerLink]="['/orders', s.orderId]">#{{ s.orderId }}</a>
                </td>
                <td>{{ s.symbol }}</td>
                <td class="lbl" [title]="s.instanceId ?? ''">{{ s.instanceId ?? '—' }}</td>
                <td>{{ s.createdAt | date: 'd MMM HH:mm:ss' : 'UTC' }} UTC</td>
                <td>{{ fmt(s.totalMs) }}</td>
                <td>
                  {{ stageName(s.slowestStage) }}
                  @if (s.slowestStage) {
                    <small class="muted">{{ fmt(s.stagesMs[s.slowestStage]) }}</small>
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="6" class="muted">No signal orders in the last 24 hours.</td>
              </tr>
            }
          </tbody>
        </table>
      }
    </section>
  `,
  styles: [
    `
      .sl {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .sl-head {
        display: flex;
        gap: 16px;
        align-items: flex-start;
        justify-content: space-between;
        flex-wrap: wrap;
      }
      .sl-help {
        margin: 0;
        max-width: 70ch;
        font-size: var(--text-sm);
        color: var(--text-muted);
      }
      .sl-controls {
        display: flex;
        gap: 8px;
        align-items: center;
      }
      .seg {
        display: inline-flex;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        overflow: hidden;
      }
      .seg button {
        padding: 4px 10px;
        border: 0;
        background: transparent;
        color: inherit;
        font: inherit;
        cursor: pointer;
      }
      .seg button.on {
        background: var(--accent);
        color: #fff;
      }
      .muted {
        color: var(--text-muted);
      }
      small {
        font-size: 11px;
        margin-left: 4px;
      }
      .wf {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .wf-row {
        display: grid;
        grid-template-columns: minmax(180px, 260px) 1fr 150px;
        gap: 10px;
        align-items: center;
      }
      .wf-label {
        font-size: var(--text-sm);
      }
      .wf-label small {
        display: block;
        margin: 0;
      }
      .wf-track {
        position: relative;
        height: 14px;
        background: var(--surface-hover, rgba(0, 0, 0, 0.04));
        border-radius: 3px;
      }
      .wf-bar {
        position: absolute;
        top: 0;
        bottom: 0;
        border-radius: 3px;
        background: var(--accent);
      }
      .wf-bar.c-cross {
        background: var(--warning, #f7a600);
      }
      .wf-bar.c-ea {
        background: var(--info, #7e57c2);
      }
      .wf-bar.c-total {
        left: 0;
        background: var(--text-muted);
      }
      .wf-total {
        border-top: 1px solid var(--border);
        padding-top: 4px;
        font-weight: 600;
      }
      .wf-val {
        text-align: right;
        font-variant-numeric: tabular-nums;
        font-size: var(--text-sm);
      }
      .sl-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(380px, 1fr));
        gap: 16px;
      }
      h4 {
        margin: 8px 0 4px;
        font-size: var(--text-sm);
      }
      .sl-table {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--text-sm);
      }
      .sl-table th,
      .sl-table td {
        padding: 4px 8px;
        border-bottom: 1px solid var(--border);
        text-align: right;
        white-space: nowrap;
      }
      .sl-table th:first-child,
      .sl-table td:first-child,
      .sl-table td:nth-child(2):not(:only-child) {
        text-align: left;
      }
      .sl-table td.lbl {
        max-width: 260px;
        overflow: hidden;
        text-overflow: ellipsis;
        text-align: left;
      }
    `,
  ],
})
export class SignalLatencyPanelComponent {
  private readonly service = inject(ExecutionQualityService);
  private readonly scope = inject(AccountScopeService);

  protected readonly windows = LATENCY_WINDOWS;
  protected readonly percentiles: readonly LatencyPercentile[] = ['p50', 'p95', 'max'];
  protected readonly clockNote = CLOCK_NOTE;
  protected readonly fmt = fmtLatency;
  protected readonly windowOf = windowOf;

  protected readonly win = signal<LatencyWindowName>('24h');
  protected readonly pct = signal<LatencyPercentile>('p95');

  /** One account in scope: ask the engine for that account only; an aggregate scope is filtered below. */
  private readonly scopeAccount = computed(() => this.scope.singleAccount()?.id ?? null);

  protected readonly resource = createPolledResource(
    () => this.service.signalLatency(this.scopeAccount()),
    {
      intervalMs: 120_000,
      refreshOn: ['orderFilled'],
      refreshDebounceMs: 3_000,
      key: () => this.scope.accountIdsKey(),
    },
  );

  protected readonly report = computed(() => this.resource.value());
  protected readonly current = computed(() => windowOf(this.report()?.overall, this.win()));
  protected readonly chart = computed(() => waterfall(this.report(), this.current(), this.pct()));

  private readonly scopeIds = computed(() =>
    this.scopeAccount() === null ? this.scope.accountIds() : null,
  );

  protected readonly tables = computed(() => {
    const r = this.report();
    const ids = this.scopeIds();
    const instances = inScope(r?.instances, ids);
    return [
      { title: 'By account', rows: inScope(r?.accounts, ids), pickup: false },
      {
        title: 'By EA instance',
        rows: instances,
        pickup: instances.some((g) => g.eaPickupP50Ms != null || g.eaPickupP95Ms != null),
      },
    ];
  });

  protected readonly slowest = computed(() => inScope(this.report()?.slowest, this.scopeIds()));

  protected readonly errorText = computed(() => {
    const e = this.resource.error() as { message?: string } | null;
    return e?.message ?? 'The engine did not answer.';
  });

  protected cell(g: SignalLatencyGroup, stage: string): string {
    return fmtLatency(pickStat(statOf(windowOf(g.windows, this.win()), stage), this.pct()));
  }

  protected stageName(key: string | null): string {
    return stageLabel(this.report(), key);
  }
}
