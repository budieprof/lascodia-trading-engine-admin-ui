import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import type { FoldWindow } from '../../research-studio.types';
import { foldTimeline } from '../../model/studio-charts';
import { StudioFoldPipe, StudioUtcPipe } from '../studio-pipes';

/**
 * The validation plan as a timeline (plan §1 "fold timeline"): fit, calibration and test bands per fold, the
 * reserved holdout and the development cutoff, over the dataset range — with the same plan as a table for
 * screen readers and 200% zoom. Band kinds carry a pattern as well as a colour. Clicking a fold selects it.
 */
@Component({
  selector: 'app-rs-fold-timeline',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, StudioFoldPipe],
  template: `
    @if (timeline(); as tl) {
      <figure class="tl" [attr.aria-describedby]="tableId">
        <figcaption class="cap">
          Folds over {{ tl.fromUtc | rsUtc: 'd MMM y' }} – {{ tl.toUtc | rsUtc: 'd MMM y' }};
          development data ends {{ tl.cutoffUtc | rsUtc: 'd MMM y' }}.
        </figcaption>
        <div class="legend" aria-hidden="true">
          <span class="key fit"></span>fit <span class="key calibration"></span>calibration
          <span class="key test"></span>test <span class="key holdout"></span>holdout (sealed)
        </div>
        <div class="rows" aria-hidden="true">
          @for (r of tl.rows; track r.label) {
            <div class="row" [class.sel]="r.fold !== null && r.fold === selected()">
              <button
                type="button"
                class="lab"
                tabindex="-1"
                (click)="r.fold !== null && foldSelected.emit(r.fold)"
              >
                {{ r.label }}
              </button>
              <div class="track">
                @for (s of r.segments; track s.kind) {
                  <span
                    [class]="'seg ' + s.kind"
                    [style.left.%]="s.leftPct"
                    [style.width.%]="s.widthPct"
                    [title]="
                      s.kind +
                      ': ' +
                      (s.fromUtc | rsUtc: 'd MMM y') +
                      ' – ' +
                      (s.toUtc | rsUtc: 'd MMM y')
                    "
                  ></span>
                }
                <span class="cutoff" [style.left.%]="tl.cutoffPct"></span>
              </div>
            </div>
          }
          <div class="row ticks">
            <span class="lab"></span>
            <div class="track">
              @for (t of tl.ticks; track t.label) {
                <span class="tick" [style.left.%]="t.leftPct">{{ t.label }}</span>
              }
            </div>
          </div>
        </div>
      </figure>
      <details class="tab" [open]="showTable()">
        <summary>Fold plan as a table</summary>
        <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Fold plan table">
          <table class="tbl" [id]="tableId">
            <caption class="sr-only">
              Validation folds: fit, calibration and test windows (UTC)
            </caption>
            <thead>
              <tr>
                <th scope="col">Fold</th>
                <th scope="col">Fit</th>
                <th scope="col">Calibration</th>
                <th scope="col">Test</th>
                <th scope="col"></th>
              </tr>
            </thead>
            <tbody>
              @for (f of folds(); track f.index) {
                <tr [class.sel]="f.index === selected()">
                  <th scope="row">{{ f.index | rsFold: 'n' }}</th>
                  <td>
                    {{ f.fitStartUtc | rsUtc: 'd MMM y' }} –
                    {{ f.calibrationStartUtc | rsUtc: 'd MMM y' }}
                  </td>
                  <td>
                    {{ f.calibrationStartUtc | rsUtc: 'd MMM y' }} –
                    {{ f.testStartUtc | rsUtc: 'd MMM y' }}
                  </td>
                  <td>
                    {{ f.testStartUtc | rsUtc: 'd MMM y' }} –
                    {{ f.testEndUtc | rsUtc: 'd MMM y' }}
                  </td>
                  <td>
                    <button
                      type="button"
                      class="link"
                      (click)="foldSelected.emit(f.index)"
                      [attr.aria-pressed]="f.index === selected()"
                    >
                      Select
                    </button>
                  </td>
                </tr>
              }
              @if (holdoutFromUtc(); as h) {
                <tr>
                  <th scope="row">Holdout</th>
                  <td colspan="3">
                    {{ h | rsUtc: 'd MMM y' }} – {{ toUtc() | rsUtc: 'd MMM y' }} (never read during
                    development)
                  </td>
                  <td></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </details>
    } @else {
      <p class="muted">
        The fold plan appears once the dataset range and validation settings are valid.
      </p>
    }
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .tl {
        margin: 0;
      }
      .cap {
        font-size: 0.8rem;
        color: var(--text-tertiary);
        margin-bottom: 4px;
      }
      .legend {
        font-size: 0.75rem;
        display: flex;
        gap: 6px;
        align-items: center;
        flex-wrap: wrap;
        margin-bottom: 4px;
      }
      .key {
        display: inline-block;
        width: 14px;
        height: 9px;
        border-radius: 2px;
        margin-left: 6px;
      }
      .rows {
        display: grid;
        gap: 3px;
      }
      .row {
        display: grid;
        grid-template-columns: 4.5rem 1fr;
        align-items: center;
        gap: 6px;
      }
      .row.sel .lab {
        font-weight: 700;
      }
      .lab {
        font-size: 0.75rem;
        text-align: right;
        background: none;
        border: none;
        color: inherit;
        cursor: pointer;
        padding: 0;
      }
      .track {
        position: relative;
        height: 12px;
        background: color-mix(in srgb, var(--border) 50%, transparent);
        border-radius: 3px;
      }
      .ticks .track {
        background: none;
        height: 14px;
      }
      .seg {
        position: absolute;
        top: 0;
        bottom: 0;
        border-radius: 2px;
      }
      .fit,
      .seg.fit {
        background: color-mix(in srgb, var(--accent, #0071e3) 55%, transparent);
      }
      .calibration,
      .seg.calibration {
        background: repeating-linear-gradient(
          45deg,
          #a855f7 0 3px,
          color-mix(in srgb, #a855f7 45%, transparent) 3px 6px
        );
      }
      .test,
      .seg.test {
        background: #16a34a;
      }
      .holdout,
      .seg.holdout {
        background: repeating-linear-gradient(
          -45deg,
          #f59e0b 0 3px,
          color-mix(in srgb, #f59e0b 35%, transparent) 3px 6px
        );
      }
      .cutoff {
        position: absolute;
        top: -2px;
        bottom: -2px;
        width: 2px;
        background: var(--loss, #dc2626);
      }
      .tick {
        position: absolute;
        font-size: 0.68rem;
        color: var(--text-tertiary);
        transform: translateX(-50%);
      }
      .tab summary {
        cursor: pointer;
        font-size: 0.8rem;
        margin-top: 6px;
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.8rem;
        margin-top: 4px;
      }
      .tbl th,
      .tbl td {
        text-align: left;
        padding: 3px 6px;
        border-bottom: 1px solid var(--border);
      }
      .tbl tr.sel {
        background: color-mix(in srgb, var(--accent, #0071e3) 10%, transparent);
      }
      .link {
        background: none;
        border: none;
        color: var(--accent, #0071e3);
        cursor: pointer;
        padding: 0;
        font-size: 0.8rem;
      }
      .muted {
        color: var(--text-tertiary);
        font-size: 0.85rem;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
    `,
  ],
})
export class FoldTimelineComponent {
  private static seq = 0;
  readonly tableId = `rs-folds-${++FoldTimelineComponent.seq}`;

  readonly fromUtc = input<string | null>(null);
  readonly toUtc = input<string | null>(null);
  readonly folds = input<readonly FoldWindow[]>([]);
  readonly holdoutFromUtc = input<string | null>(null);
  readonly selected = input<number | null>(null);
  readonly showTable = input(false);
  readonly foldSelected = output<number>();

  readonly timeline = computed(() => {
    const f = this.fromUtc();
    const t = this.toUtc();
    return f && t ? foldTimeline(f, t, this.folds(), this.holdoutFromUtc()) : null;
  });
}
