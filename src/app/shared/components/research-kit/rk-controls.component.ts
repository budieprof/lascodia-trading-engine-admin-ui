import { ChangeDetectionStrategy, Component, computed, input, model, output } from '@angular/core';

import { SelectValueDirective } from '@shared/directives/select-value.directive';
import { RK_TONES, type RkTone } from './rk-states';

let nextId = 0;

/** One option of a segmented control. */
export interface RkSegment {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly testId?: string;
}

/**
 * A segmented control (kit v3): one choice among 2–6 short options — a window ("30 d / 90 d / 1 y"), a view ("Chart /
 * Table"), a filter ("All / Paper / Live"). A labelled group of toggle buttons (`aria-pressed`); the label is read
 * first. Not for navigation (rk-tab-nav) or for switching tab panels (rk-tab-list).
 */
@Component({
  selector: 'rk-segmented',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="seg" role="group" [attr.aria-label]="label()" [attr.data-testid]="testId()">
      @for (o of options(); track o.value) {
        <button
          type="button"
          [attr.aria-pressed]="o.value === value()"
          [disabled]="!!o.disabled"
          [attr.data-testid]="o.testId ?? null"
          (click)="value.set(o.value)"
        >
          {{ o.label }}
        </button>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: inline-block;
        max-width: 100%;
      }
      .seg {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 2px;
        padding: 2px;
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 8px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
      }
      button {
        min-height: 24px;
        padding: 0 10px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: var(--text-secondary);
        font: inherit;
        font-size: 12.5px;
        cursor: pointer;
        white-space: nowrap;
      }
      button:hover:not(:disabled) {
        color: var(--text-primary);
      }
      button[aria-pressed='true'] {
        background: var(--rk-surface, var(--bg-primary));
        color: var(--text-primary);
        font-weight: 600;
        box-shadow:
          0 1px 2px rgba(0, 0, 0, 0.08),
          0 0 0 1px var(--rk-hairline, var(--border));
      }
      button:disabled {
        color: var(--text-tertiary);
        cursor: not-allowed;
      }
      button:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 1px;
      }
    `,
  ],
})
export class RkSegmentedComponent {
  readonly options = input.required<readonly RkSegment[]>();
  readonly label = input.required<string>();
  readonly value = model<string | null>(null);
  readonly testId = input<string | null>(null);
}

/**
 * A switch (kit v3): an on/off setting that takes effect on its own (`role="switch"`, `aria-checked`), the visible
 * label in its accessible name. A consequential switch (one that writes) does not flip here: bind `checked` to the
 * engine's state and open a confirmation on `toggled`; flip only when the write succeeds.
 */
@Component({
  selector: 'rk-switch',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      role="switch"
      class="sw"
      [attr.aria-checked]="checked()"
      [attr.aria-describedby]="hint() ? hintId : null"
      [disabled]="disabled()"
      [attr.data-testid]="testId()"
      (click)="flip()"
    >
      <span class="track" aria-hidden="true"><span class="knob"></span></span>
      <span class="lbl">{{ label() }}</span>
    </button>
    @if (hint()) {
      <span class="hint" [id]="hintId">{{ hint() }}</span>
    }
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        flex-direction: column;
        gap: 2px;
      }
      .sw {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 2px 0;
        border: 0;
        background: transparent;
        font: inherit;
        font-size: 13px;
        color: var(--text-primary);
        cursor: pointer;
      }
      .sw:disabled {
        color: var(--text-tertiary);
        cursor: not-allowed;
      }
      .track {
        position: relative;
        width: 30px;
        height: 18px;
        border-radius: 999px;
        background: color-mix(in srgb, var(--text-primary) 22%, transparent);
        transition: background var(--dur-fast, 0.15s);
        flex: 0 0 auto;
      }
      .knob {
        position: absolute;
        top: 2px;
        left: 2px;
        width: 14px;
        height: 14px;
        border-radius: 50%;
        background: #fff;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
        transition: transform var(--dur-fast, 0.15s);
      }
      .sw[aria-checked='true'] .track {
        background: var(--accent);
      }
      .sw[aria-checked='true'] .knob {
        transform: translateX(12px);
      }
      .sw:disabled .track {
        opacity: 0.5;
      }
      .sw:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
        border-radius: 6px;
      }
      .hint {
        font-size: 11.5px;
        color: var(--text-secondary);
        padding-left: 38px;
      }
      @media (prefers-reduced-motion: reduce) {
        .track,
        .knob {
          transition: none;
        }
      }
    `,
  ],
})
export class RkSwitchComponent {
  readonly label = input.required<string>();
  readonly checked = model(false);
  readonly disabled = input(false);
  readonly hint = input<string | null>(null);
  readonly testId = input<string | null>(null);
  /**
   * `false` (default): a click flips `checked` and emits `toggled` with the new value. `true`: a click only emits
   * `toggled` with the REQUESTED value — the caller flips `checked` once its write succeeds (a consequential switch).
   */
  readonly controlled = input(false);
  readonly toggled = output<boolean>();
  readonly hintId = `rk-switch-hint-${++nextId}`;

  flip(): void {
    const next = !this.checked();
    if (!this.controlled()) this.checked.set(next);
    this.toggled.emit(next);
  }
}

/**
 * A pager (kit v3) for a list the ENGINE pages (`currentPage` / `itemCountPerPage` / `totalItemCount`): "1–25 of 88",
 * previous / next, the page number of the total pages, and an optional page size. Emits the page wanted; the caller
 * reads it. Totals are the engine's; a list it trims for the viewer says so in the caller's own words.
 */
@Component({
  selector: 'rk-pager',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SelectValueDirective],
  template: `
    <nav class="pager" [attr.aria-label]="label()" [attr.data-testid]="testId()">
      <span class="range" aria-live="polite">{{ rangeText() }}</span>
      <span class="ctrl">
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="page() <= 1 || busy()"
          (click)="go(page() - 1)"
          [attr.data-testid]="testId() ? testId() + '-prev' : null"
        >
          ‹ Previous
        </button>
        <span class="pos">Page {{ page() }} of {{ pages() }}</span>
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="page() >= pages() || busy()"
          (click)="go(page() + 1)"
          [attr.data-testid]="testId() ? testId() + '-next' : null"
        >
          Next ›
        </button>
      </span>
      @if (sizes().length) {
        <label class="size">
          Rows
          <select
            [appSelectValue]="'' + size()"
            (change)="sizeChange.emit(+$any($event.target).value)"
          >
            @for (n of sizes(); track n) {
              <option [value]="'' + n">{{ n }}</option>
            }
          </select>
        </label>
      }
    </nav>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .pager {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px 12px;
        padding: 6px 0;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .range,
      .pos {
        font-variant-numeric: tabular-nums;
      }
      .ctrl {
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }
      .size {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      select {
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: 6px;
        padding: 2px 6px;
        background: var(--bg-primary);
        color: var(--text-primary);
        font: inherit;
      }
    `,
  ],
})
export class RkPagerComponent {
  readonly page = input.required<number>();
  readonly size = input.required<number>();
  readonly total = input.required<number>();
  /** Page sizes offered (empty = no size picker). */
  readonly sizes = input<readonly number[]>([]);
  readonly busy = input(false);
  readonly label = input('Pages');
  /** The noun counted ("studies"). */
  readonly noun = input('rows');
  readonly testId = input<string | null>(null);
  readonly pageChange = output<number>();
  readonly sizeChange = output<number>();

  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / Math.max(1, this.size()))));
  readonly rangeText = computed(() => {
    const t = this.total();
    if (!t) return `No ${this.noun()}`;
    const from = (this.page() - 1) * this.size() + 1;
    const to = Math.min(t, this.page() * this.size());
    return `${from.toLocaleString('en-GB')}–${to.toLocaleString('en-GB')} of ${t.toLocaleString('en-GB')} ${this.noun()}`;
  });

  go(p: number): void {
    if (p >= 1 && p <= this.pages() && p !== this.page()) this.pageChange.emit(p);
  }
}

/**
 * A notice (kit v3): a tinted band with a tone rule, an optional title, the message (projected), and optional actions
 * (`[rkNoticeActions]`). `info`/`ok`/`off` are polite status; `warn`/`bad` are alerts only when `urgent` (most warnings
 * are standing facts, not events). Zero-touch areas use `info` for "nothing here waits for you".
 */
@Component({
  selector: 'rk-notice',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="n"
      [class]="'n t-' + tone()"
      [attr.role]="urgent() ? 'alert' : 'status'"
      [attr.data-testid]="testId()"
    >
      <span class="g" aria-hidden="true">{{ glyph() }}</span>
      <div class="body">
        @if (title()) {
          <strong class="title">{{ title() }}</strong>
        }
        <div class="msg"><ng-content /></div>
      </div>
      <div class="actions"><ng-content select="[rkNoticeActions]" /></div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .n {
        --c: var(--rk-tone-info);
        display: flex;
        align-items: flex-start;
        gap: 10px;
        padding: 8px 12px;
        margin: 0;
        border: 1px solid var(--rk-hairline, var(--border));
        border-left: 3px solid var(--c);
        border-radius: 8px;
        background: color-mix(in srgb, var(--c) 7%, var(--rk-surface, transparent));
        font-size: 13px;
        color: var(--text-primary);
      }
      .t-ok {
        --c: var(--rk-tone-ok);
      }
      .t-warn {
        --c: var(--rk-tone-warn);
      }
      .t-bad {
        --c: var(--rk-tone-bad);
      }
      .t-neutral,
      .t-off,
      .t-hidden {
        --c: var(--rk-tone-neutral);
      }
      .t-external {
        --c: var(--rk-tone-external);
      }
      .g {
        color: var(--c);
        font-size: 10px;
        line-height: 20px;
      }
      .body {
        flex: 1 1 auto;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .title {
        display: block;
        font-weight: 600;
        margin-bottom: 1px;
      }
      .msg {
        color: var(--text-secondary);
      }
      .actions {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
      }
      .actions:empty {
        display: none;
      }
    `,
  ],
})
export class RkNoticeComponent {
  readonly tone = input<RkTone>('info');
  readonly title = input<string | null>(null);
  readonly urgent = input(false);
  readonly testId = input<string | null>(null);
  readonly glyph = computed(() => RK_TONES[this.tone()].glyph);
}
