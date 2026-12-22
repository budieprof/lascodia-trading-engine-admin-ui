import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { utc } from '@features/portfolio-intelligence/model/pi-logic';

import { areaCounts, areaText, filterEntries, refRoute } from '../../model/investigation-logic';
import type { StrategyTimeline } from '../../types/investigation.types';

/**
 * The SX-6 stitched timeline (`CrossTimeline`): ONE timeline per strategy (or per investigation's strategy) spanning Studio,
 * memory, Designer, Critic, portfolio, risk, execution and market, each entry a stored record at its own time (never
 * recomputed into the past). What the viewer may not see is COUNTED by the engine (`withheld`) and shown as missing —
 * "hidden from you or does not exist" — never reconstructed. Every area is listed with its count, 0 included.
 */
@Component({
  selector: 'app-ci-timeline',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    @let t = timeline();
    <div
      class="row"
      role="group"
      aria-label="Filter the timeline by area"
      data-testid="ci-tl-areas"
    >
      @for (a of counts(); track a.area) {
        <button
          type="button"
          class="btn btn-sm"
          [class.btn-primary]="selected().includes(a.area)"
          [attr.aria-pressed]="selected().includes(a.area)"
          (click)="toggle(a.area)"
          [attr.data-testid]="'ci-tl-area-' + a.area"
        >
          {{ areaText(a.area) }} · {{ a.count }}
        </button>
      }
      @if (selected().length) {
        <button type="button" class="btn btn-sm" (click)="selected.set([])">All areas</button>
      }
    </div>
    @if (t.withheld.length) {
      <div class="notice notice--warn" role="note" data-testid="ci-tl-withheld">
        <span>
          <strong>Missing from this timeline — hidden from you or does not exist:</strong>
          <ul class="plain">
            @for (w of t.withheld; track w) {
              <li class="small">{{ w }}</li>
            }
          </ul>
        </span>
      </div>
    }
    @if (t.researchInvestigations.length) {
      <p class="small">
        Research investigations stitched in:
        @for (r of t.researchInvestigations; track r) {
          <a
            [routerLink]="['/research-studio/intelligence/investigations', r]"
            [queryParams]="asOfParams()"
            >#{{ r }}</a
          >{{ ' ' }}
        }
      </p>
    }
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Stitched timeline">
        <table class="tbl" data-testid="ci-tl-entries">
          <caption class="sr-only">
            Every record in the order it happened · times in UTC
          </caption>
          <thead>
            <tr>
              <th scope="col">When (UTC)</th>
              <th scope="col">Area</th>
              <th scope="col">What</th>
              <th scope="col">Believed then · corrected by</th>
            </tr>
          </thead>
          <tbody>
            @for (e of rows(); track e.ref + e.atUtc + $index) {
              <tr [attr.data-testid]="'ci-tl-' + e.area + '-' + $index" [attr.data-ref]="e.ref">
                <td class="small">{{ utc(e.atUtc) }}</td>
                <td>
                  <span class="pill">{{ areaText(e.area) }}</span>
                  <span class="small muted">{{ e.kind }}</span>
                </td>
                <td>
                  @if (route(e.ref); as link) {
                    <a [routerLink]="link" [queryParams]="asOfParams()">{{ e.summary }}</a>
                  } @else {
                    {{ e.summary }}
                  }
                  @if (e.concerns) {
                    <div class="small muted">
                      concerns <code>{{ e.concerns }}</code>
                    </div>
                  }
                </td>
                <td class="small">
                  {{ e.believedThen ?? '—' }}
                  @if (e.correctedBy) {
                    <div class="warn">
                      later corrected by <code>{{ e.correctedBy }}</code>
                    </div>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <p class="small" data-testid="ci-tl-empty">
        {{ selected().length ? 'No entry in the chosen areas.' : 'Nothing recorded yet.' }}
      </p>
    }
  `,
})
export class CiTimelineComponent {
  readonly timeline = input.required<StrategyTimeline>();
  /** The as-of the timeline was read at (ISO UTC): every link keeps it, so a record opens as it stood then. */
  readonly asOf = input<string | null>(null);
  readonly asOfParams = computed(() => {
    const a = this.asOf();
    return a ? { asOf: a } : {};
  });
  readonly selected = signal<string[]>([]);
  readonly utc = utc;
  readonly areaText = areaText;
  readonly route = refRoute;
  readonly counts = computed(() => areaCounts(this.timeline().entriesByArea));
  readonly rows = computed(() => filterEntries(this.timeline().entries ?? [], this.selected()));

  toggle(area: string): void {
    const cur = this.selected();
    this.selected.set(cur.includes(area) ? cur.filter((a) => a !== area) : [...cur, area]);
  }
}
