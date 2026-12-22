import { BackdropClickDirective } from '@shared/directives/click-boundary.directive';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { subStageNote } from '@features/signal-rejections/sub-stage';

import { SignalRejectionsService } from '@core/services/signal-rejections.service';
import type { SignalRejectionEventDto, SignalRejectionStage } from '@core/api/api.types';
import { createPolledResource } from '@core/polling/polled-resource';

import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { MetricCardComponent } from '@shared/components/metric-card/metric-card.component';
import { CardSkeletonComponent } from '@shared/components/feedback/card-skeleton.component';
import { ErrorStateComponent } from '@shared/components/feedback/error-state.component';
import { EmptyStateComponent } from '@shared/components/feedback/empty-state.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';

interface StageCount {
  stage: SignalRejectionStage;
  count: number;
}

interface SubStageCount {
  subStage: string;
  stage: SignalRejectionStage;
  count: number;
  latest: string;
  share: number; // 0..1 of max count — drives the bar width
}

const WINDOW_PRESETS = [1, 6, 24, 168] as const;

/**
 * Fleet-wide rejection dashboard. Answers "what's the worst rejection pattern
 * across my whole fleet in the last N hours, and is it getting worse?"
 *
 * Layout follows the canonical "feed" page pattern used by Position Deltas and
 * Signal Exits:
 *   - <app-page-header> with Refresh action
 *   - .filter-bar with window-preset chips + symbol / account / stage filters
 *   - <app-metric-card> tiles in a .kpi-strip for Local / Engine / Broker
 *     + secondary counters
 *   - .data-table-card with sticky-thead board-tables for Top reasons +
 *     Recent activity, each capped with .table-scroll for a predictable
 *     page footprint regardless of cohort size.
 */
@Component({
  selector: 'app-rejections-dashboard-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BackdropClickDirective,
    DatePipe,
    DecimalPipe,
    FormsModule,
    RouterLink,
    PageHeaderComponent,
    MetricCardComponent,
    CardSkeletonComponent,
    ErrorStateComponent,
    EmptyStateComponent,
    RefreshButtonComponent,
    ModalA11yDirective,
    RelativeTimePipe,
  ],
  template: `
    <div class="page">
      <app-page-header
        title="Signal rejections"
        subtitle="Fleet-wide rejection log — every reason an EA, the engine, or a broker declined a signal"
      >
        <!-- Bound to refreshing(), not loading(): loading() is true only until the first paint,
             so a click on the old button changed nothing on screen. -->
        <app-refresh-button [refreshing]="resource.refreshing()" (refresh)="resource.refresh()" />
      </app-page-header>

      <section class="filter-bar">
        <div class="fb-field">
          <label class="fb-label">Window</label>
          <div class="window-presets">
            @for (p of windowPresets; track p) {
              <button
                type="button"
                class="preset"
                [class.active]="windowHours() === p"
                (click)="windowHours.set(p)"
              >
                {{ p < 24 ? p + 'h' : p / 24 + 'd' }}
              </button>
            }
          </div>
        </div>
        <div class="fb-field">
          <label for="symbol" class="fb-label">Symbol</label>
          <input
            id="symbol"
            class="filter-input"
            type="search"
            placeholder="e.g. EURUSD"
            [ngModel]="symbolFilter()"
            (ngModelChange)="symbolFilter.set($event)"
          />
        </div>
        <div class="fb-field">
          <label for="account" class="fb-label">Account #</label>
          <input
            id="account"
            class="filter-input"
            type="search"
            placeholder="id"
            [ngModel]="accountFilter()"
            (ngModelChange)="accountFilter.set($event)"
          />
        </div>
        <div class="fb-field">
          <label for="stage" class="fb-label">Stage</label>
          <select
            id="stage"
            class="filter-select"
            [ngModel]="stageFilter()"
            (ngModelChange)="stageFilter.set($event)"
          >
            <option value="">all</option>
            <option value="Local">Local</option>
            <option value="Engine">Engine</option>
            <option value="Broker">Broker</option>
          </select>
        </div>
        <div class="fb-field">
          <label for="substage" class="fb-label">Sub-stage</label>
          <input
            id="substage"
            class="filter-input"
            type="search"
            placeholder="e.g. SpreadFilter"
            [ngModel]="subStageFilter()"
            (ngModelChange)="subStageFilter.set($event)"
          />
        </div>
      </section>

      @if (loading()) {
        <app-card-skeleton [lines]="8" />
      } @else if (resource.error()) {
        <app-error-state
          title="Could not load rejection dashboard"
          message="Engine returned an error fetching aggregated rejection events."
          (retry)="resource.refresh()"
        />
      } @else if (rows().length === 0) {
        <!-- Empty state names the filters that produced it and offers the
             one-click widening, instead of a bare sentence in 600px of space. -->
        <app-empty-state
          title="No rejections in this window"
          [description]="emptyStateDescription()"
          [actionLabel]="windowHours() < 168 ? 'Try last 7 days' : null"
          (actionClick)="windowHours.set(168)"
        />
      } @else {
        <!-- KPI strip — canonical metric-cards, always rendered -->
        <div class="kpi-strip">
          <app-metric-card
            label="Local"
            [value]="localCount()"
            format="number"
            caption="EA-side safety gates"
            [dotColor]="localCount() > 0 ? '#FF9500' : '#8E8E93'"
          />
          <app-metric-card
            label="Engine"
            [value]="engineCount()"
            format="number"
            caption="engine-side checks"
            [dotColor]="engineCount() > 0 ? '#0071E3' : '#8E8E93'"
          />
          <app-metric-card
            label="Broker"
            [value]="brokerCount()"
            format="number"
            caption="broker retcodes"
            [dotColor]="brokerCount() > 0 ? '#FF3B30' : '#8E8E93'"
          />
          <app-metric-card
            label="Last hour"
            [value]="lastHourCount()"
            format="number"
            caption="events in the past 60 min"
            [dotColor]="lastHourCount() > 0 ? '#AF52DE' : '#8E8E93'"
          />
          <app-metric-card
            label="Accounts"
            [value]="distinctAccounts()"
            format="number"
            caption="distinct accounts hit"
            dotColor="#5856D6"
          />
          <app-metric-card
            label="Symbols"
            [value]="distinctSymbols()"
            format="number"
            caption="distinct symbols"
            dotColor="#5856D6"
          />
          <app-metric-card
            label="Distinct reasons"
            [value]="distinctSubStages()"
            format="number"
            caption="sub-stages that fired"
            dotColor="#8E8E93"
          />
          <app-metric-card
            label="Events shown"
            [value]="filteredRows().length"
            format="number"
            [caption]="'of ' + rows().length + ' in the window'"
            dotColor="#0071E3"
          />
        </div>

        <!-- Top reasons -->
        <section class="data-table-card">
          <header class="board-head">
            <h3>Top reasons</h3>
            <span class="muted">{{ topSubStages().length }} sub-stages</span>
          </header>
          <div class="table-scroll table-scroll--rollup">
            <table class="board-table">
              <thead>
                <tr>
                  <th class="num">#</th>
                  <th>Stage</th>
                  <th>Sub-stage</th>
                  <th class="num">Count</th>
                  <th class="bar-col">Share</th>
                  <th>Latest</th>
                </tr>
              </thead>
              <tbody>
                @for (s of topSubStages(); track s.subStage; let i = $index) {
                  <tr>
                    <td class="num muted">{{ i + 1 }}</td>
                    <td>
                      <span class="stage-pill" [attr.data-stage]="s.stage">{{ s.stage }}</span>
                    </td>
                    <td class="mono">
                      {{ s.subStage }}
                      @if (ssNote(s.subStage); as n) {
                        <span
                          class="ss-note"
                          [class.bad]="n.tone === 'bad'"
                          [title]="n.detail"
                          data-testid="ss-note"
                          >{{ n.label }}</span
                        >
                      }
                    </td>
                    <td class="num">{{ s.count | number }}</td>
                    <td class="bar-col">
                      <span class="bar-track">
                        <span
                          class="bar-fill"
                          [attr.data-stage]="s.stage"
                          [style.width.%]="s.share * 100"
                        ></span>
                      </span>
                    </td>
                    <td class="time" [title]="s.latest | date: 'medium'">
                      {{ s.latest | relativeTime }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>

        <!-- Recent activity -->
        <section class="data-table-card">
          <header class="board-head">
            <h3>Recent activity</h3>
            <span class="muted">{{ filteredRows().length | number }} events</span>
          </header>
          <div class="table-scroll table-scroll--events">
            <table class="board-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Signal</th>
                  <th>Acct</th>
                  <th>Symbol</th>
                  <th>Stage</th>
                  <th>Sub-stage</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                @for (row of recent(); track row.id) {
                  <tr
                    class="clickable"
                    [class.selected]="selectedRow()?.id === row.id"
                    (click)="openDrawer(row)"
                  >
                    <td class="time" [title]="row.createdAt | date: 'medium'">
                      {{ row.createdAt | relativeTime }}
                    </td>
                    <td>
                      <a
                        class="link mono"
                        [routerLink]="['/trade-signals', row.tradeSignalId]"
                        (click)="$event.stopPropagation()"
                        >#{{ row.tradeSignalId }}</a
                      >
                    </td>
                    <td class="mono">acct {{ row.tradingAccountId }}</td>
                    <td class="mono">{{ row.symbol ?? '—' }}</td>
                    <td>
                      <span class="stage-pill" [attr.data-stage]="row.stage">{{ row.stage }}</span>
                    </td>
                    <td class="mono small">
                      {{ row.subStage }}
                      @if (ssNote(row.subStage, row.metadataJson); as n) {
                        <span
                          class="ss-note"
                          [class.bad]="n.tone === 'bad'"
                          [title]="n.detail"
                          data-testid="ss-note"
                          >{{ n.label }}</span
                        >
                      }
                    </td>
                    <td class="reason small">{{ row.reason }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }

      <!-- ── Detail drawer ──────────────────────────────────────────────────
           Row click opens a slide-in side panel that renders the full
           rejection record + parses metadataJson into a structured kv-list.
           The "detail" key (when present, set by the EA's SafetyGate from
           v8.47.187) is sub-parsed from its "key=value key=value …" shape
           into discrete rows — operators see projectedNotional / limit /
           equity etc. directly instead of having to read a JSON blob. -->
      @if (selectedRow(); as sel) {
        <div class="drawer-backdrop" (appBackdropClick)="closeDrawer()"></div>
        <!-- appModalA11y: focus moves into the drawer and back to the row on close; Escape
             dismisses only the topmost dialog (the old document listener had neither). -->
        <aside
          class="drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Rejection detail"
          appModalA11y
          (dismiss)="closeDrawer()"
        >
          <header class="drawer-header">
            <div class="drawer-title-row">
              <span class="stage-pill" [attr.data-stage]="sel.stage">{{ sel.stage }}</span>
              <span class="mono small">{{ sel.subStage }}</span>
              @if (ssNote(sel.subStage, sel.metadataJson); as n) {
                <span
                  class="ss-note"
                  [class.bad]="n.tone === 'bad'"
                  [title]="n.detail"
                  data-testid="ss-note"
                  >{{ n.label }}</span
                >
              }
            </div>
            <button type="button" class="btn btn-ghost" (click)="closeDrawer()" aria-label="Close">
              ✕
            </button>
          </header>
          <div class="drawer-body">
            <section class="drawer-section">
              <h4>Reason</h4>
              <p class="reason-text">{{ sel.reason }}</p>
            </section>

            @if (parsedDetail().length > 0) {
              <section class="drawer-section">
                <h4>Decision context</h4>
                <dl class="kv-list">
                  @for (kv of parsedDetail(); track kv.key) {
                    <dt>{{ kv.key }}</dt>
                    <dd class="mono">{{ kv.value }}</dd>
                  }
                </dl>
              </section>
            }

            @if (parsedMetadataKvs().length > 0) {
              <section class="drawer-section">
                <h4>Metadata</h4>
                <dl class="kv-list">
                  @for (kv of parsedMetadataKvs(); track kv.key) {
                    <dt>{{ kv.key }}</dt>
                    <dd class="mono">{{ kv.value }}</dd>
                  }
                </dl>
              </section>
            }

            <section class="drawer-section">
              <h4>Identifiers</h4>
              <dl class="kv-list">
                <dt>Signal</dt>
                <dd>
                  <a class="link mono" [routerLink]="['/trade-signals', sel.tradeSignalId]"
                    >#{{ sel.tradeSignalId }}</a
                  >
                </dd>
                <dt>Trading account</dt>
                <dd class="mono">acct {{ sel.tradingAccountId }}</dd>
                <dt>EA instance</dt>
                <dd class="mono small">{{ sel.eaInstanceId || '—' }}</dd>
                <dt>Symbol</dt>
                <dd class="mono">{{ sel.symbol ?? '—' }}</dd>
                @if (sel.signalDirection) {
                  <dt>Direction</dt>
                  <dd class="mono">{{ sel.signalDirection }}</dd>
                }
                @if (sel.correlationId) {
                  <dt>Correlation</dt>
                  <dd class="mono small">{{ sel.correlationId }}</dd>
                }
                <dt>When</dt>
                <dd class="mono">{{ sel.createdAt | date: 'medium' }}</dd>
              </dl>
            </section>

            @if (sel.metadataJson) {
              <section class="drawer-section">
                <h4>Raw metadata</h4>
                <pre class="raw-json">{{ sel.metadataJson }}</pre>
              </section>
            }
          </div>
        </aside>
      }
    </div>
  `,
  styles: [
    `
      .ss-note {
        display: inline-block;
        margin-left: 6px;
        padding: 0 6px;
        border-radius: 999px;
        font-size: 10.5px;
        font-weight: 600;
        line-height: 16px;
        white-space: nowrap;
        background: rgba(255, 149, 0, 0.14);
        color: var(--tone-amber);
      }
      .ss-note.bad {
        background: rgba(255, 59, 48, 0.12);
        color: var(--tone-red);
      }

      .page {
        padding: var(--space-2) 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
      }

      /* ── Filter bar — the family toolbar (venue / drift-report pages) ─── */
      .filter-bar {
        display: flex;
        align-items: flex-end;
        gap: var(--space-3) var(--space-4);
        flex-wrap: wrap;
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        box-shadow: var(--shadow-sm);
        padding: var(--space-3) var(--space-4);
      }
      .fb-field {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
      }
      .fb-label {
        font-size: 10.5px;
        font-weight: var(--font-semibold);
        color: var(--text-tertiary);
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }
      .filter-input,
      .filter-select {
        height: 32px;
        padding: 0 10px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        font-size: var(--text-sm);
        color: var(--text-primary);
        min-width: 150px;
        box-sizing: border-box;
      }
      .filter-input:focus,
      .filter-select:focus {
        outline: none;
        border-color: var(--accent);
        box-shadow: 0 0 0 3px rgba(0, 113, 227, 0.15);
      }
      /* Window presets as a segmented pill group. */
      .window-presets {
        display: inline-flex;
        gap: 2px;
        padding: 3px;
        background: var(--bg-tertiary);
        border-radius: var(--radius-full);
        height: 32px;
        box-sizing: border-box;
      }
      .preset {
        background: transparent;
        color: var(--text-secondary);
        border: none;
        padding: 0 12px;
        font: inherit;
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        border-radius: var(--radius-full);
        cursor: pointer;
        white-space: nowrap;
      }
      .preset:hover {
        color: var(--text-primary);
      }
      .preset.active {
        background: var(--bg-primary);
        color: var(--text-primary);
        box-shadow: var(--shadow-sm);
      }

      /* ── KPI strip ───────────────────────────────────────────────────── */
      .kpi-strip {
        display: grid;
        /* Eight tiles: two even rows of four (auto-fit left one orphan at 1440px). */
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-3);
      }
      @media (max-width: 760px) {
        .kpi-strip {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      /* ── Board-pattern tables (sibling of feed-page board-tables) ────── */
      .data-table-card {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        box-shadow: var(--shadow-sm);
        overflow: hidden;
      }
      .board-head {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-3) var(--space-4);
        border-bottom: 1px solid var(--border);
      }
      .board-head h3 {
        margin: 0;
        font-size: var(--text-base);
        font-weight: var(--font-semibold);
      }
      .board-head .muted {
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
        font-variant-numeric: tabular-nums;
        color: var(--text-secondary);
        background: var(--bg-tertiary);
        border-radius: var(--radius-full);
        padding: 1px 8px;
      }
      .board-table {
        width: 100%;
        border-collapse: collapse;
      }
      .board-table th,
      .board-table td {
        padding: 9px var(--space-3);
        text-align: left;
        border-bottom: 1px solid var(--border);
        font-size: var(--text-sm);
        vertical-align: middle;
      }
      .board-table th:first-child,
      .board-table td:first-child {
        padding-left: var(--space-4);
      }
      .board-table th:last-child,
      .board-table td:last-child {
        padding-right: var(--space-4);
      }
      .board-table tbody tr:last-child td {
        border-bottom: none;
      }
      .board-table th {
        background: var(--bg-primary);
        color: var(--text-tertiary);
        font-size: 10.5px;
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        position: sticky;
        top: 0;
        z-index: 1;
      }
      .board-table td.num,
      .board-table th.num {
        text-align: right;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .table-scroll {
        overflow: auto;
      }
      /* Bound each panel — pages should never grow to thousands of pixels.
         Both tables become scroll surfaces that stay below the fold. */
      .table-scroll--rollup {
        max-height: 320px;
      }
      .table-scroll--events {
        max-height: 520px;
      }

      /* ── Stage pill (Local / Engine / Broker) ────────────────────────── */
      .stage-pill {
        display: inline-block;
        padding: 1px 6px;
        border-radius: var(--radius-sm);
        font-size: 10px;
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.03em;
        line-height: 1.5;
      }
      .stage-pill[data-stage='Local'] {
        background: rgba(255, 149, 0, 0.15);
        color: #b86200;
      }
      .stage-pill[data-stage='Engine'] {
        background: rgba(0, 113, 227, 0.14);
        color: #0058b8;
      }
      .stage-pill[data-stage='Broker'] {
        background: rgba(255, 59, 48, 0.15);
        color: #c4290a;
      }

      /* ── Share bar (Top reasons count column) ───────────────────────── */
      .bar-col {
        min-width: 140px;
      }
      .bar-track {
        display: block;
        width: 100%;
        height: 6px;
        background: var(--bg-tertiary);
        border-radius: var(--radius-full);
        overflow: hidden;
      }
      .bar-fill {
        display: block;
        height: 100%;
        background: #8e8e93;
        transition: width 200ms ease;
      }
      .bar-fill[data-stage='Local'] {
        background: #ff9500;
      }
      .bar-fill[data-stage='Engine'] {
        background: #0071e3;
      }
      .bar-fill[data-stage='Broker'] {
        background: #ff3b30;
      }

      /* ── Inline utility classes ──────────────────────────────────────── */
      .mono {
        font-family: 'SF Mono', 'Fira Code', monospace;
      }
      .small {
        font-size: var(--text-xs);
      }
      .muted {
        color: var(--text-tertiary);
      }
      .time {
        color: var(--text-tertiary);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .link {
        color: var(--accent);
        text-decoration: none;
      }
      .link:hover {
        text-decoration: underline;
      }
      .reason {
        color: var(--text-secondary);
        max-width: 520px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      /* ── Click-to-open row interaction ────────────────────────────────── */
      tr.clickable {
        cursor: pointer;
        transition: background-color 120ms ease-out;
      }
      tr.clickable:hover {
        background: var(--bg-hover, rgba(0, 113, 227, 0.06));
      }
      tr.clickable.selected {
        background: rgba(0, 113, 227, 0.1);
      }

      /* ── Detail drawer ────────────────────────────────────────────────── */
      .drawer-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.32);
        z-index: 998;
        animation: drawer-fade-in 200ms cubic-bezier(0.4, 0, 0.2, 1);
      }
      .drawer {
        position: fixed;
        top: 0;
        right: 0;
        bottom: 0;
        width: min(560px, 96vw);
        background: var(--bg-primary, #fff);
        border-left: 1px solid var(--border);
        box-shadow: -8px 0 32px rgba(0, 0, 0, 0.18);
        z-index: 999;
        display: flex;
        flex-direction: column;
        animation: drawer-slide-in 200ms cubic-bezier(0.4, 0, 0.2, 1);
      }
      .drawer-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
        padding: var(--space-3) var(--space-4);
        border-bottom: 1px solid var(--border);
        background: var(--bg-secondary);
      }
      .drawer-title-row {
        display: flex;
        align-items: center;
        gap: var(--space-2);
      }
      .drawer-body {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-4);
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
      }
      .drawer-section h4 {
        margin: 0 0 var(--space-2) 0;
        font-size: var(--text-xs);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-tertiary);
      }
      .reason-text {
        margin: 0;
        color: var(--text-primary);
        white-space: pre-wrap;
        word-break: break-word;
        font-size: var(--text-sm);
      }
      .kv-list {
        display: grid;
        grid-template-columns: minmax(140px, 1fr) 2fr;
        gap: var(--space-1) var(--space-3);
        margin: 0;
      }
      .kv-list dt {
        color: var(--text-tertiary);
        font-size: var(--text-xs);
        align-self: center;
      }
      .kv-list dd {
        margin: 0;
        color: var(--text-primary);
        font-size: var(--text-sm);
        word-break: break-word;
      }
      .raw-json {
        margin: 0;
        padding: var(--space-2) var(--space-3);
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        font-family: 'SF Mono', 'Fira Code', monospace;
        font-size: var(--text-xs);
        color: var(--text-secondary);
        white-space: pre-wrap;
        word-break: break-all;
        max-height: 240px;
        overflow-y: auto;
      }
      .btn-ghost {
        background: transparent;
        border: none;
        color: var(--text-secondary);
        cursor: pointer;
        font-size: var(--text-lg);
        padding: var(--space-1) var(--space-2);
        border-radius: var(--radius-sm);
      }
      .btn-ghost:hover {
        background: var(--bg-hover, rgba(0, 0, 0, 0.05));
      }
      @keyframes drawer-fade-in {
        from {
          opacity: 0;
        }
        to {
          opacity: 1;
        }
      }
      @keyframes drawer-slide-in {
        from {
          transform: translateX(100%);
        }
        to {
          transform: translateX(0);
        }
      }
    `,
  ],
})
export class RejectionsDashboardPageComponent {
  /** Retry / give-up sub-stages (EA 8.47.318+) are labelled, not shown as plain rejections. */
  protected readonly ssNote = subStageNote;
  private readonly rejectionsService = inject(SignalRejectionsService);

  readonly windowPresets = WINDOW_PRESETS;

  readonly windowHours = signal<number>(24);
  readonly symbolFilter = signal<string>('');
  readonly accountFilter = signal<string>('');
  readonly stageFilter = signal<string>('');
  readonly subStageFilter = signal<string>('');

  /** Empty-state copy that restates the active filters so "nothing here" is verifiable. */
  readonly emptyStateDescription = computed(() => {
    const h = this.windowHours();
    const window = h < 24 ? `${h}h` : `${h / 24}d`;
    const active = [
      this.symbolFilter().trim() ? `symbol ${this.symbolFilter().trim().toUpperCase()}` : '',
      this.accountFilter().trim() ? `account ${this.accountFilter().trim()}` : '',
      this.stageFilter() ? `stage ${this.stageFilter()}` : '',
      this.subStageFilter() ? `sub-stage ${this.subStageFilter()}` : '',
    ].filter(Boolean);
    const scope = active.length > 0 ? ` with ${active.join(', ')}` : '';
    return `No local gate, engine check or broker retcode fired in the last ${window}${scope}. Widen the window or clear a filter to check further back.`;
  });

  protected readonly resource = createPolledResource(
    () => {
      const hours = this.windowHours();
      const fromIso = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
      return this.rejectionsService
        .list({
          currentPage: 1,
          itemCountPerPage: 500,
          createdFrom: fromIso,
        })
        .pipe(
          // No catchError: swallowing a failure into [] rendered an engine
          // error as "No rejections in this window" and the template's error
          // state could never show. An envelope refusal is an error too.
          map((res) => {
            if (res?.status === false)
              throw new Error(res.message ?? 'signal-rejection list failed');
            return res.data?.data ?? [];
          }),
        );
    },
    {
      // Push-driven: the interval is only a fallback for a missed
      // push or a reconnect gap.
      intervalMs: 60_000,
      refreshOn: ['tradeSignalCreated', 'orderCreated', 'orderFilled'],
      // The window effect below issues the first fetch.
      runImmediately: false,
    },
  );

  constructor() {
    // The window is the one SERVER-side filter (createdFrom), and nothing
    // re-ran the fetch when it changed: 1h / 6h / 7d — and the empty state's
    // "Try last 7 days" — lit the button and kept the previous window's rows
    // until the 60 s sweep. The other filters narrow the fetched rows client-side.
    effect(() => {
      this.windowHours();
      untracked(() => this.resource.refresh());
    });
  }

  readonly rows = computed(() => this.resource.value() ?? []);
  readonly loading = computed(
    () => this.resource.loading() && (this.resource.value() ?? null) === null,
  );

  /** Filtered set drives every downstream KPI + breakdown — single source of truth. */
  readonly filteredRows = computed(() => {
    const sym = this.symbolFilter().trim().toUpperCase();
    const acct = this.accountFilter().trim();
    const stage = this.stageFilter().trim();
    const sub = this.subStageFilter().trim().toLowerCase();
    return this.rows().filter((r) => {
      if (sym && (r.symbol ?? '').toUpperCase().indexOf(sym) === -1) return false;
      if (acct && String(r.tradingAccountId).indexOf(acct) === -1) return false;
      if (stage && r.stage !== stage) return false;
      if (sub && r.subStage.toLowerCase().indexOf(sub) === -1) return false;
      return true;
    });
  });

  readonly stageCounts = computed<StageCount[]>(() => {
    const seed = new Map<SignalRejectionStage, number>([
      ['Local', 0],
      ['Engine', 0],
      ['Broker', 0],
    ]);
    for (const r of this.filteredRows()) {
      seed.set(r.stage, (seed.get(r.stage) ?? 0) + 1);
    }
    return Array.from(seed.entries()).map(([stage, count]) => ({ stage, count }));
  });

  readonly localCount = computed(
    () => this.stageCounts().find((s) => s.stage === 'Local')?.count ?? 0,
  );
  readonly engineCount = computed(
    () => this.stageCounts().find((s) => s.stage === 'Engine')?.count ?? 0,
  );
  readonly brokerCount = computed(
    () => this.stageCounts().find((s) => s.stage === 'Broker')?.count ?? 0,
  );

  readonly lastHourCount = computed(() => {
    const cutoff = Date.now() - 60 * 60 * 1000;
    return this.filteredRows().filter((r) => new Date(r.createdAt).getTime() >= cutoff).length;
  });

  readonly distinctAccounts = computed(
    () => new Set(this.filteredRows().map((r) => r.tradingAccountId)).size,
  );

  readonly distinctSymbols = computed(
    () => new Set(this.filteredRows().map((r) => r.symbol ?? '—')).size,
  );

  readonly distinctSubStages = computed(
    () => new Set(this.filteredRows().map((r) => r.subStage)).size,
  );

  /**
   * Top sub-stages by count (capped at 10 rows). The `share` field is the
   * count divided by the top row's count so the bar visualisation in the
   * Share column scales 0–100% relative to the leader.
   */
  readonly topSubStages = computed<SubStageCount[]>(() => {
    const groups = new Map<string, SubStageCount>();
    for (const r of this.filteredRows()) {
      const key = `${r.stage}::${r.subStage}`;
      const existing = groups.get(key);
      if (existing) {
        existing.count += 1;
        if (r.createdAt > existing.latest) existing.latest = r.createdAt;
      } else {
        groups.set(key, {
          subStage: r.subStage,
          stage: r.stage,
          count: 1,
          latest: r.createdAt,
          share: 0,
        });
      }
    }
    const list = Array.from(groups.values()).sort((a, b) => b.count - a.count);
    const top = list[0]?.count ?? 1;
    return list.slice(0, 10).map((s) => ({ ...s, share: s.count / top }));
  });

  /**
   * Recent activity feed — cap at 200 rows so the table-scroll container
   * stays responsive even on a busy window. The total count surfaces on the
   * card header so the operator knows the cap is in effect.
   */
  readonly recent = computed(() => this.filteredRows().slice(0, 200));

  // ── Detail drawer ────────────────────────────────────────────────────
  // Row-click opens a side panel that renders the full rejection record
  // plus a parsed view of `metadataJson`.  The drawer is closed by:
  // (a) clicking the backdrop, (b) clicking the × button, (c) Escape key,
  // or (d) clicking the same row again.  Selection is local state — no
  // route param — so the back button doesn't fight the drawer.

  readonly selectedRow = signal<SignalRejectionEventDto | null>(null);

  openDrawer(row: SignalRejectionEventDto): void {
    if (this.selectedRow()?.id === row.id) {
      this.closeDrawer();
      return;
    }
    this.selectedRow.set(row);
  }

  closeDrawer(): void {
    this.selectedRow.set(null);
  }

  /**
   * Parse `metadataJson` into a kv-list of top-level keys.  The `detail`
   * key (when present) is intentionally excluded here — it gets its own
   * "Decision context" section with finer-grained parsing (see
   * `parsedDetail`).  Falls back to an empty list when the JSON is
   * unparseable or null.
   */
  readonly parsedMetadataKvs = computed<{ key: string; value: string }[]>(() => {
    const raw = this.selectedRow()?.metadataJson;
    if (!raw) return [];
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return [];
    }
    return Object.entries(obj)
      .filter(([key]) => key !== 'detail')
      .map(([key, value]) => ({
        key,
        value: typeof value === 'object' ? JSON.stringify(value) : String(value),
      }));
  });

  /**
   * Parse the `detail` sub-field of `metadataJson` — written by the EA
   * (v8.47.187+) as a "key=value key=value …" string carrying the
   * failing gate's decision numbers (projectedNotional, limit, equity,
   * contributing positions, etc.).  Each k=v becomes one row; values are
   * shown verbatim so the operator sees the same numbers the gate
   * actually compared.  Returns empty list when `detail` is absent
   * (legacy rejections from older EA builds, or non-SafetyGate stages).
   */
  readonly parsedDetail = computed<{ key: string; value: string }[]>(() => {
    const raw = this.selectedRow()?.metadataJson;
    if (!raw) return [];
    let obj: { detail?: unknown };
    try {
      obj = JSON.parse(raw) as { detail?: unknown };
    } catch {
      return [];
    }
    const detail = obj?.detail;
    if (typeof detail !== 'string' || detail.length === 0) return [];
    // Split on whitespace, then on first '='.  Tokens without '=' are
    // skipped (defensive — shouldn't happen given the EA's format).
    return detail
      .split(/\s+/)
      .map((tok) => {
        const eq = tok.indexOf('=');
        if (eq <= 0) return null;
        return { key: tok.slice(0, eq), value: tok.slice(eq + 1) };
      })
      .filter((kv): kv is { key: string; value: string } => kv !== null);
  });
}
