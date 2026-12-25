import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { RkChipComponent } from './rk-chip.component';
import { RkFactGridComponent, type RkFact } from './rk-fact-grid.component';
import { asOfText } from './rk-format';
import { RkKpiStripComponent, type RkKpi } from './rk-kpi-strip.component';

/** One step of the related-records trail. No `route` = the record is shown as text (withheld or this page). */
export interface RkCrumb {
  readonly label: string;
  /** What kind of record ("Programme", "Question") — read before the label. */
  readonly kind?: string;
  readonly route?: string | readonly (string | number)[];
  /** Kit v3: query parameters kept on the link. */
  readonly queryParams?: Record<string, string | number | boolean | null>;
  /** The engine withheld it: shown dashed, "hidden from you or does not exist". */
  readonly withheld?: boolean;
}

/**
 * The page shell (docs/design/research-ui-kit.md §3 "Page anatomy"):
 *
 *   trail of RELATED records (programme › question › investigation), not the URL path
 *   eyebrow · title · state chips                                  primary / secondary actions
 *   lede — one sentence: what this is and what the reader can do here
 *   key facts (fact grid, ≤ 8)
 *   KPI strip with deltas and ONE as-of / source line
 *   notices (zero-touch, warnings)
 *   body | rail                       (rail beside the body at ≥ 1200 px, below it narrower)
 *
 * Slots: `[rkStatus]` chips after the title, `[rkActions]` buttons, `[rkLede]` rich lede, `[rkNotice]`, `[rkRail]`.
 * `level` is 1 on a top-level page, 2 inside an area shell that already owns the page's h1.
 */
@Component({
  selector: 'rk-page-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkChipComponent, RkFactGridComponent, RkKpiStripComponent],
  template: `
    <div class="shell" [attr.data-testid]="testId()">
      @if (trail().length) {
        <nav class="trail" aria-label="Related records">
          <ol>
            @for (c of trail(); track $index; let last = $last) {
              <li>
                @if (c.withheld) {
                  <rk-chip
                    tone="hidden"
                    size="sm"
                    [label]="(c.kind ? c.kind + ' — ' : '') + 'hidden from you or does not exist'"
                  />
                } @else if (c.route) {
                  <a [routerLink]="c.route" [queryParams]="c.queryParams ?? null">
                    @if (c.kind) {
                      <span class="k">{{ c.kind }}</span>
                    }
                    {{ c.label }}</a
                  >
                } @else {
                  <span [attr.aria-current]="last ? 'page' : null">
                    @if (c.kind) {
                      <span class="k">{{ c.kind }}</span>
                    }
                    {{ c.label }}</span
                  >
                }
                @if (!last) {
                  <span class="sep" aria-hidden="true">›</span>
                }
              </li>
            }
          </ol>
        </nav>
      }

      <header class="head">
        <div class="titles">
          @if (eyebrow()) {
            <p class="eyebrow">{{ eyebrow() }}</p>
          }
          <div class="title-row">
            @switch (level()) {
              @case (1) {
                <h1 class="title" [attr.data-testid]="titleTestId()">{{ title() }}</h1>
              }
              @default {
                <h2 class="title" [attr.data-testid]="titleTestId()">{{ title() }}</h2>
              }
            }
            <div class="status"><ng-content select="[rkStatus]" /></div>
          </div>
          @if (lede()) {
            <p class="lede">{{ lede() }}</p>
          }
          <ng-content select="[rkLede]" />
          @if (inlineFacts()) {
            <!-- Kit §3: a fact or three is not worth a panel — they ride in the header. -->
            <dl class="inline-facts">
              @for (f of facts(); track f.label) {
                <div [attr.data-testid]="f.testId ?? null">
                  <dt>{{ f.label }}</dt>
                  <dd>
                    {{
                      f.value === null || f.value === undefined || f.value === ''
                        ? (f.empty ?? 'not sent')
                        : f.value
                    }}{{ f.unit ? ' ' + f.unit : '' }}{{ f.aside ? ' · ' + f.aside : '' }}
                  </dd>
                </div>
              }
            </dl>
          }
        </div>
        <div class="actions">
          <ng-content select="[rkActions]" />
          @if (moreActions()) {
            <!-- Kit v3: overflow actions (rarely used, or many) behind one More button. -->
            <div class="more" (keydown.escape)="moreOpen.set(false); moreBtn.focus()">
              <button
                #moreBtn
                type="button"
                class="btn btn-sm"
                aria-haspopup="true"
                [attr.aria-expanded]="moreOpen()"
                [attr.data-testid]="testId() ? testId() + '-more' : null"
                (click)="moreOpen.set(!moreOpen())"
              >
                More actions <span aria-hidden="true">▾</span>
              </button>
              <div class="more-menu" role="group" aria-label="More actions" [hidden]="!moreOpen()">
                <ng-content select="[rkMore]" />
              </div>
            </div>
          }
        </div>
      </header>

      @if (facts().length && !inlineFacts()) {
        <div class="facts">
          <rk-fact-grid [facts]="facts()" [columns]="factColumns()" />
        </div>
      }

      @if (kpis().length) {
        <rk-kpi-strip
          class="kpis"
          [kpis]="kpis()"
          [asOf]="asOf()"
          [source]="source()"
          [label]="kpiLabel()"
        />
      } @else if (asOf() !== undefined || source()) {
        <!-- prettier-ignore -->
        <p class="prov">{{ asOfLine() }}@if (source()) {
            · {{ source() }}
          }</p>
      }

      <ng-content select="[rkNotice]" />

      <div class="layout" [class.with-rail]="rail()">
        <div class="body">
          <ng-content />
        </div>
        @if (rail()) {
          <aside class="rail" [attr.aria-label]="railLabel()">
            <ng-content select="[rkRail]" />
          </aside>
        }
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .shell {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
      .trail ol {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px;
        margin: 0;
        padding: 0;
        list-style: none;
        font-size: 12px;
      }
      .trail li {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        min-width: 0;
      }
      .trail a {
        color: var(--accent);
        text-decoration: none;
        border-radius: 4px;
      }
      .trail a:hover {
        text-decoration: underline;
      }
      .trail a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .trail [aria-current] {
        color: var(--text-secondary);
      }
      .trail .k {
        color: var(--text-secondary);
        font-weight: 500;
      }
      .sep {
        color: var(--text-tertiary);
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px 16px;
      }
      .titles {
        flex: 1 1 360px;
        min-width: 0;
      }
      .eyebrow {
        margin: 0 0 2px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .title-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 10px;
        min-width: 0;
      }
      .title {
        margin: 0;
        font-size: 20px;
        line-height: 1.25;
        font-weight: 650;
        letter-spacing: -0.015em;
        color: var(--text-primary);
        overflow-wrap: anywhere;
      }
      .status {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .status:empty {
        display: none;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        font-size: 13px;
        line-height: 1.5;
        color: var(--text-secondary);
      }
      .inline-facts {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 18px;
        margin: 6px 0 0;
        font-size: 12.5px;
      }
      .inline-facts > div {
        display: flex;
        gap: 6px;
        align-items: baseline;
      }
      .inline-facts dt {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .inline-facts dd {
        margin: 0;
        color: var(--text-primary);
        font-variant-numeric: tabular-nums;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
        min-width: 0;
      }
      .actions:empty {
        display: none;
      }
      .more {
        position: relative;
      }
      .more-menu {
        position: absolute;
        right: 0;
        top: calc(100% + 4px);
        z-index: 30;
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: 4px;
        min-width: 200px;
        padding: 6px;
        background: var(--bg-primary);
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: 10px;
        box-shadow: var(--shadow-lg);
      }
      .more-menu[hidden] {
        display: none;
      }
      .facts {
        padding: 10px 14px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: var(--rk-radius, 10px);
      }
      .prov {
        margin: -4px 0 0;
        font-size: 11px;
        color: var(--text-secondary);
      }
      .layout {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 12px;
        align-items: start;
      }
      .body,
      .rail {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
      @media (min-width: 1200px) {
        .layout.with-rail {
          grid-template-columns: minmax(0, 1fr) minmax(280px, var(--rk-rail-w, 340px));
        }
      }
    `,
  ],
})
export class RkPageShellComponent {
  readonly title = input.required<string>();
  readonly eyebrow = input<string | null>(null);
  readonly lede = input<string | null>(null);
  readonly level = input<1 | 2>(2);
  readonly trail = input<readonly RkCrumb[]>([]);
  readonly facts = input<readonly RkFact[]>([]);
  readonly factColumns = input(4);
  readonly kpis = input<readonly RkKpi[]>([]);
  readonly kpiLabel = input('Key figures');
  /** When the figures were read (UTC). `null` says "not sent"; omit to hide. */
  readonly asOf = input<string | null | undefined>(undefined);
  readonly source = input<string | null>(null);
  /** Render the `[rkRail]` column. */
  readonly rail = input(false);
  readonly railLabel = input('Related and next steps');
  readonly testId = input<string | null>(null);
  readonly titleTestId = input<string | null>(null);
  /** Kit v3: render a "More actions" menu holding the `[rkMore]` content. */
  readonly moreActions = input(false);
  readonly moreOpen = signal(false);
  readonly asOfLine = computed(() => asOfText(this.asOf()));
  /** Three facts or fewer sit inline in the header instead of a full-width panel (kit §3). */
  readonly inlineFacts = computed(() => this.facts().length > 0 && this.facts().length <= 3);
}
