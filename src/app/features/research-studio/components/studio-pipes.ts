import { Pipe, type PipeTransform } from '@angular/core';

import { foldLabel, foldNumber, formatUtc, rText } from '../model/studio-format';

/**
 * `{{ t | rsUtc: 'd MMM y, HH:mm' }}` → `16 Dec 2026, 10:55 UTC`. The studio's only date pipe: engine timestamps are
 * UTC (a value without a zone suffix included), rendered in UTC and labelled whenever a time of day is shown
 * (`model/studio-format.ts`). Pass `false` as the second argument only where the zone is already stated (a column
 * headed "(UTC)").
 */
@Pipe({ name: 'rsUtc', standalone: true })
export class StudioUtcPipe implements PipeTransform {
  transform(
    value: string | number | Date | null | undefined,
    format = 'd MMM y, HH:mm',
    label?: boolean,
  ): string {
    return formatUtc(value, format, label);
  }
}

/** `{{ index | rsFold }}` → `Fold 1` for engine index 0; `{{ index | rsFold: 'n' }}` → `1`. */
@Pipe({ name: 'rsFold', standalone: true })
export class StudioFoldPipe implements PipeTransform {
  transform(index: number | null | undefined, form: 'label' | 'n' = 'label'): string {
    if (form === 'n')
      return index == null || !Number.isFinite(index) ? '—' : String(foldNumber(index));
    return foldLabel(index);
  }
}

/** `{{ v | rsR }}` → `+2.00 R`; `{{ v | rsR: 3 }}` → `+2.000 R`. */
@Pipe({ name: 'rsR', standalone: true })
export class StudioRPipe implements PipeTransform {
  transform(value: number | null | undefined, digits = 2): string {
    return rText(value, digits);
  }
}
