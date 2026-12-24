import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { Subject, type Observable } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { LOADING } from '@features/research-studio/model/panel-state';

import {
  labEnvelope,
  labFailure,
  moduleState,
  type LabState,
  type ModuleState,
} from '../model/lab.logic';
import type { LabSettings } from '../types/lab.types';
import { LabApiService } from './lab-api.service';

/** How often a page with live work (Queued / Running) re-reads quietly while visible, and how often "not served" re-probes. */
export const LAB_POLL_MS = 15_000;
export const LAB_REPROBE_MS = 60_000;

/**
 * The laboratory's refresh clock, provided by the area shell. The engine defines no laboratory realtime event yet (plan
 * §5.11 names `alphaLabActivity`; LW-F has not built it), so nothing is added to `REALTIME_EVENTS`: pages showing live
 * work subscribe to `ticks` and re-read quietly every 15 s while the tab is visible; nothing is polled while hidden.
 * When LW-F ships the hub method, this service is where it plugs in (tickle → `ticks`).
 */
@Injectable()
export class LabPollService {
  private readonly doc = inject(DOCUMENT);
  private readonly subject = new Subject<void>();
  readonly ticks: Observable<void> = this.subject.asObservable();

  constructor() {
    const t = setInterval(() => {
      if (this.doc.visibilityState !== 'hidden') this.subject.next();
    }, LAB_POLL_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }
}

/**
 * The area's shared state, provided by the shell: the organisation's switches (`GET settings`), the module state every
 * page leads with (UNAVAILABLE while the engine does not serve the laboratory, OFF while the effective master switch is
 * off — the shipped state —, PAUSED, ON) and the person's lab.* keys. While unavailable it re-probes every minute.
 */
@Injectable()
export class LabContextService {
  private readonly api = inject(LabApiService);
  private readonly auth = inject(AuthService);
  private readonly doc = inject(DOCUMENT);

  readonly settingsState = signal<LabState<LabSettings>>(LOADING);
  readonly settings = computed(() => this.settingsState().data);
  readonly readAt = signal<string | null>(null);
  readonly module = computed<ModuleState>(() => moduleState(this.settingsState()));

  readonly canInvestigate = computed(() => this.auth.hasPermission(Permission.LabInvestigate));
  readonly canAdmin = computed(() => this.auth.hasPermission(Permission.LabAdmin));

  constructor() {
    this.load();
    const t = setInterval(() => {
      if (this.settingsState().status === 'unavailable' && this.doc.visibilityState !== 'hidden')
        this.load();
    }, LAB_REPROBE_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  load(): void {
    this.api.settings().subscribe({
      next: (r) => {
        this.settingsState.set(
          labEnvelope(r, 'laboratory', 'The engine refused to read the switches.', () => false),
        );
        this.readAt.set(new Date().toISOString());
      },
      error: (e) =>
        this.settingsState.set(labFailure(e, 'laboratory', 'The switches could not be read.')),
    });
  }

  adopt(s: LabSettings): void {
    this.settingsState.set({ status: 'ready', data: s, message: null });
    this.readAt.set(new Date().toISOString());
  }
}
