import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
  effect,
  OnInit,
  DestroyRef,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { HubConnectionState } from '@microsoft/signalr';
import { auditTime, filter, merge, pairwise, tap } from 'rxjs';
import { RealtimeService } from '@core/realtime/realtime.service';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ReactiveFormsModule, FormBuilder } from '@angular/forms';
import { DatePipe, DecimalPipe, formatDate } from '@angular/common';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { OrdersService } from '@core/services/orders.service';
import { PositionsService } from '@core/services/positions.service';
import { NotificationService } from '@core/notifications/notification.service';
import type { OrderDto, ModifyOrderRequest, PositionDto } from '@core/api/api.types';

/** One timestamp format for every tab; the timeline used a 12-hour locale string. */
const DETAIL_DATE_FORMAT = 'MMM d, yyyy HH:mm:ss';

interface TimelineStep {
  label: string;
  timestamp: string | null;
  description: string;
  /** The order reached this step. */
  active: boolean;
  /** The order is sitting at this step right now (rendered outlined). */
  current: boolean;
  /** A reached step that is a negative outcome (cancelled / rejected / expired). */
  failed: boolean;
  /** Never reached, and never will be: the order already ended. */
  skipped?: boolean;
}

import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { TabsComponent, TabItem } from '@shared/components/ui/tabs/tabs.component';
import {
  CreateSignalDialogComponent,
  type SignalPrefill,
} from '@features/trade-signals/components/create-signal-dialog/create-signal-dialog.component';
import { OrderSignalContextComponent } from '../../components/order-signal-context.component';
import { isApprovalPendingEnvelope } from '@core/auth/approval.interceptor';
import { cancelWasHandedToEa, CANCEL_SENT_TO_EA_MESSAGE } from '../../utils/cancel-outcome';

@Component({
  selector: 'app-order-detail-page',
  standalone: true,
  imports: [
    OrderSignalContextComponent,
    ConfirmDialogComponent,
    CreateSignalDialogComponent,
    TabsComponent,
    ReactiveFormsModule,
    RouterLink,
    DatePipe,
    DecimalPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      @if (loading()) {
        <div class="skeleton-header">
          <div class="skeleton-title shimmer-box"></div>
          <div class="skeleton-badge shimmer-box"></div>
        </div>
        <div class="detail-card">
          <div class="detail-grid">
            @for (i of skeletonItems; track i) {
              <div class="detail-item">
                <div class="skeleton-label shimmer-box"></div>
                <div class="skeleton-value shimmer-box"></div>
              </div>
            }
          </div>
        </div>
      } @else if (order()) {
        <!-- Header -->
        <div class="page-title-row">
          <div class="title-left">
            <button class="btn-back" aria-label="Back to orders" (click)="goBack()">
              <span class="back-arrow">&larr;</span>
            </button>
            <h1 class="page-title">Order #{{ order()!.id }}</h1>
            <span
              class="status-badge"
              [style.background]="statusStyle().bg"
              [style.color]="statusStyle().color"
            >
              {{ statusLabel() }}
            </span>
          </div>
          <div class="title-actions">
            @if (order()!.status === 'Pending' || statusNumeric() === 0) {
              <button
                class="btn btn-secondary"
                (click)="openAction('modify')"
                [disabled]="actionLoading() || !canModify()"
              >
                Modify SL/TP
              </button>
              <button
                class="btn btn-warning"
                (click)="openAction('cancel')"
                [disabled]="actionLoading() || !canCancel()"
              >
                Cancel
              </button>
              <button
                class="btn btn-destructive"
                (click)="openAction('delete')"
                [disabled]="actionLoading() || !canDelete()"
              >
                Delete
              </button>
            }
            @if (order()!.status === 'Submitted' || statusNumeric() === 1) {
              <button
                class="btn btn-warning"
                (click)="openAction('cancel')"
                [disabled]="actionLoading() || !canCancel()"
              >
                Cancel
              </button>
            }
            @if (
              order()!.status === 'Filled' ||
              order()!.status === 'PartialFill' ||
              statusNumeric() === 3 ||
              statusNumeric() === 2
            ) {
              <button
                class="btn btn-secondary"
                (click)="openAction('modify')"
                [disabled]="actionLoading() || !canModify()"
              >
                Modify SL/TP
              </button>
            }
            <!-- UI4: the order's whole chain (evaluation → checks → deals → position) on its strategy's Trace tab. -->
            @if (order()!.strategyId && order()!.tradeSignalId) {
              <a
                class="btn btn-secondary"
                data-testid="order-trace-link"
                [routerLink]="['/strategies', order()!.strategyId]"
                [queryParams]="{ tab: 'trace', orderId: order()!.id }"
                title="Follow this order from its strategy's evaluation to its deals and position"
                >Trace →</a
              >
            }
          </div>
        </div>

        <div class="exec-note" role="status" data-testid="order-target">
          {{ actionTarget() }}
          @if (!inScope()) {
            · Read only. Check account scope and refresh the order.
          }
        </div>

        <!-- SP-12: nothing here sends an order to the broker — the EA places trade signals. Say what will happen. -->
        @if (order()!.status === 'Pending' || statusNumeric() === 0) {
          @if (handEntered()) {
            <div class="exec-note warn" role="status" data-testid="order-hand-entered">
              <span>
                This order was entered by hand: it has no trade signal and no broker ticket, so no
                EA will place it. The EA trades approved signals only. Cancel or delete it, and
                create a manual signal instead.
              </span>
              <button
                type="button"
                class="btn btn-primary"
                (click)="openAction('signal')"
                [disabled]="!canCreateSignal() || actionLoading()"
              >
                New manual signal from this order
              </button>
            </div>
          } @else if (order()!.tradeSignalId) {
            <div class="exec-note" role="status">
              Waiting for the EA: it places this order from
              <a [routerLink]="['/trade-signals', order()!.tradeSignalId]"
                >signal #{{ order()!.tradeSignalId }}</a
              >
              and reports the fill.
            </div>
          }
        }
        @if (manualSignalOpen()) {
          <app-create-signal-dialog
            [prefill]="signalPrefill()"
            (closed)="manualSignalOpen.set(false)"
            (created)="manualSignalOpen.set(false)"
          />
        }

        <!-- Modify SL/TP Inline Panel -->
        @if (showModifyPanel()) {
          <div class="modify-panel">
            <div class="modify-panel-header">
              <h2 class="modify-panel-title">Modify Stop Loss / Take Profit</h2>
              <button
                type="button"
                class="close-btn"
                aria-label="Close modify panel"
                (click)="showModifyPanel.set(false)"
              >
                &times;
              </button>
            </div>
            <form [formGroup]="modifyForm" (ngSubmit)="onModify()" class="modify-panel-body">
              <div class="modify-form-grid">
                <div class="form-field">
                  <label for="order-stopLoss" class="form-label">Stop Loss</label>
                  <input
                    class="form-input"
                    type="number"
                    id="order-stopLoss"
                    formControlName="stopLoss"
                    step="0.00001"
                    placeholder="Stop Loss price"
                  />
                </div>
                <div class="form-field">
                  <label for="order-takeProfit" class="form-label">Take Profit</label>
                  <input
                    class="form-input"
                    type="number"
                    id="order-takeProfit"
                    formControlName="takeProfit"
                    step="0.00001"
                    placeholder="Take Profit price"
                  />
                </div>
                <p class="form-hint">
                  Removing a stop loss or take profit is not supported here — an empty field would
                  leave the current level in place, so a field that has a level must keep a price.
                </p>
                @if (modifyProblem(); as mp) {
                  <p class="form-hint form-hint-error" role="alert">{{ mp }}</p>
                }
                <div class="modify-actions">
                  <button
                    type="button"
                    class="btn btn-secondary"
                    (click)="showModifyPanel.set(false)"
                    [disabled]="actionLoading()"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    class="btn btn-primary"
                    [disabled]="actionLoading() || modifyProblem() !== null"
                  >
                    @if (actionLoading()) {
                      <span class="spinner"></span>
                    } @else {
                      Save Changes
                    }
                  </button>
                </div>
              </div>
            </form>
          </div>
        }

        <!-- Tabs -->
        <ui-tabs [tabs]="tabItems" [(activeTab)]="activeTab">
          @switch (activeTab()) {
            @case ('details') {
              <!-- Order Info Card -->
              <div class="detail-card">
                <div class="card-header">
                  <h2 class="card-title">Order Information</h2>
                </div>
                <div class="detail-grid-3">
                  <div class="detail-item">
                    <span class="detail-label">Symbol</span>
                    <span class="detail-value">{{ order()!.symbol ?? '—' }}</span>
                  </div>
                  <div class="detail-item">
                    <span class="detail-label">Order Type</span>
                    <span class="detail-value">
                      <span class="side-badge" [class.buy]="isBuy()" [class.sell]="!isBuy()">
                        {{ sideLabel() }}
                      </span>
                    </span>
                  </div>
                  <div class="detail-item">
                    <span class="detail-label">Execution Type</span>
                    <span class="detail-value">{{ executionLabel() }}</span>
                  </div>
                  <div class="detail-item">
                    <span class="detail-label">Quantity</span>
                    <span class="detail-value mono">{{ order()!.quantity | number: '1.2-2' }}</span>
                  </div>
                  <div class="detail-item">
                    <span class="detail-label">Price</span>
                    <span class="detail-value mono">{{ order()!.price | number: '1.5-5' }}</span>
                  </div>
                  <div class="detail-item">
                    <span class="detail-label">Filled Price</span>
                    <span class="detail-value mono">{{
                      order()!.filledPrice !== null
                        ? (order()!.filledPrice! | number: '1.5-5')
                        : '—'
                    }}</span>
                  </div>
                  <div class="detail-item">
                    <span class="detail-label">Stop Loss</span>
                    <span class="detail-value mono">{{
                      order()!.stopLoss !== null ? (order()!.stopLoss! | number: '1.5-5') : '—'
                    }}</span>
                  </div>
                  <div class="detail-item">
                    <span class="detail-label">Take Profit</span>
                    <span class="detail-value mono">{{
                      order()!.takeProfit !== null ? (order()!.takeProfit! | number: '1.5-5') : '—'
                    }}</span>
                  </div>
                  <div class="detail-item">
                    <span class="detail-label">Filled Quantity</span>
                    <span class="detail-value mono">{{
                      order()!.filledQuantity !== null
                        ? (order()!.filledQuantity! | number: '1.2-2')
                        : '—'
                    }}</span>
                  </div>
                  <div class="detail-item">
                    <span class="detail-label">Status</span>
                    <span class="detail-value">
                      <span
                        class="status-badge"
                        [style.background]="statusStyle().bg"
                        [style.color]="statusStyle().color"
                      >
                        {{ statusLabel() }}
                      </span>
                    </span>
                  </div>
                  <div class="detail-item">
                    <span class="detail-label">Environment</span>
                    <span class="detail-value">
                      <span
                        class="paper-badge"
                        [class.paper]="environment() === 'Paper'"
                        [class.live]="environment() === 'Real (live)'"
                      >
                        {{ environment() }}
                      </span>
                    </span>
                  </div>
                  <div class="detail-item">
                    <span class="detail-label">Broker Order ID</span>
                    <span class="detail-value mono">{{ order()!.brokerOrderId ?? '—' }}</span>
                  </div>
                  @if (disconnected() || refreshPending() || refreshFailed()) {
                    <p role="status">
                      Order data may be stale.
                      {{
                        refreshFailed()
                          ? 'Refresh failed.'
                          : disconnected()
                            ? 'Realtime disconnected.'
                            : 'Refreshing broker data.'
                      }}
                    </p>
                  }
                  @if (order()!.dealReviewOpenedAtUtc; as opened) {
                    <div class="detail-item detail-item-full" role="alert">
                      <strong>Broker reconciliation pending</strong>
                      <span
                        >{{ order()!.dealReviewReason }} ·
                        {{ opened | date: 'yyyy-MM-dd HH:mm:ss' : 'UTC' }} UTC</span
                      >
                      <span
                        >Check the account’s broker history before adding exposure. Existing fills
                        are preserved.</span
                      >
                    </div>
                  }
                  @if (order()!.entryDeals?.length) {
                    <section class="detail-item detail-item-full" aria-label="MT5 entry deals">
                      <span class="detail-label">MT5 entry deals</span>
                      @if (order()!.entryDealsMatchOrder === false) {
                        <strong role="alert"
                          >Deal totals differ from the order. Reconcile with the broker.</strong
                        >
                      }
                      @for (deal of order()!.entryDeals; track deal.ticket) {
                        <div class="detail-value mono">
                          #{{ deal.ticket }} · {{ deal.lots }} lots at {{ deal.price }} ·
                          {{ deal.filledAtUtc | date: 'yyyy-MM-dd HH:mm:ss' : 'UTC' }} UTC
                          @if (deal.commission !== null) {
                            · Commission {{ deal.commission }}
                          }
                        </div>
                      }
                    </section>
                  }
                  <div class="detail-item">
                    <span class="detail-label">Trade Signal ID</span>
                    <span class="detail-value">
                      @if (order()!.tradeSignalId) {
                        <a class="link" [routerLink]="['/trade-signals', order()!.tradeSignalId]">
                          #{{ order()!.tradeSignalId }}
                        </a>
                      } @else {
                        -
                      }
                    </span>
                  </div>
                  @if ($any(order())?.algoOrderId; as parentId) {
                    <!-- Gaps program (execution): a child of an execution algorithm. -->
                    <div class="detail-item">
                      <span class="detail-label">Algorithmic parent</span>
                      <span class="detail-value">
                        <a class="link" [routerLink]="['/execution/algo-orders', parentId]"
                          >#{{ parentId }} · slice {{ $any(order())?.algoSliceIndex }}</a
                        >
                      </span>
                    </div>
                  }
                  <div class="detail-item">
                    <span class="detail-label">Created At</span>
                    <span class="detail-value">{{
                      order()!.createdAt | date: 'MMM d, yyyy HH:mm:ss'
                    }}</span>
                  </div>
                  <div class="detail-item">
                    <span class="detail-label">Filled At</span>
                    <span class="detail-value">{{
                      order()!.filledAt ? (order()!.filledAt | date: 'MMM d, yyyy HH:mm:ss') : '—'
                    }}</span>
                  </div>
                  @if (order()!.notes) {
                    <div class="detail-item detail-item-full">
                      <span class="detail-label">Notes</span>
                      <span class="detail-value">{{ order()!.notes }}</span>
                    </div>
                  }
                </div>
              </div>

              <!-- Spread pad card — only visible when the SpreadPadder
                   shifted this order's levels at placement time.  Current
                   (sync) pad shifts EXITS only; legacy harvest-pad orders
                   carry originalSignalEntry and keep the entry comparison. -->
              @if (order()!.spreadPadFloorUsed !== null) {
                <div class="detail-card pad-card">
                  <div class="card-header">
                    <span class="card-title">Spread pad applied</span>
                    <span class="pad-pill">Floor padded</span>
                  </div>
                  <p class="pad-blurb">
                    @if (order()!.originalSignalEntry !== null) {
                      Legacy harvest pad: the entry was shifted toward the SL by the persistent
                      spread-baseline floor for
                      {{ order()!.symbol }}/{{ order()!.tradingAccountId }}. Compare the analyser's
                      original entry against the broker-placed price below.
                    } @else {
                      Sync pad: the exits were shifted by the persistent spread-baseline floor for
                      {{ order()!.symbol }}/{{ order()!.tradingAccountId }} so they trigger when the
                      chart (bid) touches the analyser's levels. The entry was not moved.
                    }
                  </p>
                  <div class="detail-grid-3">
                    @if (order()!.originalSignalEntry !== null) {
                      <div class="detail-item">
                        <span class="detail-label">Original signal entry</span>
                        <span class="detail-value mono">{{
                          order()!.originalSignalEntry! | number: '1.5-5'
                        }}</span>
                      </div>
                      <div class="detail-item">
                        <span class="detail-label">Padded entry (placed)</span>
                        <span class="detail-value mono">{{
                          order()!.price | number: '1.5-5'
                        }}</span>
                      </div>
                    }
                    <div class="detail-item">
                      <span class="detail-label">Floor used</span>
                      <span class="detail-value mono">{{
                        order()!.spreadPadFloorUsed! | number: '1.5-5'
                      }}</span>
                    </div>
                    <div class="detail-item">
                      <span class="detail-label">Pad shape</span>
                      <span class="detail-value">
                        @if (order()!.originalSignalEntry !== null) {
                          {{
                            isBuy()
                              ? 'Entry & SL shifted down (Long)'
                              : 'Entry & TP shifted up (Short)'
                          }}
                        } @else {
                          {{
                            isBuy()
                              ? 'TP lowered by floor (entry/SL par)'
                              : 'SL & TP lifted by floor (entry par)'
                          }}
                        }
                      </span>
                    </div>
                  </div>
                </div>
              }

              <!-- Rejection Reason Card -->
              @if (order()!.rejectionReason) {
                <div class="rejection-card">
                  <div class="rejection-icon">!</div>
                  <div class="rejection-content">
                    <!-- The engine stores every terminal reason in rejectionReason;
                         a cancelled order's reason is not a rejection. -->
                    <span class="rejection-title">{{ reasonTitle() }}</span>
                    <span class="rejection-text">{{ order()!.rejectionReason }}</span>
                  </div>
                </div>
              }

              <!-- P&L Summary (if filled) -->
              @if (order()!.filledPrice !== null && order()!.price) {
                <div class="detail-card pnl-card">
                  <div class="card-header">
                    <h2 class="card-title">Execution Summary</h2>
                  </div>
                  <div class="detail-grid-3">
                    <div class="detail-item">
                      <span class="detail-label">Requested Price</span>
                      <span class="detail-value mono">{{ order()!.price | number: '1.5-5' }}</span>
                    </div>
                    <div class="detail-item">
                      <span class="detail-label">Filled Price</span>
                      <span class="detail-value mono">{{
                        order()!.filledPrice! | number: '1.5-5'
                      }}</span>
                    </div>
                    <div class="detail-item">
                      <span class="detail-label">Slippage</span>
                      <span
                        class="detail-value mono"
                        [class.loss]="slippage() > 0"
                        [class.profit]="slippage() < 0"
                      >
                        {{ slippage() | number: '1.5-5' }}
                      </span>
                    </div>
                  </div>
                </div>
              }
            }

            @case ('timeline') {
              <div class="timeline-card">
                <div class="card-header">
                  <h2 class="card-title">Order Lifecycle</h2>
                </div>
                <div class="timeline">
                  @for (step of timelineSteps(); track step.label) {
                    <div
                      class="timeline-step"
                      [class.active]="step.active"
                      [class.current]="step.current"
                      [class.failed]="step.failed"
                    >
                      <div class="timeline-dot-container">
                        <div class="timeline-dot">
                          @if (step.active) {
                            <span class="dot-check">{{ step.failed ? '✕' : '✓' }}</span>
                          }
                        </div>
                        @if (!$last) {
                          <div
                            class="timeline-line"
                            [class.filled]="step.active && !step.current"
                          ></div>
                        }
                      </div>
                      <div class="timeline-content">
                        <span class="timeline-label">{{ step.label }}</span>
                        <!-- A reached step with no timestamp is "not recorded", never
                             "Pending" — a rejected order is not pending anything. -->
                        <span class="timeline-time">{{
                          step.timestamp ??
                            (step.active
                              ? 'Time not recorded'
                              : step.skipped
                                ? 'Not reached'
                                : 'Pending')
                        }}</span>
                        @if (step.description) {
                          <span class="timeline-desc">{{ step.description }}</span>
                        }
                      </div>
                    </div>
                  }
                </div>
              </div>
              <app-order-signal-context
                [tradeSignalId]="order()!.tradeSignalId"
                [orderId]="order()!.id"
              />
            }

            @case ('related') {
              <div class="related-card">
                <div class="card-header">
                  <h2 class="card-title">Related Entities</h2>
                </div>
                <div class="related-list">
                  <div class="related-item">
                    <span class="related-label">Trade Signal</span>
                    @if (order()!.tradeSignalId) {
                      <a
                        class="related-link"
                        [routerLink]="['/trade-signals', order()!.tradeSignalId]"
                      >
                        Trade Signal #{{ order()!.tradeSignalId }}
                        <span class="link-arrow">&rarr;</span>
                      </a>
                    } @else {
                      <span class="related-empty">No linked trade signal</span>
                    }
                  </div>
                  <div class="related-item">
                    <span class="related-label">Position</span>
                    @if (statusLabel() === 'Filled' || statusLabel() === 'PartialFill') {
                      @if (relatedPosition(); as p) {
                        <a class="related-link" [routerLink]="['/positions', p.id]">
                          Position #{{ p.id }}
                          <span class="related-value muted">
                            · {{ p.direction }}
                            {{ p.tradedLots ?? p.openLots | number: '1.2-2' }} lots · {{ p.status }}
                          </span>
                          <span class="link-arrow">&rarr;</span>
                        </a>
                      } @else if (relatedPositionLoading()) {
                        <span class="related-empty">Looking up the position…</span>
                      } @else {
                        <span class="related-empty">
                          No position matched this fill.
                          <a class="related-link inline" [routerLink]="['/positions']">
                            Browse positions <span class="link-arrow">&rarr;</span>
                          </a>
                        </span>
                      }
                    } @else if (
                      statusLabel() === 'Cancelled' ||
                      statusLabel() === 'Rejected' ||
                      statusLabel() === 'Expired'
                    ) {
                      <span class="related-empty">
                        None — the order was {{ statusLabel()!.toLowerCase() }} before it filled, so
                        no position was opened
                      </span>
                    } @else {
                      <span class="related-empty"
                        >No position yet — one opens when the order fills</span
                      >
                    }
                  </div>
                  <div class="related-item">
                    <span class="related-label">Trading account</span>
                    @if (order()!.tradingAccountId) {
                      <a
                        class="related-link"
                        [routerLink]="['/trading-accounts', order()!.tradingAccountId]"
                      >
                        Account #{{ order()!.tradingAccountId }}
                        <span class="link-arrow">&rarr;</span>
                      </a>
                    } @else {
                      <span class="related-empty">Not reported</span>
                    }
                  </div>
                  <div class="related-item">
                    <span class="related-label">Broker Order</span>
                    @if (order()!.brokerOrderId) {
                      <span class="related-value mono">{{ order()!.brokerOrderId }}</span>
                    } @else {
                      <span class="related-empty">Not yet submitted to broker</span>
                    }
                  </div>
                </div>
              </div>
              <app-order-signal-context
                [tradeSignalId]="order()!.tradeSignalId"
                [orderId]="order()!.id"
              />
            }
          }
        </ui-tabs>

        <!-- Cancel Confirm Dialog -->
        <app-confirm-dialog
          [open]="showCancelDialog()"
          title="Cancel Order"
          [message]="
            'Cancel order #' +
            order()!.id +
            '? ' +
            actionTarget() +
            '. This action cannot be undone.'
          "
          confirmLabel="Cancel Order"
          confirmVariant="destructive"
          [loading]="actionLoading()"
          (confirm)="onCancel()"
          (cancelled)="showCancelDialog.set(false)"
        />

        <!-- Delete Confirm Dialog -->
        <app-confirm-dialog
          [open]="showDeleteDialog()"
          title="Delete Order"
          [message]="
            'Delete order #' +
            order()!.id +
            '? ' +
            actionTarget() +
            '. This action cannot be undone.'
          "
          confirmLabel="Delete"
          confirmVariant="destructive"
          [loading]="actionLoading()"
          (confirm)="onDelete()"
          (cancelled)="showDeleteDialog.set(false)"
        />
      } @else {
        <div class="error-state">
          <div class="error-icon">?</div>
          <h2>Order not found</h2>
          <p>The requested order could not be loaded.</p>
          <button class="btn btn-primary" (click)="goBack()">Back to Orders</button>
        </div>
      }
    </div>
  `,
  styleUrl: './order-detail-page.component.scss',
})
export class OrderDetailPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly ordersService = inject(OrdersService);
  private readonly positionsService = inject(PositionsService);
  private readonly notifications = inject(NotificationService);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  /** Bumped on every route change: a reply for an order no longer shown is dropped. */
  private loadSeq = 0;
  private actionSeq = 0;
  private readonly auth = inject(AuthService);
  private readonly scope = inject(AccountScopeService);
  private readonly loadedTenant = signal<number | null>(null);
  private readonly account = computed(() =>
    this.scope.accounts().find((a) => a.id === this.order()?.tradingAccountId),
  );
  readonly environment = computed(() => {
    const a = this.account();
    if (this.order()?.isPaper || a?.isPaper) return 'Paper';
    if (a?.accountType === 'Real') return 'Real (live)';
    return a?.accountType === 'Demo' || a?.accountType === 'Contest'
      ? a.accountType
      : 'Unknown environment';
  });
  readonly actionTarget = computed(() => {
    const o = this.order();
    const a = this.account();
    const tenant = this.auth.activeTenant();
    return [
      tenant?.name ?? 'Unknown organisation',
      (a?.accountName ?? 'Account') + ' (#' + (o?.tradingAccountId ?? 'unassigned') + ')',
      this.environment(),
      o?.symbol,
      o?.quantity + ' lots',
    ].join(' · ');
  });
  readonly inScope = computed(() => {
    const a = this.account();
    return (
      !!a &&
      this.scope.accountIds().includes(a.id) &&
      this.loadedTenant() != null &&
      this.loadedTenant() === this.auth.activeTenant()?.id &&
      (typeof this.scope.selected() !== 'number' || this.scope.selected() === a.id) &&
      !this.refreshFailed() &&
      !this.loading()
    );
  });
  readonly canCancel = computed(
    () =>
      this.inScope() &&
      this.auth.hasPermission(Permission.OrdersCancel) &&
      ['Pending', 'Submitted'].includes(this.statusLabel()),
  );
  readonly canDelete = computed(() => this.canCancel() && this.statusLabel() === 'Pending');
  readonly canModify = computed(
    () =>
      this.inScope() &&
      this.auth.hasPermission(Permission.OrdersModify) &&
      ['Pending', 'Filled', 'PartialFill'].includes(this.statusLabel()),
  );
  readonly canCreateSignal = computed(
    () => this.inScope() && this.auth.hasPermission(Permission.AccessTrader),
  );

  // An open confirmation is valid only for the facts the operator saw.
  private readonly targetKey = computed(() => {
    const o = this.order();
    return JSON.stringify([
      this.auth.activeTenant()?.id,
      this.scope.selected(),
      this.actionTarget(),
      o?.id,
      o?.status,
      o?.brokerOrderId,
      o?.stopLoss,
      o?.takeProfit,
      o?.filledQuantity,
      o?.filledPrice,
      this.canModify(),
      this.canCancel(),
      this.canCreateSignal(),
    ]);
  });
  private readonly pendingKey = signal<string | null>(null);

  constructor() {
    effect(() => {
      if (this.loadedTenant() != null && this.loadedTenant() !== this.auth.activeTenant()?.id) {
        this.resetForOrder();
        this.loading.set(false);
        return;
      }
      if (this.pendingKey() !== null && this.pendingKey() !== this.targetKey()) {
        this.dismissActions();
      }
    });
  }

  openAction(kind: 'cancel' | 'delete' | 'modify' | 'signal'): void {
    const o = this.order();
    if (!o || this.actionLoading()) return;
    const allowed = {
      cancel: this.canCancel(),
      delete: this.canDelete(),
      modify: this.canModify(),
      signal: this.canCreateSignal(),
    };
    if (!allowed[kind]) return;
    this.pendingKey.set(this.targetKey());
    if (kind === 'modify') {
      this.modifyForm.patchValue({ stopLoss: o.stopLoss, takeProfit: o.takeProfit });
      this.showModifyPanel.set(true);
    } else if (kind === 'cancel') this.showCancelDialog.set(true);
    else if (kind === 'delete') this.showDeleteDialog.set(true);
    else this.manualSignalOpen.set(true);
  }

  private validAction(open: boolean, allowed: boolean): boolean {
    return open && allowed && !this.actionLoading() && this.pendingKey() === this.targetKey();
  }

  private stillCurrent(seq: number): boolean {
    return seq === this.actionSeq && this.pendingKey() === this.targetKey();
  }
  private readonly realtime = inject(RealtimeService);
  private readonly connection = toObservable(this.realtime.state);
  readonly disconnected = computed(() => this.realtime.state() !== HubConnectionState.Connected);
  readonly refreshFailed = signal(false);
  readonly refreshPending = signal(false);
  private noticeVersion = 0;

  order = signal<OrderDto | null>(null);
  loading = signal(true);
  actionLoading = signal(false);

  /** Only link a position the engine associates with this exact opening order. */
  relatedPosition = signal<PositionDto | null>(null);
  relatedPositionLoading = signal(false);

  showCancelDialog = signal(false);
  showDeleteDialog = signal(false);
  showModifyPanel = signal(false);
  /** "New manual signal from this order" (SP-12). */
  readonly manualSignalOpen = signal(false);

  /** No trade signal and no broker ticket: nothing will ever place this order (the engine refuses to submit it). */
  readonly handEntered = computed(() => {
    const o = this.order();
    return !!o && !o.tradeSignalId && !o.brokerOrderId;
  });

  /** The hand-entered order's values, to start the manual signal from. */
  readonly signalPrefill = computed<SignalPrefill | null>(() => {
    const o = this.order();
    if (!o) return null;
    return {
      symbol: o.symbol,
      direction: this.isBuy() ? 'Buy' : 'Sell',
      entryPrice: o.price > 0 ? o.price : null,
      stopLoss: o.stopLoss,
      takeProfit: o.takeProfit,
      lotSize: o.quantity,
    };
  });

  skeletonItems = Array(12);

  tabItems: TabItem[] = [
    { label: 'Details', value: 'details' },
    { label: 'Timeline', value: 'timeline' },
    { label: 'Related', value: 'related' },
  ];
  activeTab = signal('details');

  modifyForm = this.fb.nonNullable.group({
    stopLoss: [null as number | null],
    takeProfit: [null as number | null],
  });

  // Computed helpers for numeric enum handling
  statusNumeric = computed(() => {
    const o = this.order();
    if (!o) return -1;
    const v = o.status as unknown;
    return typeof v === 'number' ? v : -1;
  });

  statusLabel = computed(() => {
    const o = this.order();
    if (!o) return '';
    const v = o.status as unknown;
    if (typeof v === 'number') {
      const map: Record<number, string> = {
        0: 'Pending',
        1: 'Submitted',
        2: 'PartialFill',
        3: 'Filled',
        4: 'Cancelled',
        5: 'Rejected',
        6: 'Expired',
      };
      return map[v] ?? String(v);
    }
    return String(o.status);
  });

  statusStyle = computed(() => {
    const label = this.statusLabel();
    const map: Record<string, { bg: string; color: string }> = {
      Pending: { bg: 'rgba(255,149,0,0.12)', color: 'var(--text-primary)' },
      Submitted: { bg: 'rgba(0,113,227,0.12)', color: 'var(--text-primary)' },
      PartialFill: { bg: 'rgba(0,113,227,0.12)', color: 'var(--text-primary)' },
      Filled: { bg: 'rgba(52,199,89,0.12)', color: 'var(--text-primary)' },
      Cancelled: { bg: 'rgba(142,142,147,0.12)', color: 'var(--text-primary)' },
      Rejected: { bg: 'rgba(255,59,48,0.12)', color: 'var(--text-primary)' },
      Expired: { bg: 'rgba(142,142,147,0.12)', color: 'var(--text-primary)' },
    };
    return map[label] ?? map['Expired'];
  });

  isBuy = computed(() => {
    const o = this.order();
    if (!o) return true;
    const v = o.orderType as unknown;
    return v === 0 || v === 'Buy';
  });

  sideLabel = computed(() => (this.isBuy() ? 'BUY' : 'SELL'));

  executionLabel = computed(() => {
    const o = this.order();
    if (!o) return '';
    const v = o.executionType as unknown;
    if (typeof v === 'number') {
      const map: Record<number, string> = { 0: 'Market', 1: 'Limit', 2: 'Stop', 3: 'StopLimit' };
      return map[v] ?? String(v);
    }
    return String(o.executionType);
  });

  reasonTitle = computed(() => {
    switch (this.statusLabel()) {
      case 'Cancelled':
      case 'Cancelling':
        return 'Cancellation reason';
      case 'Expired':
        return 'Expiry reason';
      case 'Rejected':
        return 'Rejection reason';
      default:
        return 'Engine note';
    }
  });

  /**
   * Signed adverse slippage in price units: positive = filled worse than
   * requested (higher for a buy, lower for a sell), negative = price
   * improvement. It was Math.abs'd, so the "profit" tint for an improvement
   * could never show and every non-zero slip was painted as a loss.
   */
  slippage = computed(() => {
    const o = this.order();
    if (!o || o.filledPrice == null) return 0;
    const diff = o.filledPrice - o.price;
    return this.isBuy() ? diff : -diff;
  });

  timelineSteps = computed(() => {
    const o = this.order();
    if (!o) return [];
    const status = this.statusLabel();
    const fmt = (d: string | null) => (d ? formatDate(d, DETAIL_DATE_FORMAT, 'en-US') : null);

    const created: TimelineStep = {
      label: 'Created',
      timestamp: fmt(o.createdAt),
      description: 'Order was created in the system',
      active: true,
      current: status === 'Pending',
      failed: false,
    };

    // A broker ticket proves the order reached the broker, whatever happened
    // next. Keyed on status alone, a cancelled working limit order (ticket
    // 3363371669) showed "Submitted — Pending" with an empty dot, as if it
    // had never left the engine. The EA creates the order row as it places
    // it, so createdAt stands in for the submit time.
    const ended = ['Cancelled', 'Rejected', 'Expired'].includes(status);
    const reachedBroker =
      !!o.brokerOrderId || ['Submitted', 'PartialFill', 'Filled', 'Cancelling'].includes(status);
    const submitted: TimelineStep = {
      label: 'Submitted',
      timestamp: reachedBroker ? fmt(o.createdAt) : null,
      description: o.brokerOrderId
        ? `Placed with the broker as ticket #${o.brokerOrderId}`
        : ended
          ? 'Never reached the broker'
          : 'Order submitted to broker for execution',
      active: reachedBroker,
      current: status === 'Submitted',
      failed: false,
      skipped: !reachedBroker && ended,
    };

    const terminal = this.getTerminalStep(status, o, fmt);

    return [created, submitted, terminal];
  });

  ngOnInit(): void {
    // A notification is a reason to read authoritative data. Never patch fill totals from a late event.
    merge(
      this.connection.pipe(
        pairwise(),
        filter(([, state]) => state === HubConnectionState.Connected),
      ),
      this.realtime
        .on<{ orderId: number; tradingAccountId?: number }>('orderFilled')
        .pipe(
          filter(
            (evt) =>
              evt.orderId === this.order()?.id &&
              (evt.tradingAccountId == null ||
                evt.tradingAccountId === this.order()?.tradingAccountId),
          ),
        ),
    )
      .pipe(
        tap(() => {
          // The socket can be healthy while the displayed fill is still pre-disconnect.
          if (this.order()) {
            this.noticeVersion++;
            this.refreshPending.set(true);
          }
        }),
        auditTime(200),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        const current = this.order();
        if (current) this.loadOrder(current.id, true);
      });
    // Follow the route, not a snapshot: the signal-context panel links to sibling orders on this
    // same route, Angular reuses the component, and a snapshot read kept showing — and acting on —
    // the first order while the URL named another (review 2026-11-17).
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = Number(params.get('id'));
      this.resetForOrder();
      this.loadedTenant.set(this.auth.activeTenant()?.id ?? null);
      if (!id) {
        this.loading.set(false);
        return;
      }
      this.loadOrder(id);
    });
  }

  /** Clears everything that belonged to the previously shown order. */
  private resetForOrder(): void {
    this.loadSeq++;
    this.noticeVersion++;
    this.refreshPending.set(false);
    this.refreshFailed.set(false);
    this.loadedTenant.set(null);
    this.order.set(null);
    this.relatedPosition.set(null);
    this.relatedPositionLoading.set(false);
    this.dismissActions();
  }

  private dismissActions(): void {
    this.actionSeq++;
    this.pendingKey.set(null);
    this.showCancelDialog.set(false);
    this.showDeleteDialog.set(false);
    this.showModifyPanel.set(false);
    this.manualSignalOpen.set(false);
    this.actionLoading.set(false);
  }

  private loadOrder(id: number, background = false): void {
    const seq = ++this.loadSeq;
    const notice = this.noticeVersion;
    if (!background) this.loading.set(true);
    this.ordersService
      .getById(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (seq !== this.loadSeq || notice !== this.noticeVersion) return;
          this.refreshPending.set(false);
          if (
            response.status === false ||
            response.data?.id !== id ||
            this.loadedTenant() !== this.auth.activeTenant()?.id
          ) {
            this.loading.set(false);
            this.refreshFailed.set(true);
            return;
          }
          this.refreshFailed.set(false);
          this.relatedPosition.set(null);
          this.relatedPositionLoading.set(false);
          this.order.set(response.data);
          this.loading.set(false);
          if (response.data) this.resolvePosition(response.data);
        },
        error: () => {
          if (seq !== this.loadSeq || notice !== this.noticeVersion) return;
          this.refreshPending.set(false);
          this.loading.set(false);
          this.refreshFailed.set(true);
          this.notifications.error('Failed to load order');
        },
      });
  }

  private resolvePosition(o: OrderDto): void {
    const status = this.statusLabel();
    if (status !== 'Filled' && status !== 'PartialFill') return;
    this.relatedPositionLoading.set(true);
    const seq = this.loadSeq;
    this.positionsService
      .list({
        currentPage: 1,
        itemCountPerPage: 2,
        filter: { openOrderId: o.id, symbol: o.symbol ?? undefined, isPaper: o.isPaper },
        sortBy: 'openedAt',
        sortDirection: 'desc',
      })
      .subscribe({
        next: (res) => {
          if (seq !== this.loadSeq) return;
          this.relatedPositionLoading.set(false);
          const rows = res.data?.data ?? [];
          const matches = rows.filter(
            (p) =>
              p.openOrderId === o.id &&
              p.tradingAccountId === o.tradingAccountId &&
              p.symbol === o.symbol &&
              p.isPaper === o.isPaper,
          );
          this.relatedPosition.set(matches.length === 1 ? matches[0] : null);
        },
        error: () => {
          if (seq !== this.loadSeq) return;
          this.relatedPositionLoading.set(false);
          this.relatedPosition.set(null);
        },
      });
  }

  private getTerminalStep(
    status: string,
    o: OrderDto,
    fmt: (d: string | null) => string | null,
  ): TimelineStep {
    // Terminal states are reached, not "current": the last node used to render
    // outlined (in-progress) on a filled order. `failed` gives the negative
    // outcomes their own tone instead of the same green tick as a fill.
    switch (status) {
      case 'Filled':
        return {
          label: 'Filled',
          timestamp: fmt(o.filledAt),
          description: `Filled at ${o.filledPrice?.toFixed(5) ?? '—'} for ${o.filledQuantity?.toFixed(2) ?? '—'} lots`,
          active: true,
          current: false,
          failed: false,
        };
      case 'PartialFill':
        return {
          label: 'Partially Filled',
          timestamp: fmt(o.filledAt),
          description: `Partial fill: ${o.filledQuantity?.toFixed(2) ?? '?'} of ${o.quantity?.toFixed(2)} lots — waiting for the remainder`,
          active: true,
          current: true,
          failed: false,
        };
      case 'Cancelled':
        return {
          label: 'Cancelled',
          timestamp: null,
          description: o.rejectionReason ?? 'Order was cancelled',
          active: true,
          current: false,
          failed: true,
        };
      case 'Rejected':
        return {
          label: 'Rejected',
          timestamp: null,
          description: o.rejectionReason ?? 'Order was rejected by the broker',
          active: true,
          current: false,
          failed: true,
        };
      case 'Expired':
        return {
          label: 'Expired',
          timestamp: null,
          description: 'Order expired without being filled',
          active: true,
          current: false,
          failed: true,
        };
      default:
        return {
          label: 'Awaiting Execution',
          timestamp: null,
          description: 'Waiting for fill or terminal state',
          active: false,
          current: false,
          failed: false,
        };
    }
  }

  onCancel(): void {
    const o = this.order();
    if (!o || !this.validAction(this.showCancelDialog(), this.canCancel())) return;
    const seq = ++this.actionSeq;
    this.actionLoading.set(true);
    this.ordersService
      .cancel(o.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (!this.stillCurrent(seq)) return;
          this.actionLoading.set(false);
          this.showCancelDialog.set(false);
          if (response.status) {
            if (cancelWasHandedToEa(response.data, o.brokerOrderId)) {
              this.notifications.warning(CANCEL_SENT_TO_EA_MESSAGE);
            } else {
              this.notifications.success('Order cancelled');
            }
            this.loadOrder(o.id);
          } else if (isApprovalPendingEnvelope(response)) {
            // Parked for a second approver; the approval interceptor already said so.
            this.loadOrder(o.id);
          } else {
            this.notifications.error(response.message ?? 'Failed to cancel order');
          }
        },
        error: () => {
          if (!this.stillCurrent(seq)) return;
          this.actionLoading.set(false);
          this.showCancelDialog.set(false);
          this.notifications.error('Failed to cancel order');
        },
      });
  }

  onDelete(): void {
    const o = this.order();
    if (!o || !this.validAction(this.showDeleteDialog(), this.canDelete())) return;
    const seq = ++this.actionSeq;
    this.actionLoading.set(true);
    this.ordersService
      .delete(o.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (!this.stillCurrent(seq)) return;
          this.actionLoading.set(false);
          this.showDeleteDialog.set(false);
          if (response.status) {
            this.notifications.success('Order deleted successfully');
            this.router.navigate(['/orders']);
          } else if (isApprovalPendingEnvelope(response)) {
            // Parked for a second approver; the approval interceptor already said so.
          } else {
            this.notifications.error(response.message ?? 'Failed to delete order');
          }
        },
        error: () => {
          if (!this.stillCurrent(seq)) return;
          this.actionLoading.set(false);
          this.showDeleteDialog.set(false);
          this.notifications.error('Failed to delete order');
        },
      });
  }

  /**
   * Why the modify form cannot be sent, or null. The engine's ModifyOrder treats a null level
   * as "keep the current one" (`request.StopLoss ?? order.StopLoss`), so clearing a field that
   * has a level would toast success and change nothing — block it instead.
   */
  modifyProblem(): string | null {
    const o = this.order();
    if (!o) return 'Order not loaded.';
    const v = this.modifyForm.getRawValue();
    const bad = (x: number | null) => x !== null && (!Number.isFinite(x) || x <= 0);
    if (bad(v.stopLoss)) return 'Stop loss must be a positive price.';
    if (bad(v.takeProfit)) return 'Take profit must be a positive price.';
    if (v.stopLoss === null && o.stopLoss !== null)
      return 'Enter a stop-loss price — the stop cannot be removed from here.';
    if (v.takeProfit === null && o.takeProfit !== null)
      return 'Enter a take-profit price — the target cannot be removed from here.';
    if (v.stopLoss === o.stopLoss && v.takeProfit === o.takeProfit) return 'Nothing changed.';
    return null;
  }

  onModify(): void {
    const o = this.order();
    if (!o || !this.validAction(this.showModifyPanel(), this.canModify())) return;
    const problem = this.modifyProblem();
    if (problem) {
      this.notifications.error(problem);
      return;
    }
    const v = this.modifyForm.getRawValue();
    const request: ModifyOrderRequest = {
      stopLoss: v.stopLoss,
      takeProfit: v.takeProfit,
    };
    const seq = ++this.actionSeq;
    this.actionLoading.set(true);
    this.ordersService
      .modify(o.id, request)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (!this.stillCurrent(seq)) return;
          this.actionLoading.set(false);
          this.showModifyPanel.set(false);
          if (response.status) {
            this.notifications.success('Order modified successfully');
            this.loadOrder(o.id);
          } else if (isApprovalPendingEnvelope(response)) {
            // Parked for a second approver; the approval interceptor already said so.
            this.loadOrder(o.id);
          } else {
            this.notifications.error(response.message ?? 'Failed to modify order');
          }
        },
        error: () => {
          if (!this.stillCurrent(seq)) return;
          this.actionLoading.set(false);
          this.showModifyPanel.set(false);
          this.notifications.error('Failed to modify order');
        },
      });
  }

  goBack(): void {
    this.router.navigate(['/orders']);
  }
}
