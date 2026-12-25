import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';

import { RkChipComponent, utcStamp } from '@shared/components/research-kit';

import {
  EI_UNITS,
  unitLabel,
  venueWord,
  type EiUnit,
  type EiVenue,
} from '../../model/execution-view';
import { ExecutionPrefsService } from '../../services/execution-prefs.service';

export interface EiOption {
  readonly value: string;
  readonly label: string;
}

const SEG_STYLES = `
  :host { display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap; }
  .lbl { font-size: 11px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-secondary); }
  .seg { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 2px; border: 1px solid var(--rk-hairline, var(--border));
    border-radius: 8px; background: var(--rk-surface-sunken, var(--bg-secondary)); }
  .seg button { min-height: 24px; padding: 0 9px; border: 0; border-radius: 6px; background: transparent; font: inherit;
    font-size: 12px; color: var(--text-secondary); cursor: pointer; }
  .seg button:hover { color: var(--text-primary); background: var(--rk-surface-hover, var(--bg-tertiary)); }
  .seg button.on { color: var(--text-primary); background: var(--rk-surface, var(--bg-primary)); font-weight: 600;
    box-shadow: 0 0 0 1px var(--rk-hairline, var(--border)); }
  .seg button:focus-visible { outline: 2px solid var(--rk-focus, var(--accent)); outline-offset: 1px; }
`;

/**
 * A segmented control (kit §3 toolbars): one pressed button per option, a labelled group. Clicking an option emits it
 * at once (the page decides whether that re-reads). Each option button carries `<testId>-<value>`.
 */
@Component({
  selector: 'ei-segmented',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [SEG_STYLES],
  template: `
    @if (visibleLabel()) {
      <span class="lbl" aria-hidden="true">{{ label() }}</span>
    }
    <div class="seg" role="group" [attr.aria-label]="label()" [attr.data-testid]="testId()">
      @for (o of options(); track o.value) {
        <button
          type="button"
          [class.on]="o.value === value()"
          [attr.aria-pressed]="o.value === value()"
          [attr.data-testid]="testId() ? testId() + '-' + o.value : null"
          (click)="changed.emit(o.value)"
        >
          {{ o.label }}
        </button>
      }
    </div>
  `,
})
export class EiSegmentedComponent {
  readonly options = input.required<readonly EiOption[]>();
  readonly value = input<string>('');
  /** The group's accessible name (and the visible caption when `visibleLabel`). */
  readonly label = input.required<string>();
  readonly visibleLabel = input(true);
  readonly testId = input<string | null>(null);
  readonly changed = output<string>();
}

/** The area-wide Units control: pips | R | price (default pips), remembered per person. */
@Component({
  selector: 'ei-units-control',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EiSegmentedComponent],
  template: `
    <ei-segmented
      label="Units"
      [options]="options"
      [value]="prefs.units()"
      testId="ei-units"
      (changed)="prefs.setUnits($any($event))"
    />
  `,
})
export class EiUnitsControlComponent {
  readonly prefs = inject(ExecutionPrefsService);
  readonly options: EiOption[] = EI_UNITS.map((u: EiUnit) => ({ value: u, label: unitLabel(u) }));
}

/** The one paper / live control: Paper | Live | Both (Both left out where the engine judges one venue at a time). */
@Component({
  selector: 'ei-venue-control',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EiSegmentedComponent],
  template: `
    <ei-segmented
      [label]="label()"
      [options]="options()"
      [value]="value()"
      [testId]="testId()"
      (changed)="changed.emit($any($event))"
    />
  `,
})
export class EiVenueControlComponent {
  readonly value = input<EiVenue>('both');
  readonly allowBoth = input(true);
  readonly label = input('Venue');
  readonly testId = input<string | null>(null);
  readonly changed = output<EiVenue>();
  readonly options = computed<EiOption[]>(() => [
    { value: 'paper', label: 'Paper' },
    { value: 'live', label: 'Live' },
    ...(this.allowBoth() ? [{ value: 'both', label: 'Both' }] : []),
  ]);
  readonly word = venueWord;
}

/** "Viewing as known at …" (warn) with Back to now — shown whenever `?asOf=` is set. */
@Component({
  selector: 'ei-as-of',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkChipComponent],
  styles: [
    `
      :host {
        display: block;
      }
      p {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin: 0;
        font-size: 12px;
      }
    `,
  ],
  template: `
    @if (asOf()) {
      <p role="status" [attr.data-testid]="testId()">
        <rk-chip tone="warn" [label]="'Viewing as known at ' + stamp(asOf())" />
        <button type="button" class="btn btn-sm" (click)="back.emit()">Back to now</button>
      </p>
    }
  `,
})
export class EiAsOfComponent {
  readonly asOf = input<string | null>(null);
  readonly testId = input<string | null>('ei-asof-chip');
  readonly back = output<void>();
  stamp(v: string | null): string {
    return utcStamp(v);
  }
}
