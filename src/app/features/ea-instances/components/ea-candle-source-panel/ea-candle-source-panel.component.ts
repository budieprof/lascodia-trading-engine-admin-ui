import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { catchError, finalize, of } from 'rxjs';

import { EAAdminService } from '@core/services/ea-admin.service';
import { NotificationService } from '@core/notifications/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfigService } from '@core/services/config.service';
import type { CandleStreamInstance, CandleStreamSource } from '@core/api/api.types';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { EaReadOnlyNoteComponent, injectEaCanOperate } from '../../ea-write-access';
import {
  CANDLE_SOURCE_KEY_PREFIX,
  FORCE_REASON_MAX,
  designationBody,
  designationChanges,
  forceReasonError,
  isPreflightRefusal,
  refusalText,
  type DesignationChange,
} from './candle-source.logic';

/** A change the operator picked, held until they confirm it. */
interface PendingChange {
  body: { symbol?: string; instanceId: string };
  title: string;
  message: string;
  confirmLabel: string;
  successMsg: string;
  /** Puts the control that asked back to the saved value if the operator cancels. */
  revert?: () => void;
  onOk?: () => void;
}

/**
 * Operator control for the single-source candle-stream guard.
 *
 * The engine's `Candle` table is global per `(Symbol, Timeframe, Timestamp)`.
 * When several EA instances on different brokers own the same symbol, their
 * feeds overwrite each other in the shared slots and render as duplicate bars.
 * Designating one instance as the authoritative streamer makes the ingestion
 * handlers ignore candle writes for that symbol from every other instance.
 *
 * A global default covers all symbols; per-symbol overrides win over it (useful
 * when a symbol only exists on a broker that isn't the global source). Changes
 * hot-reload within ~30s (EngineConfigCache TTL).
 *
 * Every change asks first: picking the wrong source silently drops the candle feed of every other
 * broker for that symbol, and the selects and ✕ used to write on the click itself.
 *
 * Since engine 21f8fd02d (2026-12-16) the engine pre-flights a designation: it refuses (-11) a source that is not yet
 * streaming the symbol(s) live, and the refusal is shown inside the confirmation, where the operator may force it with
 * a reason (≥ 10 characters; audited). Changes need `platform.data.manage`; the audit history of designation changes
 * (`GET config/history` over the designation keys) is listed below the controls.
 */
@Component({
  selector: 'app-ea-candle-source-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ConfirmDialogComponent, DatePipe, EaReadOnlyNoteComponent],
  template: `
    <section class="csp-panel">
      <div class="csp-head">
        <div class="csp-title-row">
          <span class="csp-label">Candle data source</span>
          <span class="csp-pill muted" title="Prevents cross-broker candle collisions.">
            single-source
          </span>
        </div>
        <span class="csp-desc muted small">
          Candles are stored globally per symbol. When more than one broker streams the same symbol
          their feeds collide into duplicate bars. Pick the one instance allowed to stream each
          symbol; every other instance's candle writes are ignored. Hot-reloads within ~30s.
        </span>
      </div>

      @if (loadError()) {
        <p class="csp-desc bad small">{{ loadError() }}</p>
      } @else if (!data()) {
        <p class="csp-desc muted small">Loading…</p>
      } @else {
        <!-- Global default -->
        <div class="csp-block">
          <label class="csp-block-label">Global default</label>
          <div class="csp-row">
            <!-- Plain (change) rather than ngModel: a cancelled confirm has to put the select
                 back, and ngModel never re-writes a value its binding did not change. -->
            @if (!canManage()) {
              <!-- Read only: the designation as text, no control (gaps round 2). -->
              <span class="csp-ro mono" data-testid="csp-ro-global">{{
                labelFor(data()!.globalInstanceId)
              }}</span>
            } @else {
              <select
                #globalSel
                class="csp-select"
                [disabled]="saving() || !canManage()"
                (change)="askGlobal(globalSel)"
                aria-label="Global candle source"
              >
                <option value="" [selected]="!data()!.globalInstanceId">
                  — Unmanaged (every instance streams — causes duplicates)
                </option>
                @if (data()!.globalInstanceId && !inFleet(data()!.globalInstanceId)) {
                  <option [value]="data()!.globalInstanceId" selected>
                    {{ data()!.globalInstanceId }} · not in the fleet list
                  </option>
                }
                @for (inst of fleet(); track inst.instanceId) {
                  <option
                    [value]="inst.instanceId"
                    [selected]="inst.instanceId === data()!.globalInstanceId"
                  >
                    {{ instanceLabel(inst) }}
                  </option>
                }
              </select>
            }
          </div>
          <span class="csp-desc muted small">
            Applies to any symbol without a per-symbol override below.
          </span>
        </div>

        <!-- Per-symbol overrides -->
        <div class="csp-block">
          <div class="csp-block-head">
            <label class="csp-block-label">
              Per-symbol overrides
              @if (data()!.perSymbol.length > 0) {
                <span class="csp-count">{{ data()!.perSymbol.length }}</span>
              }
            </label>
            @if (data()!.perSymbol.length > filterThreshold) {
              <input
                class="csp-input csp-filter"
                type="search"
                placeholder="Filter symbol or instance…"
                [value]="overrideFilter()"
                (input)="overrideFilter.set($any($event.target).value)"
                aria-label="Filter per-symbol overrides"
              />
            }
          </div>
          @if (data()!.perSymbol.length === 0) {
            <span class="csp-desc muted small"
              >None — the global default applies to all symbols.</span
            >
          } @else if (visibleOverrides().length === 0) {
            <span class="csp-desc muted small">No override matches “{{ overrideFilter() }}”.</span>
          } @else {
            <!-- Bounded: a fleet with ~100 overrides otherwise grew this card (and the whole
                 settings row beside it) to thousands of pixels. -->
            <div class="csp-overrides" tabindex="0" role="region" aria-label="Per-symbol overrides">
              @for (ov of visibleOverrides(); track ov.symbol) {
                <div class="csp-override">
                  <span class="csp-sym mono">{{ ov.symbol }}</span>
                  @if (!canManage()) {
                    <span class="csp-ro mono" data-testid="csp-ro-override">{{
                      labelFor(ov.instanceId)
                    }}</span>
                  } @else {
                    <select
                      #ovSel
                      class="csp-select csp-select-sm"
                      [disabled]="saving() || !canManage()"
                      (change)="askOverride(ov.symbol, ov.instanceId, ovSel)"
                      [attr.aria-label]="'Candle source for ' + ov.symbol"
                    >
                      @if (!inFleet(ov.instanceId)) {
                        <option [value]="ov.instanceId" selected>
                          {{ ov.instanceId }} · not in the fleet list
                        </option>
                      }
                      @for (inst of fleet(); track inst.instanceId) {
                        <option
                          [value]="inst.instanceId"
                          [selected]="inst.instanceId === ov.instanceId"
                        >
                          {{ instanceLabel(inst) }}
                        </option>
                      }
                    </select>
                    <button
                      type="button"
                      class="btn btn-ghost"
                      [disabled]="saving() || !canManage()"
                      (click)="askRemoveOverride(ov.symbol)"
                      [title]="
                        'Remove the ' + ov.symbol + ' override (falls back to the global default)'
                      "
                      [attr.aria-label]="'Remove the ' + ov.symbol + ' override'"
                    >
                      ✕
                    </button>
                  }
                </div>
              }
            </div>
          }

          @if (canManage()) {
            <div class="csp-add">
              <input
                class="csp-input mono"
                placeholder="SYMBOL (e.g. EURUSD)"
                [(ngModel)]="newSymbol"
                [disabled]="saving()"
              />
              <select
                class="csp-select csp-select-sm"
                [(ngModel)]="newInstanceId"
                [disabled]="saving()"
              >
                <option value="">Select instance…</option>
                @for (inst of fleet(); track inst.instanceId) {
                  <option [value]="inst.instanceId">{{ instanceLabel(inst) }}</option>
                }
              </select>
              <button
                type="button"
                class="btn btn-secondary"
                [disabled]="saving() || !newSymbol.trim() || !newInstanceId"
                (click)="askAddOverride()"
              >
                Add override
              </button>
            </div>
          }
        </div>
        @if (!canOperate()) {
          <app-ea-read-only-note what="the candle source" testId="candle-source" />
        } @else if (!canManage()) {
          <span class="csp-desc muted small" data-testid="csp-readonly"
            >Read only: changing the candle source needs <code>platform.data.manage</code>.</span
          >
        }

        @if (saving()) {
          <span class="csp-desc muted small">Saving…</span>
        }
      }
      <app-confirm-dialog
        [open]="pending() !== null"
        [title]="pending()?.title ?? ''"
        [message]="pending()?.message ?? ''"
        [confirmLabel]="force() ? 'Force change' : (pending()?.confirmLabel ?? 'Confirm')"
        [confirmVariant]="force() ? 'destructive' : 'primary'"
        [confirmDisabled]="forceError() !== null"
        [loading]="saving()"
        (confirm)="confirmPending()"
        (cancelled)="cancelPending()"
      >
        @if (refusal(); as r) {
          <div class="csp-refusal" role="alert" data-testid="csp-refusal">
            <strong>{{ refusalIsPreflight() ? 'Pre-flight refused' : 'Refused' }}</strong>
            <p>{{ r }}</p>
          </div>
        }
        @if (pending()?.body?.instanceId) {
          <div class="csp-force">
            <label class="csp-force-toggle">
              <input
                type="checkbox"
                data-testid="csp-force"
                [ngModel]="force()"
                (ngModelChange)="force.set($event)"
                [disabled]="saving()"
              />
              Force past the live-stream pre-flight
            </label>
            <span class="csp-desc muted small">
              The engine refuses a source that has not streamed every symbol it takes over live in
              the last minute: designating it moves the live price and stored history there at once,
              so a source that is not streaming yet freezes the price. Force only when you know why;
              the reason is audited.
            </span>
            @if (force()) {
              <textarea
                class="csp-input csp-reason"
                rows="3"
                data-testid="csp-force-reason"
                [maxlength]="forceReasonMax"
                placeholder="Why the pre-flight is overridden (at least 10 characters)"
                [ngModel]="forceReason()"
                (ngModelChange)="forceReason.set($event)"
                [disabled]="saving()"
              ></textarea>
              @if (forceError(); as e) {
                <span class="csp-desc bad small">{{ e }}</span>
              }
            }
          </div>
        }
      </app-confirm-dialog>

      <div class="csp-block" data-testid="csp-history">
        <div class="csp-block-head">
          <label class="csp-block-label">Designation changes</label>
          <span class="csp-desc muted small"
            >audited · newest first · the previous source keeps a 30 min handover</span
          >
        </div>
        @if (history() === undefined) {
          <span class="csp-desc muted small">Loading…</span>
        } @else if (history() === null) {
          <span class="csp-desc muted small"
            >The change history is not available from this engine build.</span
          >
        } @else if (history()!.length === 0) {
          <span class="csp-desc muted small">No designation change has been recorded yet.</span>
        } @else {
          <div class="csp-history">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Scope</th>
                  <th>Change</th>
                  <th>By</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                @for (h of history(); track $index) {
                  <tr>
                    <td class="nowrap" [title]="h.changedAt">
                      {{ h.changedAt | date: 'yyyy-MM-dd HH:mm' : 'UTC' }} UTC
                    </td>
                    <td class="mono">{{ h.scope }}</td>
                    <td class="mono">
                      {{ h.from }} → {{ h.to }}
                      @if (h.forced) {
                        <span class="csp-pill forced" data-testid="csp-forced">forced</span>
                      }
                    </td>
                    <td class="muted">
                      {{ h.changedByAccountId > 0 ? '#' + h.changedByAccountId : '—' }}
                    </td>
                    <td class="small">{{ h.reason ?? '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </div>
    </section>
  `,
  styles: [
    `
      .csp-panel {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        padding: var(--card-padding);
        height: 100%;
      }
      .csp-head {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .csp-title-row {
        display: flex;
        align-items: center;
        gap: var(--space-2);
      }
      .csp-label {
        font-size: var(--text-sm);
        font-weight: var(--font-semibold);
        color: var(--text-primary);
      }
      .csp-pill {
        font-size: var(--text-xs);
        padding: 2px 8px;
        border-radius: var(--radius-full);
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        background: var(--bg-tertiary);
        color: var(--text-tertiary);
      }
      .csp-desc {
        max-width: 70ch;
      }
      .csp-block {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px 12px;
        background: var(--bg-primary);
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
      }
      .csp-block-label {
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-tertiary);
      }
      .csp-row {
        display: flex;
        gap: var(--space-2);
      }
      .csp-block-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        flex-wrap: wrap;
      }
      .csp-count {
        margin-left: 6px;
        padding: 0 6px;
        border-radius: var(--radius-full);
        background: var(--bg-tertiary);
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
      .csp-input.csp-filter {
        width: auto;
        flex: 0 1 220px;
        min-width: 140px;
      }
      .csp-overrides {
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-height: 360px;
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 2px 4px 2px 0;
      }
      .csp-override {
        display: flex;
        align-items: center;
        gap: var(--space-2);
      }
      .csp-sym {
        min-width: 8ch;
        font-weight: var(--font-semibold);
      }
      .csp-add {
        display: flex;
        gap: var(--space-2);
        flex-wrap: wrap;
        align-items: center;
        margin-top: 4px;
      }
      .csp-select,
      .csp-input {
        height: 30px;
        padding: 0 10px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        color: var(--text-primary);
        font-family: inherit;
        font-size: 12px;
      }
      /* Instance labels are long ("acct · broker · LASC-MULTI-… · live") and
         the native select paints its chevron over the last ~24px of the
         box, so reserve that strip and clip the label with an ellipsis
         instead of letting it run under the arrow. */
      .csp-ro {
        font-size: var(--text-sm);
        color: var(--text-primary);
      }
      .csp-select {
        flex: 1;
        min-width: 0;
        max-width: 100%;
        padding-right: 32px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .csp-select-sm {
        flex: 1 1 220px;
      }
      .csp-input {
        width: 180px;
      }
      .mono {
        font-family: var(--font-mono, monospace);
      }
      .muted {
        color: var(--text-tertiary);
      }
      .bad {
        color: var(--tone-red);
      }
      .small {
        font-size: 12px;
      }
      .btn {
        height: 30px;
        padding: 0 12px;
        border-radius: var(--radius-sm);
        font-weight: var(--font-semibold);
        font-size: 12px;
        cursor: pointer;
        font-family: inherit;
      }
      .btn-secondary {
        background: var(--bg-primary);
        color: var(--text-primary);
        border: 1px solid var(--border);
      }
      .btn-ghost {
        background: transparent;
        color: var(--text-tertiary);
        border: 1px solid var(--border);
        width: 30px;
        padding: 0;
      }
      .btn:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      .csp-refusal {
        margin: var(--space-2) 0;
        padding: 8px 10px;
        border: 1px solid rgba(255, 59, 48, 0.35);
        background: rgba(255, 59, 48, 0.08);
        border-radius: var(--radius-sm);
        font-size: 12px;
      }
      .csp-refusal p {
        margin: 4px 0 0;
        overflow-wrap: anywhere;
      }
      .csp-force {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-top: var(--space-2);
      }
      .csp-force-toggle {
        display: inline-flex;
        gap: 6px;
        align-items: center;
        font-size: 12px;
        font-weight: var(--font-semibold);
      }
      .csp-input.csp-reason {
        width: 100%;
        height: auto;
        padding: 6px 10px;
      }
      .csp-history {
        max-height: 260px;
        overflow: auto;
      }
      .csp-history table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }
      .csp-history th,
      .csp-history td {
        padding: 4px 6px;
        border-bottom: 1px solid var(--border);
        text-align: left;
        vertical-align: top;
      }
      .csp-history th {
        color: var(--text-tertiary);
        font-weight: normal;
      }
      .nowrap {
        white-space: nowrap;
      }
      .csp-pill.forced {
        margin-left: 6px;
        background: rgba(255, 149, 0, 0.16);
        color: var(--tone-amber);
      }
    `,
  ],
})
export class EACandleSourcePanelComponent implements OnInit {
  private readonly admin = inject(EAAdminService);
  private readonly notify = inject(NotificationService);
  private readonly auth = inject(AuthService);
  private readonly config = inject(ConfigService);

  /** Gaps round 2: the GET is `ea.read`; every EA write also needs `access.operator`. */
  protected readonly canOperate = injectEaCanOperate();
  /** PUT admin/ea/candle-source needs `platform.data.manage` — AND the operator key (gaps round 2). */
  protected readonly canManage = computed(
    () => this.canOperate() && this.auth.hasPermission(Permission.PlatformDataManage),
  );

  /** Force past the pre-flight (with a reason) for the change being confirmed. */
  protected readonly force = signal(false);
  protected readonly forceReason = signal('');
  protected readonly forceReasonMax = FORCE_REASON_MAX;
  protected readonly forceError = computed(() =>
    forceReasonError(this.force(), this.forceReason()),
  );
  /** The engine's refusal of the change being confirmed, shown inside the confirmation. */
  protected readonly refusal = signal<string | null>(null);
  protected readonly refusalIsPreflight = computed(() => isPreflightRefusal(this.refusal() ?? ''));

  /** undefined = loading, null = unavailable. */
  protected readonly history = signal<DesignationChange[] | null | undefined>(undefined);

  protected readonly data = signal<CandleStreamSource | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected newSymbol = '';
  protected newInstanceId = '';

  protected readonly fleet = computed(() => this.data()?.fleet ?? []);

  /** Show the filter only once the list is long enough to need it. */
  protected readonly filterThreshold = 8;
  protected readonly overrideFilter = signal('');
  protected readonly visibleOverrides = computed(() => {
    const all = this.data()?.perSymbol ?? [];
    const q = this.overrideFilter().trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (ov) => ov.symbol.toLowerCase().includes(q) || ov.instanceId.toLowerCase().includes(q),
    );
  });

  ngOnInit(): void {
    this.load();
    this.loadHistory();
  }

  private loadHistory(): void {
    this.config
      .getHistory(CANDLE_SOURCE_KEY_PREFIX, 30)
      .pipe(catchError(() => of(null)))
      .subscribe((r) => this.history.set(r?.status ? designationChanges(r.data ?? []) : null));
  }

  private load(): void {
    this.admin
      .getCandleSource()
      .pipe(
        catchError((err) => {
          this.loadError.set(err?.error?.message ?? 'Failed to load candle-source selection.');
          return of(null);
        }),
      )
      .subscribe((res) => {
        if (res?.status && res.data) {
          this.data.set(res.data);
          this.loadError.set(null);
        }
      });
  }

  protected readonly pending = signal<PendingChange | null>(null);

  private ask(change: PendingChange): void {
    if (!this.canManage()) return;
    this.force.set(false);
    this.forceReason.set('');
    this.refusal.set(null);
    this.pending.set(change);
  }

  protected inFleet(instanceId: string | null | undefined): boolean {
    return !!instanceId && this.fleet().some((i) => i.instanceId === instanceId);
  }

  protected labelFor(instanceId: string | null | undefined): string {
    if (!instanceId) return 'unmanaged (every instance streams)';
    const inst = this.fleet().find((i) => i.instanceId === instanceId);
    return inst ? this.instanceLabel(inst) : instanceId;
  }

  protected askGlobal(sel: HTMLSelectElement): void {
    const current = this.data()?.globalInstanceId ?? '';
    const next = sel.value;
    if (next === current) return;
    this.ask({
      body: { instanceId: next },
      title: next ? 'Change the global candle source?' : 'Stop managing the candle source?',
      message: next
        ? `${this.labelFor(next)} becomes the only instance whose candles are stored for every ` +
          `symbol without an override. Candle writes from every other instance are ignored ` +
          `within ~30 s.`
        : 'Every instance will stream candles again; where two brokers carry the same symbol ' +
          'their feeds collide into duplicate bars.',
      confirmLabel: next ? 'Change source' : 'Stop managing',
      successMsg: next ? 'Global candle source set' : 'Global candle source cleared',
      revert: () => (sel.value = current),
    });
  }

  protected askOverride(symbol: string, current: string, sel: HTMLSelectElement): void {
    const next = sel.value;
    if (next === current) return;
    this.ask({
      body: { symbol, instanceId: next },
      title: `Change the ${symbol} candle source?`,
      message:
        `${symbol} candles will be stored only from ${this.labelFor(next)}; writes from ` +
        `${this.labelFor(current)} and every other instance are ignored within ~30 s.`,
      confirmLabel: 'Change source',
      successMsg: `Override set for ${symbol}`,
      revert: () => (sel.value = current),
    });
  }

  protected askRemoveOverride(symbol: string): void {
    const global = this.data()?.globalInstanceId ?? null;
    this.ask({
      body: { symbol, instanceId: '' },
      title: `Remove the ${symbol} override?`,
      message: `${symbol} falls back to the global default: ${this.labelFor(global)}.`,
      confirmLabel: 'Remove override',
      successMsg: `Override removed for ${symbol}`,
    });
  }

  protected askAddOverride(): void {
    const symbol = this.newSymbol.trim().toUpperCase();
    const instanceId = this.newInstanceId;
    if (!symbol || !instanceId) return;
    this.ask({
      body: { symbol, instanceId },
      title: `Add a ${symbol} candle-source override?`,
      message:
        `${symbol} candles will be stored only from ${this.labelFor(instanceId)}, whatever the ` +
        `global default says. Takes effect within ~30 s.`,
      confirmLabel: 'Add override',
      successMsg: `Override added for ${symbol}`,
      onOk: () => {
        this.newSymbol = '';
        this.newInstanceId = '';
      },
    });
  }

  protected confirmPending(): void {
    const p = this.pending();
    if (!p || this.forceError() !== null) return;
    this.apply(designationBody(p.body, this.force(), this.forceReason()), p.successMsg, () => {
      p.onOk?.();
      this.pending.set(null);
    });
  }

  protected cancelPending(): void {
    if (this.saving()) return;
    this.pending()?.revert?.();
    this.pending.set(null);
    this.refusal.set(null);
  }

  /**
   * A refusal (the pre-flight's `-11`, a validator 400, a 403) stays in the confirmation with the engine's words, so
   * the operator can wait, force it with a reason, or cancel (which puts the control back).
   */
  private apply(
    body: { symbol?: string; instanceId: string; force?: boolean; reason?: string },
    successMsg: string,
    onOk?: () => void,
  ): void {
    this.saving.set(true);
    this.refusal.set(null);
    this.admin
      .setCandleSource(body)
      .pipe(
        finalize(() => this.saving.set(false)),
        catchError((err) => {
          this.refusal.set(refusalText(err, 'Save failed.'));
          return of(null);
        }),
      )
      .subscribe((res) => {
        if (res === null) return;
        if (res.status) {
          this.notify.success(res.message || successMsg);
          onOk?.();
          this.load();
          this.loadHistory();
        } else {
          this.refusal.set(res.message || 'The engine refused the change.');
        }
      });
  }

  protected instanceLabel(inst: CandleStreamInstance): string {
    const acct = inst.accountName || `acct ${inst.accountId}`;
    const broker = inst.brokerName ? ` · ${inst.brokerName}` : '';
    const hb = this.heartbeatAge(inst.lastHeartbeat);
    return `${acct}${broker} · ${inst.instanceId}${hb}`;
  }

  private heartbeatAge(iso: string | null): string {
    if (!iso) return ' · never';
    const ms = Date.now() - new Date(iso).getTime();
    if (ms < 90_000) return ' · live';
    const mins = Math.floor(ms / 60_000);
    if (mins < 60) return ` · ${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 48) return ` · ${hrs}h ago`;
    return ` · ${Math.floor(hrs / 24)}d ago`;
  }
}
