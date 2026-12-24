import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';

import { RK_TONES, type RkState, type RkTone } from './rk-states';

/**
 * A state / evidence / provenance chip (docs/design/research-ui-kit.md §5–6). Glyph + word, a tint of the tone, never
 * colour alone. `kind`:
 *  - `state`  — a tone and a label (verdict, stage, health, met/open/external, visibility link state);
 *  - `fact`   — a quiet key · value pair (provenance: source, version, sha, as-of), monospace when `mono`;
 *  - `count`  — a number badge after a heading ("3 open").
 * With `route`, the chip is a link (to the record it names). The accessible name always contains the visible text.
 */
@Component({
  selector: 'rk-chip',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, NgTemplateOutlet],
  template: `
    <ng-template #body>
      @if (showGlyph()) {
        <span class="g" aria-hidden="true">{{ glyph() }}</span>
      }
      @if (key()) {
        <span class="k">{{ key() }}</span>
      }
      <span class="v" [class.mono]="mono()">{{ text() }}</span>
      @if (toneWord()) {
        <span class="sr-only"> ({{ toneWord() }})</span>
      }
    </ng-template>
    @if (route()) {
      <a
        [class]="classes()"
        [routerLink]="route()"
        [queryParams]="queryParams()"
        [attr.title]="title()"
        [attr.data-testid]="testId()"
        ><ng-container [ngTemplateOutlet]="body"
      /></a>
    } @else {
      <span [class]="classes()" [attr.title]="title()" [attr.data-testid]="testId()"
        ><ng-container [ngTemplateOutlet]="body"
      /></span>
    }
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        max-width: 100%;
        vertical-align: middle;
      }
      .chip {
        --c: var(--rk-tone-neutral, #636366);
        display: inline-flex;
        align-items: center;
        /* Kit v4 policy: one fixed 5 px between glyph, key and word, none between wrapped lines. */
        column-gap: 5px;
        row-gap: 0;
        max-width: 100%;
        min-height: 20px;
        padding: 1px 8px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 600;
        line-height: 1.4;
        /* No clipped text (§6.4): a chip stays on one line while it fits and wraps rather than cut its words. */
        white-space: normal;
        color: var(--c);
        background: color-mix(in srgb, var(--c) var(--rk-tint, 11%), transparent);
        border: 1px solid color-mix(in srgb, var(--c) 26%, transparent);
        text-decoration: none;
      }
      a.chip:hover {
        border-color: var(--c);
      }
      a.chip:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      /* The glyph keeps its own box and never leaves its word (a wrapping chip moves both). */
      .g {
        flex: none;
        width: 8px;
        text-align: center;
        font-size: 8px;
        line-height: 1;
      }
      .v {
        /* Wrap between words only — a chip never breaks a word into letters. */
        overflow-wrap: normal;
        word-break: normal;
      }
      .k {
        font-weight: 500;
        color: var(--text-secondary);
      }
      .mono {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-weight: 500;
        font-size: 11px;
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
      .t-neutral {
        --c: var(--rk-tone-neutral);
      }
      .t-external {
        --c: var(--rk-tone-external);
      }
      .t-accent {
        --c: var(--rk-tone-accent);
      }
      .t-off {
        --c: var(--rk-tone-off, var(--tone-grey));
        background: repeating-linear-gradient(
          135deg,
          color-mix(in srgb, var(--c) 10%, transparent) 0 4px,
          transparent 4px 8px
        );
      }
      .t-hidden {
        --c: var(--rk-tone-hidden);
        background: transparent;
        border-style: dashed;
        font-weight: 500;
      }
      /* Provenance facts are quiet: no tint, hairline only, secondary ink. */
      .kind-fact {
        color: var(--text-primary);
        background: var(--rk-surface-sunken, transparent);
        border-color: var(--rk-hairline, var(--border));
        font-weight: 500;
      }
      .kind-count {
        min-width: 20px;
        justify-content: center;
        padding: 0 6px;
        font-variant-numeric: tabular-nums;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
      }
      .size-sm {
        font-size: 10.5px;
        min-height: 18px;
        padding: 0 6px;
      }
    `,
  ],
})
export class RkChipComponent {
  /** A resolved state (from `rk-states.ts`), or give `tone` + `label`. */
  readonly state = input<RkState | null>(null);
  readonly tone = input<RkTone>('neutral');
  readonly label = input<string | number | null>(null);
  readonly kind = input<'state' | 'fact' | 'count'>('state');
  /** The key of a `fact` chip ("sha", "v", "source", "as of"). */
  readonly key = input<string | null>(null);
  readonly mono = input(false);
  readonly size = input<'md' | 'sm'>('md');
  /** A tooltip: the state's hint, a full sha, the full timestamp. */
  readonly hint = input<string | null>(null);
  readonly route = input<string | readonly (string | number)[] | null>(null);
  /** Kit v3: query parameters kept on the link (`?asOf`, filters, `?version=`). */
  readonly queryParams = input<Record<string, string | number | boolean | null> | null>(null);
  /** Kit v3: a test id on the chip itself. */
  readonly testId = input<string | null>(null);
  /** Kit v3: words to show instead of the state's own label (the tone, glyph and hint still come from the state). */
  readonly customLabel = input<string | null>(null);

  readonly resolvedTone = computed<RkTone>(() => this.state()?.tone ?? this.tone());
  readonly text = computed(() =>
    String(this.customLabel() ?? this.state()?.label ?? this.label() ?? '—'),
  );
  readonly glyph = computed(() => RK_TONES[this.resolvedTone()].glyph);
  readonly showGlyph = computed(() => this.kind() === 'state');
  readonly title = computed(() => this.hint() ?? this.state()?.hint ?? null);
  readonly classes = computed(
    () => `chip t-${this.resolvedTone()} kind-${this.kind()} size-${this.size()}`,
  );
  /** The tone word a screen reader hears after a state's label ("Stale (attention)"): visible text stays first. */
  readonly toneWord = computed(() =>
    this.kind() === 'state' ? RK_TONES[this.resolvedTone()].aria : null,
  );
}
