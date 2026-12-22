import { Injectable, signal } from '@angular/core';

import { appStorage } from '@core/storage/app-storage';

import { EI_UNITS_KEY, unitOf, type EiUnit } from '../model/execution-view';

/**
 * The area-wide Units choice (pips | R | price, default pips), kept per person and organisation in `appStorage`. Every
 * SX-5 page reads it; the shell owns the control. A unit the engine did not send for a record falls back to price units
 * on that record and says so.
 */
@Injectable({ providedIn: 'root' })
export class ExecutionPrefsService {
  readonly units = signal<EiUnit>(this.read());

  setUnits(u: EiUnit): void {
    this.units.set(u);
    try {
      appStorage.setItem(EI_UNITS_KEY, u);
    } catch {
      /* storage blocked: the choice lasts for this page only */
    }
  }

  private read(): EiUnit {
    try {
      return unitOf(appStorage.getItem(EI_UNITS_KEY));
    } catch {
      return 'pips';
    }
  }
}
