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

let nextId = 0;

/** One choice. `id` is the value the control holds (as text). */
export interface RkComboOption {
  readonly id: number | string;
  /** What the record is called (its name, or a description built from its own fields — never invented). */
  readonly name: string;
  /** Secondary facts (status, symbol, window…), from the row only. */
  readonly detail?: string | null;
  /** Lower-cased text the client-side filter matches (default: `#id id name detail`). */
  readonly haystack?: string;
}

/** What a source read answers: the options, or why there are none to show (never an empty list on a failure). */
export type RkComboResult =
  | { readonly status: 'ready'; readonly options: readonly RkComboOption[] }
  | { readonly status: 'forbidden' | 'error'; readonly message: string | null };

/**
 * Where the choices come from (the page's existing list read — the kit never knows an endpoint).
 * `load(query)` is called lazily (first focus, ArrowDown, a search); with `serverSearch` the query is the typed text
 * (debounced) and the engine filters, otherwise the kit filters what was read.
 */
export interface RkComboSource {
  readonly noun: string;
  readonly plural: string;
  readonly load: (query: string | null) => Observable<RkComboResult>;
  readonly serverSearch?: boolean;
  /** The permission key the read needs and why (named in the note when the caller is not `permitted`). */
  readonly permission?: string;
  readonly why?: string;
  readonly placeholder?: string;
}

/** A positive whole id (`12`, ` 12 `, `#12`), else null — the default typed-value rule. */
export function rkPositiveId(v: unknown): number | null {
  if (typeof v === 'number') return Number.isInteger(v) && v > 0 ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/^#/, '');
  return /^[1-9]\d*$/.test(t) && Number(t) <= Number.MAX_SAFE_INTEGER ? Number(t) : null;
}

/** Options whose text holds every word of `query` (case-insensitive); an empty query keeps them all. */
export function rkComboFilter(
  options: readonly RkComboOption[],
  query: string,
): readonly RkComboOption[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return options;
  return options.filter((o) => {
    const hay = (o.haystack ?? `#${o.id} ${o.id} ${o.name} ${o.detail ?? ''}`).toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

type ListStatus = 'idle' | 'loading' | 'ready' | 'forbidden' | 'error';

/**
 * A searchable picker (kit v4; lifted from SMX's `app-smx-id-picker`, 23 Dec 2026, with its inputs and behaviour): an
 * ARIA combobox over a list the page reads, in place of a bare typed-id box. The form control's value stays the id AS
 * TEXT (`''` = none), so a page's draft, validation and request body are unchanged; the text box carries the page's
 * `data-testid` and typing an id sets it directly (the typed path always works — `parseValue` decides what a typed id is).
 *
 * The list is read lazily through `source.load`. Without the permission (`permitted` false), on a refusal or a failure
 * the list is NOT shown as empty: the note names the permission or the engine's words, and the box stays a typed box.
 * Escape closes only the list (never the drawer or dialog around it). Options: `<testId>-option-<id>`; note:
 * `<testId>-note`.
 */
@Component({
  selector: 'rk-combobox',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => RkComboboxComponent), multi: true },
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
                [attr.aria-selected]="'' + o.id === value()"
                (mousedown)="$event.preventDefault(); pick(o)"
                [attr.data-testid]="testId() ? testId() + '-option-' + o.id : null"
              >
                <span class="name">{{ o.name }}</span>
                <span class="meta">#{{ o.id }}{{ o.detail ? ' · ' + o.detail : '' }}</span>
              </li>
            }
            @if (status() === 'ready' && !shown().length) {
              <li class="msg" role="presentation">
                {{
                  text().trim()
                    ? 'Nothing in the list matches “' + text().trim() + '”.'
                    : emptyLine()
                }}
              </li>
            }
          </ul>
        }
      </div>
      <span
        class="note"
        [id]="noteId"
        aria-live="polite"
        [attr.data-testid]="testId() ? testId() + '-note' : null"
      >
        @if (chosen(); as c) {
          <span class="chosen"
            >{{ c.name }} · #{{ c.id }}{{ c.detail ? ' · ' + c.detail : '' }}</span
          >
        } @else if (value() !== '' && status() === 'ready') {
          #{{ value() }} is not in the list read here (the engine still checks it).
        } @else if (status() === 'forbidden') {
          @if (source().permission) {
            Picking from the list needs <code>{{ source().permission }}</code>{{
              source().why ? ' (' + source().why + ')' : ''
            }}; type the id instead.
          } @else {
            You may not read this list{{ message() ? ' (' + message() + ')' : '' }}; type the id
            instead.
          }
        } @else if (status() === 'error') {
          The list could not be read ({{ message() }}); type the id instead.
          <button type="button" class="btn btn-sm btn-ghost retry" (click)="reload()">
            Retry<span class="sr-only"> reading the {{ source().noun }} list</span>
          </button>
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
        background: var(--rk-surface-hover, var(--bg-tertiary));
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
      code {
        font-family: var(--font-mono, ui-monospace, monospace);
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
export class RkComboboxComponent implements ControlValueAccessor {
  readonly source = input.required<RkComboSource>();
  /** The visible label (the control's accessible name starts with it). */
  readonly label = input.required<string>();
  /** The page's existing test id — set on the text box itself, so `fill('42')` keeps working. */
  readonly testId = input<string | null>(null);
  readonly inputClass = input('input input-sm');
  readonly placeholder = input<string | null>(null);
  readonly hint = input<string | null>(null);
  /** Extra ids that describe the box (e.g. the page's live context line). */
  readonly describedBy = input<string | null>(null);
  /** The caller may read the list (e.g. `auth.hasPermission(source.permission)`); false = the forbidden note. */
  readonly permitted = input(true);
  /** Words for a list the caller can see nothing in ("Strategy #12 has no backtest runs you can see."). */
  readonly emptyText = input<string | null>(null);
  /** What a typed value is (default: a positive whole id). Return null for search text. */
  readonly parseValue = input<(text: string) => string | null>((t) => {
    const id = rkPositiveId(t);
    return id === null ? null : String(id);
  });
  /** Changing this marks the list stale (e.g. the strategy a backtest list is read for); it is re-read on next open. */
  readonly reloadKey = input<unknown>(null);

  readonly inputId = `rk-combo-${++nextId}`;
  readonly listId = `${this.inputId}-list`;
  readonly noteId = `${this.inputId}-note`;

  readonly text = signal('');
  readonly disabled = signal(false);
  readonly open = signal(false);
  readonly active = signal(-1);
  readonly status = signal<ListStatus>('idle');
  readonly message = signal<string | null>(null);
  readonly options = signal<readonly RkComboOption[]>([]);
  private readonly picked = signal<RkComboOption | null>(null);

  readonly placeholderText = computed(
    () => this.placeholder() ?? this.source().placeholder ?? 'Name or id',
  );
  readonly emptyLine = computed(
    () => this.emptyText() ?? `No ${this.source().plural} you can see.`,
  );
  /** The control's value: the parsed typed id ('' = none). */
  readonly value = computed(() => this.parseValue()(this.text()) ?? '');
  readonly shown = computed(() =>
    this.source().serverSearch && this.value() === ''
      ? this.options()
      : rkComboFilter(this.options(), this.text()),
  );
  readonly chosen = computed<RkComboOption | null>(() => {
    const v = this.value();
    if (v === '') return null;
    const p = this.picked();
    if (p && String(p.id) === v) return p;
    return this.options().find((o) => String(o.id) === v) ?? null;
  });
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
  private readForKey: unknown = undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.sub?.unsubscribe();
      if (this.timer) clearTimeout(this.timer);
    });
    // A list read for another key is stale: re-read on the next open (never silently show the old rows).
    effect(() => {
      const key = this.reloadKey();
      untracked(() => {
        if (this.readForKey !== undefined && this.readForKey !== key) {
          this.readForKey = undefined;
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
    const parsed = this.parseValue()(raw);
    // A typed id is the value; search text is passed on as typed (the page's validation names it) until a pick.
    this.onChange(parsed !== null ? parsed : raw.trim() === '' ? '' : raw);
    if (this.source().serverSearch && parsed === null) this.searchSoon();
    else if (this.status() === 'idle' && raw.trim() !== '' && parsed === null) this.load();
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

  pick(o: RkComboOption): void {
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

  private searchSoon(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.load();
    }, 250);
  }

  private load(): void {
    if (!this.permitted()) {
      this.status.set('forbidden');
      return;
    }
    this.sub?.unsubscribe();
    this.status.set('loading');
    this.message.set(null);
    this.readForKey = this.reloadKey();
    const q = this.text().trim();
    const query = this.source().serverSearch && q && this.parseValue()(q) === null ? q : null;
    this.sub = this.source()
      .load(query)
      .subscribe({
        next: (r) => {
          if (r.status === 'ready') {
            this.options.set(r.options);
            this.status.set('ready');
          } else {
            this.options.set([]);
            this.message.set(r.message);
            this.status.set(r.status);
          }
        },
        error: (e: unknown) => {
          this.options.set([]);
          this.message.set(
            e instanceof Error ? e.message : `the ${this.source().noun} list could not be read`,
          );
          this.status.set('error');
        },
      });
  }
}
