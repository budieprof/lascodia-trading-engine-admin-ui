import { Injectable, computed, inject, signal } from '@angular/core';

import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import type { CampaignReport, CampaignView } from '../types/sd.types';
import { SdApiService } from './sd-api.service';

/**
 * One campaign's shared reads, provided by the campaign page so its tabs never fetch the view twice: the `CampaignView`
 * (`GET campaigns/{id}`) and the report (`GET campaigns/{id}/report`, read by Result and Forecast on first use).
 */
@Injectable()
export class SdCampaignContext {
  private readonly api = inject(SdApiService);

  readonly id = signal(0);
  readonly state = signal<PanelState<CampaignView>>(LOADING);
  readonly view = computed(() => this.state().data);
  readonly readAt = signal<string | null>(null);

  readonly report = signal<PanelState<CampaignReport> | null>(null);
  readonly reportReadAt = signal<string | null>(null);

  load(): void {
    const id = this.id();
    if (!id) return;
    this.state.update((s) => (s.data ? s : LOADING));
    this.api.campaign(id).subscribe({
      next: (r) => {
        this.state.set(envelopeState(r, 'The engine refused to read the campaign.', () => false));
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => this.state.set(failureState(e, 'The campaign could not be read.')),
    });
  }

  /** Reads the report once (or again with `force`). */
  loadReport(force = false): void {
    const id = this.id();
    if (!id || (!force && this.report())) return;
    this.report.update((s) => (s?.data ? s : LOADING));
    this.api.report(id).subscribe({
      next: (r) => {
        this.report.set(envelopeState(r, 'The engine refused to read the report.', () => false));
        this.reportReadAt.set(new Date().toISOString());
      },
      error: (e) => this.report.set(failureState(e, 'The report could not be read.')),
    });
  }
}
