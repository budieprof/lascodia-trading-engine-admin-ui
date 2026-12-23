import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

let nextId = 0;

/**
 * The section card (docs/design/research-ui-kit.md §6.5): a titled card with a count, a one-line "what this is" hint
 * and an inline toolbar on the right of the title row (filters, refresh, export, the section's one action).
 *
 *   <rk-section title="Critic" [count]="3" hint="Objections kept with every disagreement" [level]="3">
 *     <ng-container rkToolbar>…</ng-container>
 *     body
 *     <ng-container rkFooter>…</ng-container>
 *   </rk-section>
 *
 * `flush` drops the body padding (a table that runs edge to edge). `tone` paints a left rule for a section that carries
 * a state (a blocking objection register, a refusal).
 */
@Component({
  selector: 'rk-section',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="card"
      [class.flush]="flush()"
      [class]="toneClass()"
      [attr.aria-labelledby]="headingId"
      [attr.data-testid]="testId()"
      [attr.id]="anchor()"
    >
      <header class="head">
        <div class="titles">
          @switch (level()) {
            @case (2) {
              <h2 class="title" [id]="headingId">{{ title() }}</h2>
            }
            @case (4) {
              <h4 class="title" [id]="headingId">{{ title() }}</h4>
            }
            @default {
              <h3 class="title" [id]="headingId">{{ title() }}</h3>
            }
          }
          @if (count() !== null) {
            <span class="count"
              >{{ count() }}<span class="sr-only"> {{ countNoun() }}</span></span
            >
          }
          <ng-content select="[rkTitleAfter]" />
        </div>
        <div class="toolbar">
          <ng-content select="[rkToolbar]" />
        </div>
        @if (hint()) {
          <p class="hint">{{ hint() }}</p>
        }
      </header>
      <div class="body">
        <ng-content />
      </div>
      <ng-content select="[rkFooter]" />
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .card {
        position: relative;
        scroll-margin-top: 12px;
        background: var(--rk-surface, var(--bg-primary));
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: var(--rk-radius, 10px);
        box-shadow: var(--rk-shadow, none);
        min-width: 0;
      }
      .card.tone-warn,
      .card.tone-bad,
      .card.tone-info,
      .card.tone-ok {
        border-left-width: 3px;
      }
      .tone-warn {
        border-left-color: var(--rk-tone-warn);
      }
      .tone-bad {
        border-left-color: var(--rk-tone-bad);
      }
      .tone-info {
        border-left-color: var(--rk-tone-info);
      }
      .tone-ok {
        border-left-color: var(--rk-tone-ok);
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 4px 12px;
        padding: 10px 14px 8px;
        border-bottom: 1px solid var(--rk-hairline, var(--border));
      }
      .titles {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex-wrap: wrap;
      }
      .title {
        margin: 0;
        font-size: 13.5px;
        font-weight: 650;
        letter-spacing: -0.005em;
        color: var(--text-primary);
      }
      .count {
        min-width: 20px;
        padding: 0 6px;
        border-radius: 999px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        border: 1px solid var(--rk-hairline, var(--border));
        font-size: 11px;
        font-weight: 600;
        text-align: center;
        font-variant-numeric: tabular-nums;
        color: var(--text-secondary);
      }
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }
      .toolbar:empty {
        display: none;
      }
      .hint {
        flex-basis: 100%;
        margin: 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
      }
      .body {
        padding: 12px 14px;
        min-width: 0;
      }
      .flush .body {
        padding: 0;
      }
    `,
  ],
})
export class RkSectionComponent {
  readonly title = input.required<string>();
  readonly hint = input<string | null>(null);
  readonly count = input<number | string | null>(null);
  /** What the count counts, for a screen reader ("3 objections"). */
  readonly countNoun = input('items');
  readonly level = input<2 | 3 | 4>(3);
  readonly flush = input(false);
  readonly tone = input<'warn' | 'bad' | 'info' | 'ok' | null>(null);
  readonly testId = input<string | null>(null);
  /** Kit v3: a stable anchor (`id`) so a link can land on the section (`fragment`, `#critic`). */
  readonly anchor = input<string | null>(null);
  readonly headingId = `rk-section-${++nextId}`;
  readonly toneClass = computed(() => {
    const t = this.tone();
    return `card${this.flush() ? ' flush' : ''}${t ? ` tone-${t}` : ''}`;
  });
}
