import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import {
  RkChipComponent,
  asOfText,
  rkAssignSlots,
  spaced,
  utcStamp,
} from '@shared/components/research-kit';

import {
  TIMELINE_AREAS,
  areaCounts,
  areaText,
  filterEntries,
  refKnown,
  refLabel,
  refQuery,
  refRoute,
} from '../../model/investigation-logic';
import type { StrategyTimeline } from '../../types/investigation.types';

/** One colour per area, fixed by the engine's area order (kit §8: colour follows the entity, never its rank). */
const AREA_SLOTS = rkAssignSlots([...TIMELINE_AREAS]);

/**
 * The SX-6 stitched timeline (`CrossTimeline`) in the research kit's timeline anatomy (§6.8 `rk-timeline`: rail, tone dot,
 * UTC time, kind + title, detail, link) — extended with what this record carries: what the system believed then, a later
 * correction (linked) and what the record concerns (linked). ONE timeline per strategy (or per investigation's strategy)
 * spanning Studio, memory, Designer, Critic, portfolio, risk, execution and market, each entry a stored record at its own
 * time, in the ENGINE's order (never re-sorted). What the viewer may not see is COUNTED by the engine (`withheld`) and shown
 * as missing — "hidden from you or does not exist", dashed ⊘, never a warning about data quality and never reconstructed.
 * Every area is a count chip (0 included) that filters the list; an unroutable ref is shown raw in mono.
 */
@Component({
  selector: 'app-ci-timeline',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkChipComponent],
  styleUrls: ['../../styles/ci.scss'],
  styles: [
    `
      .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px 12px;
        margin: 0 0 8px;
      }
      .areas {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 6px;
        align-items: center;
      }
      .area {
        --c: var(--rk-tone-neutral);
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-height: 24px;
        padding: 1px 9px;
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: 999px;
        background: var(--rk-surface, transparent);
        color: var(--text-primary);
        font: inherit;
        font-size: 12px;
        cursor: pointer;
      }
      .area .n {
        font-variant-numeric: tabular-nums;
        font-weight: 600;
        color: var(--text-secondary);
      }
      .area.zero {
        color: var(--text-secondary);
      }
      .area[aria-pressed='true'] {
        border-color: var(--accent);
        background: color-mix(in srgb, var(--accent) 10%, transparent);
        font-weight: 600;
      }
      .area[aria-pressed='true'] .n {
        color: var(--text-primary);
      }
      .area:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .swatch {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--c);
        flex: none;
      }
      .reset {
        min-height: 24px;
      }
      .ri-link {
        text-decoration: none;
      }
      .ri-link:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
        border-radius: 999px;
      }
      .asof {
        font-size: 11.5px;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
      .withheld {
        margin: 0 0 10px;
        padding: 7px 12px;
        border: 1px dashed var(--rk-tone-hidden, var(--border));
        border-radius: 8px;
        color: var(--text-secondary);
        font-size: 12.5px;
      }
      .withheld strong {
        color: var(--text-primary);
        font-weight: 600;
      }
      .withheld .g {
        margin-right: 4px;
        color: var(--rk-tone-hidden);
      }
      .withheld ul {
        margin: 2px 0 0;
        padding-left: 20px;
      }
      .stitched {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
        margin: 0 0 10px;
        font-size: 12.5px;
      }
      .stitched .k {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .tl {
        list-style: none;
        margin: 0;
        padding: 0;
        container-type: inline-size;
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
        background: var(--c);
        border: 2px solid var(--rk-surface, var(--bg-primary));
        box-shadow: 0 0 0 1px var(--c);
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
        gap: 4px 8px;
        min-width: 0;
      }
      .areaname {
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
      a.title {
        color: var(--accent);
      }
      .detail {
        margin: 2px 0 0;
        font-size: 12.5px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      .detail .k {
        font-weight: 600;
      }
      .corrected {
        margin: 2px 0 0;
        font-size: 12.5px;
        color: var(--rk-tone-warn);
        overflow-wrap: anywhere;
      }
      .none {
        margin: 0;
        color: var(--text-secondary);
        font-size: 13px;
      }
      @container (max-width: 520px) {
        .it {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    @let t = timeline();
    <div class="bar">
      <div
        class="areas"
        role="group"
        aria-label="Filter the timeline by area"
        data-testid="ci-tl-areas"
      >
        @for (a of counts(); track a.area) {
          <button
            type="button"
            class="area"
            [class.zero]="a.count === 0"
            [style.--c]="color(a.area)"
            [attr.aria-pressed]="selected().includes(a.area)"
            (click)="toggle(a.area)"
            [attr.data-testid]="'ci-tl-area-' + a.area"
          >
            <span class="swatch" aria-hidden="true"></span>{{ areaText(a.area) }}
            <span class="n">{{ a.count }}</span>
          </button>
        }
        @if (selected().length) {
          <button type="button" class="btn btn-sm reset" (click)="selected.set([])">
            All areas
          </button>
        }
      </div>
      <span class="asof" data-testid="ci-tl-asof">{{ asOfLine() }} · {{ total() }} entries</span>
    </div>
    @if (t.withheld.length) {
      <div class="withheld" role="note" data-testid="ci-tl-withheld">
        <strong
          ><span class="g" aria-hidden="true">⊘</span>Missing from this timeline — hidden from you
          or does not exist:</strong
        >
        <ul>
          @for (w of t.withheld; track $index) {
            <li>{{ w }}</li>
          }
        </ul>
      </div>
    }
    @if (t.researchInvestigations.length) {
      <p class="stitched" data-testid="ci-tl-stitched">
        <span class="k">Research investigations stitched in</span>
        @for (r of t.researchInvestigations; track r) {
          <a
            class="ri-link"
            [routerLink]="['/research-studio/intelligence/investigations', r]"
            [queryParams]="asOfParams()"
            [attr.aria-label]="'RI investigation #' + r"
            ><rk-chip kind="fact" [label]="'RI investigation #' + r"
          /></a>
        }
      </p>
    }
    @if (rows().length) {
      <ol
        class="tl"
        data-testid="ci-tl-entries"
        aria-label="Every record in the order the engine gave it · times in UTC"
      >
        @for (e of rows(); track e.ref + e.atUtc + $index) {
          <li
            class="it"
            [style.--c]="color(e.area)"
            [attr.data-testid]="'ci-tl-' + e.area + '-' + $index"
            [attr.data-ref]="e.ref"
          >
            <span class="dot" aria-hidden="true"></span>
            <time class="at" [attr.datetime]="e.atUtc">{{ stamp(e.atUtc) }}</time>
            <div>
              <div class="line">
                @if (route(e.ref); as link) {
                  <a class="title" [routerLink]="link" [queryParams]="paramsFor(e.ref)">{{
                    e.summary
                  }}</a>
                } @else {
                  <span class="title">{{ e.summary }}</span>
                }
                <span class="areaname">{{ areaText(e.area) }}</span>
                <rk-chip kind="fact" size="sm" [label]="kindText(e.kind)" />
              </div>
              <p class="detail">
                @if (known(e.ref)) {
                  {{ label(e.ref) }}
                } @else {
                  <code [attr.title]="'No console page for this record'">{{ e.ref }}</code>
                }
              </p>
              @if (e.believedThen) {
                <p class="detail"><span class="k">Believed then:</span> {{ e.believedThen }}</p>
              }
              @if (e.concerns) {
                <p class="detail">
                  <span class="k">Concerns</span>
                  @if (route(e.concerns); as c) {
                    <a [routerLink]="c" [queryParams]="paramsFor(e.concerns)">{{
                      label(e.concerns)
                    }}</a>
                  } @else {
                    <code>{{ e.concerns }}</code>
                  }
                </p>
              }
              @if (e.correctedBy) {
                <p class="corrected">
                  <span aria-hidden="true">▲ </span>Later corrected by
                  @if (route(e.correctedBy); as c) {
                    <a [routerLink]="c" [queryParams]="paramsFor(e.correctedBy)">{{
                      label(e.correctedBy)
                    }}</a>
                  } @else {
                    <code>{{ e.correctedBy }}</code>
                  }
                </p>
              }
            </div>
          </li>
        }
      </ol>
    } @else {
      <p class="none" data-testid="ci-tl-empty">
        {{ selected().length ? 'No entry in the chosen areas.' : 'Nothing recorded yet.' }}
      </p>
    }
  `,
})
export class CiTimelineComponent {
  readonly timeline = input.required<StrategyTimeline>();
  /**
   * The as-of the timeline was read at (ISO UTC, from the page's `?asOf`): EVERY link out of the timeline keeps it, so a
   * record opens as it stood then; none without one.
   */
  readonly asOf = input<string | null>(null);
  readonly asOfParams = computed<Record<string, string>>(() => {
    const a = this.asOf();
    const params: Record<string, string> = {};
    if (a) params['asOf'] = a;
    return params;
  });
  /** The as-of plus what the record's page needs to open it: an execution route opens its own panel (`routes?id=N`). */
  paramsFor(ref: string | null | undefined): Record<string, string> {
    return { ...this.asOfParams(), ...(refQuery(ref, null) ?? {}) };
  }
  readonly selected = signal<string[]>([]);
  readonly areaText = areaText;
  readonly route = refRoute;
  readonly label = refLabel;
  readonly known = refKnown;
  readonly counts = computed(() => areaCounts(this.timeline().entriesByArea));
  readonly rows = computed(() => filterEntries(this.timeline().entries ?? [], this.selected()));
  readonly total = computed(() => (this.timeline().entries ?? []).length);
  readonly asOfLine = computed(() => {
    const a = this.timeline().asOfUtc;
    return a ? asOfText(a) : 'as of the read (now)';
  });

  stamp(iso: string): string {
    return utcStamp(iso);
  }

  kindText(kind: string): string {
    return kind ? spaced(kind) : 'record';
  }

  /** The area's series colour (an area past the eighth shares the last slot; the name is always written beside it). */
  color(area: string): string {
    const slot = AREA_SLOTS.get(area) ?? 7;
    return `var(--rk-series-${slot + 1})`;
  }

  toggle(area: string): void {
    const cur = this.selected();
    this.selected.set(cur.includes(area) ? cur.filter((a) => a !== area) : [...cur, area]);
  }
}
