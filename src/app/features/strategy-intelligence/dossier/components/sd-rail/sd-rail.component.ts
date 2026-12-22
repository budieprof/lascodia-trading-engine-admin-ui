import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { RK_TONES, RkSectionComponent, type RkTone } from '@shared/components/research-kit';

/** One related record: a link (with the as-of it carries) or, without a route, words saying why there is none. */
export interface SdRelated {
  readonly kind: string;
  readonly label: string;
  readonly route?: readonly (string | number)[] | null;
  readonly query?: Record<string, string | number> | null;
  readonly testId?: string;
}

export interface SdHint {
  readonly tone: RkTone;
  readonly text: string;
}

/**
 * The detail rail (kit §3): Related records → What this means (≤ 3 hints, read from the record on screen only) →
 * Provenance (projected chips).
 */
@Component({
  selector: 'app-sd-rail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkSectionComponent],
  styleUrls: ['../../styles/sd.scss'],
  template: `
    <rk-section title="Related records" [count]="related().length" countNoun="records">
      <ul class="sd-links" [attr.data-testid]="testId()">
        @for (l of related(); track l.kind + l.label) {
          <li>
            <span class="k">{{ l.kind }}</span>
            @if (l.route) {
              <a
                [routerLink]="l.route"
                [queryParams]="l.query ?? null"
                [attr.data-testid]="l.testId ?? null"
                >{{ l.label }}</a
              >
            } @else {
              <span class="none" [attr.data-testid]="l.testId ?? null">{{ l.label }}</span>
            }
          </li>
        }
      </ul>
    </rk-section>
    @if (hints().length) {
      <rk-section title="What this means" hint="Read from this record only.">
        <ul class="sd-hints">
          @for (h of hints(); track $index) {
            <li [class]="'t-' + h.tone">
              <span class="g" aria-hidden="true">{{ glyph(h.tone) }}</span><span>{{ h.text }}</span>
            </li>
          }
        </ul>
      </rk-section>
    }
    <rk-section title="Provenance">
      <div class="sd-prov"><ng-content /></div>
    </rk-section>
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
    `,
  ],
})
export class SdRailComponent {
  readonly related = input<readonly SdRelated[]>([]);
  readonly hints = input<readonly SdHint[]>([]);
  readonly testId = input<string | null>(null);

  glyph(t: RkTone): string {
    return RK_TONES[t].glyph;
  }
}
