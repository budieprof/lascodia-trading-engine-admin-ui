import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { moduleState, type ModuleState } from '../model/sd-logic';
import type { DiscoverySettings } from '../types/sd.types';
import { SdActivityService } from './sd-activity.service';
import { SdApiService } from './sd-api.service';

/**
 * The area's shared state, provided by the shell: the organisation's switches (`GET settings`, read once and on
 * `sd.settings.changed`), the module state every page leads with (OFF is the primary state — everything ships off) and
 * the person's sd.* keys.
 */
@Injectable()
export class SdContextService {
  private readonly api = inject(SdApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(SdActivityService);

  readonly settingsState = signal<PanelState<DiscoverySettings>>(LOADING);
  readonly settings = computed(() => this.settingsState().data);
  readonly readAt = signal<string | null>(null);
  readonly module = computed<ModuleState>(() => {
    const s = this.settingsState();
    return moduleState(s.data, s.status === 'ready' ? null : s.status);
  });

  readonly canBuild = computed(() => this.auth.hasPermission(Permission.SdBuild));
  readonly canCampaign = computed(() => this.auth.hasPermission(Permission.SdCampaign));
  readonly canAdmin = computed(() => this.auth.hasPermission(Permission.SdAdmin));
  readonly canIntel = computed(() => this.auth.hasPermission(Permission.IntelRead));

  constructor() {
    this.load();
    const sub = this.activity.changes('settings').subscribe((t) => {
      if (t.cause !== 'poll') this.load();
    });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }

  load(): void {
    this.api.settings().subscribe({
      next: (r) => {
        this.settingsState.set(
          envelopeState(r, 'The engine refused to read the switches.', () => false),
        );
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => this.settingsState.set(failureState(e, 'The switches could not be read.')),
    });
  }

  adopt(s: DiscoverySettings): void {
    this.settingsState.set({ status: 'ready', data: s, message: null });
    this.readAt.set(new Date().toISOString());
  }
}
