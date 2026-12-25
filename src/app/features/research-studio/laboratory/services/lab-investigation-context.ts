import { Injectable, computed, inject, signal } from '@angular/core';

import { LOADING } from '@features/research-studio/model/panel-state';

import { labEnvelope, labFailure, type LabState } from '../model/lab.logic';
import type { LabInvestigation } from '../types/lab.types';
import { LabApiService } from './lab-api.service';

/**
 * One investigation, shared by its page and its tabs (Decision · Attribution · Trials): provided by the investigation
 * page, which sets the id from the route. `load(quiet)` keeps the shown record while a re-read is in flight; a failed
 * quiet re-read keeps the rows and says so (`stale`).
 */
@Injectable()
export class LabInvestigationContext {
  private readonly api = inject(LabApiService);

  readonly id = signal(0);
  readonly state = signal<LabState<LabInvestigation>>(LOADING);
  readonly investigation = computed(() => this.state().data);
  readonly readAt = signal<string | null>(null);
  readonly stale = signal<string | null>(null);

  load(quiet = false): void {
    const id = this.id();
    if (!id) return;
    if (!quiet) this.state.update((s) => (s.data ? s : LOADING));
    this.api.investigation(id).subscribe({
      next: (r) => {
        const s = labEnvelope(r, 'investigation', 'The engine refused to read the investigation.');
        if (quiet && s.status !== 'ready' && this.state().data) {
          this.stale.set(s.message ?? 'The investigation could not be read again.');
          return;
        }
        this.stale.set(null);
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => {
        const s = labFailure<LabInvestigation>(
          e,
          'investigation',
          'The investigation could not be read.',
        );
        if (quiet && this.state().data) {
          this.stale.set(s.message ?? 'The investigation could not be read again.');
          return;
        }
        this.state.set(s);
      },
    });
  }
}
