import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import {
  RK_TONES,
  RkChipComponent,
  RkSectionComponent,
  type RkTone,
} from '@shared/components/research-kit';

import type { RiRelated } from '../../model/ri-links';

export interface RiHint {
  tone: RkTone;
  text: string;
}

export interface RiProvenance {
  key: string;
  label: string | number;
  mono?: boolean;
}

/**
 * The detail-page rail (research-ui-kit §3 "Rail"): Related records → What this means (≤ 3 hints, most consequential
 * first, read from the record on screen only) → Provenance. Drop it into `rk-page-shell`'s `[rkRail]` slot. The same
 * look as the investigation pilot's rail.
 */
@Component({
  selector: 'app-ri-rail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkChipComponent, RkSectionComponent],
  template: `
    <rk-section title="Related records" [count]="related().length" countNoun="links">
      <ul class="links" [attr.data-testid]="testIdPrefix() + '-links'">
        @for (l of related(); track $index) {
          <li>
            <span class="k">{{ l.kind }}</span>
            <span class="r">
              @if (l.withheld) {
                <rk-chip tone="hidden" size="sm" label="hidden from you or does not exist" />
              } @else if (l.route) {
                <a [routerLink]="l.route" [queryParams]="l.query ?? null">{{ l.label }}</a>
              } @else {
                <span>{{ l.label }}</span>
              }
              @if (l.aside) {
                <span class="aside">{{ l.aside }}</span>
              }
            </span>
          </li>
        } @empty {
          <li class="muted">No related record.</li>
        }
      </ul>
    </rk-section>
    @if (hints().length) {
      <rk-section
        title="What this means"
        hint="Read from this record only; research acts on its own."
        [testId]="testIdPrefix() + '-hints'"
      >
        <ul class="hints">
          @for (h of hints().slice(0, 3); track $index) {
            <li class="hint" [class]="'hint t-' + h.tone">
              <span class="g" aria-hidden="true">{{ glyph(h.tone) }}</span>
              <span>{{ h.text }}</span>
            </li>
          }
        </ul>
      </rk-section>
    }
    @if (provenance().length) {
      <rk-section title="Provenance">
        <div class="prov">
          @for (p of provenance(); track $index) {
            <rk-chip kind="fact" [key]="p.key" [label]="p.label" [mono]="!!p.mono" />
          }
        </div>
      </rk-section>
    }
    <ng-content />
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
      .links,
      .hints {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
      }
      .links li {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 8px;
        padding: 6px 0;
        border-top: 1px solid var(--rk-hairline);
        font-size: 13px;
      }
      .links li:first-child {
        border-top: 0;
      }
      .k {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
        flex: none;
      }
      .r {
        display: inline-flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 4px 6px;
        min-width: 0;
        text-align: right;
        overflow-wrap: anywhere;
      }
      .r a {
        color: var(--accent);
        text-decoration: none;
        font-weight: 600;
      }
      .r a:hover {
        text-decoration: underline;
      }
      .aside {
        color: var(--text-secondary);
        font-size: 12px;
      }
      .muted {
        color: var(--text-secondary);
      }
      .hints {
        gap: 8px;
      }
      .hint {
        display: grid;
        grid-template-columns: 18px minmax(0, 1fr);
        gap: 6px;
        font-size: 12.5px;
        line-height: 1.45;
      }
      .g {
        font-size: 9px;
        line-height: 18px;
        text-align: center;
      }
      .t-ok .g {
        color: var(--rk-tone-ok);
      }
      .t-warn .g {
        color: var(--rk-tone-warn);
      }
      .t-bad .g {
        color: var(--rk-tone-bad);
      }
      .t-info .g,
      .t-accent .g {
        color: var(--rk-tone-info);
      }
      .t-neutral .g,
      .t-hidden .g,
      .t-external .g {
        color: var(--text-secondary);
      }
      .prov {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
    `,
  ],
})
export class RiRailComponent {
  readonly related = input<readonly RiRelated[]>([]);
  readonly hints = input<readonly RiHint[]>([]);
  readonly provenance = input<readonly RiProvenance[]>([]);
  readonly testIdPrefix = input('ri-rail');

  glyph(t: RkTone): string {
    return RK_TONES[t].glyph;
  }
}
