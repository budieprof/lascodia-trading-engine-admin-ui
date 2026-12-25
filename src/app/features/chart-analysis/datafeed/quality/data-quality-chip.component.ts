import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import { TONE_GLYPH, TONE_WORD, type DataQuality, type QualityTone } from './data-quality';

/**
 * The chart's data-quality chip (roadmap C26): one glyph + word for the worst state ("Data OK", "Feed stale +1",
 * "Data: 2 unknown"), and on click a details popover with every row of the {@link DataQuality} model — feed, session,
 * quote age, missing intervals, stale or backfilled, time zone, precision, units, volume, time axis, scripts.
 *
 * Display only: no request, no trading control (NFR-CH01). The popover is non-modal (`appModalA11y`, no trap):
 * focus moves in, Escape closes it and focus returns to the chip.
 */
@Component({
  selector: 'app-data-quality-chip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalA11yDirective],
  template: `
    @if (quality(); as q) {
      <span class="wrap">
        <button
          type="button"
          class="chip"
          [attr.data-tone]="q.tone"
          [attr.aria-expanded]="open()"
          aria-haspopup="dialog"
          [attr.aria-label]="q.ariaLabel"
          data-testid="data-quality-chip"
          (click)="toggle()"
        >
          <span class="glyph" aria-hidden="true">{{ glyph(q.tone) }}</span>
          {{ q.chipText }}
        </button>
        @if (open()) {
          <div
            class="pop"
            role="dialog"
            [attr.aria-label]="'Data quality of ' + q.symbol"
            appModalA11y
            [appModalA11yTrap]="false"
            (dismiss)="close()"
            data-testid="data-quality-details"
          >
            <div class="head">
              <span class="title">Data quality · {{ q.symbol }}</span>
              <button
                type="button"
                class="x"
                aria-label="Close data quality"
                data-autofocus
                (click)="close()"
              >
                ×
              </button>
            </div>
            <dl>
              @for (row of q.rows; track row.id) {
                <div class="row" [attr.data-row]="row.id" [attr.data-tone]="row.tone">
                  <dt>{{ row.label }}</dt>
                  <dd>
                    <span class="value"
                      ><span class="glyph" aria-hidden="true">{{ glyph(row.tone) }}</span
                      >{{ row.value
                      }}<span class="sr">{{ ' (' + toneWord(row.tone) + ')' }}</span></span
                    >
                    @if (row.detail) {
                      <span class="detail">{{ row.detail }}</span>
                    }
                    @if (row.items?.length) {
                      <ul>
                        @for (item of row.items; track $index) {
                          <li>{{ item }}</li>
                        }
                      </ul>
                    }
                  </dd>
                </div>
              }
            </dl>
          </div>
        }
      </span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      position: relative;
      pointer-events: auto;
    }
    .wrap {
      position: relative;
      display: inline-flex;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font: inherit;
      font-size: 10px;
      line-height: 1.4;
      padding: 0 5px;
      border-radius: 3px;
      border: 1px solid var(--border, rgba(120, 123, 134, 0.35));
      background: transparent;
      color: var(--text-muted, #787b86);
      cursor: pointer;
      white-space: nowrap;
    }
    .chip:focus-visible,
    .x:focus-visible {
      outline: 2px solid var(--accent, #2962ff);
      outline-offset: 2px;
    }
    [data-tone='ok'] .glyph,
    .chip[data-tone='ok'] .glyph {
      color: #26a69a;
    }
    [data-tone='warn'] .glyph,
    .chip[data-tone='warn'] {
      color: var(--tone-amber, #ffa726);
    }
    .chip[data-tone='warn'] {
      border-color: currentColor;
    }
    [data-tone='bad'] .glyph,
    .chip[data-tone='bad'] {
      color: var(--tone-red, #ef4444);
    }
    .chip[data-tone='bad'] {
      border-color: currentColor;
    }
    [data-tone='info'] .glyph {
      color: var(--accent, #2962ff);
    }
    .pop {
      position: absolute;
      top: calc(100% + 4px);
      left: 0;
      z-index: 30;
      width: 340px;
      max-height: 60vh;
      overflow: auto;
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid var(--border, rgba(120, 123, 134, 0.35));
      background: var(--bg-elevated, var(--bg-primary, #fff));
      color: var(--text-primary, #131722);
      box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18);
      font-size: 11px;
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 6px;
    }
    .title {
      font-weight: 600;
    }
    .x {
      border: 0;
      background: transparent;
      color: inherit;
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
      padding: 0 4px;
    }
    dl {
      margin: 0;
    }
    .row {
      display: grid;
      grid-template-columns: 104px 1fr;
      gap: 6px;
      padding: 4px 0;
      border-top: 1px solid var(--border, rgba(120, 123, 134, 0.2));
    }
    dt {
      color: var(--text-muted, #787b86);
    }
    dd {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .value .glyph {
      margin-right: 4px;
    }
    .detail {
      color: var(--text-muted, #787b86);
    }
    ul {
      margin: 2px 0 0;
      padding-left: 14px;
      font-variant-numeric: tabular-nums;
    }
    .sr {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class DataQualityChipComponent {
  /** The chart's {@link DataQuality}; null shows nothing. */
  readonly quality = input<DataQuality | null>(null);

  readonly open = signal(false);
  /** Rows the popover lists (for tests and the host's own use). */
  readonly rowCount = computed(() => this.quality()?.rows.length ?? 0);

  toggle(): void {
    this.open.update((v) => !v);
  }

  close(): void {
    this.open.set(false);
  }

  glyph(tone: QualityTone): string {
    return TONE_GLYPH[tone];
  }

  toneWord(tone: QualityTone): string {
    return TONE_WORD[tone];
  }
}
