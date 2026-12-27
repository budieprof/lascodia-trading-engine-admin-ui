import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import type { ExportReview } from './export-review';
import { IMAGE_FILL_LIMIT } from './export-image';

@Component({
  selector: 'app-chart-export-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalA11yDirective],
  host: {
    '(keydown)': '$event.stopPropagation()',
    '(pointerdown)': '$event.stopPropagation()',
    '(click)': '$event.stopPropagation()',
    '(contextmenu)': '$event.preventDefault(); $event.stopPropagation()',
  },
  template: `
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby="chart-export-title"
      appModalA11y
      (dismiss)="review().cancel()"
      data-testid="chart-export"
    >
      <header>
        <h2 id="chart-export-title">Chart export preview</h2>
        <button class="btn btn-sm" type="button" data-autofocus (click)="review().cancel()"
          >Cancel</button
        >
      </header>
      @if (review().preview(); as doc) {
        @let csv = doc.target === 'csv';
        @let opts = doc.options;
        <div class="body">
          <p role="status"
            >{{ doc.context.symbol }} · {{ doc.context.interval }} · {{ doc.context.source }} ·
            {{ doc.context.zone }} · {{ doc.bars }} {{ csv ? 'loaded' : 'visible' }} bars ·
            {{
              doc.context.cut.basis === 'live'
                ? 'Live, no cutoff'
                : 'Replay · ' +
                  doc.context.cut.basis +
                  ' · before ' +
                  cutoff(doc.context.cut.until) +
                  ' UTC'
            }}</p
          >
          @if (csv) {
            <pre tabindex="0" role="region" aria-label="CSV file contents">{{ doc.content }}</pre>
          } @else {
            <img
              [src]="doc.content"
              draggable="false"
              [alt]="
                doc.context.symbol +
                ' price chart with ' +
                doc.bars +
                ' plotted bars. Times in UTC.'
              "
            />
          }
          <fieldset [attr.aria-disabled]="review().pending()">
            <legend>Include in this {{ csv ? 'file' : 'image' }}</legend>
            @if (doc.fills) {
              <label
                ><input
                  type="checkbox"
                  [checked]="opts.fills"
                  (click)="review().change(doc, 'fills', $event)"
                />
                Visible fills ({{ doc.fills }})</label
              >
              @if (opts.fills) {
                <div class="details">
                  <label
                    ><input
                      type="checkbox"
                      [checked]="opts.accounts"
                      (click)="review().change(doc, 'accounts', $event)"
                    />Account IDs</label
                  >
                  <label
                    ><input
                      type="checkbox"
                      [checked]="opts.sizes"
                      (click)="review().change(doc, 'sizes', $event)"
                    />Position sizes</label
                  >
                  <label
                    ><input
                      type="checkbox"
                      [checked]="opts.money"
                      (click)="review().change(doc, 'money', $event)"
                    />Money amounts</label
                  >
                  <label
                    ><input
                      type="checkbox"
                      [checked]="opts.notes"
                      [disabled]="!opts.accounts || !opts.sizes || !opts.money"
                      (click)="review().change(doc, 'notes', $event)"
                    />Exit notes</label
                  >
                </div>
                <p
                  >Exit notes may repeat private details. Enable all three fields to include the
                  recorded exit reason.</p
                >
                @if (!csv && doc.fills > limit) {
                  <p
                    >The image lists the latest {{ limit }} of {{ doc.fills }} visible fills. CSV
                    includes all visible fills.</p
                  >
                }
              }
            } @else {
              <p>No visible fills are available for export.</p>
            }
            @if (csv && doc.hasScripts) {
              <label
                ><input
                  type="checkbox"
                  [checked]="opts.scripts"
                  (click)="review().change(doc, 'scripts', $event)"
                />
                Visible Pine plots (raw numbers, which may contain private values)</label
              >
            }
          </fieldset>
          <p>{{
            csv
              ? 'CSV includes UTC timestamps, prices, volume and visible study values. Empty cells mean unavailable or inapplicable.'
              : 'The image uses candles for the plotted prices in view. Studies and Pine layers are excluded.'
          }}</p>
          <p
            >Live exposure, orders, drawings, script text, timelines, hidden or unavailable records
            and data beyond the replay cutoff stay out. Fills cover only visible closed, paper or
            replay markers.</p
          >
          @if (notice()) {
            <p>{{ notice() }}</p>
          }
        </div>
        <footer>
          <span>{{ doc.target === 'copy' ? 'PNG image' : doc.name }}</span>
          <button
            type="button"
            class="btn btn-sm btn-primary"
            [attr.aria-disabled]="review().pending()"
            (click)="review().confirm(doc)"
          >
            {{
              review().pending()
                ? 'Checking visible fills…'
                : doc.target === 'copy'
                  ? 'Copy image'
                  : csv
                    ? 'Download CSV'
                    : 'Download PNG'
            }}
          </button>
        </footer>
      } @else {
        <p class="body" role="alert"
          >Chart data or access changed. Close this dialog and open a new preview.</p
        >
      }
    </section>
  `,
  styles: [
    `
      :host {
        position: fixed;
        inset: 0;
        z-index: 1100;
        display: grid;
        place-items: center;
        background: rgb(0 0 0 / 48%);
      }
      section {
        width: min(800px, calc(100vw - 24px));
        max-height: calc(100dvh - 24px);
        display: flex;
        flex-direction: column;
        border-radius: 10px;
        background: var(--tv-raised, var(--rk-surface));
        color: var(--tv-ink, var(--text-primary));
        box-shadow: 0 12px 40px rgb(0 0 0 / 30%);
        font-size: 13px;
        line-height: 1.5;
        overflow-wrap: anywhere;
      }
      header,
      footer,
      .details {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px 18px;
      }
      header,
      footer {
        justify-content: space-between;
        padding: 12px 16px;
      }
      h2 {
        font-size: 16px;
        font-weight: 600;
        margin: 0;
      }
      .body {
        padding: 0 16px;
        overflow: auto;
        overscroll-behavior: contain;
      }
      p {
        margin: 6px 0 10px;
      }
      pre,
      img {
        display: block;
        width: 100%;
        border-radius: 4px;
        margin: 0 0 12px;
      }
      pre {
        max-height: 32dvh;
        min-height: 96px;
        overflow: auto;
        white-space: pre;
        padding: 10px;
        box-sizing: border-box;
        background: var(--tv-bg, var(--rk-surface));
        color: inherit;
        font: 12px/1.6 monospace;
      }
      fieldset {
        border: 1px solid var(--tv-line, var(--rk-hairline-strong));
        padding: 6px 12px;
        margin: 0 0 10px;
        min-width: 0;
        border-radius: 6px;
      }
      legend {
        font-size: 13px;
        font-weight: 600;
        float: none;
        width: auto;
        padding: 0 4px;
        margin: 0;
      }
      label {
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 34px;
        cursor: pointer;
      }
      input {
        width: 16px;
        height: 16px;
        flex: none;
      }
      :focus-visible {
        outline: 2px solid var(--rk-focus, var(--tv-ink));
        outline-offset: 2px;
      }
    `,
  ],
})
export class ExportPreviewComponent {
  readonly review = input.required<ExportReview>();
  readonly notice = input('');
  protected readonly limit = IMAGE_FILL_LIMIT;
  protected cutoff(ms: number): string {
    return new Date(ms).toISOString().replace('T', ' ').replace('Z', '');
  }
}
