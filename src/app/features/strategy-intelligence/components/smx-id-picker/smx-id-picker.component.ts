import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  forwardRef,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { type ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import type { Observable, Subscription } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type {
  BacktestRunDto,
  PagedData,
  ResponseData,
  StrategyDto,
  TradingAccountDto,
} from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { envelopeState, failureState } from '@features/research-studio/model/panel-state';
import type { PortfolioRunSummary } from '@features/scripting/backtest/portfolio/portfolio-backtest.types';

import {
  PICKER_KINDS,
  pickerFilter,
  pickerOptionOf,
  positivePickerId,
  type PickerKind,
  type PickerOption,
} from './smx-id-picker.logic';

let nextId = 0;

type ListStatus = 'idle' | 'loading' | 'ready' | 'forbidden' | 'error';

/** How long a strategy search waits after the last keystroke before it asks the engine (ms). */
const SEARCH_DEBOUNCE_MS = 250;

/**
 * SMX id picker (follow-up to the SMX kit migration, 23 Dec 2026): a searchable combobox for a strategy, backtest run,
 * portfolio backtest run or trading account id, in place of a bare typed-id box. The form control's value stays the id
 * AS TEXT (`''` = none), so the page's draft, validation and request body are unchanged; the text box carries the
 * page's `data-testid`, and typing digits sets the id directly (the typed-id path always works).
 *
 * The list is read LAZILY (first focus, a non-numeric search, or ArrowDown) through the engine's existing list reads:
 * `POST strategy/list` (server search on name / symbol, `strategies.read`), `POST backtest/list` (filtered by
 * `strategyId` when the page knows one, `strategies.read`), `GET portfolio-backtest?limit=50` (`strategies.read`) and
 * `POST trading-account/list` (`accounts.read`). Without the permission, on a refusal or a failure the list is not
 * shown as empty: the note names the permission or the engine's words, and the box stays a typed-id box.
 */
@Component({
  selector: 'app-smx-id-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => SmxIdPickerComponent), multi: true },
  ],
  template: `
    <div class="pk" (focusout)="onFocusOut($event)">
      <label class="lbl" [attr.for]="inputId">{{ label() }}</label>
      <div class="box">
        <input
          [class]="inputClass()"
          [id]="inputId"
          type="text"
          role="combobox"
          autocomplete="off"
          spellcheck="false"
          aria-autocomplete="list"
          [attr.aria-expanded]="listShown()"
          [attr.aria-controls]="listShown() ? listId : null"
          [attr.aria-activedescendant]="activeOptionId()"
          [attr.aria-describedby]="describedBy() ? noteId + ' ' + describedBy() : noteId"
          [attr.placeholder]="placeholderText()"
          [disabled]="disabled()"
          [value]="text()"
          (focus)="onFocus()"
          (input)="onInput($any($event.target).value)"
          (keydown)="onKey($event)"
          [attr.data-testid]="testId()"
        />
        @if (listShown()) {
          <ul class="list" role="listbox" [id]="listId" [attr.aria-label]="label() + ' — choices'">
            @if (status() === 'loading') {
              <li class="msg" role="presentation">Reading the list…</li>
            }
            @for (o of shown(); track o.id; let i = $index) {
              <li
                role="option"
                class="opt"
                [id]="listId + '-' + i"
                [class.active]="i === active()"
                [attr.aria-selected]="o.id === valueId()"
                (mousedown)="$event.preventDefault(); pick(o)"
                [attr.data-testid]="testId() ? testId() + '-option-' + o.id : null"
              >
                <span class="name">{{ o.name }}</span>
                <span class="meta">#{{ o.id }}{{ o.detail ? ' · ' + o.detail : '' }}</span>
              </li>
            }
            @if (status() === 'ready' && !shown().length) {
              <li class="msg" role="presentation">
                {{ text().trim() ? 'Nothing in the list matches “' + text().trim() + '”.' : emptyText() }}
              </li>
            }
          </ul>
        }
      </div>
      <span class="note" [id]="noteId" aria-live="polite" [attr.data-testid]="testId() ? testId() + '-note' : null">
        @if (chosen(); as c) {
          <span class="chosen">{{ c.name }} · #{{ c.id }}{{ c.detail ? ' · ' + c.detail : '' }}</span>
        } @else if (valueId() !== null && status() === 'ready') {
          #{{ valueId() }} is not in the list read here (the engine still checks it).
        } @else if (status() === 'forbidden') {
          Picking from the list needs <code>{{ permissionKey() }}</code> ({{ why() }}); type the id instead.
        } @else if (status() === 'error') {
          The list could not be read ({{ message() }}); type the id instead.
          <button type="button" class="btn btn-sm btn-ghost retry" (click)="reload()">Retry<span class="sr-only"> reading the {{ noun() }} list</span></button>
        } @else if (hint()) {
          {{ hint() }}
        }
      </span>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
        max-width: 100%;
      }
      .pk {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
      }
      .lbl {
        font-size: 12px;
        color: var(--text-secondary);
      }
      .box {
        position: relative;
        min-width: 0;
      }
      .box input {
        width: 100%;
        min-width: 9rem;
        max-width: 100%;
      }
      .list {
        position: absolute;
        z-index: 40;
        top: calc(100% + 2px);
        left: 0;
        min-width: 100%;
        max-width: min(28rem, 90vw);
        max-height: 240px;
        overflow: auto;
        margin: 0;
        padding: 4px 0;
        list-style: none;
        background: var(--rk-surface, var(--bg-primary));
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: var(--rk-radius, 10px);
        box-shadow: var(--shadow-lg);
      }
      .opt {
        display: flex;
        flex-direction: column;
        gap: 1px;
        padding: 5px 10px;
        cursor: pointer;
        font-size: 12.5px;
        color: var(--text-primary);
      }
      .opt.active,
      .opt:hover {
        background: var(--bg-tertiary, rgba(127, 127, 127, 0.12));
      }
      .opt.active {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: -2px;
      }
      .name {
        overflow-wrap: anywhere;
      }
      .meta,
      .msg {
        font-size: 11px;
        color: var(--text-secondary);
      }
      .msg {
        padding: 5px 10px;
      }
      .note {
        font-size: 11px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      .chosen {
        color: var(--text-primary);
      }
      .retry {
        padding: 0 6px;
        min-height: 20px;
        font-size: 11px;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
      }
    `,
  ],
})
export class SmxIdPickerComponent implements ControlValueAccessor {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  readonly kind = input.required<PickerKind>();
  /** The visible label (the control's accessible name starts with it). */
  readonly label = input.required<string>();
  /** The page's existing test id — set on the text box itself, so `fill('42')` keeps working. */
  readonly testId = input<string | null>(null);
  readonly inputClass = input('input input-sm');
  readonly placeholder = input<string | null>(null);
  readonly hint = input<string | null>(null);
  /** Extra ids that describe the box (e.g. the page's live context line). */
  readonly describedBy = input<string | null>(null);
  /** Backtests only: list the runs of this strategy (null = the newest runs of every strategy). */
  readonly strategyId = input<number | string | null>(null);

  readonly inputId = `smx-pick-${++nextId}`;
  readonly listId = `${this.inputId}-list`;
  readonly noteId = `${this.inputId}-note`;

  readonly text = signal('');
  readonly disabled = signal(false);
  readonly open = signal(false);
  readonly active = signal(-1);
  readonly status = signal<ListStatus>('idle');
  readonly message = signal<string | null>(null);
  readonly options = signal<PickerOption[]>([]);
  /** The record last picked (kept so its name shows even after the list is re-read). */
  private readonly picked = signal<PickerOption | null>(null);

  readonly spec = computed(() => PICKER_KINDS[this.kind()]);
  readonly permissionKey = computed(() =>
    this.spec().permission === 'accounts' ? Permission.AccountsRead : Permission.StrategiesRead,
  );
  readonly why = computed(() => this.spec().why);
  readonly noun = computed(() => this.spec().noun);
  readonly placeholderText = computed(() => this.placeholder() ?? this.spec().placeholder);
  readonly emptyText = computed(() => {
    const sid = positivePickerId(this.strategyId());
    return this.kind() === 'backtest' && sid !== null
      ? `Strategy #${sid} has no backtest runs you can see.`
      : `No ${this.spec().plural} you can see.`;
  });
  readonly valueId = computed(() => positivePickerId(this.text()));
  readonly shown = computed(() =>
    // A strategy search is the engine's (name / symbol); the other lists are filtered here.
    this.kind() === 'strategy' && this.valueId() === null
      ? this.options()
      : pickerFilter(this.options(), this.text()),
  );
  readonly chosen = computed<PickerOption | null>(() => {
    const id = this.valueId();
    if (id === null) return null;
    const p = this.picked();
    if (p && p.id === id) return p;
    return this.options().find((o) => o.id === id) ?? null;
  });
  /** The list pops up only while it has something to say (a failure is said in the note, never as an empty list). */
  readonly listShown = computed(
    () => this.open() && (this.status() === 'loading' || this.status() === 'ready'),
  );
  readonly activeOptionId = computed(() =>
    this.listShown() && this.active() >= 0 && this.active() < this.shown().length
      ? `${this.listId}-${this.active()}`
      : null,
  );

  private onChange: (v: string) => void = () => {};
  private onTouched: () => void = () => {};
  private sub: Subscription | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The strategy filter the backtest list was last read with. */
  private readFor: number | null | undefined = undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.sub?.unsubscribe();
      if (this.timer) clearTimeout(this.timer);
    });
    // A backtest list read for another strategy is stale: re-read on the next open (never silently show the old runs).
    effect(() => {
      const sid = positivePickerId(this.strategyId());
      untracked(() => {
        if (this.kind() === 'backtest' && this.readFor !== undefined && this.readFor !== sid) {
          this.readFor = undefined;
          this.options.set([]);
          this.status.set('idle');
          if (this.open()) this.load();
        }
      });
    });
  }

  // ── ControlValueAccessor ──
  writeValue(v: unknown): void {
    this.text.set(v === null || v === undefined ? '' : String(v));
  }
  registerOnChange(fn: (v: string) => void): void {
    this.onChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
  setDisabledState(d: boolean): void {
    this.disabled.set(d);
    if (d) this.open.set(false);
  }

  // ── interaction ──
  onFocus(): void {
    this.open.set(true);
    if (this.status() === 'idle') this.load();
  }

  onInput(raw: string): void {
    this.text.set(raw);
    this.open.set(true);
    this.active.set(-1);
    const id = positivePickerId(raw);
    // The control holds the id: a typed id is the value; search text is not an id (the field is empty until a pick).
    this.onChange(id !== null ? String(id) : raw.trim() === '' ? '' : raw);
    if (this.kind() === 'strategy' && id === null) this.searchSoon();
    else if (this.status() === 'idle' && raw.trim() !== '' && id === null) this.load();
  }

  onKey(e: KeyboardEvent): void {
    const n = this.shown().length;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!this.open()) this.open.set(true);
        if (this.status() === 'idle') this.load();
        if (n) this.active.set((this.active() + 1) % n);
        return;
      case 'ArrowUp':
        e.preventDefault();
        if (n) this.active.set(this.active() <= 0 ? n - 1 : this.active() - 1);
        return;
      case 'Home':
      case 'End':
        if (this.open() && n) {
          e.preventDefault();
          this.active.set(e.key === 'Home' ? 0 : n - 1);
        }
        return;
      case 'Enter':
        if (this.open() && this.active() >= 0 && this.active() < n) {
          e.preventDefault();
          this.pick(this.shown()[this.active()]);
        }
        return;
      case 'Escape':
        if (this.open()) {
          // Close the list only — not the drawer or dialog the form may sit in.
          e.preventDefault();
          e.stopPropagation();
          this.open.set(false);
        }
        return;
      case 'Tab':
        this.open.set(false);
        return;
    }
  }

  onFocusOut(e: FocusEvent): void {
    const next = e.relatedTarget as Node | null;
    const host = e.currentTarget as HTMLElement | null;
    if (next && host?.contains(next)) return;
    this.open.set(false);
    this.onTouched();
  }

  pick(o: PickerOption): void {
    this.picked.set(o);
    this.text.set(String(o.id));
    this.onChange(String(o.id));
    this.open.set(false);
    this.active.set(-1);
  }

  reload(): void {
    this.status.set('idle');
    this.load();
  }

  // ── reads ──
  private searchSoon(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.load();
    }, SEARCH_DEBOUNCE_MS);
  }

  private load(): void {
    if (!this.auth.hasPermission(this.permissionKey())) {
      this.status.set('forbidden');
      return;
    }
    this.sub?.unsubscribe();
    this.status.set('loading');
    this.message.set(null);
    const kind = this.kind();
    const fallback = `The ${this.noun()} list could not be read.`;
    const done = <T>(r: ResponseData<T> | null | undefined, rows: (d: T) => unknown[]) => {
      const st = envelopeState(r, fallback, () => false);
      if (st.status !== 'ready' || st.data === null) {
        this.fail(st.status, st.message ?? fallback);
        return;
      }
      this.options.set(rows(st.data).map((x) => pickerOptionOf(kind, x)));
      this.status.set('ready');
    };
    const fail = (e: unknown) => {
      const st = failureState(e, fallback);
      this.fail(st.status, st.message ?? fallback);
    };
    const read = <T>(o: Observable<ResponseData<T>>, rows: (d: T) => unknown[]) => {
      this.sub = o.subscribe({ next: (r) => done(r, rows), error: fail });
    };
    const page = <T>(d: PagedData<T>) => (d?.data ?? []) as unknown[];
    switch (kind) {
      case 'strategy': {
        const q = this.text().trim();
        const search = q && positivePickerId(q) === null ? q : undefined;
        read(
          this.api.post<ResponseData<PagedData<StrategyDto>>>(
            '/strategy/list',
            { currentPage: 1, itemCountPerPage: 20, filter: search ? { search } : {}, sortBy: 'Id', sortDirection: 'desc' },
            { silent: true },
          ),
          page,
        );
        return;
      }
      case 'backtest': {
        const sid = positivePickerId(this.strategyId());
        this.readFor = sid;
        read(
          this.api.post<ResponseData<PagedData<BacktestRunDto>>>(
            '/backtest/list',
            { currentPage: 1, itemCountPerPage: 50, filter: sid !== null ? { strategyId: sid } : {}, sortBy: 'Id', sortDirection: 'desc' },
            { silent: true },
          ),
          page,
        );
        return;
      }
      case 'portfolioBacktest':
        read(
          this.api.get<ResponseData<PortfolioRunSummary[]>>('/portfolio-backtest?limit=50', { silent: true }),
          (d) => (d ?? []) as unknown[],
        );
        return;
      case 'account':
        read(
          this.api.post<ResponseData<PagedData<TradingAccountDto>>>(
            '/trading-account/list',
            { currentPage: 1, itemCountPerPage: 200, filter: {}, sortBy: 'Id', sortDirection: 'asc' },
            { silent: true },
          ),
          page,
        );
        return;
    }
  }

  private fail(status: string, message: string): void {
    this.options.set([]);
    this.message.set(message);
    this.status.set(status === 'forbidden' ? 'forbidden' : 'error');
  }
}
