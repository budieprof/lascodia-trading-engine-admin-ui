import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { LscCanDirective } from '@core/auth/can.directive';
import { createPolledResource } from '@core/polling/polled-resource';
import { MarketDataSourcesApiService } from '../md-sources-api.service';
import {
  fallbackMarker,
  fmtAgo,
  fmtMs,
  fmtOffset,
  lastDataText,
  rowStatus,
  sortRows,
  staleSeriesText,
  summaryText,
} from './feed-health.logic';

/**
 * Price-feed health (engine `GET admin/md/sources/feed-health`, `platform.data.manage`): per symbol how
 * often new prices arrive (cadence p50/p95), how old they are on arrival (delay p95), when the last one
 * came and the status the stale/slow alert uses; per EA instance its batch rhythm and clock offset.
 * Polled every 15 s (the numbers are in-memory windows, there is no push event for them) and on `liveFallbackChanged`:
 * a symbol whose live consumers read a secondary while its designated source is late is marked "On fallback" (engine
 * 2026-12-14; details and controls on /market-data/integrity).
 */
@Component({
  selector: 'app-md-feed-health',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, LscCanDirective],
  styleUrls: ['../../../iam/shared/iam-page.scss', '../pages/md-sources-page.scss'],
  styles: [
    `
      .help {
        margin: 0;
        padding: var(--space-3) var(--space-4) 0;
        font-size: var(--text-xs);
        color: var(--text-tertiary);
        line-height: 1.5;
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .dot.bad {
        color: var(--loss, #d70015);
      }
      .dot.bad::before {
        background: var(--loss, #ff3b30);
        opacity: 1;
      }
      .fb {
        margin-left: 6px;
      }
      .dot.skip {
        color: var(--text-secondary);
      }
      .dot.skip::before {
        background: transparent;
        border: 1px dashed var(--text-tertiary);
        opacity: 1;
      }
      tr.skipped td {
        color: var(--text-tertiary);
      }
      .head-link {
        font-size: var(--text-xs);
        color: var(--accent);
      }
      .sub-head {
        margin: 0;
        padding: var(--space-3) var(--space-4) 0;
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
        color: var(--text-secondary);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
    `,
  ],
  template: `
    <section class="card" aria-label="Feed health" data-testid="feed-health">
      <header class="card-head">
        <span class="tone" [class]="headTone()"></span>
        <h3>Feed health</h3>
        @if (report(); as r) {
          <span class="hint" data-testid="fh-summary"
            >{{ summary() }} · last {{ r.windowSeconds / 60 }} min{{
              r.alertsEnabled ? '' : ' · alerts off'
            }}</span
          >
        }
        <span class="spacer"></span>
        <a
          *lscCan="'platform.marketdata.integrity.read'"
          class="head-link"
          routerLink="/market-data/integrity"
          >Live-price fallback →</a
        >
        <button
          type="button"
          class="btn btn-sm btn-ghost"
          (click)="feed.refresh()"
          [disabled]="feed.refreshing()"
        >
          Refresh
        </button>
      </header>

      <p class="help">
        <strong>Cadence</strong> is how often new prices for a symbol reach the engine (p50 =
        typical, p95 = the slow end). <strong>Delay</strong> is how old a price already is when it
        arrives, corrected when an EA's clock is off. <strong>Stale</strong> = a symbol that
        normally streams has sent nothing for {{ report()?.staleSeconds ?? 30 }} s while its market
        is open; <strong>slow</strong> = prices come rarely <em>and</em> late;
        <strong>closed</strong> = its market is shut, so silence is expected;
        <strong>idle</strong> = it does not stream steadily, so silence is not alerted.
        @if (report()?.staleSymbolSkipDays) {
          <strong>Stale, skipped</strong> = an active symbol with no candle and no tick for
          {{ report()!.staleSymbolSkipDays }} days: the per-symbol workers skip it and it is not
          alerted until data returns by itself (nothing deactivates it) — expected, not an error.
        }
        <strong>On fallback</strong> = while the designated source is late, the symbol's live
        consumers (risk, order validation, signal pricing) read a trusted secondary's quote; history
        stays on the designated source.
      </p>

      @if (feed.error() && !report()) {
        <p class="pad" role="alert">
          <span class="chip bad">Could not load</span> Feed health needs the engine update
          (admin/md/sources/feed-health).
        </p>
      } @else if (feed.loading()) {
        <p class="pad muted">Loading…</p>
      } @else if (rows().length === 0) {
        <div class="empty" data-testid="fh-empty">
          <strong>No prices received by this engine process yet.</strong>
          Numbers appear once the MT5 data programs stream ticks (after a deploy, within seconds).
        </div>
      } @else {
        <div class="table-wrap">
          <table class="grid" data-testid="fh-symbols">
            <thead>
              <tr>
                <th>Symbol</th>
                <th>Status</th>
                <th class="num" title="Typical interval between price batches">Cadence p50</th>
                <th class="num" title="Slow end of the interval between price batches">
                  Cadence p95
                </th>
                <th class="num" title="How old prices are on arrival (95th percentile)">
                  Delay p95
                </th>
                <th>Last seen</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              @for (s of rows(); track s.symbol) {
                <tr [class.skipped]="s.staleSkipped">
                  <td>
                    <span class="ident">{{ s.symbol }}</span>
                  </td>
                  <td>
                    <span
                      class="dot nowrap"
                      [class]="state(s).tone"
                      [title]="s.reason ?? ''"
                      [attr.data-status]="state(s).key"
                      >{{ state(s).label }}</span
                    >
                    @if (series(s); as text) {
                      <span
                        class="chip fb"
                        data-testid="fh-stale-series"
                        [title]="s.reason ?? ''"
                        >{{ text }}</span
                      >
                    }
                    @if (fallback(s); as fb) {
                      <span
                        class="chip fb"
                        [class.warn]="fb.serving"
                        [class.bad]="!fb.serving"
                        [title]="fb.detail"
                        data-testid="fh-fallback"
                        >{{ fb.label }}</span
                      >
                      <span class="sub">{{ fb.detail }}</span>
                    }
                    @if (s.reason && s.status !== 'ok') {
                      <span class="sub">{{ s.reason }}</span>
                    }
                  </td>
                  <td class="num">{{ ms(s.cadenceP50Ms) }}</td>
                  <td class="num">{{ ms(s.cadenceP95Ms) }}</td>
                  <td class="num">{{ ms(s.delayP95Ms) }}</td>
                  <td class="small nowrap">
                    @if (s.staleSkipped && lastData(s)) {
                      {{ lastData(s) }}
                    } @else {
                      {{ ago(s.secondsSinceLast) }}
                    }
                  </td>
                  <td class="small">
                    <span class="mono">{{ s.instanceId ?? '—' }}</span>
                    @if (s.sources > 1) {
                      <span class="sub">{{ s.sources }} sources</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        @if (instances().length) {
          <p class="sub-head">EA instances</p>
          <div class="table-wrap">
            <table class="grid" data-testid="fh-instances">
              <thead>
                <tr>
                  <th>Instance</th>
                  <th class="num">Symbols</th>
                  <th class="num" title="Interval between this EA's tick batches">Batches p50</th>
                  <th class="num">Batches p95</th>
                  <th class="num">Delay p95</th>
                  <th title="Engine receipt minus EA tick time at best; negative = EA clock ahead">
                    Clock offset
                  </th>
                  <th>Last batch</th>
                </tr>
              </thead>
              <tbody>
                @for (i of instances(); track i.instanceId) {
                  <tr>
                    <td>
                      <span class="mono">{{ i.instanceId }}</span>
                    </td>
                    <td class="num">{{ i.symbols }}</td>
                    <td class="num">{{ ms(i.batchCadenceP50Ms) }}</td>
                    <td class="num">{{ ms(i.batchCadenceP95Ms) }}</td>
                    <td class="num">{{ ms(i.delayP95Ms) }}</td>
                    <td class="small nowrap">
                      <span [class.dot]="i.clockSkewed" [class.warn]="i.clockSkewed">{{
                        offset(i.clockOffsetMs, i.clockSkewed)
                      }}</span>
                    </td>
                    <td class="small nowrap">{{ ago(i.secondsSinceLast) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
    </section>
  `,
})
export class MarketDataFeedHealthPanelComponent {
  private readonly api = inject(MarketDataSourcesApiService);

  readonly feed = createPolledResource(() => this.api.feedHealth(), {
    intervalMs: 15_000,
    refreshOn: ['liveFallbackChanged'],
  });
  readonly report = computed(() => this.feed.value());
  readonly rows = computed(() => sortRows(this.report()?.symbols ?? []));
  readonly instances = computed(() => this.report()?.instances ?? []);
  readonly summary = computed(() => {
    const r = this.report();
    return r ? summaryText(r) : '';
  });
  readonly headTone = computed(() => {
    const r = this.report();
    if (!r) return '';
    return r.stale || r.slow || r.onFallback ? 'warn' : r.ok ? 'ok' : '';
  });

  protected readonly state = rowStatus;
  protected readonly series = staleSeriesText;
  protected readonly lastData = lastDataText;
  protected readonly ms = fmtMs;
  protected readonly ago = fmtAgo;
  protected readonly offset = fmtOffset;
  protected readonly fallback = fallbackMarker;
}
