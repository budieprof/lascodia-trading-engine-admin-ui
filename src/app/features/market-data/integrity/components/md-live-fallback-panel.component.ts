import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { catchError, of } from 'rxjs';

import { LscCanDirective } from '@core/auth/can.directive';
import { NotificationService } from '@core/notifications/notification.service';
import { createPolledResource } from '@core/polling/polled-resource';
import { refetchOnChange } from '@core/polling/refetch-on-change';
import { RealtimeService } from '@core/realtime/realtime.service';
import { errorText, reportable } from '@features/iam/iam.logic';
import { iamResource } from '@features/iam/shared/iam-resource';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { MarketDataIntegrityApiService } from '../md-integrity-api.service';
import {
  candidateSummary,
  divergenceTone,
  durationText,
  maxOverrideMinutes,
  normSymbol,
  numText,
  parseUtc,
  pauseProblems,
  pinProblems,
  pipsText,
  reasonCodeLabel,
  secondsText,
  sortStates,
  symbolStatus,
  utcText,
} from '../md-integrity.logic';
import type {
  FallbackOverride,
  FallbackSymbolState,
  LiveFallbackChangedEvent,
  MarketDataIntegritySettings,
} from '../md-integrity.types';
import { MdReasonDialogComponent } from './md-reason-dialog.component';

type Action =
  | { kind: 'pause'; symbol: string; minutes: number; fixedSymbol: boolean }
  | { kind: 'pin'; symbol: string; sourceId: string; minutes: number; sources: string[] }
  | { kind: 'clear'; override: FallbackOverride };

const EVENT_LABEL: Record<string, string> = {
  entered: 'entered fallback',
  left: 'back on the designated source',
  sourceChanged: 'serving source changed',
  refused: 'refused an unsafe secondary',
  overrideChanged: 'override changed',
  settingsChanged: 'settings changed',
};

/**
 * The live-price fallback right now (engine `GET admin/md/live-price-fallback/state`, the money-path leader's memory):
 * per symbol the designated and the serving source, whether a fallback quote is served (IsFallback), since when and
 * why, the designated and secondary ages, the divergence against its bound, and every candidate secondary with its
 * eligibility. Live through `liveFallbackChanged` (plus a 5 s poll for the ages). Operators with
 * `platform.marketdata.integrity.manage` pause the fallback (one symbol or all), pin a secondary and clear overrides —
 * each bounded in time and with a reason.
 */
@Component({
  selector: 'app-md-live-fallback-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, LscCanDirective, MdReasonDialogComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../iam/shared/iam-page.scss',
    '../../sources/pages/md-sources-page.scss',
    '../md-integrity.scss',
  ],
  template: `
    <section class="card" aria-labelledby="mdi-live-title" data-testid="mdi-live">
      <header class="card-head">
        <span class="tone" [class]="headTone()"></span>
        <h3 id="mdi-live-title">Live prices</h3>
        @if (state.value(); as s) {
          <span class="count" [class.warn]="s.symbolsOnFallback > 0" data-testid="mdi-on-fallback"
            >{{ s.symbolsOnFallback }} on fallback</span
          >
          <span class="hint"
            >{{ s.symbols.length }} symbols · answered by {{ s.servedBy }}
            {{ s.isLeader ? '(leader)' : '(not the leader)' }} · {{ utc(s.generatedAtUtc) }}</span
          >
        }
        <span class="spacer"></span>
        <button
          *lscCan="'platform.marketdata.integrity.manage'"
          type="button"
          class="btn btn-sm btn-secondary"
          (click)="openPause(null)"
          [disabled]="!!state.value()?.globalPause"
          data-testid="mdi-pause-all"
        >
          Pause all…
        </button>
        <app-refresh-button [refreshing]="state.refreshing()" (refresh)="state.refresh()" />
      </header>

      @if (state.value(); as s) {
        @if (!s.isLeader) {
          <p class="note warn notice" role="status" data-testid="mdi-not-leader">
            {{ s.servedBy }} answered, and it does not lead the money path: only the leader has live
            state, so these rows may be empty or old. Retrying every 5 s.
          </p>
        }
        @if (!s.enabled) {
          <p class="note warn notice" data-testid="mdi-disabled">
            The fallback is switched off (MarketData:LivePriceFallback:Enabled = false): live
            consumers use the designated source only. Turn it on in Settings.
          </p>
        }
        @if (s.globalPause; as g) {
          <p class="note warn notice" data-testid="mdi-global-pause">
            Paused for every symbol until {{ utc(g.expiresAtUtc) }} by {{ g.createdBy }}: “{{
              g.reason
            }}”
            <button
              *lscCan="'platform.marketdata.integrity.manage'"
              type="button"
              class="btn btn-sm btn-ghost"
              (click)="openClear(g)"
            >
              Clear
            </button>
          </p>
        }
      }

      @if (state.error() && !state.value()) {
        <p class="pad" role="alert">
          <span class="chip bad">Could not load</span> {{ errorOf(state.error()) }}
        </p>
      } @else if (state.loading()) {
        <p class="pad muted">Loading…</p>
      } @else if (rows().length === 0) {
        <div class="empty" data-testid="mdi-live-empty">
          <strong>No symbol has a designated source in this process.</strong>
          Rows appear once the leader has evaluated its symbols (within seconds of starting).
        </div>
      } @else {
        <div class="table-wrap">
          <table class="grid" data-testid="mdi-states">
            <caption class="sr-only">
              Live-price state per symbol
            </caption>
            <thead>
              <tr>
                <th scope="col">Symbol</th>
                <th scope="col">Status</th>
                <th scope="col">Designated</th>
                <th scope="col">Serving</th>
                <th scope="col">Since</th>
                <th scope="col" class="num" title="Age of the designated source's last live tick">
                  Primary age
                </th>
                <th scope="col" class="num" title="Age of the serving secondary's quote">
                  Secondary age
                </th>
                <th
                  scope="col"
                  class="num"
                  title="Time-aligned median difference against the bound"
                >
                  Divergence / bound
                </th>
                <th scope="col">Candidates</th>
                <th scope="col"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.symbol) {
                <tr [attr.data-symbol]="r.symbol">
                  <td>
                    <span class="ident">{{ r.symbol }}</span>
                    @if (r.pinnedSourceId) {
                      <span class="sub">pinned: {{ r.pinnedSourceId }}</span>
                    }
                  </td>
                  <td>
                    <span class="dot nowrap" [class]="status(r).tone" data-testid="mdi-status">{{
                      status(r).label
                    }}</span>
                    @if (r.reason) {
                      <span class="sub">{{ r.reason }}</span>
                    }
                  </td>
                  <td class="small">
                    <span class="mono">{{ r.primarySourceId ?? '—' }}</span>
                    <span class="sub">{{ r.designatedInstanceId ?? 'no designated writer' }}</span>
                  </td>
                  <td class="small">
                    @if (r.isFallback) {
                      <span class="mono">{{ r.servingSourceId }}</span>
                      <span class="chip warn" data-testid="mdi-is-fallback">FALLBACK</span>
                      @if (r.servingInstanceId) {
                        <span class="sub">{{ r.servingInstanceId }}</span>
                      }
                    } @else if (r.mode === 'fallback') {
                      <span class="chip bad">nothing — live price stale</span>
                    } @else {
                      <span class="muted">designated</span>
                    }
                  </td>
                  <td class="small nowrap">
                    @if (r.fallbackSinceUtc) {
                      {{ utc(r.fallbackSinceUtc) }}
                      <span class="sub">{{ since(r.fallbackSinceUtc) }}</span>
                    } @else {
                      <span class="muted">—</span>
                    }
                  </td>
                  <td class="num">
                    {{ secs(r.primaryAgeSeconds) }}
                    @if (r.primaryLiveStreakSeconds) {
                      <span class="sub">live for {{ secs(r.primaryLiveStreakSeconds) }}</span>
                    }
                  </td>
                  <td class="num">{{ secs(r.secondaryAgeSeconds) }}</td>
                  <td class="num">
                    <span class="dot" [class]="divTone(r.divergencePips, r.boundPips)"
                      >{{ pips(r.divergencePips) }} / {{ pips(r.boundPips) }}</span
                    >
                    @if (r.maxDivergencePips) {
                      <span class="sub">fixed bound</span>
                    }
                  </td>
                  <td class="small">
                    <button
                      type="button"
                      class="btn btn-sm btn-ghost"
                      [attr.aria-expanded]="isOpen(r.symbol)"
                      [attr.aria-controls]="'mdi-cand-' + r.symbol"
                      (click)="toggle(r.symbol)"
                    >
                      {{ candidates(r.candidates) }}
                    </button>
                  </td>
                  <td class="actions">
                    <ng-container *lscCan="'platform.marketdata.integrity.manage'">
                      <button
                        type="button"
                        class="btn btn-sm btn-ghost"
                        [disabled]="r.paused"
                        (click)="openPause(r)"
                        [attr.aria-label]="'Pause the fallback for ' + r.symbol"
                      >
                        Pause
                      </button>
                      <button
                        type="button"
                        class="btn btn-sm btn-ghost"
                        (click)="openPin(r)"
                        [attr.aria-label]="'Pin a secondary source for ' + r.symbol"
                      >
                        Pin
                      </button>
                    </ng-container>
                  </td>
                </tr>
                @if (isOpen(r.symbol)) {
                  <tr class="detail" [id]="'mdi-cand-' + r.symbol">
                    <td colspan="10">
                      @if (r.lastRefusal) {
                        <p class="note warn">
                          Last refusal {{ utc(r.lastRefusalUtc) }}: {{ r.lastRefusal }}
                        </p>
                      }
                      @if (r.candidates.length === 0) {
                        <p class="muted small">No secondary source quotes this symbol.</p>
                      } @else {
                        <table
                          class="grid"
                          [attr.aria-label]="'Candidate secondaries for ' + r.symbol"
                        >
                          <thead>
                            <tr>
                              <th scope="col" class="num">Rank</th>
                              <th scope="col">Source</th>
                              <th scope="col">Account</th>
                              <th scope="col" class="num">Receipt age</th>
                              <th scope="col" class="num">Tick age</th>
                              <th scope="col" class="num">Bid / ask</th>
                              <th scope="col" class="num">Divergence / bound</th>
                              <th scope="col" class="num" title="Time-aligned tick pairs">Pairs</th>
                              <th scope="col">Eligible</th>
                            </tr>
                          </thead>
                          <tbody>
                            @for (c of r.candidates; track c.sourceId) {
                              <tr>
                                <td class="num">{{ c.rank || '—' }}</td>
                                <td>
                                  <span class="mono">{{ c.sourceId }}</span>
                                  @if (c.instanceId) {
                                    <span class="sub">{{ c.instanceId }}</span>
                                  }
                                </td>
                                <td class="small">
                                  {{ c.tradingAccountId ? '#' + c.tradingAccountId : '—' }}
                                  <span class="sub"
                                    >{{ c.accountType ?? ''
                                    }}{{ c.realAccount ? ' · real money' : '' }}</span
                                  >
                                </td>
                                <td class="num">{{ secs(c.receiptAgeSeconds) }}</td>
                                <td class="num">{{ secs(c.tickAgeSeconds) }}</td>
                                <td class="num">{{ num(c.bid) }} / {{ num(c.ask) }}</td>
                                <td class="num">
                                  <span class="dot" [class]="divTone(c.divergencePips, c.boundPips)"
                                    >{{ pips(c.divergencePips) }} / {{ pips(c.boundPips) }}</span
                                  >
                                </td>
                                <td class="num">{{ c.alignedPairs }}</td>
                                <td class="small">
                                  @if (c.eligible) {
                                    <span class="chip ok">{{
                                      c.rank === 1 ? 'chosen' : 'eligible'
                                    }}</span>
                                  } @else {
                                    <span class="chip">{{ codeLabel(c.reasonCode) }}</span>
                                    @if (c.reason) {
                                      <span class="sub">{{ c.reason }}</span>
                                    }
                                  }
                                </td>
                              </tr>
                            }
                          </tbody>
                        </table>
                      }
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <section class="card" aria-labelledby="mdi-ovr-title" data-testid="mdi-overrides">
      <header class="card-head">
        <h3 id="mdi-ovr-title">Pauses and pins</h3>
        <span class="count">{{ activeOverrides() }} in force</span>
        <span class="hint"
          >bounded by MaxOverrideMinutes ({{ maxMinutes() }} min); each reverts by itself</span
        >
        <span class="spacer"></span>
        <label class="toggle" [class.on]="showHistory()">
          <input
            type="checkbox"
            [ngModel]="showHistory()"
            (ngModelChange)="showHistory.set($event)"
          />
          Show cleared and expired
        </label>
      </header>
      @if (overrides.error() && !overrides.value()) {
        <p class="pad" role="alert">
          <span class="chip bad">Could not load</span> {{ errorOf(overrides.error()) }}
        </p>
      } @else if (overrideRows().length === 0) {
        <p class="pad muted small">
          {{ showHistory() ? 'No pause or pin yet.' : 'No pause or pin is in force.' }}
        </p>
      } @else {
        <div class="table-wrap">
          <table class="grid">
            <caption class="sr-only">
              Operator pauses and pins
            </caption>
            <thead>
              <tr>
                <th scope="col">Kind</th>
                <th scope="col">Symbol</th>
                <th scope="col">Source</th>
                <th scope="col">Until</th>
                <th scope="col">By</th>
                <th scope="col">Reason</th>
                <th scope="col">State</th>
                <th scope="col"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (o of overrideRows(); track o.id) {
                <tr [class.is-off]="!o.active">
                  <td>
                    <span
                      class="chip"
                      [class.warn]="o.kind === 'Pause'"
                      [class.info]="o.kind === 'Pin'"
                      >{{ o.kind }}</span
                    >
                  </td>
                  <td>
                    <span class="ident">{{ o.symbol ?? 'every symbol' }}</span>
                  </td>
                  <td class="mono">{{ o.sourceId ?? '—' }}</td>
                  <td class="small nowrap">{{ utc(o.expiresAtUtc) }}</td>
                  <td class="small">
                    {{ o.createdBy }}
                    <span class="sub">{{ utc(o.createdAtUtc) }}</span>
                  </td>
                  <td class="small">{{ o.reason }}</td>
                  <td class="small">
                    @if (o.active) {
                      <span class="dot ok">in force</span>
                    } @else if (o.clearedAtUtc) {
                      cleared by {{ o.clearedBy }}
                      <span class="sub">{{ utc(o.clearedAtUtc) }}: {{ o.clearReason }}</span>
                    } @else {
                      <span class="muted">expired</span>
                    }
                  </td>
                  <td class="actions">
                    @if (o.active) {
                      <button
                        *lscCan="'platform.marketdata.integrity.manage'"
                        type="button"
                        class="btn btn-sm btn-ghost"
                        (click)="openClear(o)"
                        [attr.aria-label]="
                          'Clear the ' +
                          o.kind.toLowerCase() +
                          ' of ' +
                          (o.symbol ?? 'every symbol')
                        "
                      >
                        Clear
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <section class="card" aria-labelledby="mdi-events-title">
      <header class="card-head">
        <h3 id="mdi-events-title">Live changes</h3>
        <span class="hint">pushed by the engine while this page is open (liveFallbackChanged)</span>
      </header>
      @if (events().length === 0) {
        <p class="pad muted small">Nothing has changed since you opened the page.</p>
      } @else {
        <ul class="events" aria-live="polite" data-testid="mdi-events">
          @for (e of events(); track $index) {
            <li>
              <time>{{ utc(e.atUtc) }}</time>
              <strong>{{ e.symbol ?? 'All symbols' }}</strong> {{ eventLabel(e) }}
              @if (e.sourceId) {
                · {{ e.sourceId }}
              }
              @if (e.divergencePips !== null && e.divergencePips !== undefined) {
                · {{ pips(e.divergencePips) }} / {{ pips(e.boundPips) }}
              }
              @if (e.reason) {
                — {{ e.reason }}
              }
            </li>
          }
        </ul>
      }
    </section>

    <app-md-reason-dialog
      [open]="!!action()"
      [title]="dialogTitle()"
      [message]="dialogMessage()"
      [confirmLabel]="dialogConfirm()"
      [tone]="action()?.kind === 'clear' ? 'primary' : 'danger'"
      [problems]="actionProblems()"
      [busy]="busy()"
      [error]="actionError()"
      (confirmed)="submit($event)"
      (cancelled)="closeAction()"
    >
      @if (action(); as a) {
        @if (a.kind === 'pause') {
          <div class="form-grid">
            <label class="field">
              <span class="label">Symbol (blank = every symbol)</span>
              <input
                class="input"
                [ngModel]="a.symbol"
                (ngModelChange)="patch({ symbol: $event })"
                [readonly]="a.fixedSymbol"
                maxlength="10"
                autocomplete="off"
                data-testid="mdi-pause-symbol"
              />
            </label>
            <label class="field">
              <span class="label">Minutes (1–{{ maxMinutes() }})</span>
              <input
                class="input"
                type="number"
                min="1"
                [attr.max]="maxMinutes()"
                [ngModel]="a.minutes"
                (ngModelChange)="patch({ minutes: +$event })"
                data-testid="mdi-pause-minutes"
              />
            </label>
          </div>
        } @else if (a.kind === 'pin') {
          <div class="form-grid">
            <label class="field">
              <span class="label">Symbol</span>
              <input class="input" [ngModel]="a.symbol" readonly />
            </label>
            <label class="field">
              <span class="label">Source (mt5-…)</span>
              <input
                class="input"
                [ngModel]="a.sourceId"
                (ngModelChange)="patch({ sourceId: $event })"
                list="mdi-pin-sources"
                autocomplete="off"
                data-testid="mdi-pin-source"
              />
              <datalist id="mdi-pin-sources">
                @for (s of a.sources; track s) {
                  <option [value]="s"></option>
                }
              </datalist>
            </label>
            <label class="field">
              <span class="label">Minutes (1–{{ maxMinutes() }})</span>
              <input
                class="input"
                type="number"
                min="1"
                [attr.max]="maxMinutes()"
                [ngModel]="a.minutes"
                (ngModelChange)="patch({ minutes: +$event })"
              />
            </label>
          </div>
        }
      }
    </app-md-reason-dialog>
  `,
})
export class MdLiveFallbackPanelComponent {
  private readonly api = inject(MarketDataIntegrityApiService);
  private readonly notify = inject(NotificationService);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  readonly state = createPolledResource(() => this.api.state(), {
    intervalMs: 5_000,
    refreshOn: ['liveFallbackChanged'],
  });
  readonly showHistory = signal(false);
  readonly overrides = createPolledResource(() => this.api.overrides(this.showHistory(), 50), {
    intervalMs: 30_000,
    refreshOn: ['liveFallbackChanged'],
    key: () => this.showHistory(),
  });
  /** For MaxOverrideMinutes (the engine enforces it either way). */
  readonly settings = iamResource<MarketDataIntegritySettings | null>(
    () => this.api.settings().pipe(catchError(() => of(null))),
    null,
  );

  readonly rows = computed(() => sortStates(this.state.value()?.symbols ?? []));
  readonly headTone = computed(() => {
    const s = this.state.value();
    if (!s) return '';
    if (s.symbols.some((r) => r.mode === 'fallback' && !r.isFallback)) return 'bad';
    return s.symbolsOnFallback > 0 || !s.isLeader ? 'warn' : 'ok';
  });
  readonly overrideRows = computed(() => this.overrides.value() ?? []);
  readonly activeOverrides = computed(() => this.overrideRows().filter((o) => o.active).length);
  readonly maxMinutes = computed(() => maxOverrideMinutes(this.settings.value()?.settings));
  private readonly nowMs = computed(
    () => parseUtc(this.state.value()?.generatedAtUtc) ?? Date.now(),
  );

  readonly expanded = signal<ReadonlySet<string>>(new Set());
  readonly events = signal<LiveFallbackChangedEvent[]>([]);

  readonly action = signal<Action | null>(null);
  readonly busy = signal(false);
  readonly actionError = signal<string | null>(null);
  readonly actionProblems = computed(() => {
    const a = this.action();
    if (!a) return [];
    if (a.kind === 'pause') return pauseProblems(a, this.maxMinutes());
    if (a.kind === 'pin') return pinProblems(a, this.maxMinutes());
    return [];
  });
  readonly dialogTitle = computed(() => {
    const a = this.action();
    if (!a) return '';
    if (a.kind === 'pause')
      return normSymbol(a.symbol)
        ? `Pause the fallback for ${normSymbol(a.symbol)}`
        : 'Pause the fallback for every symbol';
    if (a.kind === 'pin') return `Pin a secondary for ${a.symbol}`;
    return `Clear the ${a.override.kind.toLowerCase()} of ${a.override.symbol ?? 'every symbol'}`;
  });
  readonly dialogMessage = computed(() => {
    const a = this.action();
    if (!a) return '';
    if (a.kind === 'pause')
      return 'Live consumers use the designated source only: an open episode ends at the leader’s next cycle and, while the designated source is late, the live price stays stale and risk blocks orders. It reverts by itself.';
    if (a.kind === 'pin')
      return 'When the symbol needs a fallback, only this source may serve it. Every guard (freshness, divergence, 1:1 mapping) still applies — a pin never forces a price.';
    return 'The override ends now; the leader applies it within 30 s.';
  });
  readonly dialogConfirm = computed(() => {
    const k = this.action()?.kind;
    return k === 'pause' ? 'Pause' : k === 'pin' ? 'Pin source' : 'Clear override';
  });

  protected readonly utc = utcText;
  protected readonly secs = secondsText;
  protected readonly pips = pipsText;
  protected readonly num = numText;
  protected readonly status = symbolStatus;
  protected readonly divTone = divergenceTone;
  protected readonly codeLabel = reasonCodeLabel;
  protected readonly candidates = candidateSummary;

  constructor() {
    this.settings.reload();
    refetchOnChange(
      () => this.showHistory(),
      () => this.overrides.refresh(),
    );
    this.realtime
      .on<LiveFallbackChangedEvent>('liveFallbackChanged')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((e) => {
        if (e) this.events.update((list) => [e, ...list].slice(0, 12));
        if (e?.kind === 'settingsChanged') this.settings.reload();
      });
  }

  errorOf(err: unknown): string {
    return errorText(err, 'The engine did not answer.');
  }

  since(iso: string | null): string {
    const t = parseUtc(iso);
    return t === null ? '' : `${durationText((this.nowMs() - t) / 1000)} ago`;
  }

  eventLabel(e: LiveFallbackChangedEvent): string {
    return EVENT_LABEL[e.kind] ?? e.kind;
  }

  isOpen(symbol: string): boolean {
    return this.expanded().has(symbol);
  }

  toggle(symbol: string): void {
    this.expanded.update((s) => {
      const next = new Set(s);
      if (next.has(symbol)) next.delete(symbol);
      else next.add(symbol);
      return next;
    });
  }

  openPause(r: FallbackSymbolState | null): void {
    this.actionError.set(null);
    this.action.set({
      kind: 'pause',
      symbol: r?.symbol ?? '',
      minutes: Math.min(60, this.maxMinutes()),
      fixedSymbol: !!r,
    });
  }

  openPin(r: FallbackSymbolState): void {
    const sources = r.candidates.map((c) => c.sourceId).filter((s) => s.startsWith('mt5-'));
    const preferred = r.pinnedSourceId ?? r.candidates.find((c) => c.rank === 1)?.sourceId ?? '';
    this.actionError.set(null);
    this.action.set({
      kind: 'pin',
      symbol: r.symbol,
      sourceId: preferred,
      minutes: Math.min(60, this.maxMinutes()),
      sources,
    });
  }

  openClear(o: FallbackOverride): void {
    this.actionError.set(null);
    this.action.set({ kind: 'clear', override: o });
  }

  patch(p: Partial<{ symbol: string; sourceId: string; minutes: number }>): void {
    this.action.update((a) => (a && a.kind !== 'clear' ? ({ ...a, ...p } as Action) : a));
  }

  closeAction(): void {
    if (this.busy()) return;
    this.action.set(null);
  }

  submit(reason: string): void {
    const a = this.action();
    if (!a || this.busy() || this.actionProblems().length) return;
    this.busy.set(true);
    this.actionError.set(null);
    const call =
      a.kind === 'pause'
        ? this.api.pause({
            ...(normSymbol(a.symbol) ? { symbol: normSymbol(a.symbol) } : {}),
            minutes: a.minutes,
            reason,
          })
        : a.kind === 'pin'
          ? this.api.pin({
              symbol: normSymbol(a.symbol),
              sourceId: a.sourceId.trim(),
              minutes: a.minutes,
              reason,
            })
          : this.api.clearOverride(a.override.id, reason);
    call.subscribe({
      next: (o) => {
        this.busy.set(false);
        this.action.set(null);
        this.notify.success(
          a.kind === 'clear'
            ? `Cleared: the leader applies it within 30 s.`
            : `${o.kind} for ${o.symbol ?? 'every symbol'} in force until ${utcText(o.expiresAtUtc, false)}.`,
        );
        this.state.refresh();
        this.overrides.refresh();
      },
      error: (e) => {
        this.busy.set(false);
        if (reportable(e)) this.actionError.set(errorText(e, 'The engine refused the change.'));
      },
    });
  }
}
