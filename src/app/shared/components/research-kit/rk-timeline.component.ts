import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { RkChipComponent } from './rk-chip.component';
import { utcStamp } from './rk-format';
import type { RkState, RkTone } from './rk-states';

/** One timeline entry, in the order the ENGINE gave (the kit never re-sorts a causal log). */
export interface RkTimelineItem {
  readonly id: string | number;
  /** UTC ISO instant; null = "time not recorded". */
  readonly at: string | null;
  readonly title: string;
  /** Kind word shown before the title ("Trigger", "Deliverable", "Objection"). */
  readonly kind?: string;
  readonly tone?: RkTone;
  readonly state?: RkState;
  readonly detail?: string | null;
  readonly route?: string | readonly (string | number)[];
  readonly routeText?: string;
  /** Kit v3: query parameters kept on `route`. */
  readonly queryParams?: Record<string, string | number | boolean | null>;
  /** Kit v3: more detail lines (each its own line, after `detail`). */
  readonly details?: readonly string[];
  /** Kit v3: more links (each a record the entry names). */
  readonly links?: readonly RkTimelineLink[];
  /** Kit v4: buttons on the entry (inspect, compare, open in the drawer); `(action)` reports which. */
  readonly actions?: readonly RkTimelineAction[];
  /** Kit v4: the entry shown in a detail pane / drawer beside the timeline (`aria-current="true"`, accent rule). */
  readonly selected?: boolean;
  readonly testId?: string;
}

/** Kit v4: a button on a timeline entry. Never a write on one click — a consequential one opens a confirmation. */
export interface RkTimelineAction {
  readonly id: string;
  readonly label: string;
  readonly testId?: string;
  readonly disabled?: boolean;
}

/** What `(action)` carries: the entry and the action pressed. */
export interface RkTimelineActionEvent {
  readonly item: RkTimelineItem;
  readonly action: RkTimelineAction;
}

/** A link on a timeline entry. */
export interface RkTimelineLink {
  readonly text: string;
  readonly route: string | readonly (string | number)[];
  readonly queryParams?: Record<string, string | number | boolean | null>;
  readonly testId?: string;
}

/**
 * A vertical timeline (docs/design/research-ui-kit.md §6.7): a rail with a tone dot per entry, time in tabular UTC on
 * the left, kind + title + state chip, one line of detail and a link to the record. Read in the engine's order.
 */
@Component({
  selector: 'rk-timeline',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkChipComponent],
  template: `
    @if (items().length) {
      <ol class="tl">
        @for (it of items(); track it.id) {
          <li
            class="it"
            [class]="
              'it t-' + (it.tone ?? it.state?.tone ?? 'neutral') + (it.selected ? ' sel' : '')
            "
            [attr.aria-current]="it.selected ? 'true' : null"
            [attr.data-testid]="it.testId ?? null"
          >
            <span class="dot" aria-hidden="true"></span>
            <time class="at" [attr.datetime]="it.at ?? null">{{
              it.at ? stamp(it.at) : 'time not recorded'
            }}</time>
            <div class="what">
              <div class="line">
                @if (it.kind) {
                  <span class="kind">{{ it.kind }}</span>
                }
                <span class="title">{{ it.title }}</span>
                @if (it.state) {
                  <rk-chip [state]="it.state" size="sm" />
                }
              </div>
              @if (it.detail) {
                <p class="detail">{{ it.detail }}</p>
              }
              @for (d of it.details ?? []; track $index) {
                <p class="detail">{{ d }}</p>
              }
              @if (it.route || it.links?.length) {
                <div class="links">
                  @if (it.route) {
                    <a
                      class="link"
                      [routerLink]="it.route"
                      [queryParams]="it.queryParams ?? null"
                      >{{ it.routeText ?? 'Open' }}</a
                    >
                  }
                  @for (l of it.links ?? []; track $index) {
                    <a
                      class="link"
                      [routerLink]="l.route"
                      [queryParams]="l.queryParams ?? null"
                      [attr.data-testid]="l.testId ?? null"
                      >{{ l.text }}</a
                    >
                  }
                </div>
              }
              @if (it.actions?.length) {
                <div class="acts">
                  @for (a of it.actions!; track a.id) {
                    <button
                      type="button"
                      class="btn btn-sm"
                      [disabled]="!!a.disabled"
                      [attr.data-testid]="a.testId ?? null"
                      (click)="action.emit({ item: it, action: a })"
                    >
                      {{ a.label }}<span class="sr-only"> — {{ it.title }}</span>
                    </button>
                  }
                </div>
              }
            </div>
          </li>
        }
      </ol>
    } @else {
      <p class="none">{{ emptyText() }}</p>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        container-type: inline-size;
      }
      .tl {
        list-style: none;
        margin: 0;
        padding: 0;
        position: relative;
      }
      .it {
        --c: var(--rk-tone-neutral);
        position: relative;
        display: grid;
        grid-template-columns: 9.5rem minmax(0, 1fr);
        gap: 2px 14px;
        padding: 6px 0 8px 18px;
      }
      .it::before {
        content: '';
        position: absolute;
        left: 4px;
        top: 0;
        bottom: 0;
        width: 1px;
        background: var(--rk-hairline-strong, var(--border));
      }
      .it:first-child::before {
        top: 12px;
      }
      .it:last-child::before {
        bottom: calc(100% - 12px);
      }
      .dot {
        position: absolute;
        left: 0;
        top: 8px;
        width: 9px;
        height: 9px;
        border-radius: 50%;
        background: var(--rk-surface, var(--bg-primary));
        border: 2px solid var(--c);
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
      .t-info {
        --c: var(--rk-tone-info);
      }
      .t-external {
        --c: var(--rk-tone-external);
      }
      .t-hidden {
        --c: var(--rk-tone-hidden);
      }
      .t-off {
        --c: var(--rk-tone-off, var(--tone-grey));
      }
      .at {
        font-size: 11.5px;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
        padding-top: 1px;
      }
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }
      .kind {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .title {
        font-size: 13px;
        font-weight: 600;
        color: var(--text-primary);
        overflow-wrap: anywhere;
      }
      .detail {
        margin: 2px 0 0;
        font-size: 12.5px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      .links {
        display: flex;
        flex-wrap: wrap;
        gap: 2px 12px;
      }
      /* Kit policy (v4): a link in running text is underlined — quiet, firmer on hover (WCAG 1.4.1). */
      .link {
        font-size: 12px;
        color: var(--accent);
        text-decoration: underline;
        text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
        text-underline-offset: 2px;
      }
      .link:hover {
        text-decoration-color: currentColor;
      }
      .acts {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 4px;
      }
      .it.sel {
        background: color-mix(in srgb, var(--accent) 7%, transparent);
        border-radius: 6px;
        box-shadow: inset 3px 0 0 var(--accent);
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
      }
      .link:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .none {
        margin: 0;
        color: var(--text-secondary);
        font-size: 13px;
      }
      /* In a narrow card (a paired section, 200 % zoom) the time sits above its entry. */
      @container (max-width: 520px) {
        .it {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
})
export class RkTimelineComponent {
  readonly items = input.required<readonly RkTimelineItem[]>();
  /** Kit v4: an entry's action button was pressed. */
  readonly action = output<RkTimelineActionEvent>();
  readonly emptyText = input('Nothing recorded yet.');
  stamp(iso: string): string {
    return utcStamp(iso);
  }
}
